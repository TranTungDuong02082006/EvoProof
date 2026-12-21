/*
 * System & Algorithm Bottleneck Profiler for EvoProof (Before vs After).
 *
 * Measures 6 concrete dimensions with reproducible simulated network RTTs and
 * real execution probes:
 *   1. Remote job queue concurrency (8 concurrent jobs)
 *   2. GitHub PR source resolution (80ms RTT: single cold + 4-way burst)
 *   3. 10-run PR history page load (40ms Jira RTT, 80ms Remote/GitHub RTT, 10ms KVS)
 *   4. Consumer polling latency on a realistic 650ms warm sandbox run
 *   5. Legacy billing verify() and stress() execution latency
 *   6. Algorithmic defect coverage (10 candidates including 2nd-retry bugs)
 */
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { FIXTURE_ID, revisionNamed } from '../backend/catalog.js';
import { createForgeAuthenticator } from '../backend/forge-token.js';
import { createDiskStore, createJobService } from '../backend/jobs.js';
import { createPullSource } from '../backend/pull-source.js';
import { createRemoteServer } from '../backend/server.js';
import { createVerifier, localProbe } from '../backend/verify.js';
import { evaluatePaymentEvidence, paymentExpectation, PAYMENT_CHECKS } from '../contracts/scenario.js';
import { createAssurance, createConsumer } from '../src/assurance.js';
import { acceptance } from '../test/support/pull-proof.mjs';

const appId = 'ari:cloud:ecosystem::app/ee035763-9705-4459-809a-e60f642b753d';
const installationId = 'ari:cloud:ecosystem::installation/profiler-site';
const repoSlug = 'trantungduong02082006/evoproof-payment-cloud-lab';
const repoId = 1495801824;
const prUrl = `https://github.com/${repoSlug}/pull/1`;
const baseSha = '0'.repeat(40);
const headSha = 'a'.repeat(40);
const treeSha = 'f'.repeat(40);

const safeSource = `export const createCheckout = ({ providers, selectProvider, operations }) => request => {
  let provider = operations.get(request.paymentId);
  if (provider === undefined) {
    provider = selectProvider();
    operations.set(request.paymentId, provider);
  }
  return providers[provider](request, request.paymentId);
};`;

const deleteAfterRetrySource = `export const createCheckout = ({ providers, selectProvider, operations }) => request => {
  let provider = operations.get(request.paymentId);
  if (provider === undefined) {
    provider = selectProvider();
    operations.set(request.paymentId, provider);
    return providers[provider](request, request.paymentId);
  }
  // Bug: developer cleans up operation entry after first successful retry!
  const receipt = providers[provider](request, request.paymentId);
  operations.delete(request.paymentId);
  return receipt;
};`;

const secondRetryNullSource = `export const createCheckout = ({ providers, selectProvider, operations }) => request => {
  let entry = operations.get(request.paymentId);
  if (!entry) {
    entry = { provider: selectProvider(), retries: 0 };
    operations.set(request.paymentId, entry);
    return providers[entry.provider](request, request.paymentId);
  }
  entry.retries++;
  if (entry.retries >= 2) return null;
  return providers[entry.provider](request, request.paymentId);
};`;

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'prof-key', use: 'sig', alg: 'RS256' };
function mintFit() {
  const b64 = v => Buffer.from(JSON.stringify(v)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', kid: 'prof-key', typ: 'JWT' })}.${b64({
    iss: 'forge/invocation-token', aud: appId, iat: now, nbf: now, exp: now + 3600,
    app: { id: appId, installationId },
  })}`;
  return `Bearer ${body}.${sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`;
}

const blobSha = buf => createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');

function makeGithubFetcher({ rttMs = 0, source = safeSource } = {}) {
  const buf = Buffer.from(source, 'utf8');
  const sha = blobSha(buf);
  let calls = 0;
  return {
    get calls() { return calls; },
    reset() { calls = 0; },
    async fetcher(endpoint) {
      calls++;
      if (rttMs > 0) await delay(rttMs);
      const u = new URL(endpoint);
      if (u.pathname.endsWith('/pulls/1')) {
        return Response.json({
          number: 1, state: 'open',
          base: { sha: baseSha, repo: { id: repoId } },
          head: { sha: headSha, repo: { id: repoId } },
        });
      }
      if (u.pathname.endsWith('/contents/checkout.mjs')) {
        return Response.json({
          name: 'checkout.mjs', path: 'checkout.mjs', type: 'file', encoding: 'base64',
          content: buf.toString('base64'), size: buf.length, sha,
        });
      }
      if (u.pathname.includes('/git/commits/')) return Response.json({ sha: headSha, tree: { sha: treeSha } });
      if (u.pathname.includes('/git/trees/')) {
        return Response.json({
          sha: treeSha, truncated: false,
          tree: [{ path: 'checkout.mjs', type: 'blob', mode: '100644', sha }],
        });
      }
      throw new Error(`Unexpected endpoint: ${u.pathname}`);
    },
  };
}

function pct(values, p) {
  const s = [...values].sort((a, b) => a - b);
  return Number(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)].toFixed(2));
}

// 1. Remote 8-concurrent-job workload
async function profileConcurrency() {
  const dir = await mkdtemp(join(tmpdir(), 'evoproof-prof-conc-'));
  const gh = makeGithubFetcher({ rttMs: 0 });
  const pullSource = createPullSource({ repositories: { '*': { [repoSlug]: repoId } }, fetcher: gh.fetcher, cacheMs: 30_000 });
  const verifier = createVerifier({ pullSource, runProbe: localProbe, timeoutMs: 12_000 });
  const jobs = createJobService({ store: createDiskStore(dir), verifier, runnerVersion: 'prof', maxPending: 32 });
  const server = createRemoteServer({
    authenticate: createForgeAuthenticator(appId, { fetchKeys: async () => [jwk] }),
    jobs, pullSource,
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const req = async (path, body) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: mintFit(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return res.json();
  };
  try {
    const pull = await req('/v1/pull', { url: prUrl, snapshot: true });
    const scenario = { kind: 'capture-ack-lost', provider_at_retry: 'switch', max_captures: 1, same_receipt: true, fresh_payment_provider: 'current' };
    const { scenarioDigest } = await import('../contracts/scenario.js');
    const sDigest = scenarioDigest(scenario);

    async function runOne(idx) {
      const t0 = performance.now();
      const id = `00000000-0000-4000-8000-${String(idx).padStart(12, '0')}`;
      const sub = await req('/v1/jobs', {
        run_id: id, attempt_id: id, issue_key: 'PROF-1', type: 'assessment',
        fixture_id: 'github-payment', source_kind: 'github_pr',
        base_sha: pull.base_sha, candidate_sha: pull.head_sha,
        contract_version: 'b'.repeat(64), check_pack_version: 'payment-evolution-v2',
        installation_id: installationId, deadline_ms: Date.now() + 60_000,
        pull, scenario, scenario_digest: sDigest, source_digest: 'c'.repeat(64),
      });
      while (true) {
        const res = await req(`/v1/jobs/${sub.job_id}/result`);
        if (res.status === 'completed') return performance.now() - t0;
        await delay(10);
      }
    }

    // Warm up 1
    await runOne(999);
    // 3 batches of 8 concurrent jobs (24 total)
    const latencies = [];
    const wallStart = performance.now();
    for (let b = 0; b < 3; b++) {
      const batch = await Promise.all(Array.from({ length: 8 }, (_, j) => runOne(b * 10 + j + 1)));
      latencies.push(...batch);
    }
    const wallSec = (performance.now() - wallStart) / 1000;
    return {
      jobs: latencies.length,
      p50_ms: pct(latencies, 50),
      p95_ms: pct(latencies, 95),
      max_ms: pct(latencies, 100),
      wall_ms: Number((wallSec * 1000).toFixed(1)),
      jobs_per_sec: Number((latencies.length / wallSec).toFixed(2)),
    };
  } finally {
    await new Promise(r => server.close(r));
    await rm(dir, { recursive: true, force: true });
  }
}

// 2. GitHub PR resolution (80ms simulated RTT)
async function profilePullSource() {
  const gh1 = makeGithubFetcher({ rttMs: 80 });
  const ps1 = createPullSource({ repositories: { '*': { [repoSlug]: repoId } }, fetcher: gh1.fetcher, cacheMs: 0 });
  const t0 = performance.now();
  await ps1.resolve(installationId, prUrl, true);
  const singleMs = Number((performance.now() - t0).toFixed(1));
  const singleCalls = gh1.calls;

  const ghBurst = makeGithubFetcher({ rttMs: 80 });
  const psBurst = createPullSource({ repositories: { '*': { [repoSlug]: repoId } }, fetcher: ghBurst.fetcher, cacheMs: 30_000 });
  const t1 = performance.now();
  await Promise.all(Array.from({ length: 4 }, () => psBurst.resolve(installationId, prUrl, true)));
  const burstMs = Number((performance.now() - t1).toFixed(1));
  const burstCalls = ghBurst.calls;

  return {
    simulated_github_rtt_ms: 80,
    cold_single_ms: singleMs,
    cold_single_github_calls: singleCalls,
    burst_4x_ms: burstMs,
    burst_4x_github_calls: burstCalls,
  };
}

// 3. 10-run PR history() page load (40ms Jira RTT, 80ms Remote/GitHub RTT, 10ms KVS)
async function profileHistory() {
  const kv = new Map();
  let kvsCalls = 0;
  let jiraCalls = 0;
  let pullCalls = 0;
  const store = {
    get: async k => { kvsCalls++; await delay(10); return kv.has(k) ? structuredClone(kv.get(k)) : undefined; },
    put: async (k, v) => { kvsCalls++; kv.set(k, structuredClone(v)); },
    create: async (k, v) => { kvsCalls++; if (!kv.has(k)) kv.set(k, structuredClone(v)); },
    list: async prefix => {
      kvsCalls++; await delay(10);
      return { values: [...kv.entries()].filter(([k]) => k.startsWith(prefix)).slice(0, 10).map(([, v]) => structuredClone(v)), cursor: null };
    },
  };
  const jira = {
    async issue(key) {
      jiraCalls++; await delay(40);
      return {
        id: key, key, installation_id: installationId,
        url: `https://prof.atlassian.net/browse/${key}`,
        summary: key, description: key === 'PROF-2' ? acceptance('switch') : 'Current retry',
      };
    },
    async reviewer() { return 'lead'; },
  };
  const pullTarget = {
    url: prUrl, repository: repoSlug, pr_number: 1, repository_id: repoId,
    base_sha: baseSha, head_sha: headSha, blob_sha: '1'.repeat(40), snapshot_digest: '2'.repeat(64),
  };
  const service = createAssurance({
    store, jira,
    resolvePull: async (_url, snap) => { pullCalls++; await delay(80); return snap ? pullTarget : { ...pullTarget, blob_sha: undefined, snapshot_digest: undefined }; },
    enqueue: async () => {},
  });
  const preview = await service.previewContract({ issue_key: 'PROF-1', backlog_issue_key: 'PROF-2', pull_url: prUrl });
  const contract = await service.approveContract({
    issue_key: 'PROF-1', backlog_issue_key: 'PROF-2', pull_url: prUrl,
    confirmed: true, scenario_digest: preview.scenario_digest,
  });
  for (let i = 0; i < 10; i++) {
    await service.request({ issue_key: 'PROF-1', contract_version: contract.version, request_id: `hist-${i}`, expected_head_sha: headSha });
  }
  kvsCalls = 0; jiraCalls = 0; pullCalls = 0;
  const t0 = performance.now();
  const page = await service.history({ issue_key: 'PROF-1' });
  const ms = Number((performance.now() - t0).toFixed(1));
  assert.equal(page.items.length, 10);
  return { runs_in_page: 10, duration_ms: ms, jira_calls: jiraCalls, remote_pull_calls: pullCalls, kvs_calls: kvsCalls };
}

// 4. Consumer polling latency on a realistic 650ms warm sandbox job
async function profileConsumerPolling() {
  const kv = new Map();
  const store = {
    get: async k => kv.get(k),
    put: async (k, v) => { kv.set(k, v); },
    create: async (k, v) => { if (!kv.has(k)) kv.set(k, v); },
  };
  const runId = '00000000-0000-4000-8000-000000000123';
  const attemptId = '11111111-1111-4000-8000-000000000123';
  const key = 'issue:test:run:' + runId;
  const base = revisionNamed('baseline').sha;
  const cand = revisionNamed('fixed').sha;
  await store.put(key, {
    run_id: runId, attempt_id: attemptId, issue_key: 'PROF-1', type: 'assessment',
    fixture_id: FIXTURE_ID, base_sha: base, candidate_sha: cand,
    contract_version: 'a'.repeat(64), check_pack_version: 'billing-v1',
    installation_id: installationId, deadline_ms: Date.now() + 60_000,
  });

  let submittedAt = 0;
  let resultPolls = 0;
  const simulatedJobDurationMs = 650;
  const consume = createConsumer({
    store, wait: ms => delay(ms),
    remote: {
      async submit() { submittedAt = performance.now(); return { job_id: 'a'.repeat(64), run_id: runId, attempt_id: attemptId }; },
      async result() {
        resultPolls++;
        if (performance.now() - submittedAt < simulatedJobDurationMs) return { status: 'running', run_id: runId, attempt_id: attemptId };
        return {
          status: 'completed', run_id: runId, attempt_id: attemptId,
          report: {
            run_id: runId, attempt_id: attemptId, fixture_id: FIXTURE_ID, base_sha: base, candidate_sha: cand,
            contract_version: 'a'.repeat(64), check_pack_version: 'billing-v1',
            checks: [{ id: 'idempotency', status: 'passed', observed: 'ok' }],
          },
        };
      },
    },
  });
  const t0 = performance.now();
  await consume({ key, run_id: runId });
  const totalMs = Number((performance.now() - t0).toFixed(1));
  const terminal = await store.get(`run:${runId}:terminal`);
  assert.equal(terminal.status, 'completed');
  return {
    simulated_sandbox_ms: simulatedJobDurationMs,
    consumer_total_ms: totalMs,
    polling_waste_ms: Number((totalMs - simulatedJobDurationMs).toFixed(1)),
    result_polls: resultPolls,
  };
}

// 5. Legacy billing verify() & stress()
async function profileLegacyVerifier() {
  const verifier = createVerifier();
  const base = revisionNamed('baseline').sha;
  const fixed = revisionNamed('fixed').sha;
  const t1 = revisionNamed('direct-trial').sha;
  const t2 = revisionNamed('adapter-trial').sha;
  // Warm up
  await verifier.verify({ fixture_id: FIXTURE_ID, base_sha: base, candidate_sha: fixed, contract_version: 'a'.repeat(64) });
  const vTimes = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    await verifier.verify({ fixture_id: FIXTURE_ID, base_sha: base, candidate_sha: fixed, contract_version: 'a'.repeat(64) });
    vTimes.push(performance.now() - t0);
  }
  const sTimes = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    await verifier.stress({ base_sha: base, trial_shas: [t1, t2], contract_version: 'a'.repeat(64) });
    sTimes.push(performance.now() - t0);
  }
  return { verify_fixed_p50_ms: pct(vTimes, 50), stress_p50_ms: pct(sTimes, 50) };
}

// 6. Algorithmic edge-case detection (2nd-retry deletion & 2nd-retry null receipt)
async function profileAlgorithmEdgeCases() {
  const { writeFile } = await import('node:fs/promises');
  const scenario = { kind: 'capture-ack-lost', provider_at_retry: 'switch', max_captures: 1, same_receipt: true, fresh_payment_provider: 'current' };
  async function checkSource(name, source) {
    const dir = await mkdtemp(join(tmpdir(), 'evoproof-algo-'));
    try {
      await writeFile(join(dir, 'checkout.mjs'), source, 'utf8');
      const exp = paymentExpectation(scenario, 'backlog-retry');
      const raw = await localProbe({ directory: dir, probe: 'backlog-retry', timeoutMs: 8000, payment: exp });
      const ev = evaluatePaymentEvidence(raw, exp);
      return { name, detected_bug: ev?.status === 'failed', status: ev?.status ?? 'invalid', observed: ev?.trace?.observed ?? null };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  return [
    await checkSource('C1_safe_saved_operation', safeSource),
    await checkSource('C9_delete_after_first_retry', deleteAfterRetrySource),
    await checkSource('C10_second_retry_returns_null', secondRetryNullSource),
  ];
}

const report = {
  timestamp: new Date().toISOString(),
  node: process.version,
  concurrency_8x: await profileConcurrency(),
  pull_source_80ms_rtt: await profilePullSource(),
  history_10_runs: await profileHistory(),
  consumer_650ms_job: await profileConsumerPolling(),
  legacy_billing_verifier: await profileLegacyVerifier(),
  algorithm_edge_cases: await profileAlgorithmEdgeCases(),
};

console.log(JSON.stringify(report, null, 2));
