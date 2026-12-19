/*
 * Real Containerized Sandbox Concurrency & Sizing Benchmark.
 *
 * Uses the exact production createSandboxProbe() isolation flags and pinned
 * Node 24 OCI image digest:
 *   --pull=never --network=none --read-only --cap-drop=ALL
 *   --security-opt=no-new-privileges=true --memory=128m --cpus=1
 *   --pids-limit=32 --user=65534:65534
 *
 * Defaults to --runtime=runsc (gVisor on Azure Linux VM). Pass --runtime=runc
 * on local macOS Docker Desktop (explicitly recorded in the JSON output).
 *
 * Measures:
 *   1. Single-job containerized latency: parallelProbes=false vs parallelProbes=true
 *   2. 8-concurrent-job containerized sweep: maxConcurrent = 1 vs 2 vs 4
 */
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { createForgeAuthenticator } from '../backend/forge-token.js';
import { createDiskStore, createJobService } from '../backend/jobs.js';
import { createPullSource } from '../backend/pull-source.js';
import { createSandboxProbe } from '../backend/sandbox.js';
import { createRemoteServer } from '../backend/server.js';
import { createVerifier } from '../backend/verify.js';
import { scenarioDigest } from '../contracts/scenario.js';

const args = new Map(process.argv.slice(2).map(arg => {
  const [k, v] = arg.replace(/^--/, '').split('=');
  return [k, v ?? 'true'];
}));
const runtime = args.get('runtime') ?? process.env.EVO_SANDBOX_RUNTIME ?? 'runsc';
const image = args.get('image') ?? process.env.EVO_VERIFIER_IMAGE ??
  'node@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f';

const appId = 'ari:cloud:ecosystem::app/ee035763-9705-4459-809a-e60f642b753d';
const installationId = 'ari:cloud:ecosystem::installation/sandbox-bench';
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

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'sb-key', use: 'sig', alg: 'RS256' };
function mintFit() {
  const b64 = v => Buffer.from(JSON.stringify(v)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', kid: 'sb-key', typ: 'JWT' })}.${b64({
    iss: 'forge/invocation-token', aud: appId, iat: now, nbf: now, exp: now + 3600,
    app: { id: appId, installationId },
  })}`;
  return `Bearer ${body}.${sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`;
}

const buf = Buffer.from(safeSource, 'utf8');
const blob = createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');

async function fetcher(endpoint) {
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
      content: buf.toString('base64'), size: buf.length, sha: blob,
    });
  }
  if (u.pathname.includes('/git/commits/')) return Response.json({ sha: headSha, tree: { sha: treeSha } });
  if (u.pathname.includes('/git/trees/')) {
    return Response.json({
      sha: treeSha, truncated: false,
      tree: [{ path: 'checkout.mjs', type: 'blob', mode: '100644', sha: blob }],
    });
  }
  throw new Error(`Unexpected endpoint: ${u.pathname}`);
}

const pct = (values, p) => {
  const s = [...values].sort((a, b) => a - b);
  return Number(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)].toFixed(1));
};

async function runScenario({ parallelProbes, maxConcurrent, jobsPerBatch, batches }) {
  const dir = await mkdtemp(join(tmpdir(), 'evoproof-sb-bench-'));
  await chmod(dir, 0o755);
  const pullSource = createPullSource({ repositories: { '*': { [repoSlug]: repoId } }, fetcher, cacheMs: 60_000 });
  const runProbe = createSandboxProbe(image, { runtime });
  const verifier = createVerifier({ pullSource, runProbe, timeoutMs: 20_000, parallelProbes });
  const jobs = createJobService({ store: createDiskStore(dir), verifier, runnerVersion: image, maxPending: 32, maxConcurrent });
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
    const sDigest = scenarioDigest(scenario);

    async function runOne(idx) {
      const t0 = performance.now();
      const id = `00000000-0000-4000-8000-${String(idx).padStart(12, '0')}`;
      const sub = await req('/v1/jobs', {
        run_id: id, attempt_id: id, issue_key: 'SB-1', type: 'assessment',
        fixture_id: 'github-payment', source_kind: 'github_pr',
        base_sha: pull.base_sha, candidate_sha: pull.head_sha,
        contract_version: 'b'.repeat(64), check_pack_version: 'payment-evolution-v2',
        installation_id: installationId, deadline_ms: Date.now() + 90_000,
        pull, scenario, scenario_digest: sDigest, source_digest: 'c'.repeat(64),
      });
      while (true) {
        const res = await req(`/v1/jobs/${sub.job_id}/result`);
        if (['completed', 'failed', 'timed_out'].includes(res.status)) {
          assert.equal(res.status, 'completed', `Job ${id} ended with ${res.status}/${res.error}`);
          assert.equal(res.report.checks.every(c => c.status === 'passed'), true, `Checks failed for ${id}`);
          return performance.now() - t0;
        }
        await delay(25);
      }
    }

    // Warm-up 1 job (2 real containers)
    await runOne(9000);

    const latencies = [];
    const wallStart = performance.now();
    for (let b = 0; b < batches; b++) {
      const batch = await Promise.all(Array.from({ length: jobsPerBatch }, (_, j) => runOne(b * 100 + j + 1)));
      latencies.push(...batch);
    }
    const wallMs = performance.now() - wallStart;
    return {
      parallelProbes, maxConcurrent, jobs: latencies.length, containers_executed: latencies.length * 2,
      p50_ms: pct(latencies, 50), p95_ms: pct(latencies, 95), max_ms: pct(latencies, 100),
      wall_ms: Number(wallMs.toFixed(1)),
      jobs_per_sec: Number((latencies.length / (wallMs / 1000)).toFixed(2)),
    };
  } finally {
    await new Promise(r => server.close(r));
    await rm(dir, { recursive: true, force: true });
  }
}

const singleSeq = await runScenario({ parallelProbes: false, maxConcurrent: 1, jobsPerBatch: 1, batches: 4 });
const singlePar = await runScenario({ parallelProbes: true, maxConcurrent: 1, jobsPerBatch: 1, batches: 4 });
const conc1 = await runScenario({ parallelProbes: true, maxConcurrent: 1, jobsPerBatch: 8, batches: 1 });
const conc2 = await runScenario({ parallelProbes: true, maxConcurrent: 2, jobsPerBatch: 8, batches: 1 });
const conc4 = await runScenario({ parallelProbes: true, maxConcurrent: 4, jobsPerBatch: 8, batches: 1 });

const delta = (a, b) => Number((((b - a) / a) * 100).toFixed(1));
const output = {
  timestamp: new Date().toISOString(),
  environment: { node: process.version, platform: process.platform, arch: process.arch, cpus: availableParallelism(), runtime, image },
  single_job_probe_parallelism: {
    sequential: singleSeq,
    parallel: singlePar,
    p50_delta_pct: delta(singleSeq.p50_ms, singlePar.p50_ms),
    p95_delta_pct: delta(singleSeq.p95_ms, singlePar.p95_ms),
  },
  concurrent_8_jobs_sizing: {
    maxConcurrent_1: conc1,
    maxConcurrent_2: conc2,
    maxConcurrent_4: conc4,
    speedup_1_to_2: { p95_delta_pct: delta(conc1.p95_ms, conc2.p95_ms), jps_delta_pct: delta(conc1.jobs_per_sec, conc2.jobs_per_sec) },
    speedup_1_to_4: { p95_delta_pct: delta(conc1.p95_ms, conc4.p95_ms), jps_delta_pct: delta(conc1.jobs_per_sec, conc4.jobs_per_sec) },
  },
};

console.log(JSON.stringify(output, null, 2));
