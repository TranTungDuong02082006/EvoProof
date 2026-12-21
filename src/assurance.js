import { createHash } from 'node:crypto';
import { contractWithJiraLinks } from './jira-links.js';
import { catalog } from '../contracts/catalog.js';
import { digest, PAYMENT_CHECKS, PAYMENT_PACK, parsePullUrl, parseScenario, paymentVerdict, sha256, validPaymentTrace, validPull } from '../contracts/scenario.js';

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

function canonicalDigest(input) {
  return sha256(JSON.stringify(input, (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  }));
}

function sourceDigest(issue) {
  return hash([issue.id, issue.summary, issue.description]);
}

export function createAssurance({ store, jira, enqueue, resolvePull, now = Date.now, runBudgetMs = 150_000 }) {
  const issueScope = issue => `issue:${hash([issue.installation_id, issue.id])}`;
  const policyKey = issue => `${issueScope(issue)}:active-contract`;
  const requestKey = (issue, runId) => `${issueScope(issue)}:run:${runId}`;
  const finalKey = runId => `run:${runId}:terminal`;
  const runningKey = runId => `run:${runId}:running`;
  const decisionKey = runId => `run:${runId}:decision`;

  async function issueFor(issueKey, cache) {
    assert(typeof issueKey === 'string' && issuePattern.test(issueKey));
    if (!cache) return jira.issue(issueKey);
    if (!cache.has(issueKey)) cache.set(issueKey, jira.issue(issueKey));
    return cache.get(issueKey);
  }

  async function isStale(issue, approved, issueCache) {
    if (!approved) return false;
    const backlog = approved.backlog_issue_key ? await issueFor(approved.backlog_issue_key, issueCache) : undefined;
    if (approved.source_kind === 'github_pr') {
      const current = parseScenario(backlog?.description);
      return approved.check_pack_version !== PAYMENT_PACK || sourceDigest(issue) !== approved.issue_digest ||
        current.scenario_digest !== approved.scenario_digest;
    }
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

  async function previewContract({ issue_key, backlog_issue_key, pull_url }) {
    const issue = await issueFor(issue_key);
    await jira.reviewer(issue, 'ADMINISTER_PROJECTS');
    const backlog = await issueFor(backlog_issue_key);
    const pull = parsePullUrl(pull_url);
    assert(pull && backlog.id !== issue.id, 'invalid_pull_url');
    return { ...parseScenario(backlog.description), source_url: backlog.url, pull_url: pull.url };
  }

  async function pullFor(url, includeSnapshot = false, cache) {
    assert(resolvePull, 'pull_unavailable');
    if (cache && !includeSnapshot) {
      if (!cache.has(url)) {
        cache.set(url, (async () => {
          const target = await resolvePull(url, false);
          assert(validPull(target, false) && target.url === url, 'source_mismatch');
          return target;
        })());
      }
      return cache.get(url);
    }
    const target = await resolvePull(url, includeSnapshot);
    assert(validPull(target, includeSnapshot) && target.url === url, 'source_mismatch');
    return target;
  }

  async function approveContract({ issue_key, backlog_issue_key, confirmed, pull_url, scenario_digest }) {
    assert(confirmed === true);
    const issue = await issueFor(issue_key);
    const reviewer = await jira.reviewer(issue, 'ADMINISTER_PROJECTS');
    const backlog = backlog_issue_key ? await issueFor(backlog_issue_key) : undefined;
    assert(!backlog || backlog.id !== issue.id);
    assert(issue.description != null && (!backlog || backlog.description != null), 'missing_source');
    const issuer = sourceDigest(issue);
    if (pull_url !== undefined || (await store.get(policyKey(issue)))?.source_kind === 'github_pr') {
      const binding = parsePullUrl(pull_url);
      assert(binding && backlog, 'invalid_pull_url');
      const parsed = parseScenario(backlog.description);
      assert(parsed.status === 'ready', 'unsupported_scenario');
      assert(parsed.scenario_digest === scenario_digest, 'stale_contract');
      const pull = await pullFor(binding.url);
      const source_digest = digest([issue.id, issuer, backlog.id, parsed.scenario_digest, binding.url, pull.repository_id]);
      const version = digest([source_digest, PAYMENT_PACK, PAYMENT_CHECKS]);
      const approved = {
        source_kind: 'github_pr', version, source_digest, issue_key: issue.key, issue_url: issue.url,
        issue_digest: issuer, backlog_issue_key: backlog.key, backlog_issue_url: backlog.url,
        scenario: parsed.scenario, scenario_digest, excerpt: parsed.excerpt, pull: binding, repository_id: pull.repository_id,
        check_pack_version: PAYMENT_PACK,
        criteria: [
          { id: PAYMENT_CHECKS['current-retry'], source_url: issue.url, statement: 'A retried payment keeps its receipt and captures only once.' },
          { id: PAYMENT_CHECKS['backlog-retry'], source_url: backlog.url, statement: parsed.excerpt },
        ],
        approved_by: reviewer, approved_at: utc(now()),
      };
      return saveContract(issue, approved);
    }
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
    return saveContract(issue, approved);
  }

  async function saveContract(issue, approved) {
    const key = `${issueScope(issue)}:contract:${approved.version}`;
    await store.create(key, approved);
    const snapshot = await store.get(key);
    await store.put(policyKey(issue), snapshot);
    return contractWithJiraLinks(snapshot, issue.url);
  }

  async function request(input) {
    const { issue_key, contract_version, request_id, expected_head_sha } = input;
    let { base_sha, candidate_sha } = input;
    const type = input.type ?? 'assessment';
    const issue = await issueFor(issue_key);
    assert(typeof contract_version === 'string' && /^[a-f0-9]{64}$/.test(contract_version));
    assert(['assessment', 'stress'].includes(type));
    const approved = await store.get(policyKey(issue));
    assert(approved?.version === contract_version && !(await isStale(issue, approved)), 'stale_contract');
    let pull;
    if (approved.source_kind === 'github_pr') {
      assert(type === 'assessment' && base_sha === undefined && candidate_sha === undefined);
      pull = await pullFor(approved.pull.url, true);
      assert(pull.repository_id === approved.repository_id, 'source_mismatch');
      assert(expected_head_sha === undefined || expected_head_sha === pull.head_sha, 'stale_head');
      base_sha = pull.base_sha;
      candidate_sha = pull.head_sha;
    } else {
      assert(revisions.has(base_sha) && revisions.has(candidate_sha), 'unsupported_revision');
    }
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
      ...(pull ? { source_kind: 'github_pr', fixture_id: 'github-payment', check_pack_version: PAYMENT_PACK,
        pull, scenario: approved.scenario, scenario_digest: approved.scenario_digest,
        source_digest: approved.source_digest } : {}),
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
    const sameScope = Object.entries(scope).every(([name, value]) =>
      Object.hasOwn(run, name) && canonicalDigest(run[name]) === canonicalDigest(value));
    assert(sameScope, 'request_conflict');
    const terminal = await store.get(finalKey(run_id));
    if (!terminal && now() >= run.deadline_ms) {
      await store.create(finalKey(run_id), { status: 'timed_out', error: 'timeout' });
    } else if (!terminal && !(await store.get(`run:${run_id}:dispatched`))) {
      await enqueue({ key, run_id });
      await store.put(`run:${run_id}:dispatched`, true);
    }
    return {
      run_id, attempt_id, issue_url: issue.url, ...(pull ? { pull } : {}),
      status: (await store.get(finalKey(run_id)))?.status ?? await store.get(runningKey(run_id)) ?? 'queued',
    };
  }

  async function evaluateRunFreshness(issue, record, active, { issueCache, pullCache } = {}) {
    const outdatedPack = Boolean(record.pull) && record.check_pack_version !== PAYMENT_PACK;
    const contractMismatch = outdatedPack || active?.version !== record.contract_version;
    const stalePromise = isStale(issue, record.contract, issueCache);
    if (!record.pull || contractMismatch) {
      return { record, stale: (await stalePromise) || contractMismatch, freshnessUnavailable: false };
    }
    // Check Jira staleness and live GitHub PR head concurrently.
    const [sourceStale, pullOutcome] = await Promise.all([
      stalePromise,
      pullFor(record.pull.url, false, pullCache)
        .then(target => ({ ok: true, target }))
        .catch(() => ({ ok: false })),
    ]);
    if (sourceStale) return { record, stale: true, freshnessUnavailable: false };
    if (!pullOutcome.ok) return { record, stale: false, freshnessUnavailable: true };
    const headChanged = ['repository_id', 'base_sha', 'head_sha']
      .some(field => pullOutcome.target[field] !== record.pull[field]);
    return { record, stale: headChanged, freshnessUnavailable: false };
  }

  async function approvedRun(issue, runId) {
    assert(typeof runId === 'string' && runPattern.test(runId));
    const [record, active] = await Promise.all([store.get(requestKey(issue, runId)), store.get(policyKey(issue))]);
    assert(record && record.installation_id === issue.installation_id, 'not_found');
    return evaluateRunFreshness(issue, record, active);
  }

  async function assessment({ issue_key, run_id }) {
    const issue = await issueFor(issue_key);
    assert(typeof run_id === 'string' && runPattern.test(run_id));
    const [record, active, persisted, runningState, decision] = await Promise.all([
      store.get(requestKey(issue, run_id)),
      store.get(policyKey(issue)),
      store.get(finalKey(run_id)),
      store.get(runningKey(run_id)),
      store.get(decisionKey(run_id)),
    ]);
    assert(record && record.installation_id === issue.installation_id, 'not_found');
    const { stale, freshnessUnavailable } = await evaluateRunFreshness(issue, record, active);
    const outdatedPaymentPack = record.pull && record.check_pack_version !== PAYMENT_PACK;
    let terminal = persisted ?? (now() >= record.deadline_ms
      ? { status: 'timed_out', error: 'timeout' } : null);
    if (record.pull && !outdatedPaymentPack && terminal?.status === 'completed' &&
        (!matchesReport(record, { run_id, attempt_id: record.attempt_id, report: terminal.report }) ||
          terminal.evidence_digest !== canonicalDigest(terminal.report))) {
      terminal = { status: 'failed', error: 'mismatched_evidence' };
    }
    const verdict = record.pull
      ? stale ? 'stale' : freshnessUnavailable || terminal?.status !== 'completed'
        ? 'not_verified' : paymentVerdict(terminal.report.checks, record.scenario)
      : undefined;
    return {
      ...(record.pull ? { pull: record.pull, scenario: record.scenario, verdict, freshness_unavailable: freshnessUnavailable,
        source_url: record.contract.backlog_issue_url, evidence_digest: terminal?.evidence_digest ?? null } : {}),
      run_id, issue_key: record.issue_key, issue_url: issue.url, attempt_id: record.attempt_id,
      type: record.type, base_sha: record.base_sha, candidate_sha: record.candidate_sha,
      contract_version: record.contract_version, check_pack_version: record.check_pack_version,
      created_at: record.created_at,
      status: terminal?.status ?? runningState ?? 'queued',
      report: terminal?.report ?? null,
      error: terminal?.error ?? null,
      stale,
      decision: decision ?? null,
      evidence_status: terminal?.status === 'completed' && !outdatedPaymentPack ? 'available' : 'not_verified',
    };
  }

  async function history({ issue_key, cursor }) {
    const issue = await issueFor(issue_key);
    const [page, active] = await Promise.all([
      store.list(`${issueScope(issue)}:run:`, cursor),
      store.get(policyKey(issue)),
    ]);
    const issueCache = new Map([[issue.key, Promise.resolve(issue)]]);
    const pullCache = new Map();
    const entries = await Promise.all(page.values.map(async run => {
      if (!run || run.installation_id !== issue.installation_id || !runPattern.test(run.run_id)) return null;
      try {
        const [{ stale }, terminal] = await Promise.all([
          evaluateRunFreshness(issue, run, active, { issueCache, pullCache }),
          store.get(finalKey(run.run_id)),
        ]);
        const status = terminal?.status ?? (now() >= run.deadline_ms
          ? 'timed_out' : await store.get(runningKey(run.run_id)) ?? 'queued');
        return {
          run_id: run.run_id, type: run.type, candidate_sha: run.candidate_sha,
          contract_version: run.contract_version, created_at: run.created_at, stale, status,
        };
      } catch (error) {
        if (error instanceof DomainError && ['denied', 'not_found'].includes(error.code)) return null;
        throw error;
      }
    }));
    return { items: entries.filter(Boolean), cursor: page.cursor ?? null };
  }

  async function review({ issue_key, run_id, decision, rationale = '' }) {
    assert(decisions.has(decision) && typeof rationale === 'string' && rationale.length <= 2000);
    const issue = await issueFor(issue_key);
    const reviewer = await jira.reviewer(issue, 'EDIT_ISSUES');
    const run = await assessment({ issue_key, run_id });
    assert(!run.stale, run.pull ? 'stale_head' : 'stale_contract');
    assert(!run.freshness_unavailable, 'pull_unavailable');
    assert(['completed', 'failed', 'timed_out'].includes(run.status), 'run_pending');
    if (decision === 'approve' && run.pull) {
      assert(run.verdict === 'ready_to_review', run.verdict === 'request_changes' ? 'checks_failed' : 'not_verified');
    } else if (decision === 'approve') {
      assert(run.type === 'assessment' && run.status === 'completed', 'not_verified');
      assert(run.report.checks.every(check => check.status !== 'not_verified'), 'not_verified');
      assert(run.report.checks.every(check => check.status === 'passed'), 'checks_failed');
    }
    const value = {
      reviewer, decision, rationale, candidate_sha: run.candidate_sha,
      contract_version: run.contract_version, recorded_at: utc(now()),
    };
    if (run.pull) {
      value.evidence_digest = run.evidence_digest;
      const key = `${decisionKey(run_id)}:${digest([reviewer, decision, rationale, run.evidence_digest])}`;
      await store.create(key, value);
      const receipt = await store.get(key);
      await store.put(decisionKey(run_id), receipt);
      return receipt;
    }
    await store.put(decisionKey(run_id), value);
    return value;
  }

  return { context, previewContract, approveContract, request, assessment, history, review };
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
  if (run.pull) {
    if (run.check_pack_version !== PAYMENT_PACK || report.source_digest !== run.source_digest || report.scenario_digest !== run.scenario_digest ||
        canonicalDigest(report.pull ?? null) !== canonicalDigest(run.pull) || report.candidate_sha !== run.candidate_sha ||
        report.fixture_id !== run.fixture_id || typeof report.runner_version !== 'string' ||
        !checksAreValid(report.checks) || report.checks.length !== Object.keys(PAYMENT_CHECKS).length) return false;
    for (const [id, criterion] of Object.entries(PAYMENT_CHECKS)) {
      const check = report.checks.find(item => item.id === id);
      if (check?.criterion !== criterion || check.revision_sha !== run.candidate_sha ||
          !validPaymentTrace(check, run.scenario)) return false;
    }
    return true;
  }
  if (run.type === 'stress') {
    return Array.isArray(report.trials) && report.trials.length === 2 &&
      report.trials.every((trial, index) =>
        trial?.revision_sha === run.trial_shas[index] && checksAreValid(trial.checks));
  }
  return report.candidate_sha === run.candidate_sha && report.fixture_id === run.fixture_id &&
    checksAreValid(report.checks);
}

export function createConsumer({
  store, remote, now = Date.now, wait, onError = console.error,
  pollDelaysMs = [250, 500, 1000, 2000, 3000],
}) {
  return async function consume({ key, run_id }) {
    if (await store.get(`run:${run_id}:terminal`)) return;
    const run = await store.get(key);
    if (!run || run.run_id !== run_id) return;
    const terminalKey = `run:${run_id}:terminal`;
    let jobId;
    let attempt = 0;
    while (now() < run.deadline_ms) {
      try {
        if (!jobId) {
          const {
            run_id, attempt_id, issue_key, type, fixture_id, base_sha,
            candidate_sha, contract_version, check_pack_version, installation_id, trial_shas, deadline_ms,
            source_kind, pull, scenario, scenario_digest, source_digest,
          } = run;
          const receipt = await remote.submit({
            run_id, attempt_id, issue_key, type, fixture_id, base_sha,
            candidate_sha, contract_version, check_pack_version, installation_id, trial_shas, deadline_ms,
            ...(source_kind ? { source_kind, pull, scenario, scenario_digest, source_digest } : {}),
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
            ? { status: 'completed', report: result.report, ...(run.pull ? { evidence_digest: canonicalDigest(result.report) } : {}) }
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
      const delayMs = pollDelaysMs[Math.min(attempt, pollDelaysMs.length - 1)];
      attempt++;
      await wait(Math.min(delayMs, Math.max(0, run.deadline_ms - now())));
    }
    await store.create(terminalKey, { status: 'timed_out', error: 'timeout' });
  };
}
