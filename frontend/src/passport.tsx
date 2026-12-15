import { useState, useRef } from 'react';
import {
  GitPullRequest,
  RefreshCw,
  MessageSquareText,
  ChevronRight,
  CircleCheck,
  TriangleAlert,
  OctagonX,
  ArrowRight,
  LoaderCircle,
  CircleX,
  CircleDashed,
  GitBranch,
  FileText,
  PanelLeft,
} from 'lucide-react';
import { checkTitle, assessmentReport } from './assurance';
import { StatusBadge as Status, Hash, Identity, revision, stamp, SourceLink } from './ui';
import { Inspector } from './evidence';
import { verdict } from './verdict';
import type { Evidence, Assessment, EngineeringContext, WorkspaceView } from './types';
export function Passport({
  r,
  ctx,
  go,
  loading,
  refresh,
  actions,
}: {
  r: Assessment;
  ctx: EngineeringContext;
  go: (v: WorkspaceView) => void;
  loading: boolean;
  refresh: () => void;
  actions: React.ReactNode;
}) {
  const [collapsed, toggle] = useState(false);
  const [pick, set] = useState('');
  const inspector = useRef<HTMLDivElement>(null);
  const checks = r.evidence_status === 'available' ? assessmentReport(r)?.checks || [] : [];
  const active =
    checks.find((c) => c.id === pick) ||
    checks.find((c) => c.kind === 'confirmed_defect') ||
    checks.find((c) => c.status !== 'passed') ||
    checks.find((c) => c.id === 'idempotency') ||
    checks[0];
  function select(c: Evidence) {
    set(c.id);
    if (inspector.current && inspector.current.getBoundingClientRect().top > innerHeight * 0.65)
      inspector.current.scrollIntoView({ block: 'start' });
  }
  const [tone, title, reason] = verdict(r, checks);
  const Icon =
    tone === 'red'
      ? OctagonX
      : tone === 'green'
        ? CircleCheck
        : tone === 'amber'
          ? TriangleAlert
          : LoaderCircle;
  return (
    <>
      <div className="context spread identity-grid">
        <div className="row">
          <button className="quiet" onClick={() => go('contract')}>
            <FileText />
            {r.issue_key}
          </button>
          <span>/</span>
          {r.pull ? (
            <span>
              <GitPullRequest /> {r.pull.repository} #{r.pull.pr_number}
            </span>
          ) : (
            <span>
              <GitBranch /> {revision(ctx, r.candidate_sha) ?? 'Candidate'}
            </span>
          )}{' '}
          <Hash value={r.candidate_sha} />
        </div>
        <div className="row">
          <span className="muted execution">Execution</span>
          <Status status={r.status} />
          <span className={r.stale || r.freshness_unavailable ? 'amber' : 'muted'}>
            {r.stale ? 'Stale' : r.freshness_unavailable ? 'Freshness unknown' : 'Current scope'}
          </span>
          <button
            onClick={refresh}
            disabled={loading}
            className="icon"
            title="Refresh evidence"
            aria-label="Refresh evidence"
          >
            <RefreshCw />
          </button>
        </div>
      </div>
      <div className={'bench ' + (collapsed ? 'fold' : '') + (checks.length ? '' : ' without')}>
        <aside className="explorer">
          <div className="spread railhead">
            <h2>Checks</h2>
            <button
              title="Collapse checks"
              aria-label="Collapse checks"
              className="icon"
              onClick={() => toggle(true)}
            >
              <PanelLeft />
            </button>
          </div>
          <div className="list">
            {checks.map((c) => {
              const S = c.status === 'passed' ? CircleCheck : c.status === 'failed' ? CircleX : CircleDashed;
              const group =
                c.id === 'baseline-suite'
                  ? 'Behavior & regression'
                  : c.id === 'mutation'
                    ? 'Test quality'
                    : c.id === 'boundary'
                      ? 'Architecture'
                      : c.id === 'backlog-retry'
                        ? 'Backlog requirement'
                        : c.id === 'current-retry'
                          ? 'Current requirement'
                          : '';
              return (
                <div key={c.id}>
                  {group && <div className="group">{group}</div>}
                  <button onClick={() => select(c)} aria-pressed={active === c}>
                    <S className={c.status} aria-hidden="true" />
                    <span className="sr-only">{c.status.replaceAll('_', ' ')} </span>
                    <span>{checkTitle(c)}</span>
                    {active === c && <ChevronRight />}
                  </button>
                </div>
              );
            })}
          </div>
          <div className="meta">
            <h3>Run details</h3>
            <div className="spread">
              Contract <Hash value={r.contract_version} />
            </div>
            <div className="spread">
              Base <Hash value={r.base_sha} />
            </div>
            <div className="spread">
              Check pack <code>{r.check_pack_version}</code>
            </div>
            <div className="spread">
              Created <span>{stamp(r.created_at)}</span>
            </div>
            <Identity r={r} />
          </div>
        </aside>
        <div className="work">
          <section className="judgment" role="status" aria-label="Review verdict">
            <div className="spread">
              <h1 className={tone}>
                {collapsed && (
                  <button
                    title="Show checks"
                    aria-label="Show checks"
                    className="icon expand"
                    onClick={() => toggle(false)}
                  >
                    <PanelLeft />
                  </button>
                )}
                <Icon />
                {title}
              </h1>
              <div className="row actions">{actions}</div>
            </div>
            <p>{reason}</p>
            {r.pull && (
              <p>
                <SourceLink href={r.pull.url}>Open PR #{r.pull.pr_number}</SourceLink>
                {r.source_url && (
                  <>
                    {' '}
                    · <SourceLink href={r.source_url}>Backlog source</SourceLink>
                  </>
                )}
              </p>
            )}
            {r.error && <code>{r.error}</code>}
            {r.stale && (
              <p>
                This report belongs to an older source or contract.{' '}
                <button onClick={() => go('contract')}>Review current contract</button>
              </p>
            )}
          </section>
          {active && (
            <div ref={inspector} className="detail">
              <Inspector
                key={active.id}
                c={active}
                checks={checks}
                source={
                  active.id === 'backlog-retry'
                    ? r.source_url?.split('/').pop() || active.criterion
                    : r.issue_key
                }
                advisory={active.id === 'backlog-retry' && r.scenario?.mode === 'advisory'}
                requirement={
                  ctx.contract?.version === r.contract_version
                    ? ctx.contract.criteria.find((x) => x.id === active.criterion)?.statement
                    : undefined
                }
              />
            </div>
          )}
          <div className="foot spread">
            <span>
              <MessageSquareText /> Human review
            </span>
            {r.decision ? (
              <span>
                <Status status={r.decision.decision} /> {r.decision.reviewer} ·{' '}
                {stamp(r.decision.recorded_at)}
              </span>
            ) : (
              <span>No decision recorded</span>
            )}
            <button onClick={() => go('history')} className="quiet">
              Run history <ArrowRight />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
