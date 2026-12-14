import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createPullSource } from '../backend/pull-source.js';
import { digest, parsePullUrl, parseScenario } from '../contracts/scenario.js';
import { acceptance, openProof } from './support/pull-proof.mjs';

const url = 'https://github.com/proof-team/billing/pull/1';
const repositoryId = 1234;
const base = '1'.repeat(40);
const h1 = '2'.repeat(40);
const h2 = '3'.repeat(40);
const targetRepo = { id: repositoryId };
const tree = '4'.repeat(40);

async function githubFixture({ fixedSource } = {}) {
  const fixtures = Object.fromEntries(await Promise.all([[h1, 'h1'], [h2, 'h2']].map(async ([head, name]) => [
    head, await readFile(new URL(`./fixtures/payment-pr/${name}.mjs`, import.meta.url)),
  ])));
  if (fixedSource) fixtures[h2] = fixedSource;
  let head = h1;
  let sourceHead = h1;
  let entryMode = '100644';
  let available = true;
  const blob = source => createHash('sha1').update(`blob ${source.length}\0`).update(source).digest('hex');
  return {
    advance() { head = h2; },
    setSymlink() { entryMode = '120000'; },
    setUnavailable() { available = false; },
    async fetcher(endpoint) {
      const path = new URL(endpoint);
      assert.equal(path.hostname, 'api.github.com');
      if (!available) return new Response(null, { status: 503 });
      if (path.pathname.endsWith('/pulls/1')) return Response.json({
        number: 1, state: 'open', base: { sha: base, repo: targetRepo }, head: { sha: head, repo: targetRepo },
      });
      if (path.pathname.endsWith('/contents/checkout.mjs')) {
        sourceHead = path.searchParams.get('ref');
        const source = fixtures[sourceHead];
        assert(source);
        return Response.json({ name: 'checkout.mjs', path: 'checkout.mjs', type: 'file', encoding: 'base64',
          content: source.toString('base64'), size: source.length, sha: blob(source) });
      }
      if (path.pathname.endsWith(`/git/commits/${sourceHead}`)) return Response.json({ sha: sourceHead, tree: { sha: tree } });
      if (path.pathname.endsWith(`/git/trees/${tree}`)) return Response.json({ sha: tree, truncated: false,
        tree: [{ path: 'checkout.mjs', type: 'blob', mode: entryMode, sha: blob(fixtures[sourceHead]) }] });
      throw new Error(`Unexpected endpoint ${path.pathname}`);
    },
  };
}

test('Jira block canonicalizes supported semantics and rejects ambiguous or unrelated input', () => {
  const keep = parseScenario(acceptance('keep'));
  const reordered = acceptance('keep');
  reordered.content.reverse();
  reordered.content.push({ type: 'paragraph', content: [{ type: 'text', text: 'Additional notes' }] });
  assert.equal(parseScenario(reordered).scenario_digest, keep.scenario_digest);
  assert.notEqual(parseScenario(acceptance('switch')).scenario_digest, keep.scenario_digest);
  reordered.content.push(reordered.content[2]);
  assert.equal(parseScenario(reordered).status, 'unsupported_scenario');
  assert.equal(parseScenario('Archive invoices after 90 days').status, 'unsupported_scenario');
  assert.equal(parsePullUrl(url + '?redirect=1'), null);
  assert.equal(parsePullUrl('https://github.com.attacker.invalid/proof-team/billing/pull/1'), null);
});

test('GitHub source enforces installation scope and validates the checkout tree entry', async () => {
  const github = await githubFixture();
  const source = createPullSource({ repositories: { allowed: { 'proof-team/billing': repositoryId } }, fetcher: github.fetcher, cacheMs: 0 });
  await assert.rejects(source.resolve('wrong-installation', url, true), { code: 'repository_denied' });
  const bound = await source.resolve('allowed', url, true);
  assert.equal(bound.head_sha, h1);
  assert((await source.load('allowed', bound)).length > 0);
  github.setSymlink();
  await assert.rejects(source.resolve('allowed', url, true), { code: 'source_mismatch' });
});

test('Jira A/B/C drives executed evidence, the fixed head passes, and the prior head stays stale', async t => {
  const github = await githubFixture();
  const proof = await openProof({ url, repositoryId, fetcher: github.fetcher });
  t.after(() => proof.close());
  const keep = await proof.approve('keep');
  const retry = await proof.verify(keep, 'A', h1);
  assert.equal(retry.run.verdict, 'ready_to_review');
  const change = await proof.approve('switch');
  const future = await proof.verify(change, 'B', h1);
  assert.equal(future.run.verdict, 'request_changes', `${future.run.status}/${future.run.error}`);
  assert.equal(retry.run.pull.snapshot_digest, future.run.pull.snapshot_digest);
  assert.equal(future.run.report.scenario_digest, change.scenario_digest);
  assert.deepEqual(future.run.report.checks.map(check => check.status), ['passed', 'failed']);
  assert.equal(future.run.report.checks.at(-1).trace.observed.retryCaptures, 2);
  await assert.rejects(proof.domain.review({ ...proof.input, run_id: future.run.run_id, decision: 'approve' }), { code: 'checks_failed' });

  proof.setDescription('Archive invoices after 90 days.');
  assert.equal((await proof.domain.previewContract(proof.input)).status, 'unsupported_scenario');
  await assert.rejects(proof.domain.approveContract({ ...proof.input, confirmed: true, scenario_digest: change.scenario_digest }),
    { code: 'unsupported_scenario' });
  await proof.approve('switch');

  github.advance();
  await assert.rejects(proof.verify(change, 'old-head', h1), { code: 'stale_head' });
  const previous = await proof.domain.assessment({ ...proof.input, run_id: future.run.run_id });
  assert.equal(previous.verdict, 'stale');
  assert.equal(previous.evidence_digest, future.run.evidence_digest);
  const fixed = await proof.verify(change, 'new-head', h2);
  assert.equal(fixed.run.verdict, 'ready_to_review', `${fixed.run.status}/${fixed.run.error}`);
  assert.equal(fixed.run.report.checks.at(-1).trace.observed.retryCaptures, 1);
  const action = { ...proof.input, run_id: fixed.run.run_id, decision: 'approve' };
  const receipt = await proof.domain.review(action);
  assert.equal(receipt.candidate_sha, h2);
  assert.equal(receipt.evidence_digest, fixed.run.evidence_digest);
  assert.deepEqual(await proof.domain.review(action), receipt);

  github.setUnavailable();
  assert.equal((await proof.domain.assessment({ ...proof.input, run_id: fixed.run.run_id })).verdict, 'not_verified');
  await assert.rejects(proof.domain.review(action), { code: 'pull_unavailable' });
  proof.deny();
  await assert.rejects(proof.domain.assessment({ ...proof.input, run_id: fixed.run.run_id }), { code: 'denied' });
});

test('an explicitly approved advisory condition stays visible and does not block a passing current check', async t => {
  const github = await githubFixture();
  const proof = await openProof({ url, repositoryId, fetcher: github.fetcher });
  t.after(() => proof.close());
  const description = acceptance('switch');
  description.content.push({ type: 'paragraph', content: [{ type: 'text', text: 'Mode: advisory' }] });
  proof.setDescription(description);
  const preview = await proof.domain.previewContract(proof.input);
  assert.match(preview.excerpt, /Mode: advisory/);
  assert.notEqual(preview.scenario_digest, parseScenario(acceptance('switch')).scenario_digest);
  const contract = await proof.domain.approveContract({ ...proof.input, confirmed: true, scenario_digest: preview.scenario_digest });
  const { run } = await proof.verify(contract, 'advisory', h1);
  assert.equal(run.verdict, 'ready_to_review');
  assert.deepEqual(run.report.checks.map(check => check.status), ['passed', 'failed']);
});

test('missing, duplicate, or contradictory evidence cannot become available or authorize a review', async t => {
  const github = await githubFixture();
  github.advance();
  const proof = await openProof({ url, repositoryId, fetcher: github.fetcher });
  t.after(() => proof.close());
  const contract = await proof.approve('switch');
  const { run } = await proof.verify(contract, 'original', h2);
  assert.equal(run.verdict, 'ready_to_review');
  const readResult = proof.remote.result;
  const cases = [
    ['missing-check', report => { report.checks.pop(); }],
    ['duplicate-check', report => { report.checks[1] = report.checks[0]; }],
    ['empty-ledger', (_, trace) => { trace.ledger = []; }],
    ['extra-capture', (_, trace) => {
      trace.ledger.splice(1, 0, { ...trace.ledger[0], phase: 'retry', acknowledgementLost: false,
        receiptId: 'unexpected-second-capture' });
    }],
    ['wrong-provider', (_, trace) => { trace.ledger.at(-1).provider = 'primary'; }],
    ['lost-ack-removed', (_, trace) => { trace.ledger[0].acknowledgementLost = false; }],
    ['wrong-amount', (_, trace) => { trace.ledger[0].amount++; }],
    ['missing-receipt', (_, trace) => { delete trace.receipts.retry; }],
    ['changed-receipt', (_, trace) => { trace.receipts.retry.id = 'different-receipt'; }],
    ['changed-input', (_, trace) => { trace.input.payment.amount++; }],
    ['changed-summary', (_, trace) => { trace.observed.retryCaptures = 2; }],
  ];
  for (const [name, mutateReport] of cases) {
    proof.remote.result = async jobId => {
      const result = await readResult(jobId);
      if (result.status === 'completed') mutateReport(result.report, result.report.checks[1].trace);
      return result;
    };
    const { run: rejected } = await proof.verify(contract, name, h2);
    assert.equal(rejected.error, 'mismatched_evidence', name);
    assert.equal(rejected.evidence_status, 'not_verified', name);
    assert.equal(rejected.evidence_digest, null, name);
    assert.equal(rejected.verdict, 'not_verified', name);
    await assert.rejects(proof.domain.review({ ...proof.input, run_id: rejected.run_id, decision: 'approve' }),
      { code: 'not_verified' }, name);
  }

  // Retaining a report in storage does not make its verdict trusted.
  const key = `run:${run.run_id}:terminal`;
  const terminal = await proof.store.get(key);
  const reordered = structuredClone(terminal);
  reordered.report.pull = Object.fromEntries(Object.entries(reordered.report.pull).reverse());
  await proof.store.put(key, reordered);
  assert.equal((await proof.domain.assessment({ ...proof.input, run_id: run.run_id })).verdict, 'ready_to_review');

  const tamperedLedger = structuredClone(terminal);
  tamperedLedger.report.checks[1].trace.ledger = [];
  for (const tampered of [tamperedLedger, { ...terminal, evidence_digest: '0'.repeat(64) }]) {
    await proof.store.put(key, tampered);
    await assert.rejects(proof.domain.review({ ...proof.input, run_id: run.run_id, decision: 'approve' }),
      { code: 'not_verified' });
  }
});

test('charging 2,501 for a 2,500 request records a counterexample and blocks approval', async t => {
  // Use the same stable routing behavior as H2 and vary only the amount charged.
  const source = (await readFile(new URL('./fixtures/payment-pr/h2.mjs', import.meta.url), 'utf8'))
    .replace('](request,', ']({ ...request, amount: request.amount + 1 },');
  const github = await githubFixture({ fixedSource: Buffer.from(source) });
  github.advance();
  const proof = await openProof({ url, repositoryId, fetcher: github.fetcher });
  t.after(() => proof.close());
  const contract = await proof.approve('switch');
  const { run } = await proof.verify(contract, 'amount-mutation', h2);
  assert.equal(run.status, 'completed');
  assert.equal(run.verdict, 'request_changes');
  assert.deepEqual(run.report.checks.map(check => check.status), ['failed', 'failed']);
  for (const { trace } of run.report.checks) {
    assert.equal(trace.observed.amountsMatch, false);
    assert.equal(trace.observed.retryCaptures, 1);
    assert.equal(trace.observed.sameReceipt, true);
    assert.deepEqual(trace.ledger.map(capture => capture.amount), [2501, 2501]);
    assert.equal(trace.input.payment.amount, 2500);
  }
  await assert.rejects(proof.domain.review({ ...proof.input, run_id: run.run_id, decision: 'approve' }),
    { code: 'checks_failed' });
});

test('a historical payment v1 verdict remains viewable and requires reapproval and a new run', async t => {
  const github = await githubFixture();
  github.advance();
  const proof = await openProof({ url, repositoryId, fetcher: github.fetcher });
  t.after(() => proof.close());
  const approved = await proof.approve('switch');
  const { run } = await proof.verify(approved, 'prior-run', h2);
  assert.equal(run.verdict, 'ready_to_review');
  await proof.domain.review({ ...proof.input, run_id: run.run_id, decision: 'approve' });

  const legacyPack = 'payment-evolution-v1';
  const legacyContract = { ...approved, check_pack_version: legacyPack, version: digest('legacy-approval') };
  const issueScope = `issue:${digest(['proof-installation', proof.input.issue_key])}`;
  const recordKey = `${issueScope}:run:${run.run_id}`;
  await proof.store.put(`${issueScope}:active-contract`, legacyContract);
  await proof.store.put(recordKey, { ...await proof.store.get(recordKey), contract: legacyContract,
    contract_version: legacyContract.version, check_pack_version: legacyPack });
  const terminalKey = `run:${run.run_id}:terminal`;
  const terminal = await proof.store.get(terminalKey);
  terminal.report.check_pack_version = legacyPack;
  terminal.report.contract_version = legacyContract.version;
  for (const check of terminal.report.checks) delete check.trace.receipts;
  await proof.store.put(terminalKey, terminal);

  assert.equal((await proof.domain.context(proof.input)).stale, true);
  await assert.rejects(proof.verify(legacyContract, 'legacy-rerun', h2), { code: 'stale_contract' });
  const old = await proof.domain.assessment({ ...proof.input, run_id: run.run_id });
  assert.equal(old.verdict, 'stale');
  assert.equal(old.evidence_status, 'not_verified');
  assert.equal(old.report.check_pack_version, legacyPack);
  assert.equal(old.decision.decision, 'approve');
  await assert.rejects(proof.domain.review({ ...proof.input, run_id: run.run_id, decision: 'approve' }),
    { code: 'stale_head' });

  const refreshed = await proof.approve('switch');
  const { run: current } = await proof.verify(refreshed, 'refreshed', h2);
  assert.notEqual(refreshed.version, legacyContract.version);
  assert.equal(current.check_pack_version, 'payment-evolution-v2');
  assert.equal(current.verdict, 'ready_to_review');
});

test('reordered Forge storage fields preserve PR scope and request idempotency', async t => {
  const github = await githubFixture();
  github.advance();
  const proof = await openProof({ url, repositoryId, fetcher: github.fetcher });
  t.after(() => proof.close());
  const contract = await proof.approve('switch');
  const read = proof.store.get;
  const reorder = object => Object.fromEntries(Object.entries(object).reverse());
  proof.store.get = async key => {
    const value = await read(key);
    if (!key.startsWith('issue:') || !key.includes(':run:') || !value?.pull) return value;
    return { ...value, pull: reorder(value.pull), scenario: reorder(value.scenario) };
  };
  const first = await proof.verify(contract, 'cloud-storage-retry', h2);
  const second = await proof.verify(contract, 'cloud-storage-retry', h2);
  assert.equal(first.run.verdict, 'ready_to_review');
  assert.equal(second.run.run_id, first.run.run_id);
  assert.equal(second.run.evidence_digest, first.run.evidence_digest);
});
