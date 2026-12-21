import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiError, createClient, mockMode } from './client';
import type { Client, EngineeringContext, Receipt, RunInput, ScenarioPreview, WorkspaceView } from './types';
import * as Tooltip from '@radix-ui/react-tooltip';
import * as Collapsible from '@radix-ui/react-collapsible';
import { ArrowUpRight, Check, ChevronDown, CircleHelp, FileCheck2, FileText, Fingerprint, GitBranch, GitCompareArrows, Layers, LoaderCircle, LockKeyhole, Play, RefreshCw, ShieldCheck, Unplug } from 'lucide-react';
import { CopyValue, Hint, PreviewToolbar, StatusIcon } from './ui';
import { ThemeSelector } from './theme';
import { AssuranceWorkspace } from './workspace';
import { errorMessage } from './assurance';
import '@fontsource-variable/inter';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './style.css';

const scenarioTemplate = [
  'Scenario: capture-ack-lost',
  'Provider at retry: switch',
  'Max captures: 1',
  'Same receipt: true',
  'Fresh payment provider: current',
  'Mode: required',
].join('\n');

const pages: Record<WorkspaceView, { label: string; title: string; description: string }> = {
  contract: { label: 'Contract', title: 'Engineering Contract', description: 'Agree on the requirements. Choose the revision. Start with a clear scope.' },
  passport: { label: 'Passport', title: 'Evidence for your decision', description: 'Trace every finding to the exact revision and requirement it was checked against.' },
  history: { label: 'History', title: 'A record of every revision', description: 'Revisit the evidence, compare outcomes, and follow the change from finding to fix.' },
  evolution: { label: 'Evolution', title: 'Put the next change to the test', description: 'One backlog requirement. Two implementations. Evidence to help you choose.' },
};

function initialView(): WorkspaceView {
  const value = new URLSearchParams(location.search).get('view');
  return value && Object.hasOwn(pages, value) ? value as WorkspaceView : 'contract';
}

function App() {
  const client = useRef<Client | null>(null);
  const request = useRef<RunInput | null>(null);
  const [context, setContext] = useState<EngineeringContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'approve' | 'request' | null>(null);
  const [error, setError] = useState('');
  const [base, setBase] = useState('');
  const [candidate, setCandidate] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [pullUrl, setPullUrl] = useState('');
  const [backlog, setBacklog] = useState('');
  const [scenarioPreview, setScenarioPreview] = useState<ScenarioPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const receiptHeading = useRef<HTMLHeadingElement>(null);
  const contractHeading = useRef<HTMLHeadingElement>(null);
  const pageHeading = useRef<HTMLHeadingElement>(null);
  const [view, setView] = useState<WorkspaceView>(initialView);
  const [runId, setRunId] = useState<string | null>(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('run')) return params.get('run');
    if (!mockMode || params.get('view') !== 'passport') return null;
    const scenario = params.get('scenario') ?? '';
    if (['empty-history', 'unapproved', 'approval-denied', 'empty'].includes(scenario)) return null;
    return `00000000-0000-4000-8000-${['timeout', 'failed', 'running'].includes(scenario) ? '000000000005' : '000000000004'}`;
  });

  function openRun(id: string, type: 'assessment' | 'stress' = 'assessment') {
    setRunId(id); setView(type === 'stress' ? 'evolution' : 'passport');
  }

  function showError(value: unknown) {
    const code = value instanceof ApiError ? value.code : 'unavailable';
    setError(errorMessage(value));
    if (code === 'stale_contract') {
      setContext(previous => previous ? { ...previous, stale: true } : null);
      setConfirmed(false);
      contractHeading.current?.focus();
    }
  }

  async function load() {
    setLoading(true);
    setError('');
    setConfirmed(false);
    try {
      client.current ??= await createClient();
      const issue = await client.current.issueKey();
      const next = await client.current.context(issue);
      setContext(next);
      setPullUrl(next.contract?.pull?.url ?? '');
      setBacklog(next.contract?.backlog_issue_key ?? '');
      setScenarioPreview(null);
      const revisions = next.catalog.revisions;
      setBase(previous => revisions.some(r => r.sha === previous) ? previous : revisions[0]?.sha ?? '');
      setCandidate(previous => revisions.some(r => r.sha === previous) ? previous : '');
    } catch (value) {
      setContext(null);
      showError(value);
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);
  useEffect(() => { if (receipt) receiptHeading.current?.focus(); }, [receipt]);
  useEffect(() => { pageHeading.current?.focus({ preventScroll: true }); }, [view, runId]);

  async function approve() {
    if (!client.current || !context || !confirmed || busy) return;
    setBusy('approve');
    setError('');
    try {
      const contract = await client.current.approve(context.issue_key, context.contract?.backlog_issue_key ?? undefined);
      setContext({ ...context, contract, stale: false });
      setConfirmed(false);
      request.current = null;
    } catch (value) { showError(value); }
    finally { setBusy(null); }
  }

  async function previewPull(event: React.FormEvent) {
    event.preventDefault();
    if (!client.current?.preview || !context || previewing) return;
    setPreviewing(true);
    setError('');
    setScenarioPreview(null);
    try { setScenarioPreview(await client.current.preview(context.issue_key, backlog.trim(), pullUrl.trim())); }
    catch (value) { showError(value); }
    finally { setPreviewing(false); }
  }

  async function approvePull() {
    if (!client.current || !context || !scenarioPreview?.scenario_digest || previewing) return;
    setPreviewing(true);
    setError('');
    try {
      const contract = await client.current.approve(context.issue_key, backlog.trim(), {
        pull_url: pullUrl.trim(), scenario_digest: scenarioPreview.scenario_digest,
      });
      setContext({ ...context, contract, stale: false });
      setScenarioPreview(null);
      setReceipt(null);
      request.current = null;
    } catch (value) { showError(value); }
    finally { setPreviewing(false); }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!client.current || !context?.contract || context.stale || (!context.contract.pull && (!base || !candidate)) || busy || receipt) return;
    setBusy('request');
    setError('');
    // Keep the same identity when retrying an uncertain submission.
    const input = { issue_key: context.issue_key, contract_version: context.contract.version,
      ...(context.contract.pull ? {} : { base_sha: base, candidate_sha: candidate }) };
    if (!request.current || Object.entries(input).some(([key, value]) =>
      request.current![key as keyof RunInput] !== value)) {
      request.current = { ...input, request_id: crypto.randomUUID() };
    }
    try { const next = await client.current.request(request.current); setReceipt(next); openRun(next.run_id); }
    catch (value) { showError(value); }
    finally { setBusy(null); }
  }

  const contract = context?.contract;
  const ready = Boolean(contract && !context?.stale);
  return <Tooltip.Provider delayDuration={250}><main>
    {mockMode && <PreviewToolbar />}
    <header className="app-header">
      <a className="brand" href="#top" aria-label="EvoProof home"><span className="brand-mark"><ShieldCheck size={24} strokeWidth={1.8} /></span>EvoProof</a>
      <nav aria-label="Workspace navigation">{(Object.keys(pages) as WorkspaceView[]).map(page =>
        <button key={page} className={`nav-button ${page === view ? 'active' : ''}`} aria-current={page === view ? 'page' : undefined} onClick={() => setView(page)}>{pages[page].label}</button>)}</nav>
      <span className="jira-context"><span className="jira-mark" aria-hidden="true" />Jira workspace</span>
      <ThemeSelector />
    </header>
    <div id="top" className="intro"><div><p className="eyebrow"><span />Engineering assurance</p>
      <h1 ref={pageHeading} tabIndex={-1}>{pages[view].title}<span className="title-dot">.</span></h1>
      <p className="intro-copy">{pages[view].description}</p></div>
      <button type="button" className="secondary refresh" onClick={() => void load()} disabled={loading || Boolean(busy)}>
        <RefreshCw size={16} className={loading ? 'spin' : ''} />Refresh context</button>
    </div>
    {error && <div role="alert" className="notice error">{error}</div>}
    {loading ? <div role="status" className="card loading-state"><LoaderCircle className="spin" size={25} /><p>Loading the Jira issue and contract…</p><div className="skeleton" /><div className="skeleton short" /></div> : !context ?
      <section className="card empty-state"><Unplug size={30} /><h2>Connect to your work item</h2><p>Open a Jira issue on the site where EvoProof is installed, then select its EvoProof panel.</p><p>Jira provides the issue context and your access to the backend.</p><button className="secondary" onClick={() => void load()}>Try again</button></section> : <>
      <div className="journey" aria-label="Review workflow"><span className={view === 'contract' ? 'current' : ''}><span>01</span>Agree on scope</span><ArrowUpRight size={14} aria-hidden="true" /><span className={view === 'passport' || view === 'history' ? 'current' : ''}><span>02</span>Inspect evidence</span><ArrowUpRight size={14} aria-hidden="true" /><span className={view === 'evolution' ? 'current' : ''}><span>03</span>Decide & evolve</span></div>
      <div className="workspace-grid"><div className="workflow">
      {view === 'contract' && <>
      <section id="contract" className="card contract-card" aria-labelledby="contract-heading">
        <div className="section-head"><div className="section-title"><span className="section-icon"><FileCheck2 size={21} /></span><div><p className="eyebrow">The agreement</p><h2 id="contract-heading" ref={contractHeading} tabIndex={-1}>Acceptance criteria & rules</h2></div></div>
          <span className={`badge ${ready ? 'green' : 'amber'}`}><StatusIcon ready={ready} />{context.stale ? 'Stale contract' : contract ? 'Approved' : 'Confirmation required'}</span></div>
        {contract ? <>
          <ul className="criteria">{contract.criteria.map(criterion => <li key={criterion.id}>
            <span className="criterion-icon">{criterion.id === context.catalog.criteria.boundary ? <Layers size={19} /> : <FileText size={19} />}</span>
            <div><span className="criterion-kind">{criterion.id === context.catalog.criteria.boundary ? 'Architecture rule' : criterion.id === context.catalog.criteria.backlog ? 'Backlog requirement' : 'Acceptance criterion'}</span>
            <p>{criterion.statement}</p><div className="criterion-meta"><span className="rule">{criterion.id}</span>
            <a href={criterion.source_url} target="_blank" rel="noreferrer">Source Jira issue<ArrowUpRight size={13} aria-hidden="true" /></a></div></div>
          </li>)}</ul>
          <Collapsible.Root className="provenance"><Collapsible.Trigger className="disclosure"><span><Fingerprint size={17} />Contract provenance</span><ChevronDown size={16} className="disclosure-chevron" /></Collapsible.Trigger><Collapsible.Content className="disclosure-content"><dl>
            <dt>Contract version</dt><dd><CopyValue value={contract.version} label="Contract version" /></dd>
            <dt>Approved by</dt><dd>{contract.approved_by}</dd>
            <dt>Approved at</dt><dd>{new Date(contract.approved_at).toLocaleString()}</dd>
            <dt>Check pack</dt><dd>{contract.check_pack_version ?? context.catalog.check_pack_version}</dd>
          </dl></Collapsible.Content></Collapsible.Root>
        </> : <p>Confirm the source Jira issue to create the billing contract covering retry idempotency and the payment-provider import boundary.</p>}
        {!contract?.pull && (!contract || context.stale) && <div className="approval">
          <p>{context.stale ? 'The source changed. Review the current Jira issue and any linked backlog issue, then confirm the updated contract.' : 'Review the source Jira issue before approving the contract.'}</p>
          {contract?.backlog_issue_key && <p>Linked backlog issue <strong>{contract.backlog_issue_key}</strong></p>}
          <label className="checkbox"><input type="checkbox" checked={confirmed} disabled={Boolean(busy)} onChange={e => setConfirmed(e.target.checked)} />
            I reviewed the current source and confirm these requirements.</label>
          <button type="button" onClick={() => void approve()} disabled={!confirmed || Boolean(busy)}>
            {busy === 'approve' ? 'Confirming…' : context.stale ? 'Confirm updated contract' : 'Approve contract'}</button>
          <p className="hint">Requires Jira Administer Projects permission. Ask your project administrator to confirm if you lack access.</p>
        </div>}
      </section>
      {client.current?.preview && <section className="card contract-card" aria-label="GitHub pull request contract">
        <h2>Verify a GitHub pull request</h2>
        {contract?.pull && <p><a href={contract.pull.url} target="_blank" rel="noreferrer">Open linked PR #{contract.pull.pr_number}</a></p>}
        <details className="identity-details">
          <summary><FileText size={15} />Supported Jira backlog scenario template<ChevronDown size={15} /></summary>
          <p className="hint">Paste this block into the backlog Jira issue description. Change <code>Provider at retry</code> between <code>keep</code> and <code>switch</code>, or set <code>Mode: advisory</code>.</p>
          <pre>{scenarioTemplate}</pre>
          <CopyValue value={scenarioTemplate} label="Scenario template" />
        </details>
        <form className="approval" onSubmit={previewPull}>
          <label className="field-label" htmlFor="pull-url">GitHub pull request URL</label>
          <input id="pull-url" type="url" required value={pullUrl} disabled={previewing}
            onChange={event => { setPullUrl(event.target.value); setScenarioPreview(null); }} />
          <label className="field-label" htmlFor="pull-backlog">Backlog Jira issue</label>
          <input id="pull-backlog" required pattern="[A-Z][A-Z0-9_]{0,39}-[0-9]{1,20}" value={backlog} disabled={previewing}
            onChange={event => { setBacklog(event.target.value); setScenarioPreview(null); }} />
          <button type="submit" className="secondary" disabled={previewing}>Preview Jira scenario</button>
        </form>
        {scenarioPreview && <div className="approval">
          <a href={scenarioPreview.source_url} target="_blank" rel="noreferrer">Open backlog source</a>
          {scenarioPreview.status === 'ready' ? <>
            <pre>{scenarioPreview.excerpt}</pre>
            <button type="button" disabled={previewing} onClick={() => void approvePull()}>Approve this scenario</button>
          </> : <p role="status">Not verified. Ensure the backlog issue includes the supported fields (<code>Scenario: capture-ack-lost</code>, <code>Provider at retry: keep|switch</code>, <code>Max captures: 1</code>, <code>Same receipt: true</code>, <code>Fresh payment provider: current</code>) and preview it again.</p>}
        </div>}
        {contract?.pull && <form onSubmit={submit}>
          <button disabled={!ready || Boolean(busy) || Boolean(receipt)}>Verify latest PR commit</button>
        </form>}
      </section>}
      {!contract?.pull && <section id="revisions" className="card revision-card" aria-labelledby="revision-heading">
        <div className="section-head"><div className="section-title"><span className="section-icon"><GitCompareArrows size={21} /></span><div><p className="eyebrow">The comparison</p><h2 id="revision-heading">Choose revisions</h2></div></div>
          <Hint text="The same approved contract and check pack will be used to verify the selected candidate against its base revision."><button type="button" className="icon-button" aria-label="How revision verification works"><CircleHelp size={19} /></button></Hint></div>
        <p className="section-description">Choose the change you want to put to the test.</p>
        {!context.catalog.revisions.length ? <p role="status" className="notice">No supported revisions are available. Ask the backend owner to publish the fixture catalog, then refresh.</p> :
          <form onSubmit={submit}>
            <fieldset disabled={!ready || Boolean(busy) || Boolean(receipt)}>
              <legend className="sr-only">Supported fixture revisions</legend>
              <div className="revision-grid">{([
                ['Base revision', base, setBase], ['Candidate revision', candidate, setCandidate],
              ] as const).map(([label, value, setter]) => <label className={`revision-choice ${label.startsWith('Candidate') ? 'candidate' : ''}`} key={label}><span className="revision-label"><GitBranch size={16} aria-hidden="true" />{label}</span>
                <span className="select-wrap">
                <select required value={value} onChange={e => setter(e.target.value)}>
                  <option value="">Select a revision</option>
                  {context.catalog.revisions.map(r => <option key={r.sha} value={r.sha}>{r.name} · {r.sha.slice(0, 12)}</option>)}
                </select><ChevronDown size={16} aria-hidden="true" /></span><span className="hash selected-hash">{value || 'Choose from the supported revision catalog.'}</span>
              </label>)}</div>
            </fieldset>
            <p className="hint">Revision identifiers are content hashes from the approved fixture catalog.</p>
            {!ready && <p className="notice">Confirm the current contract above to enable verification.</p>}
            <div className="form-footer"><span className="permission-note"><LockKeyhole size={15} />Bound to this contract version</span>
              <button type="submit" disabled={!ready || !base || !candidate || Boolean(busy) || Boolean(receipt)}>{busy === 'request' ? <LoaderCircle size={16} className="spin" /> : receipt ? <Check size={16} /> : <Play size={15} />}{busy === 'request' ? 'Requesting run…' : receipt ? 'Run requested' : 'Request verification'}</button></div>
          </form>}
      </section>}
      {receipt && <section className="card receipt" role="status"><span className="receipt-icon"><Check size={23} /></span><h2 ref={receiptHeading} tabIndex={-1}>Verification requested</h2>
        <p>Run status <strong>{receipt.status.replaceAll('_', ' ')}</strong>. Keep these identifiers to find this run in the Passport.</p>
        <dl><dt>Run ID</dt><dd><CopyValue value={receipt.run_id} label="Run ID" /></dd><dt>Attempt ID</dt><dd><CopyValue value={receipt.attempt_id} label="Attempt ID" /></dd>
          <dt>Contract version</dt><dd className="hash">{request.current?.contract_version}</dd>
          <dt>Base revision</dt><dd className="hash">{receipt.pull?.base_sha ?? request.current?.base_sha}</dd>
          <dt>Candidate revision</dt><dd className="hash">{receipt.pull?.head_sha ?? request.current?.candidate_sha}</dd></dl>
          <div className="empty-actions"><button onClick={() => openRun(receipt.run_id)}>Open Passport<ArrowUpRight size={15} /></button>
            <button className="secondary" onClick={() => { setReceipt(null); request.current = null; setCandidate(''); }}>{receipt.pull ? 'Prepare another verification' : 'Choose another candidate'}</button></div>
      </section>}
      </>}
      {client.current && <AssuranceWorkspace client={client.current} context={context} view={view} runId={runId}
        onOpen={openRun} onView={setView} onContract={next => { setContext(previous => previous ? { ...previous, contract: next, stale: false } : null); setReceipt(null); request.current = null; }}
        onStale={() => { setContext(previous => previous ? { ...previous, stale: true } : null); setConfirmed(false); }} />}
      </div><aside className="scope-panel" aria-label="Verification scope">
        <div className="scope-heading"><ShieldCheck size={21} /><h2>Verification scope</h2></div>
        <p className="scope-description">Current issue and supported verification profile. Each report retains its exact run scope.</p>
        <dl><dt>Source work item</dt><dd><a href={context.issue_url} target="_blank" rel="noreferrer"><FileText size={16} />{context.issue_key}<ArrowUpRight size={14} /></a></dd>
          {contract?.pull ? <><dt>Pull request</dt><dd className="scope-value">#{contract.pull.pr_number}</dd>
            <dt>Check pack</dt><dd className="scope-value">{contract.check_pack_version}</dd></> :
            <><dt>Fixture</dt><dd className="scope-value">{context.catalog.fixture_id}</dd>
              <dt>Check pack</dt><dd className="scope-value">{context.catalog.check_pack_version}</dd>
              <dt>Supported revisions</dt><dd>{context.catalog.revisions.length} available</dd></>}</dl>
        <div className="scope-contract"><p className="eyebrow">Current contract</p><span className={`badge ${ready ? 'green' : 'amber'}`}>{context.stale ? 'Confirmation needed' : contract ? 'Approved' : 'Not confirmed'}</span>
          {contract && <code className="hash">{contract.version.slice(0, 16)}</code>}</div>
        <div className="scope-footer"><Fingerprint size={22} /><p>Every request carries the exact revision hashes and contract version.</p></div>
      </aside></div>
    </>}
    <footer className="app-footer"><span>EvoProof<span className="footer-separator">/</span>Engineering assurance</span><span><ShieldCheck size={14} />Evidence starts here</span></footer>
  </main></Tooltip.Provider>;
}

createRoot(document.getElementById('root')!).render(<App />);
