import { ChevronDown, FileSearch, Fingerprint, GitBranch } from 'lucide-react';
import { CopyValue, PanelHeader, StatusBadge } from './ui';
import { checkTitle, isPending } from './assurance';
import type { Assessment, EngineeringContext, Evidence, ProbeResult } from './types';

const purposes: Record<string, string> = {
  'baseline-suite': 'Execute the test suite supplied with the base revision.',
  'candidate-suite': 'Execute the test suite supplied with the candidate revision.',
  idempotency: 'Independently check that retries with the same key do not charge twice.',
  mutation: 'Check whether fixture tests reject a mutation independently shown to break retry behavior.',
  boundary: 'Check that the billing domain does not import the payment provider implementation.',
  'baseline-behavior': 'Check that existing retry idempotency remains intact.',
  'backlog-acceptance': 'Check second-provider support while keeping the default route working.',
  'current-retry': 'Verify that retrying after a lost acknowledgement keeps the same receipt and captures only once on the current provider.',
  'backlog-retry': 'Verify the approved Jira backlog scenario (including provider routing changes) against the exact pull request head.',
};

function observedSummary(check: Evidence) {
  if (!check.trace) return check.observed;
  const o = check.trace.observed;
  const e = check.trace.expected;
  const parts = [
    `Retry captures: ${String(o.retryCaptures ?? '?')}/${String(e.retryCaptures ?? '?')}`,
    `Same receipt: ${o.sameReceipt === true ? 'yes' : 'no'}`,
  ];
  if (o.freshProvider !== undefined || e.freshProvider !== undefined) {
    parts.push(`Fresh provider: ${String(o.freshProvider ?? 'none')} (expected ${String(e.freshProvider ?? '?')})`);
  }
  if (o.amountsMatch === false) parts.push('Amount mismatch detected');
  return parts.join(' · ');
}

export function RevisionName({ sha, context }: { sha: string; context: EngineeringContext }) {
  const name = context.catalog.revisions.find(item => item.sha === sha)?.name;
  return <span className="revision-name"><GitBranch size={14} aria-hidden="true" />{name ?? 'Historical revision'} <code>{sha.slice(0, 10)}</code></span>;
}

export function RunIdentity({ run, context }: { run: Assessment; context: EngineeringContext }) {
  return <>
    <div className="identity-grid">
      <div><span className="eyebrow">{run.type === 'stress' ? 'Request candidate' : 'Candidate revision'}</span><RevisionName sha={run.candidate_sha} context={context} /><CopyValue value={run.candidate_sha} label="Candidate revision" /></div>
      <div><span className="eyebrow">Base revision</span><RevisionName sha={run.base_sha} context={context} /><CopyValue value={run.base_sha} label="Base revision" /></div>
    </div>
    <details className="identity-details"><summary><Fingerprint size={15} />Exact run identity<ChevronDown size={15} /></summary>
      <dl><dt>Run ID</dt><dd><CopyValue value={run.run_id} label="Run ID" /></dd>
        <dt>Attempt ID</dt><dd><CopyValue value={run.attempt_id} label="Attempt ID" /></dd>
        <dt>Contract version</dt><dd><CopyValue value={run.contract_version} label="Contract version" /></dd>
        <dt>Check pack</dt><dd><code>{run.check_pack_version}</code></dd>
        <dt>Requested</dt><dd><time dateTime={run.created_at}>{new Date(run.created_at).toLocaleString()}</time></dd>
      </dl>
    </details>
  </>;
}

function ProbeEvidence({ title, result }: { title: string; result: ProbeResult }) {
  return <div className="probe-result"><div className="section-head"><strong>{title}</strong><StatusBadge status={result.status} /></div>
    <p>{result.observed}</p>{result.duration_ms !== undefined && <span className="hint">{result.duration_ms} ms</span>}</div>;
}

export function EvidenceList({ checks }: { checks: Evidence[] }) {
  return <div className="evidence-list">{checks.map(check => <details className="evidence-item" key={check.id}>
    <summary><span className="check-heading"><span className="check-title">{checkTitle(check)}</span>
      <span className="check-subtitle">{check.kind === 'confirmed_defect' ? 'Confirmed candidate defect' :
        check.kind === 'test_weakness' ? 'Test weakness · behavior-changing mutant survived' : check.criterion}</span></span>
      <StatusBadge status={check.status} /><ChevronDown size={16} className="evidence-chevron" aria-hidden="true" /></summary>
    <div className="evidence-body"><p className="eyebrow">Observed result</p><p className="observed">{observedSummary(check)}</p>
      {purposes[check.id] && <><p className="eyebrow">Check purpose</p><p>{purposes[check.id]}</p></>}
      <dl><dt>Criterion / rule</dt><dd><code className="rule">{check.criterion}</code></dd>
        <dt>Evaluated revision</dt><dd><CopyValue value={check.revision_sha} label={`${checkTitle(check)} evaluated revision`} /></dd>
        {check.file && <><dt>Location</dt><dd><code>{check.file}{check.line !== undefined ? `:${check.line}` : ''}</code></dd></>}
        {check.duration_ms !== undefined && <><dt>Execution time</dt><dd>{check.duration_ms} ms</dd></>}
        {check.command && <><dt>Command</dt><dd><pre>{check.command}</pre></dd></>}
      </dl>
      {check.output && <pre className="evidence-output">{check.output}</pre>}
      {check.witness && <ProbeEvidence title="Independent mutation witness" result={check.witness} />}
      {check.mutated_suite && <ProbeEvidence title="Tests against the mutated snapshot" result={check.mutated_suite} />}
    </div>
  </details>)}</div>;
}

export function CheckGroups({ checks }: { checks: Evidence[] }) {
  const groups = [
    { title: 'Behavior & regression', description: 'Candidate tests and independent behavioral evidence.', checks: checks.filter(c => !['mutation', 'boundary'].includes(c.id)) },
    { title: 'Test effectiveness', description: 'Whether tests protect the behavior they are meant to verify.', checks: checks.filter(c => c.id === 'mutation') },
    { title: 'Architecture', description: 'Evidence against the approved import boundary.', checks: checks.filter(c => c.id === 'boundary') },
  ];
  return <section className="card" aria-label="Verification evidence"><PanelHeader eyebrow="The evidence" title="What was checked" icon={<FileSearch size={21} />} />
    <p className="section-description">Open a check to inspect its observations, rule and evaluated revision.</p>
    {groups.filter(group => group.checks.length).map(group => <div className="check-group" key={group.title}>
      <h3>{group.title}</h3><p className="hint">{group.description}</p><EvidenceList checks={group.checks} /></div>)}
  </section>;
}

export function RunProgress({ run }: { run: Assessment }) {
  return <div className="run-progress" role="status" aria-live="polite"><StatusBadge status={run.status} />
    <span>{isPending(run.status) ? 'Verification is in progress. This view updates automatically.' :
      run.status === 'completed' ? 'Execution finished. Review each check before deciding.' : 'Execution ended without a verified report.'}</span></div>;
}
