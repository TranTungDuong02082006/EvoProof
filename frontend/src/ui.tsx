import { useState, type ReactNode } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Check, CheckCheck, Copy, FlaskConical } from 'lucide-react';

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
    </select></label>
  </aside>;
}

export function StatusIcon({ ready }: { ready: boolean }) {
  return ready ? <Check size={14} aria-hidden="true" /> : null;
}
