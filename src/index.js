import api, { getAppContext, invokeRemote, route } from '@forge/api';
import { Queue } from '@forge/events';
import { kvs, WhereConditions } from '@forge/kvs';
import { makeResolver } from '@forge/resolver';
import { setTimeout as wait } from 'node:timers/promises';
import { createAssurance, createConsumer, DomainError } from './assurance.js';
import { jiraIssueUrl } from './jira-links.js';

const store = {
  get: key => kvs.get(key),
  put: (key, value) => kvs.set(key, value),
  async create(key, value) {
    try {
      await kvs.set(key, value, { keyPolicy: 'FAIL_IF_EXISTS' });
    } catch (error) {
      if ((await kvs.get(key)) === undefined) throw error;
    }
  },
  async list(prefix, cursor) {
    let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(10);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    return { values: page.results.map(row => row.value), cursor: page.nextCursor };
  },
};

async function requestJira(path) {
  const response = await api.asUser().requestJira(path);
  if (response.status === 404) throw new DomainError('not_found');
  if (response.status === 401 || response.status === 403) throw new DomainError('denied');
  if (!response.ok) throw new DomainError('unavailable');
  return response.json();
}

const siteBaseUrlCache = new Map();
const siteBaseUrlTtlMs = 5 * 60_000;

async function siteBaseUrl(installation) {
  const cached = siteBaseUrlCache.get(installation);
  if (cached && cached.expires > Date.now()) return cached.baseUrl;
  const { baseUrl } = await requestJira(route`/rest/api/3/serverInfo`);
  siteBaseUrlCache.set(installation, { baseUrl, expires: Date.now() + siteBaseUrlTtlMs });
  return baseUrl;
}

const jira = {
  async issue(key) {
    const app = getAppContext();
    if (!app.installationAri) throw new DomainError('unavailable');
    const installation = typeof app.installationAri === 'string' ? app.installationAri : app.installationAri.toString();
    if (!installation.startsWith('ari:cloud:ecosystem::installation/')) throw new DomainError('unavailable');
    const [value, baseUrl] = await Promise.all([
      requestJira(route`/rest/api/3/issue/${key}?fields=summary,description,project`),
      siteBaseUrl(installation),
    ]);
    return {
      id: value.id, key: value.key, installation_id: installation,
      url: jiraIssueUrl(baseUrl, value.key),
      summary: value.fields.summary, description: value.fields.description,
    };
  },
  async reviewer(issue, permission) {
    const result = await requestJira(route`/rest/api/3/mypermissions?issueId=${issue.id}&permissions=${permission}`);
    if (result.permissions?.[permission]?.havePermission !== true) throw new DomainError('denied');
    const actor = await requestJira(route`/rest/api/3/myself`);
    if (!actor.accountId) throw new DomainError('denied');
    return actor.accountId;
  },
};

const queue = new Queue({ key: 'evoproof-assessment' });
const service = createAssurance({
  store, jira,
  resolvePull: (url, snapshot) => remoteRequest('/v1/pull', { url, snapshot }),
  enqueue: body => queue.push({ body, concurrency: { key: body.run_id, limit: 1 } }),
});

async function remoteRequest(path, input) {
  const response = await invokeRemote('evoproof-runner', {
    path, method: input ? 'POST' : 'GET',
    ...(input ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) } : {}),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const expected = ['repository_denied', 'pull_unavailable', 'source_mismatch', 'unsupported_pull',
      'invalid_pull_url', 'unsupported_revision'];
    throw new DomainError(expected.includes(data?.error) ? data.error : 'remote_unavailable');
  }
  return response.json();
}

const readJob = createConsumer({
  store, wait,
  remote: { submit: body => remoteRequest('/v1/jobs', body), result: id => remoteRequest(`/v1/jobs/${id}/result`) },
});
export const consume = event => readJob(event.body);

async function respond(operation, input) {
  try {
    return { ok: true, data: await operation(input ?? {}) };
  } catch (error) {
    if (error.name === 'NEEDS_AUTHENTICATION_ERR') throw error;
    if (!(error instanceof DomainError)) console.error('EvoProof request failed', { name: error.name });
    return { ok: false, error: { code: error instanceof DomainError ? error.code : 'unavailable' } };
  }
}

export const resolveJira = makeResolver({
  context: ({ payload }) => respond(service.context, payload),
  previewContract: ({ payload }) => respond(service.previewContract, payload),
  approveContract: ({ payload }) => respond(service.approveContract, payload),
  request: ({ payload }) => respond(service.request, payload),
  assessment: ({ payload }) => respond(service.assessment, payload),
  history: ({ payload }) => respond(service.history, payload),
  review: ({ payload }) => respond(service.review, payload),
});

export const getEngineeringContext = (payload = {}) => respond(service.context, { issue_key: payload.issue_key });
export const requestAssessment = (payload = {}) => respond(service.request, {
  issue_key: payload.issue_key, contract_version: payload.contract_version,
  base_sha: payload.base_sha, candidate_sha: payload.candidate_sha, request_id: payload.request_id,
  expected_head_sha: payload.expected_head_sha,
});
export const getAssessment = (payload = {}) => respond(service.assessment, {
  issue_key: payload.issue_key, run_id: payload.run_id,
});
