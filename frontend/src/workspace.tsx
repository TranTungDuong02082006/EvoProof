import { useEffect, useRef, useState } from 'react';
import { ArrowRight, FileCheck2, FlaskConical, GitCompareArrows, History, LoaderCircle, Play, RefreshCw, RotateCcw } from 'lucide-react';
import { ApiError } from './client';
import { assessmentReport, checkTitle, comparisonProblem, errorMessage, isPending, stressReport } from './assurance';
import { CheckGroups, EvidenceList, RevisionName, RunIdentity, RunProgress } from './evidence';
import { ReviewerPanel } from './reviewer';
import { CopyValue, EmptyState, PanelHeader, StatusBadge } from './ui';
import { useAssessment } from './use-assessment';
import type { Assessment, Client, Contract, EngineeringContext, HistoryItem, RunInput, WorkspaceView } from './types';

interface Props {
  client: Client;
  context: EngineeringContext;
  view: WorkspaceView;
  runId: string | null;
  onOpen: (runId: string, type?: 'assessment' | 'stress') => void;
  onView: (view: WorkspaceView) => void;
  onContract: (contract: Contract) => void;
  onStale: () => void;
}

function RunComparison({ leftId, rightId, client, context, onOpen }: {
  leftId: string; rightId: string; client: Client; context: EngineeringContext; onOpen: Props['onOpen'];
}) {
  const left = useAssessment(client, context.issue_key, leftId);
  const right = useAssessment(client, context.issue_key, rightId);
  const error = left.error || right.error;
  const problem = left.run && right.run ? comparisonProblem(left.run, right.run) : null;
  const a = left.run && assessmentReport(left.run);
  const b = right.run && assessmentReport(right.run);
  const ids = [...new Set([...(a?.checks.map(c => c.id) ?? []), ...(b?.checks.map(c => c.id) ?? [])])];
  return <section className="card" aria-label="Run comparison"><PanelHeader eyebrow="Before & after" title="Compare verification evidence" icon={<GitCompareArrows size={21} />} />
    {error ? <div role="alert" className="notice error"><p>{error}</p><button className="secondary" onClick={() => { left.refresh(); right.refresh(); }}>Retry comparison</button></div>
      : !left.run || !right.run ? <p role="status" className="section-description">Loading both reports…</p>
      : <><div className="comparison-identities">{[left.run, right.run].map((run, index) => <div key={run.run_id}>
        <p className="eyebrow">{index === 0 ? 'First selected run' : 'Second selected run'}</p><RevisionName context={context} sha={run.candidate_sha} />
        <CopyValue label={`Comparison ${index + 1} run ID`} value={run.run_id} />
        <CopyValue label={`Comparison ${index + 1} candidate`} value={run.candidate_sha} />
        <CopyValue label={`Comparison ${index + 1} base`} value={run.base_sha} />
        <CopyValue label={`Comparison ${index + 1} contract`} value={run.contract_version} />
        <p className="hint">Check pack: {run.check_pack_version}</p>{run.stale && <StatusBadge status="stale" />}
        <button className="text-button" onClick={() => onOpen(run.run_id)}>Open Passport<ArrowRight size={14} /></button>
      </div>)}</div>
        {problem ? <p className="notice warning">{problem}</p> : <>
          <p className="hint">Both reports use the same issue, base revision, contract, fixture and check pack. Missing checks remain unverified.</p>
          <div className="table-scroll"><table className="comparison-table"><caption className="sr-only">Check outcomes for the two selected runs</caption>
            <thead><tr><th>Check</th><th>First run</th><th>Second run</th></tr></thead><tbody>{ids.map(id => {
              const first = a?.checks.find(c => c.id === id); const second = b?.checks.find(c => c.id === id);
              return <tr key={id}><th scope="row">{checkTitle((first ?? second)!)}</th>
                <td><StatusBadge status={first?.status ?? 'not_verified'} /></td><td><StatusBadge status={second?.status ?? 'not_verified'} /></td></tr>;
            })}</tbody></table></div>
        </>}
      </>}
  </section>;
}

function HistoryPanel({ client, context, onOpen, onView }: Pick<Props, 'client' | 'context' | 'onOpen' | 'onView'>) {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [comparison, setComparison] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [lookup, setLookup] = useState('');
  const generation = useRef(0);

  useEffect(() => {
    const current = ++generation.current;
    setItems([]); setCursor(null); setError(''); setLoading(true); setSelected([]); setComparison([]);
    client.history(context.issue_key).then(page => {
      if (current === generation.current) { setItems(page.items); setCursor(page.cursor); }
    }).catch(value => { if (current === generation.current) setError(errorMessage(value)); })
      .finally(() => { if (current === generation.current) setLoading(false); });
    return () => { generation.current++; };
  }, [client, context.issue_key, revision]);

  async function more() {
    if (!cursor || loading) return;
    const current = generation.current;
    setLoading(true); setError('');
    try {
      const page = await client.history(context.issue_key, cursor);
      if (current !== generation.current) return;
      setItems(previous => [...previous, ...page.items.filter(item => !previous.some(old => old.run_id === item.run_id))]);
      setCursor(page.cursor);
    } catch (value) { if (current === generation.current) setError(errorMessage(value)); }
    finally { if (current === generation.current) setLoading(false); }
  }

  return <><section className="card" aria-label="Run history"><PanelHeader eyebrow="The audit trail" title="Verification history" icon={<History size={21} />}>
    <button className="secondary small-button" disabled={loading} onClick={() => setRevision(r => r + 1)}><RefreshCw size={14} />Refresh history</button>
  </PanelHeader><p className="section-description">Open any run, or select two assessment runs to compare their evidence.</p>
    {error && <div role="alert" className="notice error"><p>{error}</p><button className="secondary" onClick={() => cursor ? void more() : setRevision(r => r + 1)}>Retry history</button></div>}
    {loading && !items.length ? <p role="status" className="loading-inline"><LoaderCircle className="spin" size={18} />Loading run history…</p> : !error && !items.length ?
      <EmptyState title="No verification runs yet"><p>Choose a candidate and request your first verification.</p><button onClick={() => onView('contract')}>Choose revisions<ArrowRight size={15} /></button></EmptyState> : items.length > 0 && <>
        <div className="table-scroll"><table className="history-table"><caption className="sr-only">Verification runs for {context.issue_key}</caption><thead><tr>
          <th><span className="sr-only">Select for comparison</span></th><th>Candidate / run</th><th>State</th><th>Contract</th><th>Requested</th><th><span className="sr-only">Open run</span></th>
        </tr></thead><tbody>{[...items].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(item => <tr key={item.run_id}>
          <td><input type="checkbox" aria-label={`Compare run ${item.run_id}`} checked={selected.includes(item.run_id)}
            disabled={item.type !== 'assessment' || (selected.length === 2 && !selected.includes(item.run_id))}
            onChange={e => { setSelected(previous => e.target.checked ? [...previous, item.run_id] : previous.filter(id => id !== item.run_id)); setComparison([]); }} /></td>
          <td><RevisionName sha={item.candidate_sha} context={context} /><span className="table-subtitle">{item.type === 'stress' ? 'Evolution' : 'Assessment'} · <code>{item.run_id}</code></span></td>
          <td><StatusBadge status={item.status} />{item.stale && <StatusBadge status="stale" />}</td>
          <td><code className="hash" title={item.contract_version}>{item.contract_version.slice(0, 10)}</code></td>
          <td><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time></td>
          <td><button className="text-button" onClick={() => onOpen(item.run_id, item.type)} aria-label={`Open run ${item.run_id}`}>Open<ArrowRight size={14} /></button></td>
        </tr>)}</tbody></table></div>
        <div className="history-actions"><span className="hint">{selected.length} of 2 runs selected</span>
          <button className="secondary small-button" disabled={selected.length !== 2} onClick={() => setComparison([...selected])}><GitCompareArrows size={15} />Compare selected</button>
          {cursor && <button className="secondary small-button" disabled={loading} onClick={() => void more()}>{loading ? 'Loading…' : 'Load more'}</button>}</div>
      </>}
    <form className="run-lookup" onSubmit={e => { e.preventDefault(); onOpen(lookup.trim()); }}>
      <label htmlFor="run-lookup" className="field-label">Have a run ID from an agent?</label><div className="inline-form">
        <input id="run-lookup" required pattern="[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}" placeholder="Paste the full run ID" value={lookup} onChange={e => setLookup(e.target.value)} />
        <button className="secondary" type="submit">Open run</button></div></form>
  </section>{comparison.length === 2 && <RunComparison leftId={comparison[0]} rightId={comparison[1]} client={client} context={context} onOpen={onOpen} />}</>;
}

function EvolutionForm({ client, context, onOpen, onContract, onStale }: Props) {
  const revisions = context.catalog.revisions;
  const [base, setBase] = useState(revisions.find(r => r.name === 'baseline')?.sha ?? revisions[0]?.sha ?? '');
  const [first, setFirst] = useState(revisions.find(r => r.name === 'direct-trial')?.sha ?? '');
  const [second, setSecond] = useState(revisions.find(r => r.name === 'adapter-trial')?.sha ?? '');
  const [backlog, setBacklog] = useState(context.contract?.backlog_issue_key ?? '');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<RunInput | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const needsContract = !context.contract?.backlog_issue_key || context.stale;

  async function approve(event: React.FormEvent) {
    event.preventDefault(); if (!confirmed || busy) return;
    setBusy(true); setError('');
    try { onContract(await client.approve(context.issue_key, backlog.trim())); setConfirmed(false); pending.current = null; setUncertain(false); }
    catch (value) { setError(errorMessage(value)); }
    finally { setBusy(false); }
  }
  async function request(event: React.FormEvent) {
    event.preventDefault();
    if (!context.contract || needsContract || !base || !first || !second || first === second || busy) return;
    setBusy(true); setError('');
    const input = { issue_key: context.issue_key, contract_version: context.contract.version,
      base_sha: base, candidate_sha: first, type: 'stress' as const, trial_shas: [first, second] as [string, string] };
    const scope = JSON.stringify(input);
    if (!pending.current || JSON.stringify({ ...pending.current, request_id: undefined }) !== scope)
      pending.current = { ...input, request_id: crypto.randomUUID() };
    try { const receipt = await client.request(pending.current); setUncertain(false); onOpen(receipt.run_id, 'stress'); }
    catch (value) { setUncertain(true); setError(errorMessage(value)); if (value instanceof ApiError && value.code === 'stale_contract') onStale(); }
    finally { setBusy(false); }
  }

  return <section className="card" aria-label="Configure evolution test"><PanelHeader eyebrow="The next requirement" title="Evolution Stress Test" icon={<FlaskConical size={21} />} />
    <p className="section-description">Compare two supported implementations of second-provider support against the same backlog criterion.</p>
    <p className="notice">Trial patches are pre-authored. Compare executed checks and changed modules when the run completes.</p>
    {needsContract ? <form className="approval" onSubmit={approve}><h3>Confirm the backlog requirement</h3><p>Review the source issue and linked backlog issue before confirming this contract.</p>
      <label className="field-label" htmlFor="backlog-issue">Backlog Jira issue</label><input id="backlog-issue" required pattern="[A-Z][A-Z0-9_]{0,39}-[0-9]{1,20}" placeholder="EVO-102" value={backlog} disabled={busy} onChange={e => setBacklog(e.target.value)} />
      <label className="checkbox"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />I reviewed both Jira sources and confirm the billing and second-provider requirements.</label>
      <button disabled={!confirmed || busy}>Confirm backlog contract</button><p className="hint">Requires Jira Administer Projects permission. Confirmation can make earlier reports stale.</p>
    </form> : <p className="hint">Backlog source: <a href={context.contract!.criteria.find(c => c.id === context.catalog.criteria.backlog)?.source_url ?? context.issue_url} target="_blank" rel="noreferrer">{context.contract!.backlog_issue_key}</a></p>}
    <form onSubmit={request}><fieldset disabled={needsContract || busy}><legend className="sr-only">Evolution revision choices</legend>
      <div className="evolution-selects">{([
        ['Shared base', base, setBase], ['First trial', first, setFirst], ['Second trial', second, setSecond],
      ] as const).map(([label, value, setter]) =>
        <label className="revision-choice" key={label}><span className="revision-label">{label}</span><select required value={value} onChange={e => setter(e.target.value)}>
          <option value="">Choose a revision</option>{revisions.map(r => <option key={r.sha} value={r.sha}>{r.name} · {r.sha.slice(0, 10)}</option>)}</select></label>)}</div>
    </fieldset>{first === second && first && <p className="notice warning">Choose two distinct trial revisions.</p>}
      <div className="form-footer"><span className="hint">Both trials share this contract and check pack.</span><button disabled={needsContract || busy || !base || !first || !second || first === second}>
        {busy ? <LoaderCircle className="spin" size={15} /> : <Play size={15} />}{uncertain ? 'Retry evolution request' : 'Run evolution test'}</button></div>
    </form>{error && <p role="alert" className="notice error">{error}</p>}
  </section>;
}

function PullVerdict({ run }: { run: Assessment }) {
  const failure = assessmentReport(run)?.checks.find(check => check.status === 'failed');
  const trace = failure?.trace;
  const amountMismatch = trace?.ledger.find(capture => {
    const request = capture.phase === 'fresh' ? trace.input.freshPayment : trace.input.payment;
    return request && request.amount !== capture.amount;
  });
  const amountRequest = amountMismatch?.phase === 'fresh' ? trace?.input.freshPayment : trace?.input.payment;
  const ledgerRows = Array.isArray(trace?.ledger) ? trace.ledger : [];
  return <section className={`notice ${run.verdict === 'ready_to_review' ? '' : 'warning'}`} aria-label="Review verdict" role="status">
    <strong>{run.verdict === 'request_changes' ? 'Request changes' : run.verdict === 'ready_to_review' ?
      'Ready for review' : run.verdict === 'stale' ? 'Stale evidence' : 'Not verified'}</strong>
    {run.verdict === 'request_changes' && trace && <>
      <p>{failure?.id === 'backlog-retry' ? 'The backlog scenario failed.' : 'The current retry requirement failed.'}</p>
      {trace.observed.retryCaptures !== trace.expected.retryCaptures &&
        <p>Expected {String(trace.expected.retryCaptures)} capture, observed {String(trace.observed.retryCaptures)}.</p>}
      {trace.observed.sameReceipt !== trace.expected.sameReceipt && <p>The retry returned a different receipt.</p>}
      {amountMismatch && <p>Requested {amountRequest?.amount}, captured {String(amountMismatch.amount)}.</p>}
      {trace.expected.freshCaptures !== undefined && trace.observed.freshCaptures !== trace.expected.freshCaptures &&
        <p>Expected {String(trace.expected.freshCaptures)} fresh payment capture, observed {String(trace.observed.freshCaptures)}.</p>}
      {trace.observed.freshProvider !== trace.expected.freshProvider &&
        <p>The fresh payment should use {String(trace.expected.freshProvider)}. The ledger shows {String(trace.observed.freshProvider ?? 'no capture')}.</p>}
      {trace.observed.freshReceiptMatches === false && <p>The fresh payment receipt does not match its capture.</p>}
      {Number(trace.observed.unexpectedCaptures) > 0 && <p>The ledger includes a capture for a different payment.</p>}
      {ledgerRows.length > 0 && <div className="table-scroll"><table className="comparison-table" aria-label="Observed payment ledger">
        <thead><tr><th>Phase</th><th>Provider</th><th>Payment</th><th>Amount</th><th>Receipt</th><th>Ack lost</th></tr></thead>
        <tbody>{ledgerRows.map((entry, index) => <tr key={`${String(entry.receiptId ?? index)}-${index}`}>
          <td>{String(entry.phase ?? '—')}</td>
          <td><code>{String(entry.provider ?? '—')}</code></td>
          <td><code>{String(entry.paymentId ?? '—')}</code></td>
          <td>{String(entry.amount ?? '—')}</td>
          <td><code>{String(entry.receiptId ?? '—')}</code></td>
          <td>{entry.acknowledgementLost === true ? 'Yes' : entry.acknowledgementLost === false ? 'No' : '—'}</td>
        </tr>)}</tbody>
      </table></div>}
      <details><summary>Raw payment evidence JSON</summary><pre>{JSON.stringify({
        ledger: trace.ledger, receipts: trace.receipts,
      }, null, 2)}</pre></details>
    </>}
    {run.verdict === 'ready_to_review' && run.scenario?.mode === 'advisory' && failure &&
      <p>The advisory backlog check failed. Review the evidence before approving.</p>}
    {run.freshness_unavailable && <p>GitHub head could not be confirmed. Refresh before recording a decision.</p>}
    <p><a href={run.pull!.url} target="_blank" rel="noreferrer">Open PR #{run.pull!.pr_number}</a>
      {run.source_url && <> · <a href={run.source_url} target="_blank" rel="noreferrer">Backlog source</a></>}</p>
    <CopyValue value={run.candidate_sha} label="Verified PR head" />
    {run.evidence_digest && <CopyValue value={run.evidence_digest} label="Evidence digest" />}
  </section>;
}

export function AssuranceWorkspace(props: Props) {
  const { client, context, view, runId, onOpen, onView, onStale } = props;
  const { run, error, loading, refresh } = useAssessment(client, context.issue_key, view === 'history' || view === 'contract' ? null : runId);
  const [rerunError, setRerunError] = useState('');
  const [rerunning, setRerunning] = useState(false);
  const pendingRerun = useRef<{ source: string; input: RunInput } | null>(null);
  const [uncertainRerun, setUncertainRerun] = useState(false);
  const [newEvolution, setNewEvolution] = useState(false);
  useEffect(() => { setRerunError(''); setUncertainRerun(false); pendingRerun.current = null; setNewEvolution(false); }, [runId]);

  async function rerun() {
    if (!run || (run.stale && !run.pull) || context.stale || rerunning) return;
    setRerunning(true); setRerunError('');
    const stress = stressReport(run);
    const input: RunInput = { issue_key: run.issue_key,
      ...(run.pull ? {} : { base_sha: run.base_sha, candidate_sha: run.candidate_sha }),
      contract_version: run.pull ? context.contract?.version ?? run.contract_version : run.contract_version, request_id: crypto.randomUUID(), type: run.type,
      ...(stress ? { trial_shas: stress.trials.map(t => t.revision_sha) as [string, string] } : {}) };
    if (!pendingRerun.current || pendingRerun.current.source !== run.run_id) pendingRerun.current = { source: run.run_id, input };
    try { const receipt = await client.request(pendingRerun.current.input); setUncertainRerun(false); onOpen(receipt.run_id, run.type); }
    catch (value) { setRerunError(errorMessage(value)); setUncertainRerun(true); if (value instanceof ApiError && value.code === 'stale_contract') onStale(); }
    finally { setRerunning(false); }
  }

  if (view === 'contract') return null;
  if (view === 'history') return <HistoryPanel {...props} />;
  const evolution = view === 'evolution';
  if (evolution && context.contract?.pull) return <section className="card">
    <h2>Backlog verification runs with your pull request</h2>
    <p>The approved Jira scenario is checked alongside current behavior whenever you verify the latest commit.</p>
    <button onClick={() => onView('contract')}>Verify a pull request</button>
  </section>;
  return <>
    {evolution && (newEvolution || !runId || (run && run.type !== 'stress')) && <EvolutionForm {...props} />}
    {error && <div role="alert" className="notice error"><p>{error}</p><button className="secondary" onClick={refresh}>Retry assessment</button><button className="text-button" onClick={() => onView('history')}>Open history</button></div>}
    {loading && !run && <div className="card loading-state" role="status"><LoaderCircle size={24} className="spin" /><p>Loading verification evidence…</p><div className="skeleton" /></div>}
    {!runId && !evolution && <section className="card"><EmptyState title="Every decision starts with evidence"><p>Open a previous run or request verification for a new candidate.</p><div className="empty-actions">
      <button onClick={() => onView('contract')}>Request verification<ArrowRight size={15} /></button><button className="secondary" onClick={() => onView('history')}>Browse history</button></div></EmptyState></section>}
    {run && (!evolution || (run.type === 'stress' && !newEvolution)) && <>
      <section className="card passport-card" aria-label="Selected verification run"><PanelHeader eyebrow={run.type === 'stress' ? 'Evolution evidence' : 'Engineering assurance'} title={run.type === 'stress' ? 'Evolution report' : 'Verification Passport'} icon={<FileCheck2 size={21} />}>
        <button className="icon-button" disabled={loading || rerunning} onClick={refresh} aria-label="Refresh assessment"><RefreshCw size={17} className={loading ? 'spin' : ''} /></button>
      </PanelHeader>{run.pull && !isPending(run.status) ? <PullVerdict run={run} /> : <RunProgress run={run} />}
        {(run.stale || context.stale) && <p className="notice warning">{run.pull ? 'Stale evidence: the PR head, approved Jira scenario or verification rules changed.' : 'Stale evidence: the source or approved contract changed. This report is retained for history.'}<button className="text-button" onClick={() => onView('contract')}>Review current contract<ArrowRight size={14} /></button></p>}
        <RunIdentity run={run} context={context} />
        {assessmentReport(run) && <div className="check-totals" aria-label="Check outcomes">{(['passed', 'failed', 'not_verified'] as const).map(status =>
          <div key={status}><strong>{assessmentReport(run)!.checks.filter(check => check.status === status).length}</strong><StatusBadge status={status} /></div>)}</div>}
        {isPending(run.status) && <div className="pending-evidence"><div className="skeleton" /><p>Evidence will appear here after the runner finishes.</p></div>}
        {!isPending(run.status) && !run.report && <p className="notice warning"><strong>Not verified.</strong> {run.status === 'timed_out' ? 'The execution deadline was reached.' : 'No verified report is available.'} You can request another run.{run.error && <span className="error-code">Reason: {run.error}</span>}</p>}
        <div className="form-footer"><button className="text-button" onClick={() => onView('history')}><History size={15} />All verification runs</button>
          {run.type === 'stress' && !stressReport(run) ? <button className="secondary" disabled={isPending(run.status)} onClick={() => { setNewEvolution(true); onView('evolution'); }}>Choose trials again</button> :
            <button className="secondary" disabled={(run.stale && !run.pull) || context.stale || isPending(run.status) || rerunning || loading} onClick={() => void rerun()}>
              <RotateCcw size={15} className={rerunning ? 'spin' : ''} />{uncertainRerun ? 'Retry rerun request' : run.pull ? 'Verify latest PR commit' : 'Run again'}</button>}</div>
        {rerunError && <p role="alert" className="notice error">{rerunError}</p>}
      </section>
      {assessmentReport(run) && (run.pull ? <EvidenceList checks={assessmentReport(run)!.checks} /> : <CheckGroups checks={assessmentReport(run)!.checks} />)}
      {stressReport(run) && <section className="card" aria-label="Evolution comparison"><PanelHeader eyebrow="One requirement · two approaches" title="Trial comparison" icon={<GitCompareArrows size={21} />} />
        <p className="section-description">Support a second payment provider while keeping the default route working.</p>
        <p className={`notice ${stressReport(run)!.outcome === 'inconclusive' ? 'warning' : ''}`}>
          {stressReport(run)!.outcome === 'inconclusive' ? 'Inconclusive: behavioral execution did not establish a comparable outcome for both trials.' : 'Both trials completed the shared behavioral checks. Inspect architecture findings and changed modules before choosing.'}
          <span className="hint block">Criterion: {stressReport(run)!.criterion} · Trial source: {stressReport(run)!.trial_source}</span></p>
        <div className="trial-grid">{stressReport(run)!.trials.map((trial, index) => <div className="trial-card" key={trial.revision_sha}>
          <p className="eyebrow">Trial {index + 1}</p><RevisionName sha={trial.revision_sha} context={context} /><CopyValue value={trial.revision_sha} label={`Trial ${index + 1} revision`} />
          <h3>Changed modules</h3>{trial.changed_modules.length ? <ul className="module-list">{trial.changed_modules.map(file => <li key={file}><code>{file}</code></li>)}</ul> : <p className="hint">No changed modules reported.</p>}
          <EvidenceList checks={trial.checks} />
        </div>)}</div><button className="secondary" onClick={() => { setNewEvolution(true); onView('evolution'); }}>Configure another evolution test</button>
      </section>}
      <ReviewerPanel key={run.run_id} run={{ ...run, stale: run.stale || context.stale }} client={client} onSaved={refresh} onStale={() => { onStale(); refresh(); }} refreshing={loading || rerunning} />
    </>}
  </>;
}
