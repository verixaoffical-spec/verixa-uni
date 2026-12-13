# Verixa: an agentic AI quality engineer

Verixa sits between GitHub, Playwright, Newman and Jira. When a pull request is opened it rates how risky the
change is. When the tester presses **Run Now** it runs the right tests on staging, collects proof for every
failure and drafts a Jira ticket. **Nothing reaches Jira until the tester approves it.**

**This branch is `verixa-fyp1`: version 1.** It holds the seven FYP I use cases of the SRS (UC1 to UC7).
Version 2 adds QA Memory, Suggest a Fix, Regression Comparison and Risk Trends (UC8 to UC11) in the branch
`verixa-fyp2`, which is this branch with one commit on top.

## What to read

| You want | Read |
|---|---|
| To understand the whole product, V1 and V2, in simple words | [VERIXA_GUIDE.md](VERIXA_GUIDE.md) |
| To set it up and run it with real GitHub and Jira | [START.md](START.md) |
| The Test Agent in detail | [TEST_AGENT.md](TEST_AGENT.md) |
| The Analysis Agent in detail | [AGENT_GUIDE.md](AGENT_GUIDE.md) |
| Sample files and inputs to try by hand | [samples/test-data/README.md](samples/test-data/README.md) |
| What was delivered and the test results | [FINAL_DELIVERY.md](FINAL_DELIVERY.md) |
| The detailed history of Deliverables 1 and 2 | [docs/DELIVERABLES_1_2.md](docs/DELIVERABLES_1_2.md) |

## What is in this version

| Use case | Feature | In one line | Screen |
|---|---|---|---|
| UC1 | Account and Project Setup | Sign up, link GitHub and Jira once, save the staging address | Integrations |
| UC2 | Test Library Upload | Upload Playwright specs and a Postman collection, checked before saving | Test Library |
| UC3 | Pull Request Risk Scoring | Every pull request gets a Low, Medium or High label with its reasons | Risk Analysis |
| UC4 | One Click Test Execution | Run Now picks the tests, runs them on staging and sorts every result | Test Runs |
| UC5 | Coverage Gap Test Drafting | A draft test for changed code that no test covers | Test Runs |
| UC6 | Results and Evidence View | Screenshot, trace and logs of each failure in one place | Test Runs |
| UC7 | Manual File to Jira | A ticket draft per real bug, filed only when the tester approves | Jira Tickets |

## SRS checklist for FYP I

Each requirement from Req 1.1 to Req 7.10 was compared with the code and its tests on 13 December 2026.

| Use case | Requirements | Status | Main tests |
|---|---|---|---|
| UC1 Account and Project Setup | 1.1 to 1.10 | Built. Req 1.4 asks for up to 100 repositories; Verixa lists all of them | `tests/test_crud.py`, `tests/test_twofactor.py`, `tests/test_github_refresh.py` |
| UC2 Test Library Upload | 2.1 to 2.14 | Built | `tests/test_validators.py`, `tests/test_library.py`, `tests/e2e/inputs.spec.ts` |
| UC3 Pull Request Risk Scoring | 3.1 to 3.9 | Built | `tests/test_risk_rules.py`, `tests/test_analysis_integration.py`, `tests/e2e/agents.spec.ts` |
| UC4 One Click Test Execution | 4.1 to 4.10 | Built. A run that reaches the whole time limit is not repeated; a single test that times out is (Req 4.7) | `tests/test_qa_flow.py`, `tests/test_qa_system.py`, `tests/e2e/qa.spec.ts` |
| UC5 Coverage Gap Test Drafting | 5.1 to 5.7 | Built. Drafts are Playwright tests | `tests/test_qa_flow.py`, `tests/e2e/qa.spec.ts` |
| UC6 Results and Evidence View | 6.1 to 6.7 | Built | `tests/test_qa_flow.py`, `tests/test_qa_system.py` |
| UC7 Manual File to Jira | 7.1 to 7.10 | Built, with a suggested assignee the tester can change | `tests/test_qa_flow.py`, `tests/e2e/qa.spec.ts` |

**One difference in section 5.4 (Reliability):** the SRS says a run can resume after a crash. In Verixa a run that was
interrupted by a restart is marked failed, and the tester presses Run Now again.

UC8 to UC11 are FYP II and are in the branch `verixa-fyp2`.

## What is new (13 December 2026)

| Area | What changed |
|---|---|
| Risk scoring | A change of only comments, blank lines or spacing no longer counts as sensitive. Sensitive words in page text (HTML, CSS) give Medium at most. Real login and payment changes are still High. |
| Risk Analysis | A search bar. The screen shows High, Medium or Low with the reasons, without the number. The rules still use the score in the backend. |
| Run Now | The Test Runs screen no longer piles up requests on a slow database, so the status keeps moving. If a run is already going, the message names it and opens Test Runs. |
| Test Runs | Search, and filters for risk level, dates, and newest or oldest first. They work on every run, not only the ones on the screen. |
| Speed | A missing button fails after 10 seconds, up to 4 spec files run at the same time, and a run that reaches the time limit is not repeated. Our 11 sample specs went from 293 to 120 seconds. |
| Test Library | Search for specs and for Postman requests. |
| Integrations | The repository list holds every repository you administer, not only the first 100, and says "No repository found". |
| Jira tickets | Verixa suggests an assignee, the author of the pull request. The tester can keep, change or clear the name, and the Jira text says who chose it. |
| Log in and sign up | The cursor no longer jumps to the next box while you type. Signing in with GitHub from two tabs works, and an expired sign in shows the correct address to use. |

A pull request that was already analysed keeps its old label until you press **Analyse now** on it again.
The two speed settings, `ACTION_TIMEOUT_MS` and `TEST_WORKERS`, are in `.env.example`.

## How it works

```text
A pull request is opened      -> the Analysis Agent gives a risk label (rules decide, the model explains)
The tester presses Run Now    -> the Test Agent picks tests, checks staging, runs Playwright and Newman
Every result is sorted        -> passed, real bug, temporary error, deployment pending or skipped
For each real bug             -> the Report Agent drafts a Jira ticket with the proof
The tester approves           -> only then is the ticket filed in Jira
```

A fourth agent, the **Manager**, checks every answer an agent gives. A bad answer goes back with the reason, at
most 3 times. After that the item is marked for a person to review.

## Rules that never bend

- A run starts only when the tester presses **Run Now**.
- Nothing goes to Jira without the tester's approval.
- Tests run only on the staging address, never on the live system.
- Code that is not on staging yet is "deployment pending", not a bug. A timeout is a "temporary error", not a bug.
- The risk label comes from rules. A model cannot change it.
- Keys, tokens and passwords are removed before text is stored, sent to a model or sent to Jira.

## Set up once

You need Python 3.11 or newer and Node.js 20 or newer. In PowerShell, from the project folder:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd frontend; npm install; npm run build; cd ..
cd runner; npm install; npx playwright install chromium; cd ..
```

Copy `.env.example` to `.env` and fill it in. Never commit `.env`.

## Run it

**The real app**, with your GitHub, Jira and database (details in [START.md](START.md)):

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --port 8000
```

**A demo copy**, with a throwaway database and no real GitHub or Jira:

```powershell
.\.venv\Scripts\python.exe tests\e2e\server.py     # http://localhost:8011/login
```

Log in with `demo@verixa.dev` and the password `Verixa-Demo-2026`.

**The staging site for demos**, TaskFlow, a small website with bugs you can switch on and off:

```powershell
python staging\server.py                           # site: http://127.0.0.1:4000   switches: /demo
```

The demo steps are in section 11 of [samples/test-data/README.md](samples/test-data/README.md). Section 12 shows how to test a live site, such as your own website, read only.

## Test it

```powershell
.\.venv\Scripts\python.exe -m unittest tests.test_qa_units tests.test_qa_flow tests.test_qa_system
cd tests\e2e; npx playwright test --project=qa; npx playwright test --project=inputs
```

522 Python tests pass. The browser suites give 157 passed and 1 skipped on purpose. 54 inputs are checked.
Python tests use their own test database and refuse to start any other way, so the real database is never touched.

## Folders

| Folder | What is in it |
|---|---|
| `backend/` | The FastAPI server: accounts, Test Library, runs, tickets |
| `agents/` | The Analysis, Test and Report agents and the Manager |
| `frontend/` | The React dashboard |
| `runner/` | Playwright and Newman, which run the tester's tests |
| `staging/` | The TaskFlow demo site |
| `samples/` | Sample specs, collections and inputs |
| `tests/` | Python tests, and browser tests in `tests/e2e/` |

## Known limits

- The risk rules were measured on 30 examples the team wrote (26 correct). Accuracy on real projects is not measured.
- There is no one command way to start a run. Run Now is the only way.
- Checking uploaded test code by its text cannot catch every trick, so each run is also isolated.
- A test that cannot find a button is sorted as a real bug, also when the button was only renamed. Check the draft before you approve it.

## Running locally on Windows (PowerShell)

### 1. One-time setup

```powershell
cd D:\d\verixa-final

# Create the virtual environment (do not copy .venv between folders)
py -V:Astral/CPython3.12.16 -m venv .venv
# If that fails, use: python -m venv .venv

# Activate it
.\.venv\Scripts\Activate.ps1
# If PowerShell blocks activation:
# Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned

# Install dependencies
pip install -r requirements.txt

# Build the dashboard, and install the tools that run your tests
cd frontend; npm install; npm run build; cd ..
cd runner; npm install; npx playwright install chromium; cd ..
```

Copy `.env.example` to `.env` and fill it in.

### 2. Start the backend (Terminal 1, port 8000)

```powershell
cd D:\d\verixa-final
.\.venv\Scripts\Activate.ps1
python -m uvicorn backend.main:app --reload --port 8000
```

### 3. Start the staging demo site (Terminal 2, port 4000)

```powershell
cd D:\d\verixa-final\staging
..\.venv\Scripts\Activate.ps1
python server.py
```

Open http://127.0.0.1:4000 for the site and http://127.0.0.1:4000/demo for the bug switches.
Test login: `demo@taskflow.test` / `Taskflow123!`

To use another port: `python server.py 4100`

### 4. Start the ngrok tunnel (Terminal 3, optional)

```powershell
ngrok http 8000 --url https://sedate-thicket-eclipse.ngrok-free.dev
```

First time only, add your authtoken:

```powershell
ngrok config add-authtoken YOUR_TOKEN
```

### Troubleshooting

| Problem | Fix |
|---|---|
| `No Python at ...` or venv will not start | Delete `.venv` and recreate it (step 1) |
| `ngrok` not recognized | Open a new terminal, or refresh PATH: `$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")` |
| `ERR_CONNECTION_REFUSED` on port 4000 | The staging server is not running; start it (step 3) |
| Port already in use | `netstat -ano \| findstr :4000`, or run on another port |
| Restarting staging | All demo switches reset (bugs off, Docs page hidden) |
