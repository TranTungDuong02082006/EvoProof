import { useState, useRef } from 'react';
import { MessageSquareText, X, Check, ClipboardCheck, LoaderCircle, LockKeyhole } from 'lucide-react';
import { ApiError } from './client';
import { canApprove, errorMessage, isPending } from './assurance';
import { PanelHeader, StatusBadge, short } from './ui';
import type { Assessment, Client, Decision } from './types';

const choices: { value: Decision; title: string; description: string }[] = [
  { value: 'approve', title: 'Approve', description: 'Accept the evidence for this revision.' },
  { value: 'request_changes', title: 'Request changes', description: 'Code or tests need attention.' },
  { value: 'need_more_evidence', title: 'Need more evidence', description: 'The evidence is incomplete.' },
];

export function ReviewerPanel({
  run,
  client,
  onSaved,
  onStale,
  refreshing,
}: {
  run: Assessment;
  client: Client;
  onSaved: () => void;
  onStale: () => void;
  refreshing: boolean;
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
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const receipt = await client.review(run.issue_key, run.run_id, decision, rationale);
      if (
        receipt.candidate_sha !== run.candidate_sha ||
        receipt.contract_version !== run.contract_version ||
        receipt.decision !== decision ||
        receipt.rationale !== rationale ||
        !receipt.reviewer ||
        !receipt.recorded_at ||
        (receipt.evidence_digest && receipt.evidence_digest !== run.evidence_digest)
      )
        throw new ApiError('mismatched_evidence');
      setSaved(true);
      onSaved();
    } catch (value) {
      setError(errorMessage(value));
      if (value instanceof ApiError && value.code === 'stale_contract') onStale();
      if (value instanceof ApiError && ['stale_head', 'pull_unavailable'].includes(value.code)) onSaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-label="Reviewer decision">
      <PanelHeader eyebrow="Human review" title="Record your decision" icon={<ClipboardCheck size={21} />} />
      <p className="section-description">
        Applies to run <code className="hash">{run.run_id}</code> and its exact candidate and contract.
      </p>
      {run.decision && (
        <div className="saved-decision">
          <StatusBadge status={run.decision.decision} />
          <p>
            Recorded by <strong>{run.decision.reviewer}</strong> ·{' '}
            {new Date(run.decision.recorded_at).toLocaleString()}
          </p>
          {run.decision.rationale && <p className="decision-rationale">{run.decision.rationale}</p>}
        </div>
      )}
      {run.stale && (
        <p className="notice warning">
          This historical run is read-only. Verify the current scope before recording a new decision.
        </p>
      )}
      {isPending(run.status) && <p className="notice">Decisions become available when execution finishes.</p>}
      {run.freshness_unavailable && (
        <p className="notice">Refresh to confirm the latest PR head before reviewing.</p>
      )}
      <form onSubmit={submit}>
        <fieldset className="decision-options" disabled={locked}>
          <legend className="sr-only">Review decision</legend>
          {choices.map((choice) => (
            <label
              className={`decision-option ${decision === choice.value ? 'selected' : ''}`}
              key={choice.value}
            >
              <input
                type="radio"
                name={`decision-${run.run_id}`}
                value={choice.value}
                checked={decision === choice.value}
                disabled={choice.value === 'approve' && !canApprove(run)}
                onChange={() => {
                  setDecision(choice.value);
                  setSaved(false);
                }}
              />
              <span>
                <strong>{choice.title}</strong>
                <span>{choice.description}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {!canApprove(run) && !locked && !run.stale && !isPending(run.status) && (
          <p className="hint">
            Approval requires a completed assessment with every required check passed. You can request changes
            or more evidence.
          </p>
        )}
        <label className="field-label" htmlFor="review-rationale">
          Review rationale <span className="muted">(optional)</span>
        </label>
        <textarea
          id="review-rationale"
          rows={3}
          maxLength={2000}
          value={rationale}
          disabled={locked}
          placeholder="Which evidence informed your decision?"
          onChange={(e) => {
            setRationale(e.target.value);
            setSaved(false);
          }}
        />
        <p className="hint character-count">{rationale.length} / 2000</p>
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        {saved && (
          <p role="status" className="saved-message">
            <Check size={16} />
            Decision recorded for this run.
          </p>
        )}
        <div className="form-footer">
          <span className="permission-note">
            <LockKeyhole size={15} />
            Requires Jira Edit Issues permission
          </span>
          <button type="submit" disabled={locked || (decision === 'approve' && !canApprove(run))}>
            {busy ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}Record decision
          </button>
        </div>
      </form>
    </section>
  );
}

export function Review(props: React.ComponentProps<typeof ReviewerPanel>) {
  const { run, refreshing } = props;
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className="primary"
        disabled={isPending(run.status) || refreshing}
        onClick={() => ref.current?.showModal()}
      >
        <MessageSquareText />
        {run.decision ? 'View decision' : 'Review decision'}
      </button>
      <dialog ref={ref} aria-label="Human review">
        <button className="icon close" aria-label="Close review" onClick={() => ref.current?.close()}>
          <X />
        </button>
        <p className="reviewScope">
          Candidate <code title={run.candidate_sha}>{short(run.candidate_sha)}</code> · Contract{' '}
          <code title={run.contract_version}>{short(run.contract_version)}</code>
        </p>
        <ReviewerPanel {...props} />
      </dialog>
    </>
  );
}
