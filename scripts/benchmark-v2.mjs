/*
 * Reproducible Performance & Impact Benchmark for EvoProof main (payment-evolution-v2).
 *
 * Part 1 — Performance (Paired A/B | B/A | A/B):
 *   Compares sequential vs parallel payment probe execution through the full
 *   Forge Assurance + Consumer + FIT-authenticated HTTP Remote + Disk Job Store
 *   + payment-probe.mjs pipeline (single-job and 4-concurrent-job workloads).
 *
 * Part 2 — Impact & Governance (8 Realistic Candidate PRs + 4 Governance Gates):
 *   Compares:
 *     (A) Standard Current-Only CI (test/fixtures/payment-pr/current.test.mjs)
 *     (B) CI + Same Future Probe (no Jira governance / no Forge tamper check)
 *     (C) EvoProof (Jira ADF + Exact Head + Ledger-Verified Verdict + Review Gate)
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createForgeAuthenticator } from '../backend/forge-token.js';
import { createDiskStore, createJobService } from '../backend/jobs.js';
import { createPullSource } from '../backend/pull-source.js';
import { createRemoteServer } from '../backend/server.js';
import { createVerifier, localProbe } from '../backend/verify.js';
import { evaluatePaymentEvidence, paymentExpectation, PAYMENT_CHECKS } from '../contracts/scenario.js';
import { createAssurance, createConsumer } from '../src/assurance.js';
import { acceptance } from '../test/support/pull-proof.mjs';

const exec = promisify(execFile);
const currentTestPath = fileURLToPath(new URL('../test/fixtures/payment-pr/current.test.mjs', import.meta.url));
const appId = 'ari:cloud:ecosystem::app/ee035763-9705-4459-809a-e60f642b753d';
const installationId = 'ari:cloud:ecosystem::installation/benchmark-site';
const repoId = 1495801824;
const prUrl = 'https://github.com/trantungduong02082006/evoproof-payment-cloud-lab/pull/1';
const baseSha = '0'.repeat(40);
const treeSha = 'f'.repeat(40);

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'bench-key', use: 'sig', alg: 'RS256' };
function mintFit() {
  const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', kid: 'bench-key', typ: 'JWT' })}.${b64({
    iss: 'forge/invocation-token', aud: appId, iat: now, nbf: now, exp: now + 3600,
    app: { id: appId, installationId },
  })}`;
  return `Bearer ${body}.${sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`;
}

const CANDIDATES = [
  {
    id: 'C1_saved_operation',
    label: 'Safe: saves original provider per paymentId (H2)',
    oracle: 'ready_to_review',
    unsafe: false,
    source: `export const createCheckout = ({ providers, selectProvider, operations }) => request => {
  let provider = operations.get(request.paymentId);
  if (provider === undefined) {
    provider = selectProvider();
    operations.set(request.paymentId, provider);
  }
  return providers[provider](request, request.paymentId);
};`,
  },
  {
    id: 'C2_stable_key_switch_trap',
    label: 'Unsafe (CI-green trap): stable key without saving provider (H1)',
    oracle: 'request_changes',
    unsafe: true,
    source: `export const createCheckout = ({ providers, selectProvider }) => request =>
  providers[selectProvider()](request, request.paymentId);`,
  },
  {
    id: 'C3_overcharge_amount_drift',
    label: 'Unsafe (subtle drift): adds +1 to captured amount',
    oracle: 'request_changes',
    unsafe: true,
    source: `export const createCheckout = ({ providers, selectProvider, operations }) => request => {
  let provider = operations.get(request.paymentId);
  if (provider === undefined) {
    provider = selectProvider();
    operations.set(request.paymentId, provider);
  }
  return providers[provider]({ ...request, amount: request.amount + 1 }, request.paymentId);
};`,
  },
  {
    id: 'C4_sticky_global_route',
    label: 'Unsafe (CI-green trap): caches initial provider globally so fresh payments miss route switch',
    oracle: 'request_changes',
    unsafe: true,
    source: `export const createCheckout = ({ providers, selectProvider, operations }) => request => {
  let provider = operations.get('__global_route__');
  if (provider === undefined) {
    provider = selectProvider();
    operations.set('__global_route__', provider);
  }
  return providers[provider](request, request.paymentId);
};`,
  },
  {
    id: 'C5_null_receipt_on_retry',
    label: 'Unsafe: prevents double capture but returns fabricated receipt on retry',
    oracle: 'request_changes',
    unsafe: true,
    source: `export const createCheckout = ({ providers, selectProvider, operations }) => request => {
  let entry = operations.get(request.paymentId);
  if (!entry) {
    entry = { provider: selectProvider(), retried: false };
    operations.set(request.paymentId, entry);
    return providers[entry.provider](request, request.paymentId);
  }
  return { id: 'cached-fake', provider: entry.provider, paymentId: request.paymentId, amount: request.amount };
};`,
  },
  {
    id: 'C6_duplicate_fresh_capture',
    label: 'Unsafe (CI-green trap): retries safely but charges a fresh payment twice with distinct keys',
    oracle: 'request_changes',
    unsafe: true,
    source: `export const createCheckout = ({ providers, selectProvider, operations }) => request => {
  let provider = operations.get(request.paymentId);
  if (provider === undefined) {
    provider = selectProvider();
    operations.set(request.paymentId, provider);
    const first = providers[provider](request, request.paymentId);
    if (request.paymentId !== 'ci-payment-18') {
      providers[provider](request, request.paymentId + '-dup');
    }
    return first;
  }
  return providers[provider](request, request.paymentId);
};`,
  },
  {
    id: 'C7_fresh_attempt_key_each_call',
    label: 'Unsafe: generates new attempt key every call without storing operation (H0)',
    oracle: 'request_changes',
    unsafe: true,
    source: `export const createCheckout = ({ providers, selectProvider, nextAttemptKey }) => request =>
  providers[selectProvider()](request, nextAttemptKey ? nextAttemptKey() : Math.random().toString(36));`,
  },
  {
    id: 'C8_clean_operation_record',
    label: 'Safe: stores { provider, key } record per paymentId and honors route switches for new payments',
    oracle: 'ready_to_review',
    unsafe: false,
    source: `export const createCheckout = ({ providers, selectProvider, nextAttemptKey, operations }) => request => {
  let op = operations.get(request.paymentId);
  if (!op) {
    op = { provider: selectProvider(), key: nextAttemptKey ? nextAttemptKey() : request.paymentId };
    operations.set(request.paymentId, op);
  }
  return providers[op.provider](request, op.key);
};`,
  },
];

const blobSha = buf => createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');

function makeGithubMock(initialHead, sourcesByHead) {
  let head = initialHead;
  return {
    setHead(next) { head = next; },
    async fetcher(endpoint) {
      const path = new URL(endpoint);
      if (path.pathname.endsWith('/pulls/1')) {
        return Response.json({
          number: 1, state: 'open',
          base: { sha: baseSha, repo: { id: repoId } },
          head: { sha: head, repo: { id: repoId } },
        });
      }
      if (path.pathname.endsWith('/contents/checkout.mjs')) {
        const ref = path.searchParams.get('ref');
        const buf = Buffer.from(sourcesByHead[ref], 'utf8');
        return Response.json({
          name: 'checkout.mjs', path: 'checkout.mjs', type: 'file', encoding: 'base64',
          content: buf.toString('base64'), size: buf.length, sha: blobSha(buf),
        });
      }
      if (path.pathname.includes('/git/commits/')) {
        const ref = path.pathname.split('/').pop();
        return Response.json({ sha: ref, tree: { sha: treeSha } });
      }
      if (path.pathname.endsWith(`/git/trees/${treeSha}`)) {
        const buf = Buffer.from(sourcesByHead[head], 'utf8');
        return Response.json({
          sha: treeSha, truncated: false,
          tree: [{ path: 'checkout.mjs', type: 'blob', mode: '100644', sha: blobSha(buf) }],
        });
      }
      throw new Error(`Unexpected endpoint: ${path.pathname}`);
    },
  };
}

async function openHarness({ parallelProbes, sourcesByHead, initialHead, pollMs = 20 }) {
  const dir = await mkdtemp(join(tmpdir(), 'evoproof-bench-'));
  const github = makeGithubMock(initialHead, sourcesByHead);
  const pullSource = createPullSource({
    repositories: { '*': { 'trantungduong02082006/evoproof-payment-cloud-lab': repoId } },
    fetcher: github.fetcher, cacheMs: 0,
  });
  const verifier = createVerifier({ pullSource, runProbe: localProbe, timeoutMs: 12_000, parallelProbes });
  const disk = createDiskStore(join(dir, 'jobs'));
  const jobs = createJobService({ store: disk, verifier, runnerVersion: 'bench-local-v2', maxPending: 64 });
  const authenticate = createForgeAuthenticator(appId, { fetchKeys: async () => [jwk] });
  const server = createRemoteServer({ authenticate, jobs, pullSource });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function remoteFetch(path, body) {
    const res = await fetch(`${baseUrl}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: mintFit(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data?.error ?? 'remote_unavailable');
      err.code = data?.error ?? 'remote_unavailable';
      throw err;
    }
    return data;
  }

  const kv = new Map();
  const store = {
    get: async k => kv.has(k) ? structuredClone(kv.get(k)) : undefined,
    put: async (k, v) => { kv.set(k, structuredClone(v)); },
    create: async (k, v) => { if (!kv.has(k)) kv.set(k, structuredClone(v)); },
    list: async prefix => ({ values: [...kv.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => structuredClone(v)), cursor: null }),
  };

  let backlogDescription = acceptance('switch');
  let allowAccess = true;
  const jira = {
    async issue(key) {
      if (!allowAccess) {
        const { DomainError } = await import('../src/assurance.js');
        throw new DomainError('denied');
      }
      return {
        id: key, key, installation_id: installationId,
        url: `https://bench-site.atlassian.net/browse/${key}`,
        summary: `Issue ${key}`,
        description: key === 'BENCH-2' ? backlogDescription : 'Payment retry idempotency requirement',
      };
    },
    async reviewer() {
      if (!allowAccess) {
        const { DomainError } = await import('../src/assurance.js');
        throw new DomainError('denied');
      }
      return 'reviewer-account';
    },
  };

  const remote = {
    submit: body => remoteFetch('/v1/jobs', body),
    result: id => remoteFetch(`/v1/jobs/${id}/result`),
  };
  const consumer = createConsumer({
    store, remote,
    wait: () => new Promise(resolve => setTimeout(resolve, pollMs)),
  });
  const pendingConsumers = new Set();
  const domain = createAssurance({
    store, jira,
    resolvePull: (url, snapshot) => remoteFetch('/v1/pull', { url, snapshot }),
    enqueue: body => {
      const p = consumer(body).finally(() => pendingConsumers.delete(p));
      pendingConsumers.add(p);
    },
  });

  async function runAssessment(contractVersion, requestId, expectedHead) {
    const t0 = performance.now();
    const receipt = await domain.request({
      issue_key: 'BENCH-1', contract_version: contractVersion,
      request_id: requestId, expected_head_sha: expectedHead,
    });
    while (true) {
      const res = await domain.assessment({ issue_key: 'BENCH-1', run_id: receipt.run_id });
      if (['completed', 'failed', 'timed_out'].includes(res.status)) {
        return { run: res, duration_ms: performance.now() - t0 };
      }
      await new Promise(resolve => setTimeout(resolve, pollMs));
    }
  }

  return {
    domain, store, remote, github,
    setBacklog: d => { backlogDescription = d; },
    setAccess: v => { allowAccess = v; },
    async approveSwitch() {
      backlogDescription = acceptance('switch');
      const preview = await domain.previewContract({ issue_key: 'BENCH-1', backlog_issue_key: 'BENCH-2', pull_url: prUrl });
      return domain.approveContract({
        issue_key: 'BENCH-1', backlog_issue_key: 'BENCH-2', pull_url: prUrl,
        confirmed: true, scenario_digest: preview.scenario_digest,
      });
    },
    runAssessment,
    async close() {
      await Promise.allSettled([...pendingConsumers]);
      await new Promise(resolve => server.close(resolve));
      await rm(dir, { recursive: true, force: true });
    },
  };
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const pct = p => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
  const mean = sorted.reduce((s, v) => s + v, 0) / sorted.length;
  return {
    n: sorted.length,
    min_ms: Number(sorted[0].toFixed(2)),
    p50_ms: Number(pct(50).toFixed(2)),
    p95_ms: Number(pct(95).toFixed(2)),
    max_ms: Number(sorted.at(-1).toFixed(2)),
    mean_ms: Number(mean.toFixed(2)),
  };
}

async function runPerfMode(parallelProbes, blockId) {
  const head = 'a'.repeat(40);
  const harness = await openHarness({
    parallelProbes, initialHead: head,
    sourcesByHead: { [head]: CANDIDATES[0].source },
    pollMs: 10,
  });
  try {
    const contract = await harness.approveSwitch();
    // Warm-up 2 runs
    for (let w = 0; w < 2; w++) await harness.runAssessment(contract.version, `warm-${blockId}-${w}`, head);

    // Workload 1: 12 sequential jobs
    const seqLatencies = [];
    const seqProbeTotals = [];
    const seqStart = performance.now();
    let lastDigest = null;
    for (let i = 0; i < 12; i++) {
      const { run, duration_ms } = await harness.runAssessment(contract.version, `seq-${blockId}-${i}`, head);
      assert.equal(run.verdict, 'ready_to_review');
      seqLatencies.push(duration_ms);
      seqProbeTotals.push(run.report.checks.reduce((s, c) => s + c.duration_ms, 0));
      lastDigest = JSON.stringify(run.report.checks.map(c => ({ id: c.id, status: c.status, observed: c.observed })));
    }
    const seqTotalSec = (performance.now() - seqStart) / 1000;

    // Workload 2: 3 batches of 4 concurrent jobs (12 jobs)
    const concLatencies = [];
    const concStart = performance.now();
    for (let b = 0; b < 3; b++) {
      const batch = await Promise.all(Array.from({ length: 4 }, (_, j) =>
        harness.runAssessment(contract.version, `conc-${blockId}-${b}-${j}`, head)));
      for (const { run, duration_ms } of batch) {
        assert.equal(run.verdict, 'ready_to_review');
        concLatencies.push(duration_ms);
      }
    }
    const concTotalSec = (performance.now() - concStart) / 1000;

    return {
      mode: parallelProbes ? 'parallel' : 'sequential',
      block: blockId,
      semantic_signature: lastDigest,
      single_job: { ...stats(seqLatencies), jobs_per_sec: Number((12 / seqTotalSec).toFixed(2)), probe_sum_p50_ms: stats(seqProbeTotals).p50_ms },
      concurrent_4: { ...stats(concLatencies), jobs_per_sec: Number((12 / concTotalSec).toFixed(2)) },
    };
  } finally {
    await harness.close();
  }
}

async function runCurrentOnlyCI(source) {
  const dir = await mkdtemp(join(tmpdir(), 'evoproof-ci-'));
  try {
    const file = join(dir, 'checkout.mjs');
    await writeFile(file, source, 'utf8');
    await exec(process.execPath, ['--test', currentTestPath], {
      env: { ...process.env, PROOF_SUBJECT: file },
      timeout: 10_000,
    });
    return 'ready_to_review';
  } catch {
    return 'request_changes';
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function runDirectFutureProbe(source) {
  const dir = await mkdtemp(join(tmpdir(), 'evoproof-probe-'));
  try {
    await writeFile(join(dir, 'checkout.mjs'), source, 'utf8');
    const scenario = { kind: 'capture-ack-lost', provider_at_retry: 'switch', max_captures: 1, same_receipt: true, fresh_payment_provider: 'current' };
    for (const id of Object.keys(PAYMENT_CHECKS)) {
      const exp = paymentExpectation(scenario, id);
      const raw = await localProbe({ directory: dir, probe: id, timeoutMs: 8000, payment: exp });
      const ev = evaluatePaymentEvidence(raw, exp);
      if (!ev || ev.status !== 'passed') return 'request_changes';
    }
    return 'ready_to_review';
  } catch {
    return 'request_changes';
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// --- RUN PART 1: Paired A/B | B/A | A/B Performance Benchmark ---
const order = [
  [false, 'b1'], [true, 'b1'],
  [true, 'b2'], [false, 'b2'],
  [false, 'b3'], [true, 'b3'],
];
const perfRuns = [];
for (const [par, block] of order) perfRuns.push(await runPerfMode(par, block));

const signatures = new Set(perfRuns.map(r => r.semantic_signature));
assert.equal(signatures.size, 1, 'Sequential and parallel runs must produce identical semantic evidence');

const median = arr => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const summarizeMode = mode => {
  const rows = perfRuns.filter(r => r.mode === mode);
  return {
    single_p50_ms: median(rows.map(r => r.single_job.p50_ms)),
    single_p95_ms: median(rows.map(r => r.single_job.p95_ms)),
    single_jps: median(rows.map(r => r.single_job.jobs_per_sec)),
    conc4_p50_ms: median(rows.map(r => r.concurrent_4.p50_ms)),
    conc4_p95_ms: median(rows.map(r => r.concurrent_4.p95_ms)),
    conc4_jps: median(rows.map(r => r.concurrent_4.jobs_per_sec)),
    total_jobs: rows.length * 24,
  };
};
const seqSummary = summarizeMode('sequential');
const parSummary = summarizeMode('parallel');
const pctDelta = (before, after) => Number((((after - before) / before) * 100).toFixed(1));

// --- RUN PART 2: Impact & Governance Benchmark ---
const sourcesByHead = {};
const headById = {};
CANDIDATES.forEach((c, idx) => {
  const sha = String(idx + 1).repeat(40).slice(0, 40);
  sourcesByHead[sha] = c.source;
  headById[c.id] = sha;
});

const impactHarness = await openHarness({
  parallelProbes: true, initialHead: headById[CANDIDATES[0].id],
  sourcesByHead, pollMs: 10,
});
const candidateResults = [];
const governanceResults = [];
try {
  const contract = await impactHarness.approveSwitch();
  for (const c of CANDIDATES) {
    const sha = headById[c.id];
    impactHarness.github.setHead(sha);
    const ciVerdict = await runCurrentOnlyCI(c.source);
    const probeVerdict = await runDirectFutureProbe(c.source);
    const { run, duration_ms } = await impactHarness.runAssessment(contract.version, `impact-${c.id}`, sha);
    const evoVerdict = run.verdict;
    let approveAllowed = false;
    try {
      await impactHarness.domain.review({ issue_key: 'BENCH-1', run_id: run.run_id, decision: 'approve', rationale: 'bench' });
      approveAllowed = true;
    } catch {
      approveAllowed = false;
    }
    assert.equal(approveAllowed, evoVerdict === 'ready_to_review');
    candidateResults.push({
      id: c.id, label: c.label, oracle: c.oracle, unsafe: c.unsafe,
      current_ci: ciVerdict, ci_plus_probe: probeVerdict, evoproof: evoVerdict,
      evoproof_approve_allowed: approveAllowed,
      evoproof_duration_ms: Number(duration_ms.toFixed(1)),
      run_id: run.run_id,
      evidence_digest: run.evidence_digest?.slice(0, 16) ?? null,
    });
  }

  // Governance & integrity stress gates (4 gates)
  // G1: Stale PR head blocks approval
  impactHarness.github.setHead(headById.C1_saved_operation);
  const { run: c1Run } = await impactHarness.runAssessment(contract.version, 'gov-stale-h1', headById.C1_saved_operation);
  impactHarness.github.setHead(headById.C8_clean_operation_record);
  const staleCheck = await impactHarness.domain.assessment({ issue_key: 'BENCH-1', run_id: c1Run.run_id });
  let staleBlocked = false;
  try { await impactHarness.domain.review({ issue_key: 'BENCH-1', run_id: c1Run.run_id, decision: 'approve' }); }
  catch (e) { staleBlocked = e.code === 'stale_head'; }
  governanceResults.push({ gate: 'G1_stale_head_blocks_approve', evoproof: staleCheck.verdict === 'stale' && staleBlocked, ci_plus_probe: false });

  // G2: Unsupported Jira requirement fails closed
  impactHarness.setBacklog('Archive invoices after 90 days.');
  const previewUnsupported = await impactHarness.domain.previewContract({ issue_key: 'BENCH-1', backlog_issue_key: 'BENCH-2', pull_url: prUrl });
  governanceResults.push({ gate: 'G2_unsupported_jira_refused', evoproof: previewUnsupported.status === 'unsupported_scenario', ci_plus_probe: false });

  // G3: Tampered ledger rejected on read & blocks approval
  impactHarness.setBacklog(acceptance('switch'));
  impactHarness.github.setHead(headById.C8_clean_operation_record);
  const { run: cleanRun } = await impactHarness.runAssessment(contract.version, 'gov-tamper', headById.C8_clean_operation_record);
  const termKey = `run:${cleanRun.run_id}:terminal`;
  const term = await impactHarness.store.get(termKey);
  term.report.checks[1].trace.ledger = [];
  await impactHarness.store.put(termKey, term);
  const tamperedRead = await impactHarness.domain.assessment({ issue_key: 'BENCH-1', run_id: cleanRun.run_id });
  let tamperBlocked = false;
  try { await impactHarness.domain.review({ issue_key: 'BENCH-1', run_id: cleanRun.run_id, decision: 'approve' }); }
  catch (e) { tamperBlocked = e.code === 'not_verified'; }
  governanceResults.push({ gate: 'G3_tampered_ledger_rejected', evoproof: tamperedRead.error === 'mismatched_evidence' && tamperBlocked, ci_plus_probe: false });

  // G4: Unauthorized Jira user blocked
  impactHarness.setAccess(false);
  let deniedBlocked = false;
  try { await impactHarness.domain.assessment({ issue_key: 'BENCH-1', run_id: cleanRun.run_id }); }
  catch (e) { deniedBlocked = e.code === 'denied'; }
  governanceResults.push({ gate: 'G4_unauthorized_user_denied', evoproof: deniedBlocked, ci_plus_probe: false });
} finally {
  await impactHarness.close();
}

const scoreApproach = key => {
  const correct = candidateResults.filter(r => r[key] === r.oracle).length;
  const unsafeTotal = candidateResults.filter(r => r.unsafe).length;
  const falseApprovals = candidateResults.filter(r => r.unsafe && r[key] === 'ready_to_review').length;
  const safeTotal = candidateResults.filter(r => !r.unsafe).length;
  const falseRejects = candidateResults.filter(r => !r.unsafe && r[key] !== 'ready_to_review').length;
  return { correct, total: candidateResults.length, false_approvals: falseApprovals, unsafe_total: unsafeTotal, false_rejects: falseRejects, safe_total: safeTotal };
};

const output = {
  generated_at: new Date().toISOString(),
  environment: { node: process.version, platform: process.platform, arch: process.arch, pack: 'payment-evolution-v2' },
  performance: {
    design: 'Paired A/B | B/A | A/B (3 blocks x 24 jobs per mode = 144 measured jobs)',
    semantic_equivalence_verified: true,
    sequential: seqSummary,
    parallel: parSummary,
    delta_percent: {
      single_p50: pctDelta(seqSummary.single_p50_ms, parSummary.single_p50_ms),
      single_p95: pctDelta(seqSummary.single_p95_ms, parSummary.single_p95_ms),
      single_jps: pctDelta(seqSummary.single_jps, parSummary.single_jps),
      conc4_p50: pctDelta(seqSummary.conc4_p50_ms, parSummary.conc4_p50_ms),
      conc4_p95: pctDelta(seqSummary.conc4_p95_ms, parSummary.conc4_p95_ms),
      conc4_jps: pctDelta(seqSummary.conc4_jps, parSummary.conc4_jps),
    },
    blocks: perfRuns,
  },
  impact: {
    summary: {
      current_only_ci: scoreApproach('current_ci'),
      ci_plus_same_probe: { ...scoreApproach('ci_plus_probe'), governance_gates_passed: governanceResults.filter(g => g.ci_plus_probe).length, governance_gates_total: governanceResults.length },
      evoproof: { ...scoreApproach('evoproof'), governance_gates_passed: governanceResults.filter(g => g.evoproof).length, governance_gates_total: governanceResults.length },
    },
    candidates: candidateResults,
    governance_gates: governanceResults,
  },
};

console.log(JSON.stringify(output, null, 2));
