import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CHECK_PACK_VERSION, FIXTURE_ID, revisionBySha } from './catalog.js';

import { PAYMENT_PACK, scenarioDigest, validPull, validScenario } from '../contracts/scenario.js';

export class RequestError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function validateWork(input) {
  if (!input || !['assessment', 'stress'].includes(input.type) ||
      !Number.isSafeInteger(input.deadline_ms) || input.deadline_ms <= 0 ||
      input.deadline_ms > Date.now() + 5 * 60_000 ||
      !/^[0-9a-f-]{36}$/.test(input.run_id) ||
      !/^[0-9a-f-]{36}$/.test(input.attempt_id) ||
      !/^[A-Z][A-Z0-9_]*-\d+$/.test(input.issue_key) ||
      !/^[a-f0-9]{64}$/.test(input.contract_version) ||
      !['catalog', 'github_pr'].includes(input.source_kind ?? 'catalog')) {
    throw new RequestError(400, 'invalid_input');
  }
  if (input.source_kind === 'github_pr') {
    const { run_id, attempt_id, issue_key, type, fixture_id, base_sha, candidate_sha, contract_version,
      check_pack_version, deadline_ms, pull, scenario, scenario_digest, source_digest } = input;
    if (type !== 'assessment' || fixture_id !== 'github-payment' || check_pack_version !== PAYMENT_PACK ||
        !validPull(pull, true) || base_sha !== pull.base_sha || candidate_sha !== pull.head_sha ||
        !validScenario(scenario) || scenarioDigest(scenario) !== scenario_digest ||
        !/^[a-f0-9]{64}$/.test(source_digest)) throw new RequestError(422, 'invalid_scope');
    return { run_id, attempt_id, issue_key, type, fixture_id, base_sha, candidate_sha, contract_version,
      check_pack_version, deadline_ms, pull, scenario, scenario_digest, source_digest, source_kind: 'github_pr' };
  }
  if (input.fixture_id !== FIXTURE_ID || input.check_pack_version !== CHECK_PACK_VERSION) {
    throw new RequestError(400, 'invalid_input');
  }
  if (!revisionBySha(input.base_sha) || !revisionBySha(input.candidate_sha)) {
    throw new RequestError(422, 'unsupported_revision');
  }
  if (input.type === 'stress' && (!Array.isArray(input.trial_shas) ||
      input.trial_shas.length !== 2 || input.trial_shas[0] === input.trial_shas[1] ||
      input.trial_shas.some(sha => !revisionBySha(sha)))) {
    throw new RequestError(422, 'unsupported_revision');
  }
  const { run_id, attempt_id, issue_key, type, fixture_id, base_sha, candidate_sha,
    contract_version, check_pack_version, deadline_ms } = input;
  return {
    run_id, attempt_id, issue_key, type, fixture_id, base_sha, candidate_sha,
    contract_version, check_pack_version, deadline_ms,
    ...(type === 'stress' ? { trial_shas: [...input.trial_shas] } : {}),
  };
}

export function createDiskStore(directory) {
  const ready = mkdir(directory, { recursive: true, mode: 0o700 });
  const path = id => join(directory, `${id}.json`);
  return {
    async get(id) {
      await ready;
      try {
        return JSON.parse(await readFile(path(id), 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') return undefined;
        throw error;
      }
    },
    async write(id, value, { create = false } = {}) {
      await ready;
      const temporary = path(randomUUID());
      try {
        await writeFile(temporary, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
        if (create) await link(temporary, path(id));
        else await rename(temporary, path(id));
        return true;
      } catch (error) {
        if (create && error.code === 'EEXIST') return false;
        throw error;
      } finally {
        await rm(temporary, { force: true });
      }
    },
  };
}

const activeStates = new Set(['queued', 'running']);
const hash = text => createHash('sha256').update(text).digest('hex');
const stamp = () => new Date().toISOString();

export function createJobService({ store, verifier, runnerVersion, onError = console.error, maxPending = 16 }) {
  const pending = new Map();
  let busy = false;

  function schedule(job) {
    if (!activeStates.has(job.status) || pending.has(job.job_id) || pending.size >= maxPending) return;
    pending.set(job.job_id, job);
    void drain();
  }

  async function drain() {
    if (busy) return;
    busy = true;
    try {
      for (const job of pending.values()) {
        try {
          const persisted = await store.get(job.job_id);
          if (!persisted || !activeStates.has(persisted.status)) continue;
          if (Date.now() >= persisted.input.deadline_ms) {
            await store.write(job.job_id, {
              ...persisted, status: 'timed_out', error: 'timeout', finished_at: stamp(),
            });
            continue;
          }
          const running = { ...persisted, status: 'running', started_at: stamp() };
          await store.write(job.job_id, running);
          let terminal;
          try {
            const report = job.input.type === 'stress'
              ? await verifier.stress(job.input)
              : await verifier.verify({ ...job.input, installation_id: running.installation });
            terminal = {
              ...running, status: 'completed',
              report: {
                ...report, run_id: job.input.run_id, attempt_id: job.input.attempt_id,
                runner_version: runnerVersion,
              },
            };
          } catch (error) {
            onError('Verification did not finish', { run_id: running.input.run_id,
              attempt_id: running.input.attempt_id, code: error?.code, name: error?.name });
            terminal = { ...running, status: 'failed', error: 'verification_failed' };
          }
          if (Date.now() >= running.input.deadline_ms) {
            terminal = { ...running, status: 'timed_out', error: 'timeout' };
          }
          await store.write(job.job_id, { ...terminal, finished_at: stamp() });
        } catch (error) {
          onError('Failed to persist job state', { job_id: job.job_id, code: error.code });
        } finally {
          pending.delete(job.job_id);
        }
      }
    } finally {
      busy = false;
    }
  }

  const view = ({ job_id, status, input, created_at, started_at, finished_at, error }) => ({
    job_id, status, run_id: input.run_id, attempt_id: input.attempt_id,
    created_at, started_at, finished_at, error,
  });

  async function submit(installation, expectedInstallation, raw) {
    if (installation !== expectedInstallation) throw new RequestError(403, 'denied');
    const input = validateWork(raw);
    const id = hash(JSON.stringify([installation, input.attempt_id]));
    const existing = await store.get(id);
    if (!existing && pending.size >= maxPending) throw new RequestError(503, 'unavailable');
    const now = stamp();
    const job = {
      job_id: id, installation, input, status: 'queued', created_at: now,
    };
    const actual = existing ?? (await store.write(id, job, { create: true }) ? job : await store.get(id));
    if (JSON.stringify(actual.input) !== JSON.stringify(input)) throw new RequestError(409, 'request_conflict');
    schedule(actual);
    return view(actual);
  }

  async function lookup(installation, id, includeResult = false) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new RequestError(404, 'not_found');
    const job = await store.get(id);
    if (!job || job.installation !== installation) throw new RequestError(404, 'not_found');
    schedule(job);
    return includeResult ? { ...view(job), report: job.report } : view(job);
  }

  return { submit, lookup };
}
