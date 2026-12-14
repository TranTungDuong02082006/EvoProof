import { useState } from 'react';
import { Check, ClipboardCheck, LoaderCircle, LockKeyhole } from 'lucide-react';
import { ApiError } from './client';
import { canApprove, errorMessage, isPending } from './assurance';
import { PanelHeader, StatusBadge } from './ui';
import type { Assessment, Client, Decision } from './types';

const choices: { value: Decision; title: string; description: string }[] = [
  { value: 'approve', title: 'Approve', description: 'All required checks pass.' },
  { value: 'request_changes', title: 'Request changes', description: 'Code or tests need attention.' },
  { value: 'need_more_evidence', title: 'Need more evidence', description: 'The evidence is incomplete.' },
];

export function ReviewerPanel({ run, client, onSaved, onStale, refreshing }: {
  run: Assessment; client: Client; onSaved: () => void; onStale: () => void; refreshing: boolean;
}) {
  const [decision, setDecision] = useState<Decision>(run.decision?.decision ?? 'need_more_evidence');
  const [rationale, setRationale] = useState(run.decision?.rationale ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const locked = busy || refreshing || run.stale || run.freshness_unavailable || isPending(run.status);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (locked || (decision === 'approve' && !canApprove(run))) return;
    setBusy(true); setError(''); setSaved(false);
    try {
      await client.review(run.issue_key, run.run_id, decision, rationale);
      setSaved(true); onSaved();
    } catch (value) {
      setError(errorMessage(value));
      if (value instanceof ApiError && value.code === 'stale_contract') onStale();
      if (value instanceof ApiError && value.code === 'stale_head') onSaved();
    } finally { setBusy(false); }
  }

  return <section className="card" aria-label="Reviewer decision"><PanelHeader eyebrow="Human review" title="Record your decision" icon={<ClipboardCheck size={21} />} />
    <p className="section-description">Applies to run <code className="hash">{run.run_id}</code> and its exact candidate and contract.</p>
    {run.decision && <div className="saved-decision"><StatusBadge status={run.decision.decision} />
      <p>Recorded by <strong>{run.decision.reviewer}</strong> · {new Date(run.decision.recorded_at).toLocaleString()}</p>
      {run.decision.rationale && <p className="decision-rationale">{run.decision.rationale}</p>}</div>}
    {run.stale && <p className="notice warning">This report belongs to an older source or contract. Verify the current contract before recording a new decision.</p>}
    {isPending(run.status) && <p className="notice">Decisions become available when execution finishes.</p>}
    <form onSubmit={submit}><fieldset className="decision-options" disabled={locked}><legend className="sr-only">Review decision</legend>
      {choices.map(choice => <label className={`decision-option ${decision === choice.value ? 'selected' : ''}`} key={choice.value}>
        <input type="radio" name={`decision-${run.run_id}`} value={choice.value} checked={decision === choice.value}
          disabled={choice.value === 'approve' && !canApprove(run)} onChange={() => { setDecision(choice.value); setSaved(false); }} />
        <span><strong>{choice.title}</strong><span>{choice.description}</span></span>
      </label>)}
    </fieldset>
      {!canApprove(run) && !run.stale && !isPending(run.status) && <p className="hint">Approval requires a completed assessment with every required check passed. You can request changes or more evidence.</p>}
      <label className="field-label" htmlFor="review-rationale">Review rationale <span className="muted">(optional)</span></label>
      <textarea id="review-rationale" rows={3} maxLength={2000} value={rationale} disabled={locked}
        placeholder="Which evidence informed your decision?" onChange={e => { setRationale(e.target.value); setSaved(false); }} />
      <p className="hint character-count">{rationale.length} / 2000</p>
      {error && <p role="alert" className="notice error">{error}</p>}
      {saved && <p role="status" className="saved-message"><Check size={16} />Decision recorded for this run.</p>}
      <div className="form-footer"><span className="permission-note"><LockKeyhole size={15} />Requires Jira Edit Issues permission</span>
        <button type="submit" disabled={locked || (decision === 'approve' && !canApprove(run))}>{busy ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}Record decision</button></div>
    </form>
  </section>;
}
