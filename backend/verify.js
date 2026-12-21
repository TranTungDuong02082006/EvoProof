import { execFile } from 'node:child_process';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { CHECK_PACK_VERSION, CRITERIA, FIXTURE_ID, revisionBySha } from './catalog.js';

import { PAYMENT_CHECKS, PAYMENT_FILE, PAYMENT_PACK, evaluatePaymentEvidence, paymentExpectation, validScenario } from '../contracts/scenario.js';

const exec = promisify(execFile);
export function probeCommand(directory, probe, payment) {
  if (payment) return { file: fileURLToPath(new URL('./payment-probe.mjs', import.meta.url)),
    args: ['verify-payment', directory, JSON.stringify(payment.input)] };
  return { file: fileURLToPath(new URL('./probes.js', import.meta.url)), args: [directory, probe] };
}
const guard = '    if (previous !== undefined) return previous; // evoproof:idempotency';
const unavailable = observed => ({ status: 'not_verified', observed });

async function withSnapshot(revision, mutate, callback) {
  const directory = await mkdtemp(join(tmpdir(), 'evoproof-billing-'));
  try {
    const files = { ...revision.files };
    if (mutate) files['billing.ts'] = files['billing.ts'].replace(guard, '    // guard removed for mutation check');
    await Promise.all(Object.entries(files).map(([name, contents]) =>
      writeFile(join(directory, name), contents, { flag: 'wx' })));
    await chmod(directory, 0o755);
    return await callback(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function localProbe({ directory, probe, timeoutMs, payment }) {
  const { file, args } = probeCommand(directory, probe, payment);
  const { stdout } = await exec(process.execPath, [file, ...args],
    { timeout: timeoutMs, maxBuffer: 8192, cwd: directory, env: {} });
  return JSON.parse(stdout);
}

function architecture(revision) {
  // The bundled fixture uses one domain module and literal, one-line imports.
  const imports = revision.files['billing.ts'].split('\n')
    .map((source, index) => ({ source, line: index + 1 }))
    .filter(({ source }) => /^\s*(?:import|export\s+.*\sfrom\b)/.test(source));
  for (const { source, line } of imports) {
    const target = source.match(/^\s*(?:import .*? from |import )["'](\.\/[^"']+)["'];\s*$/)?.[1];
    if (!target || !Object.hasOwn(revision.files, target.slice(2))) {
      return { ...unavailable('Unsupported or unresolved fixture import'), file: 'billing.ts', line };
    }
    if (target === './infrastructure.ts') {
      return { status: 'failed', observed: 'Domain imports infrastructure directly', file: 'billing.ts', line };
    }
  }
  return { status: 'passed', observed: 'No direct infrastructure import in the fixture domain', file: 'billing.ts' };
}

function probeStderr(stderr) {
  if (typeof stderr !== 'string') return null;
  return stderr.trim()
    .replace(/\b(authorization|proxy-authorization)\s*:[^\r\n]*/gi, '$1: [redacted]')
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [redacted]')
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1[redacted]@')
    .slice(0, 2048) || null;
}

export function createVerifier({ runProbe = localProbe, timeoutMs = 4000, onProbeError, pullSource, parallelProbes = true } = {}) {
  function probeFor({ run_id = null, attempt_id = null }) {
    async function runOne(revision, name, mutated = false, payment) {
      const started = Date.now();
      try {
        const raw = await withSnapshot(revision, mutated, directory =>
          runProbe({ directory, probe: name, timeoutMs, payment }));
        const result = payment ? evaluatePaymentEvidence(raw, payment) : raw;
        if (!['passed', 'failed'].includes(result?.status) || typeof result.observed !== 'string') {
          return { result: unavailable('Probe returned unsupported output') };
        }
        return { result: { ...result, duration_ms: Date.now() - started } };
      } catch (error) {
        const duration_ms = Date.now() - started;
        const timed_out = error?.killed === true;
        return {
          result: { ...unavailable(timed_out ? 'Probe timed out' : 'Probe could not finish'), duration_ms },
          errorEvent: {
            event: 'verifier_probe_failed', run_id, attempt_id, probe: name,
            revision_sha: revision.sha, mutated, duration_ms, timed_out,
            exit_code: Number.isInteger(error?.code) ? error.code : null,
            error_code: typeof error?.code === 'string' ? error.code : null,
            error_name: typeof error?.name === 'string' ? error.name : null,
            signal: error?.signal ?? null, stderr: probeStderr(error?.stderr),
          },
        };
      }
    }
    async function probeBatch(specs) {
      const outcomes = parallelProbes
        ? await Promise.all(specs.map(spec => runOne(...spec)))
        : await specs.reduce(async (accPromise, spec) => [...await accPromise, await runOne(...spec)], Promise.resolve([]));
      // Emit error diagnostics in deterministic check order even when probes run concurrently.
      for (const outcome of outcomes) {
        if (outcome.errorEvent) onProbeError?.(outcome.errorEvent);
      }
      return outcomes.map(outcome => outcome.result);
    }
    return { probeBatch };
  }

  function evidence(id, criterion, revision, result, extra = {}) {
    return { id, criterion, revision_sha: revision.sha, ...result, ...extra };
  }

  async function verifyPayment(input) {
    if (!pullSource || !validScenario(input.scenario)) throw new Error('Unsupported payment scenario');
    const source = await pullSource.load(input.installation_id, input.pull);
    const revision = { sha: input.candidate_sha, files: { [PAYMENT_FILE]: source } };
    const { probeBatch } = probeFor(input);
    const entries = Object.entries(PAYMENT_CHECKS);
    const results = await probeBatch(entries.map(([id]) => [revision, id, false, paymentExpectation(input.scenario, id)]));
    const checks = entries.map(([id, criterion], index) =>
      evidence(id, criterion, revision, results[index], { kind: 'behavior', file: PAYMENT_FILE }));
    return { fixture_id: 'github-payment', base_sha: input.base_sha, candidate_sha: input.candidate_sha,
      contract_version: input.contract_version, check_pack_version: PAYMENT_PACK, source_digest: input.source_digest,
      scenario_digest: input.scenario_digest, pull: input.pull, checks };
  }

  async function verify(input) {
    if (input.source_kind === 'github_pr') return verifyPayment(input);
    const { fixture_id, base_sha, candidate_sha, contract_version } = input;
    const { probeBatch } = probeFor(input);
    const base = revisionBySha(base_sha);
    const candidate = revisionBySha(candidate_sha);
    if (fixture_id !== FIXTURE_ID || !base || !candidate) throw new Error('Unsupported fixture revision');
    const [baselineSuite, candidateSuite, behavior] = await probeBatch([
      [base, 'suite'],
      [candidate, 'suite'],
      [candidate, 'idempotency'],
    ]);
    let mutation = unavailable('A green candidate and a supported guard are required');
    const markerCount = candidate.files['billing.ts'].split(guard).length - 1;
    if (candidateSuite.status === 'passed' && behavior.status === 'passed' && markerCount === 1) {
      const [mutatedSuite, witness] = await probeBatch([
        [candidate, 'suite', true],
        [candidate, 'idempotency', true],
      ]);
      if (witness.status === 'failed') {
        if (mutatedSuite.status === 'failed') {
          mutation = { status: 'passed', observed: 'Fixture tests rejected the behavior-changing mutant' };
        } else if (mutatedSuite.status === 'passed') {
          mutation = { status: 'failed', observed: 'Fixture tests passed while the independent retry probe failed' };
        } else {
          mutation = unavailable('Mutant suite did not finish');
        }
      } else {
        mutation = unavailable('Independent probe did not establish changed behavior');
      }
      mutation.witness = witness;
      mutation.mutated_suite = mutatedSuite;
    }
    const checks = [
      evidence('baseline-suite', CRITERIA.idempotency, base, baselineSuite),
      evidence('candidate-suite', CRITERIA.idempotency, candidate, candidateSuite),
      evidence('idempotency', CRITERIA.idempotency, candidate, behavior,
        { kind: behavior.status === 'failed' ? 'confirmed_defect' : 'behavior' }),
      evidence('mutation', CRITERIA.idempotency, candidate, mutation, {
        kind: mutation.status === 'failed' ? 'test_weakness' : 'test_effectiveness',
        file: 'billing.ts',
      }),
      evidence('boundary', CRITERIA.boundary, candidate, architecture(candidate), { kind: 'architecture_boundary' }),
    ];
    return { fixture_id, base_sha, candidate_sha, contract_version, check_pack_version: CHECK_PACK_VERSION, checks };
  }

  async function stress(input) {
    const { base_sha, trial_shas, contract_version } = input;
    const { probeBatch } = probeFor(input);
    const base = revisionBySha(base_sha);
    const trials = Array.isArray(trial_shas) ? trial_shas.map(revisionBySha) : [];
    if (!base || trials.length !== 2 || trials.some(trial => !trial) || trial_shas[0] === trial_shas[1]) {
      throw new Error('Two different supported trial revisions are required');
    }
    const probeResults = await probeBatch(trials.flatMap(revision => [
      [revision, 'idempotency'],
      [revision, 'backlog'],
    ]));
    const results = trials.map((revision, index) => ({
      revision_sha: revision.sha,
      changed_modules: Object.keys(revision.files).filter(file =>
        file.endsWith('.ts') && !file.endsWith('.test.ts') && base.files[file] !== revision.files[file]),
      checks: [
        evidence('baseline-behavior', CRITERIA.idempotency, revision, probeResults[index * 2]),
        evidence('backlog-acceptance', CRITERIA.backlog, revision, probeResults[index * 2 + 1]),
        evidence('boundary', CRITERIA.boundary, revision, architecture(revision)),
      ],
    }));
    return {
      base_sha, contract_version, check_pack_version: CHECK_PACK_VERSION,
      criterion: CRITERIA.backlog, trial_source: 'pre-authored',
      outcome: results.some(result => result.checks.slice(0, 2).some(check => check.status !== 'passed'))
        ? 'inconclusive' : 'observed',
      trials: results,
    };
  }

  return { verify, stress };
}
