import { ApiError } from './client';
import type { Assessment, AssessmentReport, Evidence, RunStatus, StressReport } from './types';

export const isPending = (status: RunStatus) => status === 'queued' || status === 'running';
export const assessmentReport = (run: Assessment): AssessmentReport | null =>
  run.type === 'assessment' && run.report && 'checks' in run.report ? run.report : null;
export const stressReport = (run: Assessment): StressReport | null =>
  run.type === 'stress' && run.report && 'trials' in run.report ? run.report : null;
export const canApprove = (run: Assessment) => {
  if (run.pull) return !run.stale && run.verdict === 'ready_to_review';
  const report = assessmentReport(run);
  return !run.stale && run.status === 'completed' && Boolean(report?.checks.length) &&
    report!.checks.every(check => check.status === 'passed');
};

export const checkTitle = (check: Evidence) => ({
  'baseline-suite': 'Base test suite', 'candidate-suite': 'Candidate test suite',
  idempotency: 'Retry idempotency', mutation: 'Test effectiveness', boundary: 'Architecture boundary',
  'current-retry': 'Current payment retry', 'backlog-retry': 'Backlog payment retry',
  'baseline-behavior': 'Existing behavior', 'backlog-acceptance': 'Second provider support',
}[check.id] ?? check.id);

export function comparisonProblem(left: Assessment, right: Assessment): string | null {
  if (left.run_id === right.run_id) return 'Choose two different runs.';
  if (!assessmentReport(left) || !assessmentReport(right) || left.status !== 'completed' || right.status !== 'completed')
    return 'Both runs need completed assessment reports before their checks can be compared.';
  if (left.issue_key !== right.issue_key || left.base_sha !== right.base_sha ||
      left.contract_version !== right.contract_version || left.check_pack_version !== right.check_pack_version ||
      assessmentReport(left)!.fixture_id !== assessmentReport(right)!.fixture_id)
    return 'These runs have different scopes. Compare runs with the same issue, base, fixture, contract and check pack.';
  return null;
}

// Discard responses that cannot belong to the selected issue and run.
export function assertRunScope(run: Assessment, issue: string, runId: string): Assessment {
  if (run.issue_key !== issue || run.run_id !== runId) throw new ApiError('mismatched_evidence');
  const report = run.report;
  if (report && (report.run_id !== run.run_id || report.attempt_id !== run.attempt_id ||
      report.base_sha !== run.base_sha || report.contract_version !== run.contract_version ||
      report.check_pack_version !== run.check_pack_version ||
      (run.type === 'assessment' && (!('checks' in report) || report.candidate_sha !== run.candidate_sha)) ||
      (run.type === 'stress' && !('trials' in report)))) throw new ApiError('mismatched_evidence');
  return run;
}

const messages: Record<string, string> = {
  invalid_pull_url: 'Enter a GitHub pull request URL and a distinct backlog issue.',
  repository_denied: 'This Jira installation cannot run checks on that repository.',
  pull_unavailable: 'EvoProof could not verify the current GitHub head. Refresh and try again.',
  unsupported_pull: 'Use an open pull request from a branch in the connected repository.',
  unsupported_scenario: 'This Jira description does not specify a supported payment retry scenario.',
  source_mismatch: 'The source snapshot did not match the approved revision.',
  stale_head: 'The pull request or approved Jira requirement changed. Verify the latest head before recording a decision.',
  denied: 'Your Jira permissions do not allow this action. Ask your project administrator for access.',
  stale_contract: 'The source or contract changed. Refresh the contract and confirm its current sources before continuing.',
  unsupported_revision: 'This revision is no longer supported. Refresh and choose from the current catalog.',
  missing_source: 'Add a description to the source Jira issue and linked backlog issue, then confirm again.',
  missing_backlog: 'Confirm a contract with a linked backlog issue before requesting an evolution test.',
  missing_issue: 'Open EvoProof from a Jira work item to load its engineering contract.',
  not_found: 'This work item or run could not be found. Check your access and refresh the history.',
  request_conflict: 'This request conflicts with an earlier submission. Refresh before submitting again.',
  run_pending: 'This run is still in progress. Wait for it to finish before recording a decision.',
  not_verified: 'This run does not have all the evidence required for approval.',
  checks_failed: 'Resolve the failed checks and verify the revised candidate before approving.',
  mismatched_evidence: 'The response does not match this run. Refresh to retrieve the correct evidence.',
  unavailable: 'EvoProof is unavailable. Retry your action in a moment.',
};
export function errorMessage(value: unknown): string {
  return messages[value instanceof ApiError ? value.code : 'unavailable'] ?? 'The action could not be completed. Try again.';
}
