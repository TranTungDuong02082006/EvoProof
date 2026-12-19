import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { PAYMENT_FILE, parsePullUrl, sha256, validPull } from '../contracts/scenario.js';

const maxSourceBytes = 32 * 1024;
const maxResponseBytes = 256 * 1024;

export class PullError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function createPullSource({ repositories = {}, token, fetcher = fetch, cacheMs = 30_000, onUpstreamError } = {}) {
  const snapshots = new Map();
  const inFlightSources = new Map();
  const inFlightPulls = new Map();
  function permitted(installation, binding, repositoryId) {
    const scoped = Object.hasOwn(repositories, installation) &&
      Object.hasOwn(repositories[installation], binding.repository)
      ? repositories[installation][binding.repository]
      : Object.hasOwn(repositories, '*') && Object.hasOwn(repositories['*'], binding.repository)
        ? repositories['*'][binding.repository]
        : undefined;
    if (!Number.isSafeInteger(scoped) || scoped <= 0 || (repositoryId !== undefined && scoped !== repositoryId)) {
      throw new PullError(403, 'repository_denied');
    }
    return scoped;
  }

  async function github(path) {
    try {
      return await request(path);
    } catch (error) {
      if (error.status !== 503) throw error;
      await delay(300);
      return request(path);
    }
  }

  async function request(path) {
    try {
      const response = await fetcher(`https://api.github.com/repos/${path}`, {
        headers: {
          Accept: 'application/vnd.github+json', 'User-Agent': 'EvoProof',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        onUpstreamError?.({ status: response.status });
        throw new PullError(response.status >= 500 ? 503 : 422, 'pull_unavailable');
      }
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        if (bytes > maxResponseBytes) throw new PullError(422, 'unsupported_revision');
        chunks.push(chunk);
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch (error) {
      if (error instanceof PullError) throw error;
      onUpstreamError?.({ code: error?.cause?.code ?? error?.code, name: error?.name });
      throw new PullError(503, 'pull_unavailable');
    }
  }

  async function sourceAt(installation, target) {
    permitted(installation, target, target.repository_id);
    const key = JSON.stringify([installation, target.repository_id, target.head_sha]);
    const cached = snapshots.get(key);
    if (cached && cached.expires > Date.now()) return cached.source;
    const inflight = inFlightSources.get(key);
    if (inflight) return inflight;
    const loading = (async () => {
      // Fetch file contents and commit metadata concurrently; both depend only on head_sha.
      const [file, commit] = await Promise.all([
        github(`${target.repository}/contents/${PAYMENT_FILE}?ref=${target.head_sha}`),
        github(`${target.repository}/git/commits/${target.head_sha}`),
      ]);
      if (file?.type !== 'file' || file.path !== PAYMENT_FILE || file.name !== PAYMENT_FILE ||
          file.encoding !== 'base64' || typeof file.content !== 'string' ||
          !Number.isSafeInteger(file.size) || file.size < 1 || file.size > maxSourceBytes) {
        throw new PullError(422, 'unsupported_revision');
      }
      // Contents can follow a symlink to a normal file. Confirm the exact root entry in the commit tree.
      if (commit?.sha !== target.head_sha || !/^[a-f0-9]{40}$/.test(commit.tree?.sha)) {
        throw new PullError(422, 'source_mismatch');
      }
      const tree = await github(`${target.repository}/git/trees/${commit.tree.sha}`);
      const entry = Array.isArray(tree?.tree) && tree.tree.find(item => item.path === PAYMENT_FILE);
      const bytes = Buffer.from(file.content, 'base64');
      const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
      if (tree?.sha !== commit.tree.sha || tree.truncated || entry?.type !== 'blob' ||
          entry.mode !== '100644' || entry.sha !== blob || file.sha !== blob || bytes.length !== file.size) {
        throw new PullError(422, 'source_mismatch');
      }
      const source = { bytes, blob_sha: blob, snapshot_digest: sha256(bytes) };
      if (cacheMs > 0) {
        if (snapshots.size >= 32) snapshots.delete(snapshots.keys().next().value);
        const record = { source, expires: Date.now() + cacheMs };
        snapshots.set(key, record);
        setTimeout(() => {
          if (snapshots.get(key) === record) snapshots.delete(key);
        }, cacheMs).unref();
      }
      return source;
    })().finally(() => {
      if (inFlightSources.get(key) === loading) inFlightSources.delete(key);
    });
    inFlightSources.set(key, loading);
    return loading;
  }

  async function resolve(installation, url, snapshot = false) {
    const binding = parsePullUrl(url);
    if (!binding) throw new PullError(400, 'invalid_pull_url');
    const id = permitted(installation, binding);
    const pullKey = JSON.stringify([installation, binding.repository, binding.pr_number]);
    let pendingPull = inFlightPulls.get(pullKey);
    if (!pendingPull) {
      pendingPull = github(`${binding.repository}/pulls/${binding.pr_number}`).finally(() => {
        if (inFlightPulls.get(pullKey) === pendingPull) inFlightPulls.delete(pullKey);
      });
      inFlightPulls.set(pullKey, pendingPull);
    }
    const pull = await pendingPull;
    const target = { ...binding, repository_id: id, base_sha: pull?.base?.sha, head_sha: pull?.head?.sha };
    if (!validPull(target) || pull.number !== binding.pr_number || pull.state !== 'open' ||
        pull.base.repo?.id !== id || pull.head.repo?.id !== id) {
      throw new PullError(422, 'unsupported_pull');
    }
    if (!snapshot) return target;
    const { blob_sha, snapshot_digest } = await sourceAt(installation, target);
    return { ...target, blob_sha, snapshot_digest };
  }

  async function load(installation, target) {
    if (!validPull(target, true)) throw new PullError(422, 'source_mismatch');
    const source = await sourceAt(installation, target);
    if (source.blob_sha !== target.blob_sha || source.snapshot_digest !== target.snapshot_digest) {
      throw new PullError(422, 'source_mismatch');
    }
    return source.bytes;
  }

  return { resolve, load };
}
