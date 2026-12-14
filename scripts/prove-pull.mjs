/*
 * Run against an open PR in the controlled Billing Lab. This script reads
 * GitHub, simulates Jira ADF locally, and executes the pack through Remote HTTP.
 * Advance the same PR only after H1_READY so the stale decision is observable.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localProbe } from '../backend/verify.js';
import { setTimeout as wait } from 'node:timers/promises';
import { openProof } from '../test/support/pull-proof.mjs';
import { createPullSource } from '../backend/pull-source.js';
import { parsePullUrl, PAYMENT_FILE, sha256 } from '../contracts/scenario.js';

const [pullUrl, id, h1, output] = process.argv.slice(2);
const binding = parsePullUrl(pullUrl);
assert(binding && /^[a-f0-9]{40}$/.test(h1) && Number.isSafeInteger(Number(id)) && output,
  'usage: node scripts/prove-pull.mjs <PR URL> <repository ID> <H1 SHA> <output.json>');
const token = execFileSync('gh', ['auth', 'token', '--hostname', 'github.com'], { encoding: 'utf8' }).trim();
const source = createPullSource({ repositories: { watch: { [binding.repository]: Number(id) } }, token });
const knownSources = new Set(await Promise.all(['h1', 'h2'].map(async revision =>
  sha256(await readFile(new URL(`../test/fixtures/payment-pr/${revision}.mjs`, import.meta.url))))));
async function controlledProbe(options) {
  assert(knownSources.has(sha256(await readFile(join(options.directory, PAYMENT_FILE)))),
    'Local proof only executes the two known fixture sources');
  return localProbe(options);
}
const proof = await openProof({ url: pullUrl, repositoryId: Number(id), token, runProbe: controlledProbe, onProbeError: error =>
  console.error('Probe error', error.run_id, error.probe, error.error_name),
  onUpstreamError: detail => console.error('GitHub read failed', detail) });
const records = [];
const summary = { started_at: new Date().toISOString(), pr: binding.url, environment: {
  node: process.version, github: 'live authenticated GitHub REST', jira: 'local Jira ADF adapter',
  remote: 'local HTTP and durable job store', runner: 'local process, controlled lab fixture',
}, records };

async function repeat(label, contract, head, expectedVerdict, captures) {
  for (let index = 1; index <= 3; index++) {
    const { run, duration_ms } = await proof.verify(contract, `${label}-${index}`, head);
    assert.equal(run.status, 'completed', `Run ${run.run_id}: ${run.error ?? 'no error returned'}`);
    assert.equal(run.verdict, expectedVerdict);
    assert.equal(run.candidate_sha, head);
    assert.equal(run.report.checks[0].status, 'passed');
    assert.equal(run.report.checks[1].trace.observed.retryCaptures, captures);
    assert.equal(run.report.checks[1].trace.observed.sameReceipt, captures === 1);
    records.push({ label, repeat: index, duration_ms, run });
    await save();
  }
  const runs = records.filter(record => record.label === label);
  assert.equal(new Set(runs.map(({ run }) => JSON.stringify(
    run.report.checks.map(({ status, trace }) => ({ status, trace }))))).size, 1);
  const { run } = runs.at(-1);
  console.log(label, head, run.verdict, `captures=${captures}`, '3/3');
  return run;
}

async function save() {
  await writeFile(output, JSON.stringify(summary, null, 2) + '\n');
}

try {
  assert.equal((await source.resolve('watch', binding.url)).head_sha, h1);
  const keep = await proof.approve('keep');
  const pass = await repeat('A_keep_H1', keep, h1, 'ready_to_review', 1);
  const change = await proof.approve('switch');
  const fail = await repeat('B_switch_H1', change, h1, 'request_changes', 2);
  assert.notEqual(keep.scenario_digest, change.scenario_digest);
  assert.equal(pass.pull.snapshot_digest, fail.pull.snapshot_digest);
  await assert.rejects(proof.domain.review({ ...proof.input, run_id: fail.run_id, decision: 'approve' }), { code: 'checks_failed' });
  proof.setDescription('Archive invoices after 90 days.');
  assert.equal((await proof.domain.previewContract(proof.input)).status, 'unsupported_scenario');
  await assert.rejects(proof.domain.approveContract({ ...proof.input, confirmed: true, scenario_digest: change.scenario_digest }),
    { code: 'unsupported_scenario' });
  summary.unsupported = 'C: unsupported_scenario, approval refused';
  await proof.approve('switch');
  await save();
  console.log('H1_READY', h1);

  const deadline = Date.now() + 150_000;
  let h2;
  while (Date.now() < deadline) {
    const head = (await source.resolve('watch', binding.url)).head_sha;
    if (head !== h1) { h2 = head; break; }
    await wait(3000);
  }
  assert(h2, 'H2 did not arrive on the same pull request');
  const previous = await proof.domain.assessment({ ...proof.input, run_id: fail.run_id });
  assert.equal(previous.verdict, 'stale');
  assert.equal(previous.evidence_digest, fail.evidence_digest);
  summary.previous = { verdict: previous.verdict, evidence_digest: previous.evidence_digest, run_id: previous.run_id };
  await assert.rejects(proof.domain.review({ ...proof.input, run_id: fail.run_id, decision: 'approve' }), { code: 'stale_head' });
  const fixed = await repeat('B_switch_H2', change, h2, 'ready_to_review', 1);
  summary.review = await proof.domain.review({ ...proof.input, run_id: fixed.run_id, decision: 'approve' });
  summary.finished_at = new Date().toISOString();
  await save();
  console.log('PROOF_COMPLETE', h2, output);
} finally {
  await proof.close();
}
