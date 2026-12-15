import type { Assessment, Evidence } from './types';
import { canApprove, isPending } from './assurance';
import { paymentRows } from './observations';
export function verdict(r: Assessment, checks: Evidence[]) {
  const failed = checks.filter((c) => c.status === 'failed');
  if (r.stale || r.verdict === 'stale')
    return ['amber', 'Stale evidence', 'Review the current contract and revision before deciding.'];
  if (isPending(r.status))
    return ['blue', 'Verification ' + r.status, 'Checks are pending. This view updates automatically.'];
  if (r.freshness_unavailable)
    return [
      'amber',
      'Not verified',
      'GitHub head could not be confirmed. Refresh before recording a decision.',
    ];
  if (r.status !== 'completed' || r.evidence_status !== 'available' || !checks.length)
    return [
      'amber',
      'Not verified',
      r.status === 'timed_out' ? 'The execution deadline was reached.' : 'No verified report is available.',
    ];
  if (canApprove(r))
    return [
      'green',
      'Ready for review',
      failed.length
        ? 'The advisory backlog check failed. Inspect it before approving.'
        : 'All required checks passed. A reviewer can now decide.',
    ];
  if ((r.pull && r.verdict !== 'request_changes') || !failed.length)
    return ['amber', 'Not verified', 'Collect the missing evidence before approval.'];
  const trace = failed.find((c) => c.trace)?.trace;
  const issues: string[] = [];
  if (trace) {
    for (const row of paymentRows(trace)) {
      if (row.expected == null || row.actual == null || row.expected === row.actual) continue;
      if (row.key === 'retryCaptures')
        issues.push('Expected ' + row.expected + ' capture, observed ' + row.actual + '.');
      else if (row.key === 'sameReceipt' && row.actual === false)
        issues.push('The retry returned a different receipt.');
      else if (row.key === 'amount')
        issues.push('Requested ' + row.expected + ', captured ' + row.actual + '.');
      else issues.push(row.label + ' expected ' + row.expected + ', observed ' + row.actual + '.');
    }
  }
  if (failed.some((c) => c.kind === 'test_weakness')) issues.push('Strengthen the retry tests.');
  if (failed.some((c) => c.kind === 'architecture_boundary'))
    issues.push('Review the architecture boundary.');
  return [
    'red',
    'Request changes',
    issues.slice(0, 3).join(' ') || 'Inspect the failed checks before approval.',
  ];
}
