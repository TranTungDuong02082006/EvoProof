import { createHash } from 'node:crypto';
import { contractWithJiraLinks } from './jira-links.js';
import { catalog } from '../contracts/catalog.js';

export class DomainError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const issuePattern = /^[A-Z][A-Z0-9_]{0,39}-\d{1,20}$/;
const runPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const revisions = new Set(catalog.revisions.map(revision => revision.sha));
const decisions = new Set(['approve', 'request_changes', 'need_more_evidence']);
const utc = millis => new Date(millis).toISOString();

function assert(condition, code = 'invalid_input') {
  if (!condition) throw new DomainError(code);
}

function opaqueId(value) {
  const hex = hash(value).slice(0, 32);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function sourceDigest(issue) {
  return hash([issue.id, issue.summary, issue.description]);
}

export function createAssurance({ store, jira, enqueue, now = Date.now, runBudgetMs = 150_000 }) {
  const issueScope = issue => `issue:${hash([issue.installation_id, issue.id])}`;
  const policyKey = issue => `${issueScope(issue)}:active-contract`;
  const requestKey = (issue, runId) => `${issueScope(issue)}:run:${runId}`;
  const finalKey = runId => `run:${runId}:terminal`;
  const runningKey = runId => `run:${runId}:running`;
  const decisionKey = runId => `run:${runId}:decision`;

  async function issueFor(issueKey) {
    assert(typeof issueKey === 'string' && issuePattern.test(issueKey));
    return jira.issue(issueKey);
  }

  async function isStale(issue, approved) {
    if (!approved) return false;
    const backlog = approved.backlog_issue_key ? await issueFor(approved.backlog_issue_key) : undefined;
    return sourceDigest(issue) !== approved.issue_digest ||
      (backlog ? sourceDigest(backlog) : null) !== approved.backlog_digest;
  }

  async function context({ issue_key }) {
    const issue = await issueFor(issue_key);
    const approved = await store.get(policyKey(issue));
    return {
      issue_key: issue.key, issue_url: issue.url,
      contract: contractWithJiraLinks(approved, issue.url), stale: await isStale(issue, approved),
      catalog,
    };
  }

  async function approveContract({ issue_key, backlog_issue_key, confirmed }) {
    assert(confirmed === true);
    const issue = await issueFor(issue_key);
    const reviewer = await jira.reviewer(issue, 'ADMINISTER_PROJECTS');
    const backlog = backlog_issue_key ? await issueFor(backlog_issue_key) : undefined;
    assert(!backlog || backlog.id !== issue.id);
    assert(issue.description != null && (!backlog || backlog.description != null), 'missing_source');
    const issuer = sourceDigest(issue);
    const backlogDigest = backlog ? sourceDigest(backlog) : null;
    const version = hash([issuer, backlogDigest, catalog.check_pack_version]);
    const approved = {
      version, issue_key: issue.key, issue_url: issue.url,
      issue_digest: issuer, backlog_digest: backlogDigest,
      backlog_issue_key: backlog?.key ?? null, backlog_issue_url: backlog?.url ?? null,
      criteria: [
        { id: catalog.criteria.idempotency, source_url: issue.url,
          statement: 'Retrying a billing request with the same key must not charge twice.' },
        { id: catalog.criteria.boundary, source_url: issue.url,
          statement: 'The billing domain must not import its payment provider implementation.' },
        ...(backlog ? [{
          id: catalog.criteria.backlog, source_url: backlog.url,
          statement: 'Support a second payment provider while keeping the default route working.',
        }] : []),
      ],
      approved_by: reviewer, approved_at: utc(now()),
    };
    const key = `${issueScope(issue)}:contract:${version}`;
    await store.create(key, approved);
    const snapshot = await store.get(key);
    await store.put(policyKey(issue), snapshot);
    return contractWithJiraLinks(snapshot, issue.url);
  }

  async function request(input) {
    const { issue_key, contract_version, base_sha, candidate_sha, request_id } = input;
    const type = input.type ?? 'assessment';
    const issue = await issueFor(issue_key);
    assert(typeof contract_version === 'string' && /^[a-f0-9]{64}$/.test(contract_version));
    assert(['assessment', 'stress'].includes(type));
    const approved = await store.get(policyKey(issue));
    assert(approved?.version === contract_version && !(await isStale(issue, approved)), 'stale_contract');
    assert(revisions.has(base_sha) && revisions.has(candidate_sha), 'unsupported_revision');
    const trials = input.trial_shas;
    if (type === 'stress') {
      assert(approved.backlog_issue_key, 'missing_backlog');
      assert(Array.isArray(trials) && trials.length === 2 &&
        trials[0] !== trials[1] && trials.every(sha => revisions.has(sha)), 'unsupported_revision');
    } else {
      assert(trials === undefined);
    }
    assert(request_id === undefined ||
      (typeof request_id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(request_id)));
    const scope = {
      issue_key: issue.key, type, fixture_id: catalog.fixture_id, base_sha, candidate_sha,
      contract_version, check_pack_version: catalog.check_pack_version,
      ...(type === 'stress' ? { trial_shas: trials } : {}),
    };
    const identity = request_id === undefined ? ['scope', scope] : ['request', request_id];
    const runId = opaqueId([issue.installation_id, issue.id, identity]);
    const key = requestKey(issue, runId);
    const created = now();
    const record = {
      ...scope, issue_url: issue.url, installation_id: issue.installation_id,
      run_id: runId, attempt_id: opaqueId([runId, 'attempt']),
      created_at: utc(created), deadline_ms: created + runBudgetMs,
      contract: approved,
    };
    await store.create(key, record);
    const run = await store.get(key);
    const { run_id, attempt_id } = run;
    assert(Object.entries(scope).every(([name, value]) => hash(run[name]) === hash(value)), 'request_conflict');
    const terminal = await store.get(finalKey(run_id));
    if (!terminal && now() >= run.deadline_ms) {
      await store.create(finalKey(run_id), { status: 'timed_out', error: 'timeout' });
    } else if (!terminal && !(await store.get(`run:${run_id}:dispatched`))) {
      await enqueue({ key, run_id });
      await store.put(`run:${run_id}:dispatched`, true);
    }
    return {
      run_id, attempt_id, issue_url: issue.url,
      status: (await store.get(finalKey(run_id)))?.status ?? await store.get(runningKey(run_id)) ?? 'queued',
    };
  }

  async function approvedRun(issue, runId) {
    assert(typeof runId === 'string' && runPattern.test(runId));
    const record = await store.get(requestKey(issue, runId));
    assert(record && record.installation_id === issue.installation_id, 'not_found');
    const active = await store.get(policyKey(issue));
    const sourceStale = await isStale(issue, record.contract);
    return { record, stale: sourceStale || active?.version !== record.contract_version };
  }

  async function assessment({ issue_key, run_id }) {
    const issue = await issueFor(issue_key);
    const { record, stale } = await approvedRun(issue, run_id);
    const persisted = await store.get(finalKey(run_id));
    const terminal = persisted ?? (now() >= record.deadline_ms
      ? { status: 'timed_out', error: 'timeout' } : null);
    return {
      run_id, issue_key: record.issue_key, issue_url: issue.url, attempt_id: record.attempt_id,
      type: record.type, base_sha: record.base_sha, candidate_sha: record.candidate_sha,
      contract_version: record.contract_version, check_pack_version: record.check_pack_version,
      created_at: record.created_at,
      status: terminal?.status ?? await store.get(runningKey(run_id)) ?? 'queued',
      report: terminal?.report ?? null,
      error: terminal?.error ?? null,
      stale,
      decision: await store.get(decisionKey(run_id)) ?? null,
      evidence_status: terminal?.status === 'completed' ? 'available' : 'not_verified',
    };
  }

  async function history({ issue_key, cursor }) {
    const issue = await issueFor(issue_key);
    const page = await store.list(`${issueScope(issue)}:run:`, cursor);
    const visible = [];
    for (const run of page.values) {
      try {
        const { stale } = await approvedRun(issue, run.run_id);
        const terminal = await store.get(finalKey(run.run_id));
        visible.push({
          run_id: run.run_id, type: run.type, candidate_sha: run.candidate_sha,
          contract_version: run.contract_version, created_at: run.created_at, stale,
          status: terminal?.status ?? (now() >= run.deadline_ms
            ? 'timed_out' : await store.get(runningKey(run.run_id)) ?? 'queued'),
        });
      } catch (error) {
        if (!(error instanceof DomainError) || !['denied', 'not_found'].includes(error.code)) throw error;
      }
    }
    return { items: visible, cursor: page.cursor ?? null };
  }

  async function review({ issue_key, run_id, decision, rationale = '' }) {
    assert(decisions.has(decision) && typeof rationale === 'string' && rationale.length <= 2000);
    const issue = await issueFor(issue_key);
    const reviewer = await jira.reviewer(issue, 'EDIT_ISSUES');
    const run = await assessment({ issue_key, run_id });
    assert(!run.stale, 'stale_contract');
    assert(['completed', 'failed', 'timed_out'].includes(run.status), 'run_pending');
    if (decision === 'approve') {
      assert(run.type === 'assessment' && run.status === 'completed', 'not_verified');
      assert(run.report.checks.every(check => check.status !== 'not_verified'), 'not_verified');
      assert(run.report.checks.every(check => check.status === 'passed'), 'checks_failed');
    }
    const value = {
      reviewer, decision, rationale, candidate_sha: run.candidate_sha,
      contract_version: run.contract_version, recorded_at: utc(now()),
    };
    await store.put(decisionKey(run_id), value);
    return value;
  }

  return { context, approveContract, request, assessment, history, review };
}

function matchesReport(run, result) {
  const report = result.report;
  const checksAreValid = checks => Array.isArray(checks) && checks.length > 0 &&
    checks.every(check => typeof check?.id === 'string' &&
      ['passed', 'failed', 'not_verified'].includes(check.status));
  if (!report || result.run_id !== run.run_id || result.attempt_id !== run.attempt_id ||
    report.run_id !== run.run_id || report.attempt_id !== run.attempt_id ||
    report.base_sha !== run.base_sha || report.contract_version !== run.contract_version ||
    report.check_pack_version !== run.check_pack_version ||
    Buffer.byteLength(JSON.stringify(report)) > 64 * 1024) return false;
  if (run.type === 'stress') {
    return Array.isArray(report.trials) && report.trials.length === 2 &&
      report.trials.every((trial, index) =>
        trial?.revision_sha === run.trial_shas[index] && checksAreValid(trial.checks));
  }
  return report.candidate_sha === run.candidate_sha && report.fixture_id === run.fixture_id &&
    checksAreValid(report.checks);
}

export function createConsumer({ store, remote, now = Date.now, wait, onError = console.error }) {
  return async function consume({ key, run_id }) {
    if (await store.get(`run:${run_id}:terminal`)) return;
    const run = await store.get(key);
    if (!run || run.run_id !== run_id) return;
    const terminalKey = `run:${run_id}:terminal`;
    let jobId;
    while (now() < run.deadline_ms) {
      try {
        if (!jobId) {
          const {
            run_id, attempt_id, issue_key, type, fixture_id, base_sha,
            candidate_sha, contract_version, check_pack_version, installation_id, trial_shas, deadline_ms,
          } = run;
          const receipt = await remote.submit({
            run_id, attempt_id, issue_key, type, fixture_id, base_sha,
            candidate_sha, contract_version, check_pack_version, installation_id, trial_shas, deadline_ms,
          });
          if (!/^[a-f0-9]{64}$/.test(receipt.job_id) ||
              receipt.run_id !== run_id || receipt.attempt_id !== attempt_id) {
            await store.create(terminalKey, { status: 'failed', error: 'mismatched_receipt' });
            return;
          }
          jobId = receipt.job_id;
          await store.put(`run:${run_id}:running`, 'running');
        }
        const result = await remote.result(jobId);
        if (now() >= run.deadline_ms) break;
        if (result.status === 'completed') {
          const terminal = matchesReport(run, result)
            ? { status: 'completed', report: result.report }
            : { status: 'failed', error: 'mismatched_evidence' };
          await store.create(terminalKey, terminal);
          return;
        }
        if (result.status === 'timed_out') {
          await store.create(terminalKey, { status: 'timed_out', error: 'timeout' });
          return;
        }
        if (result.status === 'failed') {
          await store.create(terminalKey, { status: 'failed', error: 'verification_failed' });
          return;
        }
      } catch (error) {
        onError('Assurance attempt pending', { run_id, code: error.code });
      }
      await wait(Math.min(3000, Math.max(0, run.deadline_ms - now())));
    }
    await store.create(terminalKey, { status: 'timed_out', error: 'timeout' });
  };
}
