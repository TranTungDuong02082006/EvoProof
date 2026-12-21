import { createHash } from 'node:crypto';

export const PAYMENT_PACK = 'payment-evolution-v2';
export const PAYMENT_FILE = 'checkout.mjs';
export const PAYMENT_CHECKS = Object.freeze({
  'current-retry': 'payment-retry',
  'backlog-retry': 'payment-routing-backlog',
});
export const sha256 = value => createHash('sha256').update(value).digest('hex');
export const digest = value => sha256(JSON.stringify(value));

const fields = new Set(['Scenario', 'Provider at retry', 'Max captures', 'Same receipt', 'Fresh payment provider']);

function sourceLines(description) {
  if (typeof description === 'string') return description.slice(0, 16000).split(/\r?\n/);
  if (description?.type !== 'doc' || !Array.isArray(description.content)) return [];
  return description.content.slice(0, 80).flatMap(block => {
    if (!['paragraph', 'codeBlock'].includes(block?.type) || !Array.isArray(block.content)) return [];
    return block.content.slice(0, 80).map(node =>
      node?.type === 'text' && typeof node.text === 'string' ? node.text.slice(0, 2000) :
        node?.type === 'hardBreak' ? '\n' : '').join('').split(/\r?\n/);
  });
}

export function validScenario(scenario) {
  return scenario && [undefined, 'advisory'].includes(scenario.mode) && scenario.kind === 'capture-ack-lost' &&
    ['keep', 'switch'].includes(scenario.provider_at_retry) &&
    scenario.max_captures === 1 && scenario.same_receipt === true &&
    scenario.fresh_payment_provider === 'current';
}

export function scenarioDigest(scenario) {
  return digest([scenario.kind, scenario.provider_at_retry,
    scenario.max_captures, scenario.same_receipt, scenario.fresh_payment_provider,
    ...(scenario.mode === 'advisory' ? ['advisory'] : [])]);
}

export function parseScenario(description) {
  const values = new Map();
  for (const line of sourceLines(description)) {
    const separator = line.indexOf(':');
    if (separator < 0) continue;
    const label = line.slice(0, separator).trim();
    if (!fields.has(label) && label !== 'Mode') continue;
    if (values.has(label)) return { status: 'unsupported_scenario' };
    values.set(label, line.slice(separator + 1).trim());
  }
  const mode = values.get('Mode') ?? 'required';
  if (!['required', 'advisory'].includes(mode)) return { status: 'unsupported_scenario' };
  const scenario = {
    ...(mode === 'advisory' ? { mode } : {}),
    kind: values.get('Scenario'),
    provider_at_retry: values.get('Provider at retry'),
    max_captures: values.get('Max captures') === '1' ? 1 : null,
    same_receipt: values.get('Same receipt') === 'true',
    fresh_payment_provider: values.get('Fresh payment provider'),
  };
  if (!validScenario(scenario)) return { status: 'unsupported_scenario' };
  return { status: 'ready', scenario, scenario_digest: scenarioDigest(scenario),
    excerpt: [...fields].map(label => `${label}: ${values.get(label)}`).concat(`Mode: ${mode}`).join('\n') };
}

export function parsePullUrl(value) {
  if (typeof value !== 'string') return null;
  const match = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9_.-]{1,100})\/pull\/([1-9][0-9]{0,8})\/?$/.exec(value);
  if (!match || ['.', '..'].includes(match[2])) return null;
  const repository = `${match[1]}/${match[2]}`.toLowerCase();
  const pr_number = Number(match[3]);
  return { repository, pr_number, url: `https://github.com/${repository}/pull/${pr_number}` };
}

export function validPull(target, snapshot = false) {
  const binding = parsePullUrl(target?.url);
  const gitSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
  return Boolean(binding && binding.repository === target.repository && binding.pr_number === target.pr_number &&
    Number.isSafeInteger(target.repository_id) && target.repository_id > 0 &&
    gitSha(target.base_sha) && gitSha(target.head_sha) &&
    (!snapshot || (gitSha(target.blob_sha) && /^[a-f0-9]{64}$/.test(target.snapshot_digest))));
}

const originalPayment = Object.freeze({ paymentId: 'checkout-1', amount: 2500 });
// Use a distinct amount for the fresh payment so candidates that alias or hardcode the first amount fail.
const freshPayment = Object.freeze({ paymentId: 'checkout-2', amount: 3100 });
const capturePhases = ['initial', 'retry', 'fresh'];
const boundedText = value => typeof value === 'string' && value.length > 0 && value.length <= 128;
const money = value => Number.isSafeInteger(value) && value >= 0;

export function paymentExpectation(scenario, check) {
  const route = check === 'current-retry' ? 'keep' : scenario.provider_at_retry;
  return {
    input: { payment: originalPayment, freshPayment, switchProvider: route === 'switch' },
    expected: { retryCaptures: scenario.max_captures, sameReceipt: scenario.same_receipt,
      freshCaptures: 1, freshProvider: route === 'switch' ? 'secondary' : 'primary',
      amountsMatch: true, freshReceiptMatches: true, unexpectedCaptures: 0 },
  };
}

function receiptMatches(receipt, capture) {
  return Boolean(receipt && capture && receipt.id === capture.receiptId && receipt.provider === capture.provider &&
    receipt.paymentId === capture.paymentId && receipt.amount === capture.amount);
}

function sameFields(actual, expected) {
  return actual && Object.keys(actual).length === Object.keys(expected).length &&
    Object.entries(expected).every(([key, value]) => Object.hasOwn(actual, key) && actual[key] === value);
}

function validReceipt(receipt) {
  // Null records that the checkout did not return a recognizable receipt.
  return receipt === null || Boolean(receipt && boundedText(receipt.id) && boundedText(receipt.provider) &&
    boundedText(receipt.paymentId) && money(receipt.amount));
}

export function evaluatePaymentEvidence(raw, { input, expected }) {
  const ledger = raw?.ledger;
  if (!Array.isArray(ledger) || ledger.length === 0 || ledger.length > 16 ||
      !validReceipt(raw.receipts?.retry) || !validReceipt(raw.receipts?.fresh)) return null;

  let previousPhase = 0;
  let lostCapture;
  const receipts = new Set();
  for (const capture of ledger) {
    const phase = capturePhases.indexOf(capture?.phase);
    if (phase < previousPhase || !['primary', 'secondary'].includes(capture?.provider) ||
        !boundedText(capture.paymentId) || !boundedText(capture.receiptId) || !money(capture.amount) ||
        receipts.has(capture.receiptId) || typeof capture.acknowledgementLost !== 'boolean') return null;
    if (capture.acknowledgementLost) {
      if (lostCapture || phase !== 0 || capture.provider !== 'primary') return null;
      lostCapture = capture;
    }
    previousPhase = phase;
    receipts.add(capture.receiptId);
  }
  if (!lostCapture) return null;

  const paid = ledger.filter(capture => capture.paymentId === input.payment.paymentId);
  const fresh = ledger.filter(capture => capture.paymentId === input.freshPayment.paymentId);
  const expectedRequest = capture => capture.phase === 'fresh' ? input.freshPayment : input.payment;
  const observed = {
    retryCaptures: paid.length,
    sameReceipt: receiptMatches(raw.receipts.retry, lostCapture),
    freshCaptures: fresh.length,
    freshProvider: fresh[0]?.provider ?? null,
    amountsMatch: ledger.every(capture => capture.amount === expectedRequest(capture).amount),
    freshReceiptMatches: receiptMatches(raw.receipts.fresh, fresh[0]),
    unexpectedCaptures: ledger.filter(capture => capture.paymentId !== expectedRequest(capture).paymentId).length,
  };
  return {
    status: sameFields(observed, expected) ? 'passed' : 'failed',
    observed: JSON.stringify(observed),
    trace: { input, expected, observed, ledger, receipts: raw.receipts },
  };
}

export function validPaymentTrace(check, scenario) {
  if (check.status === 'not_verified') return typeof check.observed === 'string' && check.trace === undefined;
  const trace = check.trace;
  const result = evaluatePaymentEvidence(trace, paymentExpectation(scenario, check.id));
  if (!result) return false;
  const { input, expected, observed } = result.trace;
  return check.status === result.status && check.observed === result.observed &&
    trace.input?.switchProvider === input.switchProvider && sameFields(trace.input.payment, input.payment) &&
    sameFields(trace.input.freshPayment, input.freshPayment) &&
    sameFields(trace.expected, expected) && sameFields(trace.observed, observed);
}

export function paymentVerdict(checks, scenario) {
  const blocking = scenario.mode === 'advisory' ? checks.filter(check => check.id !== 'backlog-retry') : checks;
  if (blocking.some(check => check.status === 'failed')) return 'request_changes';
  return blocking.length > 0 && blocking.every(check => check.status === 'passed') ? 'ready_to_review' : 'not_verified';
}
