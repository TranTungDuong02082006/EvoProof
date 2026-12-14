import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createPullSource } from '../backend/pull-source.js';
import { parsePullUrl, parseScenario } from '../contracts/scenario.js';
import { acceptance, openProof } from './support/pull-proof.mjs';

const url = 'https://github.com/proof-team/billing/pull/1';
const repositoryId = 1234;
const base = '1'.repeat(40);
const h1 = '2'.repeat(40);
const h2 = '3'.repeat(40);
const targetRepo = { id: repositoryId };
const tree = '4'.repeat(40);

async function githubFixture() {
  const fixtures = Object.fromEntries(await Promise.all([[h1, 'h1'], [h2, 'h2']].map(async ([head, name]) => [
    head, await readFile(new URL(`./fixtures/payment-pr/${name}.mjs`, import.meta.url)),
  ])));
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

test('missing, duplicate, or contradictory checks cannot become available evidence', async t => {
  const github = await githubFixture();
  const proof = await openProof({ url, repositoryId, fetcher: github.fetcher });
  t.after(() => proof.close());
  // Copy a real executed response, then deliver it with a missing or duplicate check.
  const contract = await proof.approve('keep');
  const { run } = await proof.verify(contract, 'original', h1);
  assert.equal(run.verdict, 'ready_to_review');
  const { createConsumer } = await import('../src/assurance.js');
  const runRecord = {
    ...run, installation_id: 'proof-installation', fixture_id: 'github-payment',
    scenario_digest: contract.scenario_digest, source_digest: contract.source_digest,
    source_kind: 'github_pr', deadline_ms: Date.now() + 10_000,
  };
  const [current, future] = run.report.checks;
  const contradictory = { ...future, trace: { ...future.trace,
    observed: { ...future.trace.observed, retryCaptures: 2 } } };
  for (const malformed of [[current], [current, current], [current, contradictory]]) {
    const memory = new Map([['scope', runRecord]]);
    const store = { get: async key => memory.get(key), put: async (key, val) => memory.set(key, val),
      create: async (key, val) => memory.set(key, val) };
    const remote = {
      submit: async () => ({ job_id: 'f'.repeat(64), run_id: run.run_id, attempt_id: run.attempt_id }),
      result: async () => ({ status: 'completed', run_id: run.run_id, attempt_id: run.attempt_id,
        report: { ...run.report, checks: malformed } }),
    };
    const consume = createConsumer({ store, remote, wait: async () => undefined });
    await consume({ key: 'scope', run_id: run.run_id });
    assert.deepEqual(memory.get(`run:${run.run_id}:terminal`), { status: 'failed', error: 'mismatched_evidence' });
  }
});
