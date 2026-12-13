"""JSON API for UC4 to UC11: staging address, runs, results and evidence, drafted tests, tickets, fixes, comparison,
trends and QA Memory.

Every route needs an account and only ever sees the account's own project: an id that belongs to somebody else
answers 404, never 403, so ids cannot be probed. Every change also checks the Origin header (no cross site requests).
"""
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Path, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import String, cast, func, select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from . import execution as ex
from . import qa_service as qa
from .accounts import Throttle
from .agent_db import RiskAssessment
from .api import MAX_INT, current_user, project_of
from .auth import _check_origin
from .db import Project, User, get_db
from .qa_db import DraftTicket, Evidence, TestDraft, TestResult, TestRun, log_decision
from .settings import settings

router = APIRouter(prefix="/api")
runs_by_user = Throttle(limit=settings.max_runs_per_hour, window=3600)
def Id():
    """A path id: positive and small enough for the database. A new object per route, so FastAPI names each one."""
    return Path(ge=1, le=MAX_INT)


def _project(db: Session, user: User) -> Project:
    project = project_of(db, user)
    if not project:
        raise HTTPException(409, "Connect a repository first")
    return project


def _owned(db: Session, model, row_id: int, project: Project):
    """The row, if it belongs to this project. Results, evidence and fixes are reached through their run."""
    row = db.get(model, row_id)
    run = None
    if isinstance(row, TestRun):
        run = row
    elif isinstance(row, TestResult):
        run = db.get(TestRun, row.run_id)
    elif isinstance(row, Evidence):
        result = db.get(TestResult, row.result_id)
        run = result and db.get(TestRun, result.run_id)
    elif row is not None and getattr(row, "project_id", None) == project.id:
        return row
    if not row or not run or run.project_id != project.id:
        raise HTTPException(404, "Not found")
    return row


def _limit(throttle: Throttle, user: User, what: str) -> None:
    """Refuses when the account used up its quota. The caller counts the use with throttle.fail once it really starts."""
    if wait := throttle.retry_after(str(user.id)):
        raise HTTPException(429, f"Too many {what}. Try again in {wait // 60 + 1} minute(s)", headers={"Retry-After": str(wait)})


# ---------- staging address ----------

class StagingIn(BaseModel):
    url: str = Field(max_length=500)


@router.post("/project/staging")
def save_staging(body: StagingIn, request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _check_origin(request)
    project = _project(db, user)
    if problem := ex.staging_problem(body.url):
        raise HTTPException(422, problem)
    project.staging_url = ex.clean_staging(body.url)
    db.commit()
    return {"staging_url": project.staging_url, "reachable": ex.probe(project.staging_url + "/") is not None}


# ---------- runs (UC4, UC6) ----------

class RunIn(BaseModel):
    assessment_id: int = Field(strict=True, ge=1, le=MAX_INT)


@router.post("/runs", status_code=202)
def run_now(body: RunIn, request: Request, background: BackgroundTasks, user: User = Depends(current_user),
            db: Session = Depends(get_db)):
    """Run Now (Req 4.1): the only way a test run starts. It answers at once; progress arrives over the WebSocket."""
    _check_origin(request)
    project = _project(db, user)
    assessment = db.get(RiskAssessment, body.assessment_id)
    if not assessment or assessment.project_id != project.id or assessment.repo != project.repo:
        raise HTTPException(404, "No analysis with that id")
    if assessment.state in ("queued", "running"):
        raise HTTPException(409, "This pull request is still being scored. Run it once it has a risk label")
    _limit(runs_by_user, user, "runs this hour")
    run = qa.start_run(db, user, project, assessment)
    runs_by_user.fail(str(user.id))
    background.add_task(qa.execute_run, run.id)
    return qa.run_json(db, run)


def _utc(at: datetime) -> datetime:
    try:
        return at.astimezone(timezone.utc) if at.tzinfo else at.replace(tzinfo=timezone.utc)
    except OverflowError:
        raise HTTPException(422, "That date is out of range")


@router.get("/runs")
def list_runs(pr_number: int | None = Query(None, ge=1, le=MAX_INT), limit: int = Query(50, ge=1, le=200),
              risk: Literal["High", "Medium", "Low"] | None = None, order: Literal["newest", "oldest"] = "newest",
              started_from: datetime | None = None, started_before: datetime | None = None, q: str = Query("", max_length=100),
              user: User = Depends(current_user), db: Session = Depends(get_db)):
    """The project's runs. The filters work on every run, not only on the ones the screen already shows.
    `total` is how many runs match, which can be more than `limit`."""
    project = project_of(db, user)
    if not project:
        return {"items": [], "total": 0, "staging_url": None}
    wanted = [TestRun.project_id == project.id]
    if pr_number:
        wanted.append(TestRun.pr_number == pr_number)
    if risk:
        wanted.append(TestRun.risk_label == risk)
    if started_from:
        wanted.append(TestRun.started_at >= _utc(started_from))
    if started_before:
        wanted.append(TestRun.started_at < _utc(started_before))
    text = func.lower("run #" + cast(TestRun.id, String) + " pr #" + cast(TestRun.pr_number, String) + " "
                      + func.coalesce(TestRun.module, "") + " " + func.coalesce(TestRun.risk_label, "") + " risk")
    wanted += [text.contains(word, autoescape=True) for word in q.replace("\x00", "").lower().split()]
    by = (TestRun.started_at.asc(), TestRun.id.asc()) if order == "oldest" else (TestRun.started_at.desc(), TestRun.id.desc())
    runs = db.scalars(select(TestRun).where(*wanted).order_by(*by).limit(limit)).all()
    total = len(runs) if len(runs) < limit else db.scalar(select(func.count()).select_from(TestRun).where(*wanted))
    return {"items": qa.runs_json(db, runs), "total": total, "staging_url": project.staging_url}


@router.get("/runs/{run_id}")
def one_run(run_id: int = Id(), user: User = Depends(current_user), db: Session = Depends(get_db)):
    project = _project(db, user)
    run = _owned(db, TestRun, run_id, project)
    results = db.scalars(select(TestResult).where(TestResult.run_id == run.id).order_by(TestResult.id)).all()
    ids = [r.id for r in results]
    evidence = db.scalars(select(Evidence).where(Evidence.result_id.in_(ids))).all() if ids else []
    tickets = db.scalars(select(DraftTicket).where(DraftTicket.result_id.in_(ids))).all() if ids else []
    drafts = db.scalars(select(TestDraft).where(TestDraft.run_id == run.id)).all()
    return {
        "run": qa.run_json(db, run),
        "results": [qa.result_json(r, [e for e in evidence if e.result_id == r.id]) for r in results],
        "tickets": [qa.ticket_json(db, t) for t in tickets],
        "drafts": [qa.draft_json(d) for d in drafts],
    }


CONTENT = {"screenshot": ("image/png", "inline"), "trace": ("application/zip", "attachment"),
           "console_log": ("text/plain; charset=utf-8", "inline"), "network_log": ("text/plain; charset=utf-8", "inline")}


@router.get("/evidence/{evidence_id}")
def evidence(evidence_id: int = Id(), user: User = Depends(current_user), db: Session = Depends(get_db)):
    """One proof file (Req 6.2). Only the account's own, and only from inside the evidence folder."""
    project = _project(db, user)
    item = _owned(db, Evidence, evidence_id, project)
    path = ex.evidence_file(item.file_path)
    if not path:
        raise HTTPException(404, "This proof file is no longer available")
    media, disposition = CONTENT.get(item.evidence_type, ("application/octet-stream", "attachment"))
    return FileResponse(path, media_type=media, filename=path.name, content_disposition_type=disposition)


# ---------- drafted tests (UC5) ----------

class DecisionIn(BaseModel):
    approve: bool = Field(strict=True)


@router.get("/drafts")
def list_drafts(user: User = Depends(current_user), db: Session = Depends(get_db)):
    project = project_of(db, user)
    if not project:
        return {"items": []}
    drafts = db.scalars(select(TestDraft).where(TestDraft.project_id == project.id).order_by(TestDraft.id.desc()).limit(100))
    return {"items": [qa.draft_json(d) for d in drafts]}


@router.post("/drafts/{draft_id}/decision")
def decide_draft(body: DecisionIn, request: Request, draft_id: int = Id(), user: User = Depends(current_user),
                 db: Session = Depends(get_db)):
    _check_origin(request)
    project = _project(db, user)
    return qa.decide_draft(db, user, project, _owned(db, TestDraft, draft_id, project), body.approve)


# ---------- tickets (UC7) ----------

class TicketIn(BaseModel):
    title: str = Field(min_length=5, max_length=250)
    root_cause: str = Field(min_length=10, max_length=5000)
    steps: list[str] = Field(min_length=1, max_length=20)
    priority: Literal["High", "Medium", "Low"]
    assignee: str | None = Field(None, max_length=100)  # empty means nobody; left out means no change


@router.get("/tickets")
def list_tickets(user: User = Depends(current_user), db: Session = Depends(get_db)):
    project = project_of(db, user)
    if not project:
        return {"items": []}
    tickets = db.scalars(select(DraftTicket).where(DraftTicket.project_id == project.id).order_by(DraftTicket.id.desc()).limit(200))
    return {"items": [qa.ticket_json(db, t) for t in tickets]}


@router.post("/tickets/{ticket_id}")
def edit_ticket(body: TicketIn, request: Request, ticket_id: int = Id(), user: User = Depends(current_user),
                db: Session = Depends(get_db)):
    """TBD7: the tester may correct the draft before filing it."""
    _check_origin(request)
    project = _project(db, user)
    ticket = _owned(db, DraftTicket, ticket_id, project)
    if ticket.status != "Drafted":
        raise HTTPException(409, f"This ticket was already {ticket.status.lower()}")
    steps = [s.strip()[:300] for s in body.steps if s.strip()]
    if not steps or not body.title.strip() or not body.root_cause.strip():
        raise HTTPException(422, "Title, likely cause and at least one step are needed")
    ticket.title, ticket.root_cause, ticket.steps, ticket.priority = body.title.strip(), body.root_cause.strip(), "\n".join(steps), body.priority
    if body.assignee is not None:
        ticket.assignee = " ".join(body.assignee.split()) or None
    db.commit()
    return qa.ticket_json(db, ticket)


@router.post("/tickets/{ticket_id}/file")
async def file_ticket(request: Request, ticket_id: int = Id(), user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Approve and file in Jira (Req 7.5): the one place Verixa writes to Jira."""
    _check_origin(request)
    project = _project(db, user)
    ticket = _owned(db, DraftTicket, ticket_id, project)
    return await run_in_threadpool(qa.file_ticket, db, user, project, ticket)


@router.post("/tickets/{ticket_id}/reject")
def reject_ticket(request: Request, ticket_id: int = Id(), user: User = Depends(current_user), db: Session = Depends(get_db)):
    _check_origin(request)
    project = _project(db, user)
    return qa.reject_ticket(db, user, project, _owned(db, DraftTicket, ticket_id, project))
