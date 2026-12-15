import { useState, type ReactNode } from 'react';
import { mockMode } from './client';
import type { Assessment, EngineeringContext } from './types';
import {
  Check,
  Copy,
  CircleCheck,
  CircleX,
  CircleDashed,
  Clock3,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react';

export function StatusBadge({ status }: { status: string }) {
  const labels: Record<string, string> = {
    passed: 'Passed',
    failed: 'Failed',
    not_verified: 'Not verified',
    queued: 'Queued',
    running: 'Running',
    completed: 'Completed',
    timed_out: 'Timed out',
    stale: 'Stale',
    approve: 'Approved',
    request_changes: 'Changes requested',
    need_more_evidence: 'More evidence needed',
  };
  const tone = ['passed', 'approve'].includes(status)
    ? 'green'
    : ['failed', 'request_changes'].includes(status)
      ? 'red'
      : ['not_verified', 'timed_out', 'stale', 'need_more_evidence'].includes(status)
        ? 'amber'
        : 'neutral';
  const Icon = ['passed', 'approve', 'completed'].includes(status)
    ? CircleCheck
    : ['failed', 'request_changes'].includes(status)
      ? CircleX
      : status === 'running'
        ? LoaderCircle
        : status === 'queued'
          ? Clock3
          : tone === 'amber'
            ? TriangleAlert
            : CircleDashed;
  return (
    <span className={`badge ${tone}`}>
      <Icon size={13} aria-hidden="true" className={status === 'running' ? 'spin' : ''} />
      {labels[status] ?? status}
    </span>
  );
}

export function PanelHeader({
  eyebrow,
  title,
  icon,
  children,
}: {
  eyebrow: string;
  title: string;
  icon: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="section-head">
      <div className="section-title">
        <span className="section-icon">{icon}</span>
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2>{title}</h2>
        </div>
      </div>
      {children}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty-state">
      <CircleDashed size={30} aria-hidden="true" />
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export const short = (value: string) =>
  value.length === 36 && value.includes('-') ? value.slice(0, 4) + '…' + value.slice(-5) : value.slice(0, 10);
export const stamp = (value: string) => new Date(value).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
export const revision = (ctx: EngineeringContext, sha: string) =>
  ctx.catalog.revisions.find((r) => r.sha === sha)?.name;
export function SourceLink({ href, children }: { href: string; children: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (!/^https:\/\//i.test(href)) return <span>{children} (link unavailable)</span>;
  return (
    <>
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        onClick={async (event) => {
          if (mockMode) return;
          event.preventDefault();
          try {
            const { router } = await import('@forge/bridge');
            await router.open(href);
            setFailed(false);
          } catch {
            setFailed(true);
          }
        }}
      >
        {children}
      </a>
      {failed && <small role="status">Link did not open. Copy the link address to open it manually.</small>}
    </>
  );
}
export function Hash({ value }: { value: string }) {
  const [fallback, manual] = useState(false);
  const [ok, copy] = useState(false);
  return (
    <>
      <button
        className="hash"
        title={value}
        aria-label={'Copy ' + value}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            copy(true);
            setTimeout(() => copy(false), 1400);
          } catch {
            manual(true);
          }
        }}
      >
        <code>{short(value)}</code>
        {ok ? <Check /> : <Copy />}
      </button>
      {fallback && <code tabIndex={0}>{value}</code>}
    </>
  );
}
export function Identity({ r }: { r: Assessment }) {
  return (
    <details className="identity identity-details">
      <summary>Run identity</summary>
      <dl>
        {Object.entries({
          Run: r.run_id,
          Attempt: r.attempt_id,
          Created: stamp(r.created_at),
          Base: r.base_sha,
          Candidate: r.candidate_sha,
          Contract: r.contract_version,
          Pack: r.check_pack_version,
          Repository: r.pull?.repository,
          'Repository ID': r.pull?.repository_id,
          Snapshot: r.pull?.snapshot_digest,
          Evidence: r.evidence_digest,
          Issue: r.issue_key,
          Source: r.source_url,
          Pull: r.pull?.url,
        })
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>
                <code>{v}</code>
              </dd>
            </div>
          ))}
      </dl>
    </details>
  );
}
