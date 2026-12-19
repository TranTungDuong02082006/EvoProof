/*
 * Real End-to-End Dev + Agent + EvoProof Live Session Harness.
 *
 * Runs the real EvoProof stack (Forge Assurance + Queue Consumer + FIT-authenticated
 * Remote HTTP + Durable Disk Job Store + Exact Git Tree/Blob Pull Source + Parallel
 * payment-evolution-v2 Verifier) against a REAL local Git repository representing an
 * open PR, exposing:
 *   - MCP tool endpoints for the coding agent (get_engineering_context,
 *     request_assessment, get_assessment — NO approve tool!)
 *   - Jira Lead / Reviewer endpoints for the human Dev (preview, approve_contract,
 *     assessment, history, review)
 *   - Append-only audit transcript (transcript.jsonl) capturing timestamps, actors,
 *     Git SHAs, run IDs, verdicts, and evidence digests.
 */
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createForgeAuthenticator } from '../backend/forge-token.js';
import { createDiskStore, createJobService } from '../backend/jobs.js';
import { createPullSource } from '../backend/pull-source.js';
import { createRemoteServer } from '../backend/server.js';
import { createVerifier, localProbe } from '../backend/verify.js';
import { PAYMENT_FILE } from '../contracts/scenario.js';
import { createAssurance, createConsumer, DomainError } from '../src/assurance.js';
import { acceptance } from '../test/support/pull-proof.mjs';

const appId = 'ari:cloud:ecosystem::app/ee035763-9705-4459-809a-e60f642b753d';
const installationId = 'ari:cloud:ecosystem::installation/live-dev-agent-session';
const repoSlug = 'trantungduong02082006/evoproof-payment-cloud-lab';
const repoId = 1495801824;
const prUrl = `https://github.com/${repoSlug}/pull/1`;

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function gitBuffer(cwd, args) {
  return execFileSync('git', args, { cwd });
}

function createLocalGitFetcher(repoDir) {
  return async function fetcher(endpoint) {
    const u = new URL(endpoint);
    if (u.pathname.endsWith('/pulls/1')) {
      const baseSha = git(repoDir, ['rev-parse', 'main']);
      const headSha = git(repoDir, ['rev-parse', 'HEAD']);
      return Response.json({
        number: 1, state: 'open',
        base: { sha: baseSha, repo: { id: repoId } },
        head: { sha: headSha, repo: { id: repoId } },
      });
    }
    if (u.pathname.endsWith(`/contents/${PAYMENT_FILE}`)) {
      const ref = u.searchParams.get('ref');
      const buf = gitBuffer(repoDir, ['show', `${ref}:${PAYMENT_FILE}`]);
      const sha = createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
      return Response.json({
        name: PAYMENT_FILE, path: PAYMENT_FILE, type: 'file', encoding: 'base64',
        content: buf.toString('base64'), size: buf.length, sha,
      });
    }
    if (u.pathname.includes('/git/commits/')) {
      const ref = u.pathname.split('/').pop();
      const treeSha = git(repoDir, ['rev-parse', `${ref}^{tree}`]);
      return Response.json({ sha: ref, tree: { sha: treeSha } });
    }
    if (u.pathname.includes('/git/trees/')) {
      const treeSha = u.pathname.split('/').pop();
      const raw = git(repoDir, ['ls-tree', treeSha]);
      const tree = raw.split('\n').filter(Boolean).map(line => {
        const [meta, path] = line.split('\t');
        const [mode, type, sha] = meta.split(' ');
        return { path, type, mode, sha };
      });
      return Response.json({ sha: treeSha, truncated: false, tree });
    }
    throw new Error(`Unsupported GitHub API endpoint: ${u.pathname}`);
  };
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function startSession(sessionDir) {
  const root = resolve(sessionDir);
  const repoDir = join(root, 'repo');
  const jobDir = join(root, 'jobs');
  const transcriptPath = join(root, 'transcript.jsonl');
  await mkdir(jobDir, { recursive: true });

  const logEvent = async entry => {
    await appendFile(transcriptPath, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n');
  };

  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'live-session-key', use: 'sig', alg: 'RS256' };
  function mintFit() {
    const b64 = v => Buffer.from(JSON.stringify(v)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const body = `${b64({ alg: 'RS256', kid: 'live-session-key', typ: 'JWT' })}.${b64({
      iss: 'forge/invocation-token', aud: appId, iat: now, nbf: now, exp: now + 3600,
      app: { id: appId, installationId },
    })}`;
    return `Bearer ${body}.${sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`;
  }

  const pullSource = createPullSource({
    repositories: { '*': { [repoSlug]: repoId } },
    fetcher: createLocalGitFetcher(repoDir),
    cacheMs: 0,
  });
  const verifier = createVerifier({ pullSource, runProbe: localProbe, timeoutMs: 12_000, parallelProbes: true });
  const disk = createDiskStore(jobDir);
  const jobs = createJobService({ store: disk, verifier, runnerVersion: 'evoproof-live-v2-parallel' });
  const authenticate = createForgeAuthenticator(appId, { fetchKeys: async () => [jwk] });
  const remoteServer = createRemoteServer({ authenticate, jobs, pullSource });
  await new Promise(resolveListen => remoteServer.listen(0, '127.0.0.1', resolveListen));
  const remotePort = remoteServer.address().port;
  const remoteBase = `http://127.0.0.1:${remotePort}`;

  async function remoteFetch(path, body) {
    const res = await fetch(`${remoteBase}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: mintFit(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json();
    if (!res.ok) throw new DomainError(data?.error ?? 'remote_unavailable');
    return data;
  }

  const kv = new Map();
  const store = {
    get: async k => kv.has(k) ? structuredClone(kv.get(k)) : undefined,
    put: async (k, v) => { kv.set(k, structuredClone(v)); },
    create: async (k, v) => { if (!kv.has(k)) kv.set(k, structuredClone(v)); },
    list: async prefix => ({
      values: [...kv.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => structuredClone(v)),
      cursor: null,
    }),
  };

  let currentActor = { role: 'agent', accountId: 'coding-agent-mcp' };
  let backlogMode = 'switch';
  const jira = {
    async issue(key) {
      if (currentActor.role === 'denied') throw new DomainError('denied');
      return {
        id: key, key, installation_id: installationId,
        url: `https://evoproof-dev.atlassian.net/browse/${key}`,
        summary: key === 'EVO-102'
          ? 'Backlog: support provider routing switch during payment retry'
          : 'Fix payment retry idempotency after lost provider acknowledgement',
        description: key === 'EVO-102'
          ? acceptance(backlogMode)
          : 'Retrying a payment after a lost provider acknowledgement must keep the original receipt and capture only once.',
      };
    },
    async reviewer(_issue, permission) {
      if (permission === 'ADMINISTER_PROJECTS' && currentActor.role !== 'lead') throw new DomainError('denied');
      if (permission === 'EDIT_ISSUES' && !['lead', 'reviewer'].includes(currentActor.role)) throw new DomainError('denied');
      return currentActor.accountId;
    },
  };

  const consumer = createConsumer({
    store,
    remote: {
      submit: body => remoteFetch('/v1/jobs', body),
      result: id => remoteFetch(`/v1/jobs/${id}/result`),
    },
    wait: () => new Promise(r => setTimeout(r, 25)),
  });

  const service = createAssurance({
    store, jira,
    resolvePull: (url, snapshot) => remoteFetch('/v1/pull', { url, snapshot }),
    enqueue: body => { void consumer(body); },
  });

  const bridgeServer = createServer(async (req, res) => {
    const send = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    };
    const t0 = performance.now();
    try {
      if (req.method === 'GET' && req.url === '/healthz') return send(200, { status: 'ok', prUrl });
      const body = await readJsonBody(req);
      const role = req.headers['x-evoproof-role'] ?? 'agent';
      const account = req.headers['x-evoproof-account'] ?? (role === 'lead' ? 'dev-lead' : role === 'reviewer' ? 'dev-reviewer' : 'coding-agent-mcp');
      currentActor = { role, accountId: account };

      let data;
      // MCP surface (exactly the 3 tools in manifest.yml — NO review/approve!)
      if (req.method === 'POST' && req.url === '/mcp/get_engineering_context') {
        data = await service.context({ issue_key: body.issue_key });
      } else if (req.method === 'POST' && req.url === '/mcp/request_assessment') {
        data = await service.request({
          issue_key: body.issue_key, contract_version: body.contract_version,
          expected_head_sha: body.expected_head_sha, request_id: body.request_id,
        });
      } else if (req.method === 'POST' && req.url === '/mcp/get_assessment') {
        data = await service.assessment({ issue_key: body.issue_key, run_id: body.run_id });
      } else if (req.method === 'POST' && req.url === '/jira/preview') {
        data = await service.previewContract({ issue_key: body.issue_key, backlog_issue_key: body.backlog_issue_key, pull_url: body.pull_url ?? prUrl });
      } else if (req.method === 'POST' && req.url === '/jira/approve_contract') {
        data = await service.approveContract({
          issue_key: body.issue_key, backlog_issue_key: body.backlog_issue_key, pull_url: body.pull_url ?? prUrl,
          confirmed: true, scenario_digest: body.scenario_digest,
        });
      } else if (req.method === 'POST' && req.url === '/jira/review') {
        data = await service.review(body);
      } else if (req.method === 'POST' && req.url === '/jira/history') {
        data = await service.history(body);
      } else if (req.method === 'POST' && req.url === '/admin/set_backlog') {
        backlogMode = body.mode;
        data = { backlogMode };
      } else {
        return send(404, { ok: false, error: { code: 'not_found' } });
      }

      const duration_ms = Number((performance.now() - t0).toFixed(1));
      await logEvent({
        channel: req.url.startsWith('/mcp/') ? 'mcp' : 'jira',
        action: req.url, actor: account, role, duration_ms,
        run_id: data?.run_id ?? body?.run_id ?? null,
        candidate_sha: data?.candidate_sha ?? data?.pull?.head_sha ?? null,
        verdict: data?.verdict ?? data?.decision ?? data?.status ?? null,
        evidence_digest: data?.evidence_digest ?? null,
      });
      return send(200, { ok: true, data });
    } catch (error) {
      const code = error instanceof DomainError ? error.code : 'unavailable';
      const duration_ms = Number((performance.now() - t0).toFixed(1));
      await logEvent({ channel: req.url.startsWith('/mcp/') ? 'mcp' : 'jira', action: req.url, error: code, duration_ms });
      return send(400, { ok: false, error: { code } });
    }
  });

  await new Promise(resolveListen => bridgeServer.listen(0, '127.0.0.1', resolveListen));
  const bridgePort = bridgeServer.address().port;
  const info = { bridgeUrl: `http://127.0.0.1:${bridgePort}`, remoteUrl: remoteBase, repoDir, prUrl, transcriptPath };
  await writeFile(join(root, 'server.json'), JSON.stringify(info, null, 2) + '\n');
  console.log(JSON.stringify(info));
}

async function callCli(sessionDir, endpoint, jsonArg, role = 'agent') {
  const info = JSON.parse(await readFile(join(resolve(sessionDir), 'server.json'), 'utf8'));
  const payload = jsonArg ? JSON.parse(jsonArg) : {};
  const res = await fetch(`${info.bridgeUrl}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-evoproof-role': role },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  console.log(JSON.stringify(data, null, 2));
  if (!data.ok) process.exitCode = 1;
}

const [cmd, dir, arg1, arg2, arg3] = process.argv.slice(2);
if (cmd === 'serve') {
  await startSession(dir);
} else if (cmd === 'mcp') {
  const allowed = new Set(['get_engineering_context', 'request_assessment', 'get_assessment']);
  if (!allowed.has(arg1)) {
    console.error(`Unsupported MCP tool: ${arg1}`);
    process.exit(2);
  }
  await callCli(dir, `/mcp/${arg1}`, arg2, 'agent');
} else if (cmd === 'jira') {
  await callCli(dir, `/jira/${arg1}`, arg2, arg3 ?? 'reviewer');
} else {
  console.error('usage: node scripts/live-session.mjs <serve|mcp|jira> <sessionDir> ...');
  process.exit(2);
}
