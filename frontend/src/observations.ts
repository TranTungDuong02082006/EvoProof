import type { Evidence, ProbeResult } from './types';

// Nested observations have no separate Git revision. Their parent identifies the source of the altered copy.
export function proofMatrix(checks: Evidence[], candidate: string) {
  const find = (id: string) => checks.find((c) => c.id === id && c.revision_sha === candidate);
  const m = find('mutation');
  const measured = (p?: ProbeResult) =>
    p && typeof p.observed === 'string' && ['passed', 'failed', 'not_verified'].includes(p.status)
      ? p
      : undefined;
  return [
    measured(find('candidate-suite')),
    measured(m?.mutated_suite),
    measured(find('idempotency')),
    measured(m?.witness),
  ];
}
export function assertionDiff(log: string) {
  const match = log.match(/^\+ actual - expected\r?\n(?:\r?\n)*\+ '([^'\r\n]+)'\r?\n- '([^'\r\n]+)'/m);
  return match ? { actual: match[1], expected: match[2] } : null;
}
export function paymentRows(t: NonNullable<Evidence['trace']>) {
  const names: Record<string, string> = {
    retryCaptures: 'Payment captures',
    sameReceipt: 'Receipt identity',
    freshProvider: 'Fresh provider',
    amountsMatch: 'Amounts match',
    freshReceiptMatches: 'Fresh receipt matches',
    unexpectedCaptures: 'Unexpected captures',
    freshCaptures: 'Fresh captures',
  };
  const rows = Object.keys(t.expected).map((key) => ({
    key,
    label: names[key] ?? key,
    expected: t.expected[key],
    actual: t.observed[key],
  }));
  for (const e of t.ledger) {
    const request =
      e.phase === 'fresh'
        ? t.input.freshPayment
        : e.phase === 'initial' || e.phase === 'retry'
          ? t.input.payment
          : undefined;
    rows.push({
      label: 'Amount · ' + String(e.phase ?? 'unknown'),
      expected: request?.amount,
      actual: e.amount,
      key: 'amount',
    });
  }
  return rows;
}
