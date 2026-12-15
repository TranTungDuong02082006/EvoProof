import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiError, createClient, mockMode } from './client';
import type { Client, EngineeringContext, Receipt, RunInput, ScenarioPreview, WorkspaceView } from './types';
import {
  FileCheck2,
  ScanLine,
  History,
  GitFork,
  RefreshCw,
  FileText,
  PackageCheck,
  UserRound,
  Clock3,
  FlaskConical,
  GitCommitHorizontal,
  ArrowDownUp,
  Play,
  LoaderCircle,
  GitPullRequest,
} from 'lucide-react';
import { Appearance } from './theme';
import { AssuranceWorkspace } from './workspace';
import { Hash, SourceLink, stamp } from './ui';
import { errorMessage } from './assurance';
import '@fontsource-variable/ibm-plex-sans';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './style.css';
import './panels.css';
import './evidence.css';
import './controls.css';
export function Mark() {
  return (
    <strong className="mark">
      <svg viewBox="0 0 38 32" aria-hidden="true">
        <path d="M14 4H4v24h10M24 4h10v24H24" stroke="currentColor" strokeWidth="3" fill="none" />
        <path d="M10 11h16l-3 4H10zm0 7h12l-3 4h-9z" fill="currentColor" />
      </svg>
      EvoProof
    </strong>
  );
}
const tabs = [
  ['contract', 'Contract', FileCheck2],
  ['passport', 'Passport', ScanLine],
  ['history', 'History', History],
  ['evolution', 'Evolution', GitFork],
] as const;
function initialView(): WorkspaceView {
  const value = new URLSearchParams(location.search).get('view');
  return value && tabs.some(([key]) => value === key) ? (value as WorkspaceView) : 'contract';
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
  const contractHeading = useRef<HTMLHeadingElement>(null);
  const pageHeading = useRef<HTMLElement>(null);
  const [view, setView] = useState<WorkspaceView>(initialView);
  const [stressId, setStressId] = useState<string | null>(() =>
    initialView() === 'evolution'
      ? (new URLSearchParams(location.search).get('run') ??
        (mockMode && new URLSearchParams(location.search).get('scenario')?.startsWith('trial-')
          ? '00000000-0000-4000-8000-000000000006'
          : null))
      : null,
  );
  const [runId, setRunId] = useState<string | null>(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('view') !== 'evolution' && params.get('run')) return params.get('run');
    if (!mockMode || params.get('view') !== 'passport') return null;
    const scenario = params.get('scenario') ?? '';
    if (['empty-history', 'unapproved', 'approval-denied', 'empty'].includes(scenario)) return null;
    return `00000000-0000-4000-8000-${['timeout', 'failed', 'running'].includes(scenario) ? '000000000005' : '000000000004'}`;
  });

  function openRun(id: string, type: 'assessment' | 'stress' = 'assessment') {
    if (type === 'stress') setStressId(id);
    else setRunId(id);
    setView(type === 'stress' ? 'evolution' : 'passport');
  }

  function showError(value: unknown) {
    const code = value instanceof ApiError ? value.code : 'unavailable';
    setError(errorMessage(value));
    if (code === 'stale_contract') {
      setContext((previous) => (previous ? { ...previous, stale: true } : null));
      setConfirmed(false);
      setScenarioPreview(null);
      contractHeading.current?.focus();
    }
  }

  async function load() {
    setLoading(true);
    setReceipt(null);
    if (receipt) request.current = null;
    setError('');
    setConfirmed(false);
    try {
      client.current ??= await createClient();
      const issue = await client.current.issueKey();
      const next = await client.current.context(issue);
      if (next.issue_key !== issue || (next.contract && next.contract.issue_key !== issue))
        throw new ApiError('mismatched_evidence');
      setContext(next);
      setPullUrl(next.contract?.pull?.url ?? '');
      setBacklog(next.contract?.backlog_issue_key ?? '');
      setScenarioPreview(null);
      const revisions = next.catalog.revisions;
      setBase((previous) =>
        revisions.some((r) => r.sha === previous) ? previous : (revisions[0]?.sha ?? ''),
      );
      setCandidate((previous) => (revisions.some((r) => r.sha === previous) ? previous : ''));
    } catch (value) {
      setContext(null);
      showError(value);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    pageHeading.current?.focus({ preventScroll: true });
  }, [view, runId]);

  async function approve() {
    if (!client.current || !context || !confirmed || busy || previewing) return;
    setBusy('approve');
    setError('');
    try {
      const contract = await client.current.approve(
        context.issue_key,
        context.contract?.backlog_issue_key ?? undefined,
      );
      if (!contract.version || contract.issue_key !== context.issue_key)
        throw new ApiError('mismatched_evidence');
      setContext({ ...context, contract, stale: false });
      setConfirmed(false);
      request.current = null;
    } catch (value) {
      showError(value);
    } finally {
      setBusy(null);
    }
  }

  async function previewPull(event: React.FormEvent) {
    event.preventDefault();
    if (!client.current?.preview || !context || previewing || busy) return;
    setPreviewing(true);
    setError('');
    setScenarioPreview(null);
    try {
      setScenarioPreview(await client.current.preview(context.issue_key, backlog.trim(), pullUrl.trim()));
    } catch (value) {
      showError(value);
    } finally {
      setPreviewing(false);
    }
  }

  async function approvePull() {
    if (
      !client.current ||
      !context ||
      scenarioPreview?.status !== 'ready' ||
      !scenarioPreview.scenario_digest ||
      previewing ||
      busy
    )
      return;
    setPreviewing(true);
    setError('');
    try {
      const contract = await client.current.approve(context.issue_key, backlog.trim(), {
        pull_url: pullUrl.trim(),
        scenario_digest: scenarioPreview.scenario_digest,
      });
      if (!contract.pull || contract.issue_key !== context.issue_key || !contract.version)
        throw new ApiError('mismatched_evidence');
      setPullUrl(contract.pull.url);
      setBacklog(contract.backlog_issue_key ?? '');
      setContext({ ...context, contract, stale: false });
      setScenarioPreview(null);
      setReceipt(null);
      request.current = null;
    } catch (value) {
      showError(value);
    } finally {
      setPreviewing(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (
      !client.current ||
      !context?.contract ||
      context.stale ||
      (!context.contract.pull && (!base || !candidate)) ||
      busy ||
      previewing ||
      receipt
    )
      return;
    setBusy('request');
    setError('');
    // Keep the same identity when retrying an uncertain submission.
    const input = {
      issue_key: context.issue_key,
      contract_version: context.contract.version,
      ...(context.contract.pull ? {} : { base_sha: base, candidate_sha: candidate }),
    };
    if (
      !request.current ||
      Object.entries(input).some(([key, value]) => request.current![key as keyof RunInput] !== value)
    ) {
      request.current = { ...input, request_id: crypto.randomUUID() };
    }
    try {
      const next = await client.current.request(request.current);
      setReceipt(next);
      openRun(next.run_id);
    } catch (value) {
      showError(value);
    } finally {
      setBusy(null);
    }
  }

  const contract = context?.contract;
  const ready = Boolean(contract && !context?.stale);

  const locked = loading || !!busy || previewing;
  const options = (
    <>
      <option value="">Select a revision</option>
      {context?.catalog.revisions.map((r) => (
        <option key={r.sha} value={r.sha}>
          {r.name} · {r.sha.slice(0, 12)}
        </option>
      ))}
    </>
  );
  return (
    <div className={'evoproof ' + view}>
      <a className="skip" href="#workspace">
        Skip to workspace
      </a>
      <header>
        <div className="bar wrap">
          <Mark />
          <nav className="wrap" aria-label="Workspace navigation">
            {tabs.map(([key, name, Icon]) => (
              <button
                key={key}
                disabled={locked}
                aria-current={view === key ? 'page' : undefined}
                onClick={() => setView(key)}
              >
                <Icon />
                {name}
              </button>
            ))}
          </nav>
          <div className="tools">
            {mockMode && <small>Sample Jira data</small>}
            <Appearance />
            {view === 'contract' && (
              <button
                className="icon"
                onClick={() => void load()}
                title="Refresh contract"
                aria-label="Refresh contract"
                disabled={locked}
              >
                <RefreshCw />
              </button>
            )}
          </div>
        </div>
      </header>
      <main id="workspace" tabIndex={-1} ref={pageHeading}>
        {loading ? (
          <p role="status">
            <LoaderCircle className="spin" /> Loading Jira contract…
          </p>
        ) : !context || !client.current ? (
          <section className="empty">
            <h1>Connect to your work item</h1>
            <p role="alert">{error}</p>
            <button onClick={() => void load()}>Try again</button>
          </section>
        ) : view === 'contract' ? (
          <>
            <div className="spread heading">
              <h1 ref={contractHeading} tabIndex={-1}>
                Engineering Contract
              </h1>
              <span className={ready ? 'green' : 'amber'}>
                {context.stale ? 'Stale contract' : contract ? 'Approved' : 'Pending approval'}
              </span>
            </div>
            {context.stale && (
              <p className="notice amber">
                Jira sources changed. Review and confirm the current requirements.
              </p>
            )}
            <section className="columns configuration">
              <section>
                <div className="sectionLabel">
                  <h2>
                    <FileText /> Jira requirements
                  </h2>
                  <span>
                    <SourceLink href={context.issue_url}>{context.issue_key}</SourceLink>
                  </span>
                </div>
                <div className="rules">
                  {!contract && (
                    <p>Review the Jira source before confirming the contract or linking a pull request.</p>
                  )}
                  {contract?.criteria.map((a) => (
                    <div className="rule" key={a.id}>
                      <span>
                        {a.id === context.catalog.criteria.boundary
                          ? 'Architecture rule'
                          : a.source_url === context.issue_url
                            ? 'Acceptance criterion'
                            : 'Backlog requirement'}
                      </span>
                      <div>
                        <p>{a.statement}</p>
                        <code>{a.id}</code>
                      </div>
                      <SourceLink href={a.source_url}>
                        {a.source_url.split('/').pop() || 'Jira source'}
                      </SourceLink>
                    </div>
                  ))}
                </div>
              </section>
              {contract && (
                <section>
                  <div className="sectionLabel">
                    <h2>
                      <PackageCheck /> Contract version
                    </h2>
                    <Hash value={contract.version} />
                  </div>
                  <div className="provenance">
                    <div>
                      <small>
                        <UserRound /> Approved by
                      </small>
                      {contract.approved_by}
                    </div>
                    <div>
                      <small>
                        <Clock3 /> Recorded
                      </small>
                      {stamp(contract.approved_at)}
                    </div>
                    <div>
                      <small>Check pack</small>
                      <code>{contract.check_pack_version ?? context.catalog.check_pack_version}</code>
                    </div>
                  </div>
                </section>
              )}
              {!contract?.pull && (!contract || context.stale) && (
                <div className="box">
                  <h2>Source confirmation</h2>
                  <div className="approval">
                    <p>
                      {context.stale
                        ? 'The source changed. Review the current Jira issue and any linked backlog issue, then confirm the updated contract.'
                        : 'Review the source Jira issue before approving the contract.'}
                    </p>
                    {contract?.backlog_issue_key && (
                      <p>
                        Linked backlog issue <strong>{contract.backlog_issue_key}</strong>
                      </p>
                    )}
                    <label className="checkbox">
                      <input
                        type="checkbox"
                        checked={confirmed}
                        disabled={locked}
                        onChange={(e) => setConfirmed(e.target.checked)}
                      />
                      I reviewed the current source and confirm these requirements.
                    </label>
                    <button type="button" onClick={() => void approve()} disabled={!confirmed || locked}>
                      {busy === 'approve'
                        ? 'Confirming…'
                        : context.stale
                          ? 'Confirm updated contract'
                          : 'Approve contract'}
                    </button>
                    <p className="hint">
                      Requires Jira Administer Projects permission. Ask your project administrator to confirm
                      if you lack access.
                    </p>
                  </div>
                </div>
              )}

              {!contract?.pull && (
                <section className="box">
                  <h2>
                    <FlaskConical /> Verification target
                  </h2>
                  {!context.catalog.revisions.length ? (
                    <p role="status">
                      No supported revisions are available. Refresh the catalog to try again.
                    </p>
                  ) : (
                    <form onSubmit={submit}>
                      <fieldset disabled={!ready || locked || !!receipt}>
                        <legend className="sr-only">Supported fixture revisions</legend>
                        <div className="revisions">
                          <label>
                            <span>
                              <GitCommitHorizontal />
                              Base revision
                            </span>
                            <select value={base} required onChange={(e) => setBase(e.target.value)}>
                              {options}
                            </select>
                          </label>
                          <button
                            className="swap"
                            type="button"
                            aria-label="Swap revisions"
                            title="Swap revisions"
                            disabled={!candidate}
                            onClick={() => {
                              setBase(candidate);
                              setCandidate(base);
                            }}
                          >
                            <ArrowDownUp />
                          </button>
                          <label>
                            <span>
                              <GitCommitHorizontal />
                              Candidate revision
                            </span>
                            <select value={candidate} required onChange={(e) => setCandidate(e.target.value)}>
                              {options}
                            </select>
                          </label>
                        </div>
                      </fieldset>
                      {ready ? (
                        <div className="form-footer">
                          <button className="primary" disabled={!candidate || !base || locked || !!receipt}>
                            <Play />
                            {busy === 'request' ? 'Requesting run…' : 'Request verification'}
                          </button>
                          {candidate && (
                            <details>
                              <summary>Revision hashes</summary>
                              <code>{base}</code>
                              <br />
                              <code>{candidate}</code>
                            </details>
                          )}
                        </div>
                      ) : (
                        <p>Confirm the source before requesting verification.</p>
                      )}
                    </form>
                  )}
                </section>
              )}
              {client.current?.preview && (
                <details className="prSetup" open={Boolean(contract?.pull)}>
                  <summary>
                    <GitPullRequest /> {contract?.pull ? 'Linked pull request' : 'Link a GitHub pull request'}
                  </summary>

                  {contract?.pull && (
                    <p>
                      <SourceLink href={contract.pull.url}>
                        Open linked PR #{contract.pull.pr_number}
                      </SourceLink>
                    </p>
                  )}
                  <form className="approval" onSubmit={previewPull}>
                    <label className="field-label" htmlFor="pull-url">
                      GitHub pull request URL
                    </label>
                    <input
                      id="pull-url"
                      type="url"
                      required
                      value={pullUrl}
                      disabled={locked}
                      onChange={(event) => {
                        setPullUrl(event.target.value);
                        setScenarioPreview(null);
                      }}
                    />
                    <label className="field-label" htmlFor="pull-backlog">
                      Backlog Jira issue
                    </label>
                    <input
                      id="pull-backlog"
                      required
                      pattern="[A-Z][A-Z0-9_]{0,39}-[0-9]{1,20}"
                      value={backlog}
                      disabled={locked}
                      onChange={(event) => {
                        setBacklog(event.target.value);
                        setScenarioPreview(null);
                      }}
                    />
                    <button type="submit" className="secondary" disabled={locked}>
                      Preview Jira scenario
                    </button>
                  </form>
                  {scenarioPreview && (
                    <div className="approval">
                      <SourceLink href={scenarioPreview.source_url}>Open backlog source</SourceLink>
                      {scenarioPreview.status === 'ready' ? (
                        <>
                          <pre>{scenarioPreview.excerpt}</pre>
                          <button type="button" disabled={locked} onClick={() => void approvePull()}>
                            Approve this scenario
                          </button>
                        </>
                      ) : (
                        <p role="status">
                          Not verified. Add a supported retry scenario to the backlog issue and preview it
                          again.
                        </p>
                      )}
                    </div>
                  )}
                  {contract?.pull && (
                    <form onSubmit={submit}>
                      <button
                        className="primary"
                        disabled={
                          !ready ||
                          locked ||
                          !!receipt ||
                          pullUrl !== contract.pull.url ||
                          backlog !== contract.backlog_issue_key
                        }
                      >
                        Verify latest PR commit
                      </button>
                    </form>
                  )}
                </details>
              )}
              {error && (
                <p role="alert" className="notice error">
                  {error}
                </p>
              )}
              {receipt && (
                <section className="box">
                  <h2>Verification requested</h2>
                  <p>
                    Run <Hash value={receipt.run_id} /> · Attempt <Hash value={receipt.attempt_id} />
                  </p>
                  <div className="row">
                    <button onClick={() => openRun(receipt.run_id)}>Open Passport</button>
                    <button
                      onClick={() => {
                        request.current = null;
                        setReceipt(null);
                        setCandidate('');
                      }}
                    >
                      Prepare another verification
                    </button>
                  </div>
                </section>
              )}
            </section>
          </>
        ) : (
          <AssuranceWorkspace
            client={client.current}
            context={context}
            view={view}
            runId={view === 'evolution' ? stressId : runId}
            onOpen={openRun}
            onView={setView}
            onContract={(next) => {
              setBacklog(next.backlog_issue_key ?? '');
              setScenarioPreview(null);
              setError('');
              setContext((previous) => (previous ? { ...previous, contract: next, stale: false } : null));
              setReceipt(null);
              request.current = null;
            }}
            onStale={() => {
              setContext((previous) => (previous ? { ...previous, stale: true } : null));
              setConfirmed(false);
            }}
          />
        )}
      </main>
    </div>
  );
}
if (window.parent === window) document.documentElement.classList.add('standalone');
createRoot(document.getElementById('root')!).render(<App />);
