import { useState, type ReactNode } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Check, CheckCheck, Copy, FlaskConical, CircleCheck, CircleX, CircleDashed, Clock3, LoaderCircle, TriangleAlert } from 'lucide-react';

export function StatusBadge({ status }: { status: string }) {
  const labels: Record<string, string> = { passed: 'Passed', failed: 'Failed', not_verified: 'Not verified',
    queued: 'Queued', running: 'Running', completed: 'Completed', timed_out: 'Timed out', stale: 'Stale',
    approve: 'Approved', request_changes: 'Changes requested', need_more_evidence: 'More evidence needed' };
  const tone = ['passed', 'approve'].includes(status) ? 'green' : ['failed', 'request_changes'].includes(status)
    ? 'red' : ['not_verified', 'timed_out', 'stale', 'need_more_evidence'].includes(status) ? 'amber' : 'neutral';
  const Icon = ['passed', 'approve', 'completed'].includes(status) ? CircleCheck : ['failed', 'request_changes'].includes(status)
    ? CircleX : status === 'running' ? LoaderCircle : status === 'queued' ? Clock3 : tone === 'amber' ? TriangleAlert : CircleDashed;
  return <span className={`badge ${tone}`}><Icon size={13} aria-hidden="true" className={status === 'running' ? 'spin' : ''} />{labels[status] ?? status}</span>;
}

export function PanelHeader({ eyebrow, title, icon, children }: { eyebrow: string; title: string; icon: ReactNode; children?: ReactNode }) {
  return <div className="section-head"><div className="section-title"><span className="section-icon">{icon}</span>
    <div><p className="eyebrow">{eyebrow}</p><h2>{title}</h2></div></div>{children}</div>;
}

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return <div className="empty-state"><CircleDashed size={30} aria-hidden="true" /><h2>{title}</h2>{children}</div>;
}

export function Hint({ children, text }: { children: ReactNode; text: string }) {
  return <Tooltip.Root><Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Content className="tooltip" sideOffset={8}>
      {text}<Tooltip.Arrow className="tooltip-arrow" />
    </Tooltip.Content></Tooltip.Portal>
  </Tooltip.Root>;
}

export function CopyValue({ value, label }: { value: string; label: string }) {
  const [message, setMessage] = useState('');
  async function copy() {
    try { await navigator.clipboard.writeText(value); setMessage('Copied'); }
    catch { setMessage('Select the value to copy it manually.'); }
  }
  return <div className="copy-value"><code className="hash">{value}</code>
    <Hint text={`Copy ${label.toLowerCase()}`}><button type="button" className="icon-button" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void copy()}>
      {message === 'Copied' ? <CheckCheck size={15} /> : <Copy size={15} />}
    </button></Hint><span role="status" className="sr-only">{message}</span>
  </div>;
}

export function PreviewToolbar() {
  return <aside className="preview-toolbar">
    <span><FlaskConical size={15} aria-hidden="true" /> Local preview <span className="sample-label">Sample Jira data</span></span>
    <label>Preview scenario<select value={new URLSearchParams(location.search).get('scenario') ?? ''}
      onChange={event => {
        const url = new URL(location.href);
        url.searchParams.set('scenario', event.target.value);
        location.assign(url);
      }}>
      <option value="">Approved contract</option><option value="unapproved">First-time setup</option>
      <option value="stale">Stale contract</option><option value="approval-denied">Approval denied</option>
      <option value="request-denied">Request denied</option><option value="request-stale">Source changes during submission</option>
      <option value="request-unavailable">Request unavailable</option><option value="empty">Empty catalog</option>
      <option value="denied">Issue access denied</option><option value="unavailable">Service unavailable</option>
      <option value="timeout">Timed-out run</option><option value="failed">Failed execution</option>
      <option value="running">Running assessment</option><option value="review-denied">Review denied</option>
      <option value="assessment-unavailable">Assessment unavailable</option><option value="history-unavailable">History unavailable</option>
      <option value="empty-history">Empty history</option><option value="request-retry">Lost receipt / safe retry</option>
      <option value="inconclusive">Inconclusive evolution</option><option value="mismatched-evidence">Mismatched evidence</option>
    </select></label>
  </aside>;
}

export function StatusIcon({ ready }: { ready: boolean }) {
  return ready ? <Check size={14} aria-hidden="true" /> : null;
}
