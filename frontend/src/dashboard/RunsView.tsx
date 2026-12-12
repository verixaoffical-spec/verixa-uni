/* Test Runs (UC4, UC5, UC6, UC7): every run with its results, the proof of each failure, the ticket drafts and
 * the drafted tests. Values all come from the server. */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, qa, type Outcome, type Run, type RunDetail, type RunFilters } from './api';
import { Chip, type Link } from './connection';
import { ConnectFirst, DraftCard, EvidencePanel, OUTCOME, RUN_STATUS, Tag, TicketEditor, message, took, when } from './qa';
import SearchBar from './SearchBar';
import { useToast } from './Toast';

interface Props {
  hidden: boolean;
  link: Link | null;
  openRun: { id: number } | null;
  onGoConnect: () => void;
}

const POLL_MS = 2500;
const NO_FILTERS: RunFilters = { q: '', risk: '', order: 'newest', from: '', to: '' };

const FILTERS: (Outcome | 'all' | 'failed')[] = ['all', 'failed', 'real_bug', 'temporary_error', 'deployment_pending', 'passed', 'skipped'];

function Counts({ run }: { run: Run }) {
  const tiles: [string, number, string][] = [
    ['Passed', run.counts.passed, 'ok'], ['Real bugs', run.counts.real_bug, 'bad'],
    ['Temporary errors', run.counts.temporary_error, 'warn'], ['Deployment pending', run.counts.deployment_pending, 'info'],
    ['Retried', run.counts.retried, 'muted'],
  ];
  return (
    <div className="qcounts">
      {tiles.map(([label, value, cls]) => <div key={label} className={'qcount ' + cls}><b>{value}</b><span>{label}</span></div>)}
    </div>
  );
}

function RunDetailView({ detail, onDetail }: { detail: RunDetail; onDetail: (d: RunDetail) => void }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [open, setOpen] = useState<number | null>(null);
  const { run, results, tickets, drafts } = detail;
  const shown = results.filter(r => filter === 'all' || r.outcome === filter ||
    (filter === 'failed' && (r.outcome === 'real_bug' || r.outcome === 'temporary_error')));
  const count = (f: (typeof FILTERS)[number]) =>
    f === 'all' ? results.length : f === 'failed' ? run.counts.real_bug + run.counts.temporary_error : run.counts[f];

  return (
    <div className="qdetail">
      <div className="qsummary">
        <div>
          <h2>Run #{run.id} <span className="qmuted">for PR #{run.pr_number}</span></h2>
          <p className="qmuted">
            Started {when(run.started_at)}{run.started_by ? ` by ${run.started_by}` : ''}
            {run.ended_at ? `, took ${took(run.started_at, run.ended_at)}` : ''} · staging <span className="mono">{run.staging_url}</span>
          </p>
          {run.selection.reason && <p className="qmuted">Test Agent: {run.selection.reason}</p>}
        </div>
        <Tag cls={RUN_STATUS[run.status].cls}>{RUN_STATUS[run.status].text}</Tag>
      </div>
      {run.status === 'running' && <div className="qprogress"><i></i>{run.step || 'Working'}…</div>}
      {run.status === 'running' && (
        <p className="qmuted">The tests run in a real browser against your staging app, so a run usually takes 1 to 2 minutes.
          A slow staging app or network makes it longer. You can leave this page: the run goes on.</p>
      )}
      {run.counts.temporary_error > 0 && (
        <p className="qmuted">Temporary errors are timeouts or network problems between the tests and your staging app.
          Each was tried twice. They are not bugs and not a Verixa fault: check that staging is up, then run again.</p>
      )}
      {run.error && <div className="warnbox" role="alert">{run.error}</div>}
      {run.status === 'flagged' && <div className="warnbox">The Manager agent could not accept some agent output after every attempt. Check the flagged items below.</div>}
      <Counts run={run} />

      {!!results.length && (
        <>
          <div className="qfilters" role="tablist" aria-label="Filter results">
            {FILTERS.map(f => (
              <button key={f} role="tab" aria-selected={filter === f} className={'qfilter' + (filter === f ? ' on' : '')}
                      onClick={() => setFilter(f)} disabled={!count(f) && f !== 'all'}>
                {f === 'all' ? 'All' : f === 'failed' ? 'Failed' : OUTCOME[f].text} <b>{count(f)}</b>
              </button>
            ))}
          </div>
          <div className="tablewrap qtable">
            <table className="grid">
              <thead><tr><th>Test</th><th>Tool</th><th>Result</th><th className="num">Time</th></tr></thead>
              <tbody>
                {shown.map(r => {
                  const ticket = tickets.find(t => t.result_id === r.id);
                  return (
                    <Fragment key={r.id}>
                      <tr className={'qres' + (open === r.id ? ' open' : '')} tabIndex={0} aria-expanded={open === r.id}
                          onClick={() => setOpen(open === r.id ? null : r.id)}
                          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(open === r.id ? null : r.id); } }}>
                        <td><div className="qtitle">{r.title}</div><div className="qmuted mono">{r.file}</div></td>
                        <td>{r.kind === 'playwright' ? 'UI' : 'API'}</td>
                        <td>
                          <Tag cls={OUTCOME[r.outcome].cls}>{OUTCOME[r.outcome].text}</Tag>
                          {r.retried && <span className="qmuted"> retried</span>}
                          {ticket && <span className="qmuted"> · ticket {ticket.status.toLowerCase()}</span>}
                        </td>
                        <td className="num">{r.ms ? `${(r.ms / 1000).toFixed(1)}s` : ''}</td>
                      </tr>
                      {open === r.id && (
                        <tr><td colSpan={4} className="qopen">
                          <EvidencePanel result={r} />
                          {ticket && <TicketEditor ticket={ticket}
                            onChange={t => onDetail({ ...detail, tickets: tickets.map(x => (x.id === t.id ? t : x)) })} />}
                        </td></tr>
                      )}
                    </Fragment>
                  );
                })}
                {!shown.length && <tr><td colSpan={4} className="qmuted" style={{ padding: 16 }}>Nothing matches this filter.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {!!drafts.length && (
        <section className="qsection">
          <h3>Drafted tests for coverage gaps</h3>
          <p className="qmuted">The Test Agent wrote these for changed modules that no uploaded test covers. They are not used until you approve them.</p>
          {drafts.map(d => <DraftCard key={d.id} draft={d} onChange={n => onDetail({ ...detail, drafts: drafts.map(x => (x.id === n.id ? n : x)) })} />)}
        </section>
      )}
    </div>
  );
}

export default function RunsView({ hidden, link, openRun, onGoConnect }: Props) {
  const toast = useToast();
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [staging, setStaging] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [total, setTotal] = useState(0);
  const filtered = !!(filters.q.trim() || filters.risk || filters.from || filters.to);
  const listAsked = useRef(0), detailAsked = useRef(0);  // only the newest answer is used, so a slow old one cannot undo it

  const loadRuns = useCallback(async () => {
    const mine = ++listAsked.current;
    try {
      const res = await qa.runs(filters);
      if (mine !== listAsked.current) return;
      setRuns(res.items);
      setTotal(res.total);
      setStaging(res.staging_url);
      setFailed(false);
    } catch (err) {
      if (mine === listAsked.current && !(err instanceof ApiError && err.status === 401)) setFailed(true);
    }
  }, [filters]);

  const loadDetail = useCallback(async (id: number) => {
    const mine = ++detailAsked.current;
    try {
      const next = await qa.run(id);
      if (mine !== detailAsked.current) return;
      setDetail(next);
      setRuns(list => list && list.map(r => (r.id === id ? next.run : r)));  // its row in the list moves along
    } catch (err) {
      if (mine === detailAsked.current) toast(message(err, 'The run could not be loaded'));
    }
  }, [toast]);

  const open = useCallback((id: number) => {
    setSelected(id);
    setDetail(d => (d?.run.id === id ? d : null));
    loadDetail(id);
  }, [loadDetail]);

  useEffect(() => {
    if (hidden || !link) return;
    const timer = setTimeout(loadRuns, filters.q ? 300 : 0);  // wait for a pause in the typing
    return () => clearTimeout(timer);
  }, [hidden, link, loadRuns, filters.q]);
  useEffect(() => { if (openRun) { setFilters(NO_FILTERS); open(openRun.id); } }, [openRun, open]);

  // Follow a run while it is going (Req 4.9), only while this screen is open. The next question is asked 2.5 seconds
  // after the last answer, never before it: asking on a fixed clock piled up requests when the server was slower than that.
  const running = detail?.run.status === 'running';
  const othersRunning = !!runs?.some(r => r.status === 'running');
  useEffect(() => {
    if (hidden || !(running || othersRunning)) return;
    let stopped = false, timer = 0;
    const next = () => {
      timer = window.setTimeout(async () => {
        await (running && selected ? loadDetail(selected) : loadRuns());
        if (!stopped) next();
      }, POLL_MS);
    };
    next();
    return () => { stopped = true; clearTimeout(timer); };
  }, [hidden, running, othersRunning, selected, loadDetail, loadRuns]);

  const set = (change: Partial<RunFilters>) => setFilters(f => ({ ...f, ...change }));

  if (!link) return <ConnectFirst hidden={hidden} what="Test runs use the tests in your Test Library on your staging app." onGoConnect={onGoConnect} />;

  return (
    <section hidden={hidden} className="workspace qwide">
      <article className="card">
        <header className="head">
          <h1>Test <em>Runs</em></h1>
          <p className="lead">Start a run with Run Now on Risk Analysis. The Test Agent picks the tests, checks staging, runs
            Playwright and Newman together and sorts every failure. Nothing goes to Jira until you approve it.</p>
          <div className="chips">
            <Chip on={!!staging}>{staging ? `Staging ${staging}` : 'No staging address yet'}</Chip>
            <Chip on={false}>{runs ? `${total} run${total === 1 ? '' : 's'}${filtered ? ' found' : ''}` : 'Loading runs'}</Chip>
          </div>
        </header>
        <div className="tabs" role="tablist">
          <button className="tab" role="tab" aria-selected={true}>Runs</button>
        </div>
        <div className="pane">
          {failed && <div className="warnbox">Could not reach the Verixa server. The list may be out of date.</div>}
          {!runs ? (
            <div className="empty"><b>Loading</b>Reading your runs.</div>
          ) : !runs.length && !filtered ? (
            <div className="empty"><b>No runs yet</b>Open Risk Analysis, choose a pull request and press Run Now.</div>
          ) : (
            <>
              <div className="qtools">
                <SearchBar label="Search test runs" placeholder="Search by PR number, run number or module" value={filters.q} onChange={q => set({ q })} />
                <label className="field">Risk level
                  <select value={filters.risk} onChange={e => set({ risk: e.target.value as RunFilters['risk'] })}>
                    <option value="">All</option><option>High</option><option>Medium</option><option>Low</option>
                  </select>
                </label>
                <label className="field">From
                  <input type="date" value={filters.from} max={filters.to || undefined} onChange={e => set({ from: e.target.value })} />
                </label>
                <label className="field">To
                  <input type="date" value={filters.to} min={filters.from || undefined} onChange={e => set({ to: e.target.value })} />
                </label>
                <label className="field">Order
                  <select value={filters.order} onChange={e => set({ order: e.target.value as RunFilters['order'] })}>
                    <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
                  </select>
                </label>
                {filtered && <button className="btn ghost sm" onClick={() => setFilters(f => ({ ...NO_FILTERS, order: f.order }))}>Clear filters</button>}
              </div>
              {total > runs.length && <p className="qmuted" style={{ marginTop: 10 }}>Showing {runs.length} of {total} runs. Use the filters to find the others.</p>}
              {!runs.length && <div className="empty"><b>No run found</b>No test run matches these filters.</div>}
              {!!runs.length && <div className="tablewrap qtable qruns">
                <table className="grid">
                  <thead><tr><th>Run</th><th>Pull request</th><th>Status</th><th>Results</th><th>Started</th></tr></thead>
                  <tbody>
                    {runs.map(r => (
                      <tr key={r.id} className={'qres' + (selected === r.id ? ' open' : '')} tabIndex={0}
                          onClick={() => open(r.id)} onKeyDown={e => { if (e.key === 'Enter') open(r.id); }}>
                        <td className="mono">#{r.id}</td>
                        <td>PR #{r.pr_number}{r.risk_label ? ` · ${r.risk_label} risk` : ''}</td>
                        <td><Tag cls={RUN_STATUS[r.status].cls}>{RUN_STATUS[r.status].text}</Tag></td>
                        <td className="qmuted">{r.counts.passed} passed · {r.counts.real_bug} bugs · {r.counts.deployment_pending} pending</td>
                        <td className="qmuted">{when(r.started_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
              {detail ? <RunDetailView detail={detail} onDetail={setDetail} />
                : <p className="qmuted" style={{ marginTop: 16 }}>{selected ? 'Loading the run…' : 'Select a run to see its results and proof.'}</p>}
            </>
          )}
        </div>
      </article>
    </section>
  );
}
