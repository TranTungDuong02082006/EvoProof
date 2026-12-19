import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createDiskStore, createJobService } from '../../backend/jobs.js';
import { createPullSource } from '../../backend/pull-source.js';
import { createRemoteServer } from '../../backend/server.js';
import { createVerifier } from '../../backend/verify.js';
import { parsePullUrl } from '../../contracts/scenario.js';
import { createAssurance, createConsumer, DomainError } from '../../src/assurance.js';

export function acceptance(route) {
  const lines = ['Scenario: capture-ack-lost', `Provider at retry: ${route}`, 'Max captures: 1',
    'Same receipt: true', 'Fresh payment provider: current'];
  return { type: 'doc', version: 1, content: lines.map(text => ({
    type: 'paragraph', content: [{ type: 'text', text }],
  })) };
}

export async function openProof({ url: enteredUrl, repositoryId, token, fetcher, runProbe, onProbeError, onUpstreamError }) {
  const installation_id = 'proof-installation';
  const { repository, url } = parsePullUrl(enteredUrl);
  const pullSource = createPullSource({ repositories: { [installation_id]: { [repository]: repositoryId } }, token, fetcher, onUpstreamError });
  const directory = await mkdtemp(join(tmpdir(), 'evoproof-pull-'));
  const verifier = createVerifier({ pullSource, runProbe, onProbeError, onUpstreamError });
  const jobs = createJobService({ store: createDiskStore(directory), verifier, runnerVersion: `local.node.${process.version}` });
  const server = createRemoteServer({ authenticate: async () => installation_id, jobs, pullSource });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  async function call(path, body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new DomainError(result.error);
    return result;
  }

  const remote = { submit: body => call('/v1/jobs', body), result: id => call(`/v1/jobs/${id}/result`) };
  const memory = new Map();
  const store = {
    get: async key => structuredClone(memory.get(key)),
    put: async (key, value) => { memory.set(key, structuredClone(value)); },
    create: async (key, value) => { if (!memory.has(key)) memory.set(key, structuredClone(value)); },
    list: async prefix => ({
      values: [...memory.entries()].filter(([key]) => key.startsWith(prefix)).map(([, value]) => structuredClone(value)),
      cursor: null,
    }),
  };
  let description = acceptance('keep');
  let denied = false;
  const jira = {
    async issue(key) {
      if (denied) throw new DomainError('denied');
      return { key, id: key, installation_id, summary: key, url: `https://proof.example.invalid/browse/${key}`,
        description: key === 'PROOF-2' ? description : 'A retry captures the payment once and preserves the receipt.' };
    },
    reviewer: async () => 'proof-reviewer',
  };
  const consumer = createConsumer({ store, remote, wait: duration => wait(Math.min(duration, 100)) });
  const tasks = new Map();
  const domain = createAssurance({ store, jira, enqueue: async job => { tasks.set(job.run_id, consumer(job)); },
    resolvePull: (pullUrl, snapshot) => call('/v1/pull', { url: pullUrl, snapshot }), runBudgetMs: 30_000 });
  const input = { issue_key: 'PROOF-1', backlog_issue_key: 'PROOF-2', pull_url: url };
  return {
    domain, store, remote, input,
    setDescription(value) { description = value; },
    deny() { denied = true; },
    async approve(route) {
      description = acceptance(route);
      const preview = await domain.previewContract(input);
      assert.equal(preview.status, 'ready');
      return domain.approveContract({ ...input, confirmed: true, scenario_digest: preview.scenario_digest });
    },
    async verify(contract, request_id, expected_head_sha) {
      const start = performance.now();
      const receipt = await domain.request({ issue_key: input.issue_key, contract_version: contract.version, request_id, expected_head_sha });
      await tasks.get(receipt.run_id);
      const run = await domain.assessment({ issue_key: input.issue_key, run_id: receipt.run_id });
      return { run, duration_ms: Math.round(performance.now() - start) };
    },
    close: async () => {
      await Promise.allSettled(tasks.values());
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      await rm(directory, { recursive: true, force: true });
    },
  };
}
