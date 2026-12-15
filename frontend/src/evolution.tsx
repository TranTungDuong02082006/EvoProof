import { useState, useRef } from 'react';
import { ArrowRight, FileCode2, GitBranch, FlaskConical, LoaderCircle, Play } from 'lucide-react';
import { ApiError } from './client';
import { errorMessage, checkTitle, stressReport } from './assurance';
import type { Props } from './workspace';
import type { Assessment, EngineeringContext, RunInput } from './types';
import { SourceLink, PanelHeader, StatusBadge as Status, Identity, Hash, revision } from './ui';
import { Inspector } from './evidence';
export function EvolutionForm({ client, context, onOpen, onContract, onStale }: Props) {
  const revisions = context.catalog.revisions;
  const [base, setBase] = useState(
    revisions.find((r) => r.name === 'baseline')?.sha ?? revisions[0]?.sha ?? '',
  );
  const [first, setFirst] = useState(revisions.find((r) => r.name === 'direct-trial')?.sha ?? '');
  const [second, setSecond] = useState(revisions.find((r) => r.name === 'adapter-trial')?.sha ?? '');
  const [backlog, setBacklog] = useState(context.contract?.backlog_issue_key ?? '');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<RunInput | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const needsContract = !context.contract?.backlog_issue_key || context.stale;

  async function approve(event: React.FormEvent) {
    event.preventDefault();
    if (!confirmed || busy || backlog.trim() === context.issue_key) return;
    setBusy(true);
    setError('');
    try {
      onContract(await client.approve(context.issue_key, backlog.trim()));
      setConfirmed(false);
      pending.current = null;
      setUncertain(false);
    } catch (value) {
      setError(errorMessage(value));
    } finally {
      setBusy(false);
    }
  }
  async function request(event: React.FormEvent) {
    event.preventDefault();
    if (!context.contract || needsContract || !base || !first || !second || first === second || busy) return;
    setBusy(true);
    setError('');
    const input = {
      issue_key: context.issue_key,
      contract_version: context.contract.version,
      base_sha: base,
      candidate_sha: first,
      type: 'stress' as const,
      trial_shas: [first, second] as [string, string],
    };
    const scope = JSON.stringify(input);
    if (!pending.current || JSON.stringify({ ...pending.current, request_id: undefined }) !== scope)
      pending.current = { ...input, request_id: crypto.randomUUID() };
    try {
      const receipt = await client.request(pending.current);
      setUncertain(false);
      onOpen(receipt.run_id, 'stress');
    } catch (value) {
      setUncertain(true);
      setError(errorMessage(value));
      if (value instanceof ApiError && value.code === 'stale_contract') onStale();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card setup" aria-label="Configure evolution test">
      <PanelHeader
        eyebrow="The next requirement"
        title="Evolution Stress Test"
        icon={<FlaskConical size={21} />}
      />
      <p className="section-description">
        Compare two supported implementations of second-provider support against the same backlog criterion.
      </p>
      <p className="notice">
        Trial patches are pre-authored. Compare executed checks and changed modules when the run completes.
      </p>
      {needsContract ? (
        <form className="approval" onSubmit={approve}>
          <h3>Confirm the backlog requirement</h3>
          <p>Review the source issue and linked backlog issue before confirming this contract.</p>
          <label className="field-label" htmlFor="backlog-issue">
            Backlog Jira issue
          </label>
          <input
            id="backlog-issue"
            required
            pattern="[A-Z][A-Z0-9_]{0,39}-[0-9]{1,20}"
            placeholder="Issue key"
            value={backlog}
            disabled={busy}
            onChange={(e) => setBacklog(e.target.value)}
          />
          <label className="checkbox">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I reviewed both Jira sources and confirm the billing and second-provider requirements.
          </label>
          <button disabled={!confirmed || busy || backlog.trim() === context.issue_key} className="primary">
            Confirm backlog contract
          </button>
          <p className="hint">
            Requires Jira Administer Projects permission. Confirmation can make earlier reports stale.
          </p>
        </form>
      ) : (
        <p className="hint">
          Backlog source:{' '}
          <SourceLink
            href={
              context.contract!.criteria.find((c) => c.id === context.catalog.criteria.backlog)?.source_url ??
              context.issue_url
            }
          >
            {context.contract!.backlog_issue_key}
          </SourceLink>
        </p>
      )}
      <form onSubmit={request}>
        <fieldset disabled={needsContract || busy}>
          <legend className="sr-only">Evolution revision choices</legend>
          <div className="evolution-selects">
            {(
              [
                ['Shared base', base, setBase],
                ['First trial', first, setFirst],
                ['Second trial', second, setSecond],
              ] as const
            ).map(([label, value, setter]) => (
              <label className="revision-choice" key={label}>
                <span className="revision-label">{label}</span>
                <select required value={value} onChange={(e) => setter(e.target.value)}>
                  <option value="">Choose a revision</option>
                  {revisions.map((r) => (
                    <option key={r.sha} value={r.sha}>
                      {r.name} · {r.sha.slice(0, 10)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </fieldset>
        {first === second && first && <p className="notice warning">Choose two distinct trial revisions.</p>}
        <div className="form-footer">
          <span className="hint">Both trials share this contract and check pack.</span>
          <button
            className="primary"
            disabled={needsContract || busy || !base || !first || !second || first === second}
          >
            {busy ? <LoaderCircle className="spin" size={15} /> : <Play size={15} />}
            {uncertain ? 'Retry evolution request' : 'Run evolution test'}
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
    </section>
  );
}

export function Evolution({
  run,
  ctx,
  actions,
  onNew,
}: {
  run: Assessment;
  ctx: EngineeringContext;
  actions: React.ReactNode;
  onNew: () => void;
}) {
  const report = stressReport(run);
  const [module, select] = useState('');
  const [choice, focus] = useState('boundary');
  if (!report || run.evidence_status !== 'available') return <p>Trial evidence unavailable.</p>;
  const rev = (sha: string) => revision(ctx, sha) ?? sha.slice(0, 10);
  const criteria = ctx.contract?.version === run.contract_version ? ctx.contract.criteria : [];
  const backlog = criteria.find((c) => c.id === report.criterion)?.statement ?? report.criterion;
  const trials = report.trials;
  const files = [...new Set(trials.flatMap((t) => t.changed_modules))].sort();
  const checks = [...new Set(trials.flatMap((t) => t.checks.map((c) => c.id)))];
  const check = checks.includes(choice) ? choice : checks[0];
  const requirement = criteria.find(
    (c) => c.id === trials.flatMap((t) => t.checks).find((c) => c.id === check)?.criterion,
  )?.statement;
  return (
    <section aria-label="Evolution comparison">
      <div className="spread heading">
        <h1>Evolution Stress Test</h1>
        <div className="row actions">
          <button onClick={onNew}>
            New comparison <ArrowRight />
          </button>
          {actions}
        </div>
      </div>
      <div className="scope row">
        <code>{report.criterion}</code>
        <span>
          Base <Hash value={report.base_sha} />
        </span>
        <span>{report.trial_source} trials</span>
        {!run.stale && <span>{ctx.contract?.backlog_issue_key}</span>}
        <Status status={run.status} />
        {run.stale && <Status status="stale" />}
        <Identity r={run} />
      </div>
      <div className="spread lead">
        <h2>{backlog}</h2>
        <strong className={report.outcome === 'observed' ? 'blue' : 'amber'}>
          {report.outcome === 'observed' ? 'Observed for these trials' : 'Inconclusive: incomplete evidence'}
        </strong>
      </div>
      <div className="box map">
        {!files.length && <p>No changed modules listed.</p>}
        <div className="branches">
          <h2>Changed files</h2>
          {trials.map((t) => (
            <div key={t.revision_sha}>
              <GitBranch />
              {rev(t.revision_sha)} <Hash value={t.revision_sha} />
            </div>
          ))}
        </div>
        {files.map((f) => (
          <button
            className="module"
            key={f}
            aria-pressed={module === f}
            onClick={() => select(module === f ? '' : f)}
          >
            <span>
              <FileCode2 /> <code>{f}</code>
            </span>
            {trials.map((t) => (
              <span key={t.revision_sha} className={t.changed_modules.includes(f) ? 'present' : 'muted'}>
                {t.changed_modules.includes(f) ? 'Changed' : 'Not listed'}
              </span>
            ))}
          </button>
        ))}
        {module && (
          <p role="status">
            <code>{module}</code> appears in the change list for{' '}
            {trials
              .filter((t) => t.changed_modules.includes(module))
              .map((t) => rev(t.revision_sha))
              .join(' and ')}
            .{' '}
            {trials.flatMap((t) => t.checks).some((c) => c.file === module && c.id === 'boundary') ? (
              <button onClick={() => focus('boundary')}>Inspect boundary</button>
            ) : (
              'No boundary check cites this file directly.'
            )}
          </p>
        )}
      </div>
      <section className="box outcomes">
        <div className="branches">
          <h2>Trial comparison</h2>
          {trials.map((t) => (
            <span key={t.revision_sha}>{rev(t.revision_sha)}</span>
          ))}
        </div>
        {checks.map((k) => {
          const [a, b] = trials.map((t) => t.checks.find((c) => c.id === k));
          return (
            <button key={k} className="comparison" aria-pressed={check === k} onClick={() => focus(k)}>
              <span>
                {checkTitle((a || b)!)}
                {a && b && a.status !== b.status && <small>Different results</small>}
              </span>
              {a ? <Status status={a.status} /> : <span>Unavailable</span>}
              {b ? <Status status={b.status} /> : <span>Unavailable</span>}
            </button>
          );
        })}
        {requirement && (
          <div className="commonRule">
            <small>Expected</small>
            {requirement}
          </div>
        )}
        <div className="pair">
          {trials.map((t) => {
            const c = t.checks.find((c) => c.id === check);
            return (
              <div className="trial-card" key={t.revision_sha} data-outcome={c?.status}>
                <div className="trialTitle spread">
                  <strong className="blue">{rev(t.revision_sha)}</strong>
                  {c && <Status status={c.status} />}
                </div>
                {c ? <Inspector key={c.id} c={c} source={run.issue_key} /> : <p>Unavailable</p>}
              </div>
            );
          })}
        </div>
      </section>
    </section>
  );
}
