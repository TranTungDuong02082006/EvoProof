import { createServer } from 'node:http';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJobService, createDiskStore, RequestError } from './jobs.js';
import { createForgeAuthenticator } from './forge-token.js';
import { createSandboxProbe } from './sandbox.js';
import { createVerifier } from './verify.js';
import { createPullSource, PullError } from './pull-source.js';

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new RequestError(415, 'invalid_content_type');
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    total += chunk.length;
    if (total > 16_384) throw new RequestError(413, 'body_too_large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks));
  } catch {
    throw new RequestError(400, 'invalid_input');
  }
}

export function createRemoteServer({ authenticate, jobs, pullSource, onError = console.error }) {
  return createServer({ requestTimeout: 10_000, headersTimeout: 5_000 }, async (request, response) => {
    function send(status, payload) {
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(payload));
    }
    try {
      if (request.method === 'GET' && request.url === '/healthz') return send(200, { status: 'ok' });
      const match = /^\/v1\/jobs\/([a-f0-9]{64})(\/result)?$/.exec(request.url);
      if (request.method === 'POST' && request.url === '/v1/pull' && pullSource) {
        const installation = await authenticate(request.headers.authorization);
        const body = await readJson(request);
        return send(200, await pullSource.resolve(installation, body?.url, body?.snapshot === true));
      }
      if (request.method === 'POST' && request.url === '/v1/jobs') {
        const installation = await authenticate(request.headers.authorization);
        const body = await readJson(request);
        return send(202, await jobs.submit(installation, body?.installation_id, body));
      }
      if (request.method === 'GET' && match) {
        const installation = await authenticate(request.headers.authorization);
        return send(200, await jobs.lookup(installation, match[1], Boolean(match[2])));
      }
      return send(404, { error: 'not_found' });
    } catch (error) {
      if (error instanceof RequestError || error instanceof PullError) return send(error.status, { error: error.code });
      onError('Remote operation failed', { code: error.code });
      return send(500, { error: 'unavailable' });
    } finally {
      if (!request.complete) request.resume();
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const appId = process.env.EVO_FORGE_APP_ID;
  const image = process.env.EVO_VERIFIER_IMAGE;
  const authenticate = createForgeAuthenticator(appId);
  const pullSource = createPullSource({
    repositories: JSON.parse(process.env.EVO_GITHUB_REPOSITORIES ?? '{}'), token: process.env.EVO_GITHUB_TOKEN,
    onUpstreamError: detail => console.error('GitHub read failed', detail),
  });
  const verifier = createVerifier({
    pullSource,
    runProbe: createSandboxProbe(image), timeoutMs: 12_000,
    onProbeError: event => console.error(JSON.stringify(event)),
  });
  const store = createDiskStore(resolve(process.env.EVO_JOB_DIR ?? '.evoproof/jobs'));
  const parsedConcurrency = Number.parseInt(process.env.EVO_MAX_CONCURRENT ?? '', 10);
  const maxConcurrent = Number.isInteger(parsedConcurrency) && parsedConcurrency >= 1 && parsedConcurrency <= 16
    ? parsedConcurrency : Math.max(1, Math.min(4, availableParallelism()));
  const jobs = createJobService({ store, verifier, runnerVersion: image, maxConcurrent });
  const recovery = await jobs.recover();
  createRemoteServer({ authenticate, jobs, pullSource }).listen(Number(process.env.PORT ?? 8080), () => {
    console.info('EvoProof remote listening', { maxConcurrent, ...recovery });
  });
}
