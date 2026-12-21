import assert from 'node:assert/strict';
import { once } from 'node:events';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { CHECK_PACK_VERSION, FIXTURE_ID, listRevisions, revisionNamed } from '../backend/catalog.js';
import { createVerifier } from '../backend/verify.js';
import { createForgeAuthenticator } from '../backend/forge-token.js';
import { createDiskStore, createJobService } from '../backend/jobs.js';
import { createRemoteServer } from '../backend/server.js';
import { catalog } from '../contracts/catalog.js';
import { createAssurance, createConsumer, DomainError } from '../src/assurance.js';

const sha = name => revisionNamed(name).sha;
const scope = { fixture_id: FIXTURE_ID, base_sha: sha('baseline'), contract_version: 'a'.repeat(64) };
const byId = report => Object.fromEntries(report.checks.map(check => [check.id, check]));
const fixture = (name, overrides = {}) => ({ ...scope, candidate_sha: sha(name), ...overrides });

test('manifest catalog hashes match the snapshots checked by Remote', () => {
  assert.deepEqual(catalog.revisions, listRevisions());
  assert.equal(new Set(catalog.revisions.map(revision => revision.sha)).size, catalog.revisions.length);
  assert.equal(catalog.check_pack_version, CHECK_PACK_VERSION);
});

test('weak, fixed and alternate snapshots produce distinct executed evidence', async () => {
  const verifier = createVerifier();
  const weak = byId(await verifier.verify(fixture('weak')));
  assert.equal(weak['candidate-suite'].status, 'passed');
  assert.equal(weak.idempotency.status, 'passed');
  assert.equal(weak.mutation.kind, 'test_weakness');
  assert.equal(weak.mutation.witness.status, 'failed');
  assert.equal(weak.boundary.status, 'failed');
  assert.equal(weak.boundary.line, 1);
  const fixed = byId(await verifier.verify(fixture('fixed')));
  assert.ok(Object.values(fixed).every(check => check.status === 'passed'));
  const alternate = byId(await verifier.verify(fixture('alternate')));
  assert.equal(alternate.idempotency.kind, 'confirmed_defect');
  assert.equal(alternate.idempotency.status, 'failed');
  assert.equal(alternate.mutation.status, 'not_verified');
  await assert.rejects(verifier.verify(fixture('weak', { candidate_sha: 'b'.repeat(64) })), /Unsupported/);
});

test('stress runs comparable trials and preserves inconclusive outcomes', async () => {
  const input = { ...scope, trial_shas: [sha('direct-trial'), sha('adapter-trial')] };
  const result = await createVerifier().stress(input);
  assert.equal(result.outcome, 'observed');
  assert.deepEqual(result.trials.map(trial => trial.revision_sha), input.trial_shas);
  assert.ok(result.trials.every(trial => trial.checks[1].status === 'passed'));
  assert.ok(result.trials[0].changed_modules.includes('billing.ts'));
  assert.ok(!result.trials[1].changed_modules.includes('billing.ts'));
  const timedOut = createVerifier({ runProbe: async () => { throw Object.assign(new Error(), { killed: true }); } });
  const failed = await timedOut.stress(input);
  assert.equal(failed.outcome, 'inconclusive');
  assert.equal(failed.trials[0].checks[1].status, 'not_verified');
});

function memoryStore() {
  const values = new Map();
  return {
    async get(key) { return values.get(key); },
    async put(key, value) { values.set(key, value); },
    async create(key, value) { if (!values.has(key)) values.set(key, value); },
    async list(prefix) {
      return { values: [...values].filter(([key]) => key.startsWith(prefix)).map(([, value]) => value) };
    },
  };
}

const appId = 'ari:cloud:ecosystem::app/test';
const permitted = 'ari:cloud:ecosystem::installation/a';
const isolated = 'ari:cloud:ecosystem::installation/b';

function setup({ now = Date.now } = {}) {
  const cases = new Map([
    ['EVO-1', { id: '100', key: 'EVO-1', url: 'https://jira.invalid/browse/EVO-1', summary: 'Billing', description: 'Retry safely' }],
    ['EVO-2', { id: '200', key: 'EVO-2', url: 'https://jira.invalid/browse/EVO-2', summary: 'Second provider', description: 'Route region' }],
  ]);
  let installation = permitted;
  let canReview = true;
  const store = memoryStore();
  const queue = [];
  const jira = {
    async issue(key) {
      if (!cases.has(key)) throw new DomainError('not_found');
      return { ...cases.get(key), installation_id: installation };
    },
    async reviewer() {
      if (!canReview) throw new DomainError('denied');
      return 'tester';
    },
  };
  return {
    store, queue, cases,
    switchInstallation(value) { installation = value; },
    denyReview() { canReview = false; },
    service: createAssurance({ store, jira, now, enqueue: async job => { queue.push(job); } }),
  };
}

const approve = service => service.approveContract({ issue_key: 'EVO-1', backlog_issue_key: 'EVO-2', confirmed: true });
const request = (contract, candidate = 'weak') => ({
  issue_key: 'EVO-1', contract_version: contract.version, base_sha: sha('baseline'), candidate_sha: sha(candidate),
});
const read = run => ({ issue_key: 'EVO-1', run_id: run.run_id });

test('approval, idempotency, explicit rerun, scope and stale decisions', async () => {
  const setupCase = setup();
  const { service } = setupCase;
  assert.equal((await service.context({ issue_key: 'EVO-1' })).contract, null);
  const policy = await approve(service);
  const input = request(policy);
  const [original, duplicate] = await Promise.all([service.request(input), service.request(input)]);
  assert.equal(original.run_id, duplicate.run_id);
  const rerun = await service.request({ ...input, request_id: 'new-attempt-1' });
  assert.notEqual(rerun.attempt_id, original.attempt_id);
  await assert.rejects(service.request({ ...input, candidate_sha: sha('fixed'), request_id: 'new-attempt-1' }), /request_conflict/);
  await assert.rejects(service.assessment({ issue_key: 'EVO-2', run_id: original.run_id }), /not_found/);
  setupCase.switchInstallation(isolated);
  assert.equal((await service.context({ issue_key: 'EVO-1' })).contract, null);
  await assert.rejects(service.assessment(read(original)), /not_found/);
  setupCase.switchInstallation(permitted);
  setupCase.cases.get('EVO-2').description = 'Updated requirement';
  assert.equal((await service.assessment(read(original))).stale, true);
  await assert.rejects(service.request(input), /stale_contract/);
  assert.notEqual((await approve(service)).version, policy.version);
  setupCase.denyReview();
  await assert.rejects(approve(service), /denied/);
});

test('signed FIT validates app, installation and expiry', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid: 'only-key' };
  const now = 1_800_000_000_000;
  const auth = createForgeAuthenticator(appId, { now: () => now, fetchKeys: async () => [publicJwk] });
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  function token(custom = {}) {
    const metadata = encode({ alg: 'RS256', kid: 'only-key' });
    const claims = encode({
      iss: 'forge/invocation-token', aud: appId, exp: now / 1000 + 20,
      app: { id: appId, installationId: permitted }, ...custom,
    });
    const content = `${metadata}.${claims}`;
    return `Bearer ${content}.${sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url')}`;
  }

  assert.equal(await auth(token()), permitted);
  await assert.rejects(auth(token({ aud: 'other' })), /unauthenticated/);
  await assert.rejects(auth(token({ exp: now / 1000 })), /unauthenticated/);
  await assert.rejects(auth(token({ app: { id: 'wrong', installationId: permitted } })), /unauthenticated/);
  await assert.rejects(auth(token().replace(/\.[^.]+$/, '.bad')), /unauthenticated/);
});

test('local HTTP and real verifier round trip, preserves evidence across a new service', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'evoproof-test-jobs-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const jobStore = createDiskStore(directory);
  const jobs = createJobService({ store: jobStore, verifier: createVerifier(), runnerVersion: 'node-test' });
  const server = createRemoteServer({
    jobs,
    async authenticate(header) {
      // HTTP authentication is injected here. The signed FIT test exercises the production verifier.
      return header === 'isolated' ? isolated : permitted;
    },
  });
  server.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const host = `http://127.0.0.1:${server.address().port}`;
  const client = {
    async submit(input) {
      const response = await fetch(host + '/v1/jobs', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
      });
      assert.equal(response.status, 202);
      return response.json();
    },
    async result(jobId) {
      const response = await fetch(host + `/v1/jobs/${jobId}/result`);
      assert.equal(response.status, 200);
      return response.json();
    },
  };
  const { service, store, queue } = setup();
  const contract = await approve(service);
  const consume = createConsumer({ store, remote: client, wait: () => wait(10) });
  const receipt = await service.request(request(contract));
  assert.equal(receipt.status, 'queued');
  const pending = queue.shift();
  const work = await store.get(pending.key);
  const [one, two] = await Promise.all([client.submit(work), client.submit(work)]);
  assert.equal(one.job_id, two.job_id);
  const denied = await fetch(host + `/v1/jobs/${one.job_id}/result`, { headers: { Authorization: 'isolated' } });
  assert.equal(denied.status, 404);
  await consume(pending);
  const result = await service.assessment(read(receipt));
  assert.equal(result.status, 'completed');
  assert.equal(byId(result.report).mutation.kind, 'test_weakness');
  await assert.rejects(service.review({ ...read(receipt), decision: 'approve' }), /checks_failed/);
  assert.equal((await service.review({ ...read(receipt), decision: 'request_changes' })).candidate_sha, sha('weak'));
  const fixed = await service.request(request(contract, 'fixed'));
  await consume(queue.shift());
  const updated = await service.assessment(read(fixed));
  assert.equal(byId(updated.report).mutation.status, 'passed');
  assert.equal(updated.decision, null);
  assert.equal((await service.review({ ...read(fixed), decision: 'approve' })).decision, 'approve');
  assert.deepEqual(await service.request(request(contract, 'fixed')), {
    ...fixed, status: 'completed',
  });
  const stress = await service.request({
    ...request(contract, 'fixed'), type: 'stress', trial_shas: [sha('direct-trial'), sha('adapter-trial')],
  });
  await consume(queue.shift());
  assert.equal((await service.assessment(read(stress))).report.outcome, 'observed');
  assert.equal((await service.history({ issue_key: 'EVO-1' })).items.length, 3);
  const restarted = createJobService({ store: createDiskStore(directory), verifier: createVerifier() });
  assert.equal((await restarted.lookup(permitted, one.job_id, true)).report.run_id, receipt.run_id);
});

test('timeout and mismatched results never become verified', async () => {
  let now = 1;
  const { service, store, queue } = setup({ now: () => now });
  const contract = await approve(service);
  const receipt = await service.request(request(contract));
  const consume = createConsumer({
    store, now: () => now, wait: async () => { now += 200_000; },
    onError: () => {},
    remote: { async submit() { throw new Error('upstream'); } },
  });
  await consume(queue.shift());
  const result = await service.assessment(read(receipt));
  assert.equal(result.status, 'timed_out');
  assert.equal(result.evidence_status, 'not_verified');
  assert.equal(result.report, null);
  await assert.rejects(service.review({ ...read(receipt), decision: 'approve' }), /not_verified/);

  const retry = await service.request({ ...request(contract), request_id: 'different' });
  const consumeMismatch = createConsumer({
    store, now: () => now,
    remote: {
      async submit() { return { ...retry, job_id: 'a'.repeat(64) }; },
      async result() { return { ...retry, status: 'completed', report: { attempt_id: receipt.attempt_id } }; },
    },
  });
  await consumeMismatch(queue.shift());
  const mismatch = await service.assessment(read(retry));
  assert.equal(mismatch.error, 'mismatched_evidence');
  assert.equal(mismatch.evidence_status, 'not_verified');
});

test('remote expires late work without executing a fixture', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'evoproof-expired-job-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = createDiskStore(directory);
  let executed = 0;
  const jobs = createJobService({
    store, runnerVersion: 'node-test', verifier: { async verify() { executed++; } },
  });
  const receipt = await jobs.submit(permitted, permitted, {
    ...fixture('weak'),
    type: 'assessment', issue_key: 'EVO-1', check_pack_version: CHECK_PACK_VERSION,
    run_id: randomUUID(), attempt_id: randomUUID(), deadline_ms: Date.now() - 10,
  });
  let result;
  for (let attempt = 0; attempt < 30; attempt++) {
    result = await jobs.lookup(permitted, receipt.job_id, true);
    if (result.status === 'timed_out') break;
    await wait(10);
  }
  assert.equal(result.status, 'timed_out');
  assert.equal(result.report, undefined);
  assert.equal(executed, 0);
});

test('remote runs bounded concurrent jobs without double-executing polled in-flight jobs', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'evoproof-concurrent-jobs-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = createDiskStore(directory);
  let active = 0;
  let peak = 0;
  const starts = new Map();
  const jobs = createJobService({
    store, runnerVersion: 'node-test', maxConcurrent: 3, maxPending: 16,
    verifier: {
      async verify(input) {
        starts.set(input.run_id, (starts.get(input.run_id) ?? 0) + 1);
        active++;
        peak = Math.max(peak, active);
        await wait(60);
        active--;
        return {
          fixture_id: input.fixture_id, base_sha: input.base_sha, candidate_sha: input.candidate_sha,
          contract_version: input.contract_version, check_pack_version: input.check_pack_version,
          checks: [{ id: 'idempotency', status: 'passed', observed: 'ok' }],
        };
      },
    },
  });
  const basePayload = {
    ...fixture('fixed'), type: 'assessment', issue_key: 'EVO-1', check_pack_version: CHECK_PACK_VERSION,
    deadline_ms: Date.now() + 30_000,
  };
  const submissions = await Promise.all(Array.from({ length: 6 }, () => {
    const id = randomUUID();
    return jobs.submit(permitted, permitted, { ...basePayload, run_id: id, attempt_id: id });
  }));
  // Poll mid-flight and resubmit first job with reordered keys; neither may duplicate execution.
  await wait(15);
  await Promise.all(submissions.map(sub => jobs.lookup(permitted, sub.job_id, false)));
  const firstPayload = {
    deadline_ms: basePayload.deadline_ms, check_pack_version: CHECK_PACK_VERSION,
    attempt_id: submissions[0].attempt_id, run_id: submissions[0].run_id,
    issue_key: 'EVO-1', type: 'assessment', contract_version: basePayload.contract_version,
    candidate_sha: basePayload.candidate_sha, base_sha: basePayload.base_sha, fixture_id: basePayload.fixture_id,
  };
  const resubmitted = await jobs.submit(permitted, permitted, firstPayload);
  assert.equal(resubmitted.job_id, submissions[0].job_id);
  for (const sub of submissions) {
    let view;
    for (let i = 0; i < 40; i++) {
      view = await jobs.lookup(permitted, sub.job_id, true);
      if (view.status === 'completed') break;
      await wait(15);
    }
    assert.equal(view.status, 'completed');
  }
  assert.equal(peak, 3);
  assert.ok([...starts.values()].every(count => count === 1));
});

test('remote recovers unfinished jobs and expires overdue jobs on restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'evoproof-recover-jobs-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = createDiskStore(directory);
  const makePersisted = (id, status, deadline_ms) => ({
    job_id: id,
    installation: permitted,
    status,
    created_at: new Date().toISOString(),
    input: {
      ...fixture('fixed'), type: 'assessment', issue_key: 'EVO-1', check_pack_version: CHECK_PACK_VERSION,
      run_id: randomUUID(), attempt_id: randomUUID(), deadline_ms,
    },
  });
  const liveId = '1'.repeat(64);
  const overdueId = '2'.repeat(64);
  await store.write(liveId, makePersisted(liveId, 'running', Date.now() + 30_000), { create: true });
  await store.write(overdueId, makePersisted(overdueId, 'queued', Date.now() - 10), { create: true });

  const executed = [];
  const restarted = createJobService({
    store, runnerVersion: 'node-test',
    verifier: {
      async verify(input) {
        executed.push(input.run_id);
        return {
          fixture_id: input.fixture_id, base_sha: input.base_sha, candidate_sha: input.candidate_sha,
          contract_version: input.contract_version, check_pack_version: input.check_pack_version,
          checks: [{ id: 'idempotency', status: 'passed', observed: 'recovered' }],
        };
      },
    },
  });
  const summary = await restarted.recover();
  assert.deepEqual(summary, { recovered: 1, expired: 1 });

  let liveView;
  for (let i = 0; i < 30; i++) {
    liveView = await restarted.lookup(permitted, liveId, true);
    if (liveView.status === 'completed') break;
    await wait(10);
  }
  assert.equal(liveView.status, 'completed');
  assert.equal(liveView.report.checks[0].observed, 'recovered');
  const overdueView = await restarted.lookup(permitted, overdueId, true);
  assert.equal(overdueView.status, 'timed_out');
  assert.equal(executed.length, 1);
});
