import { catalog } from '../../contracts/catalog.js';
import samples from './sample-reports.json';
import { ApiError } from './client';
import { canApprove, isPending } from './assurance';
import type { Assessment, AssessmentReport, Client, Contract, RunInput, StressReport } from './types';

// Only loaded through the explicit development flag. Reloading resets sample data.
export function createMockClient(): Client {
  const scenario = new URLSearchParams(location.search).get('scenario') ?? '';
  const issue_key = 'EVO-101';
  const issue_url = 'https://example.atlassian.net/browse/EVO-101';
  const revision = (name: string) => catalog.revisions.find((r) => r.name === name)!.sha;
  const requests = new Map<string, { input: string; run: Assessment; started: number }>();
  const runs = new Map<string, Assessment>();
  let contract: Contract | null = ['unapproved', 'approval-denied'].includes(scenario)
    ? null
    : makeContract('a'.repeat(64));
  let stale = scenario === 'stale';
  let lostReceipt = false;

  function makeContract(version: string, backlog?: string): Contract {
    return {
      version,
      issue_key,
      issue_url,
      backlog_issue_key: backlog ?? null,
      approved_by: 'sample-project-admin',
      approved_at: '2026-12-01T08:00:00Z',
      criteria: [
        {
          id: catalog.criteria.idempotency,
          source_url: issue_url,
          statement: 'Retrying a billing request with the same key must not charge twice.',
        },
        {
          id: catalog.criteria.boundary,
          source_url: issue_url,
          statement: 'The billing domain must not import its payment provider implementation.',
        },
        ...(backlog
          ? [
              {
                id: catalog.criteria.backlog,
                source_url: `https://example.atlassian.net/browse/${backlog}`,
                statement: 'Support a second payment provider while keeping the default route working.',
              },
            ]
          : []),
      ],
    };
  }

  function makeRun(name: string, index: number): Assessment {
    const run_id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    const attempt_id = `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    const version = name === 'stale-run' ? '9'.repeat(64) : 'a'.repeat(64);
    const candidate = ['timeout', 'failed', 'stale-run', 'running'].includes(name) ? 'fixed' : name;
    const report = structuredClone(samples[candidate as keyof typeof samples]) as AssessmentReport;
    const run: Assessment = {
      run_id,
      attempt_id,
      issue_key,
      issue_url,
      type: 'assessment',
      base_sha: revision('baseline'),
      candidate_sha: revision(candidate),
      contract_version: version,
      check_pack_version: catalog.check_pack_version,
      created_at: new Date(Date.UTC(2026, 11, 8, 2, index)).toISOString(),
      status:
        name === 'timeout'
          ? 'timed_out'
          : name === 'failed'
            ? 'failed'
            : name === 'running'
              ? 'running'
              : 'completed',
      report: null,
      error: name === 'timeout' ? 'timeout' : name === 'failed' ? 'verification_failed' : null,
      stale: name === 'stale-run',
      decision: null,
      evidence_status: 'not_verified',
    };
    if (run.status === 'completed') {
      run.report = { ...report, run_id, attempt_id, contract_version: version };
      run.evidence_status = 'available';
    }
    return run;
  }

  if (contract && !['empty-history', 'empty', 'denied', 'unavailable'].includes(scenario)) {
    const names = ['weak', 'alternate', 'stale-run', 'fixed'];
    if (['timeout', 'failed', 'running'].includes(scenario)) names.push(scenario);
    names.forEach((name, i) => {
      const run = makeRun(name, i + 1);
      runs.set(run.run_id, run);
    });
  }

  const pullUrl = 'https://github.com/example/billing/pull/2';
  const digest = '7'.repeat(64);
  const excerpt = 'Retry after a provider switch must return the original receipt and capture once.';
  function linkedContract(backlog: string): Contract {
    return {
      ...makeContract('f'.repeat(64), backlog),
      pull: { url: pullUrl, repository: 'example/billing', pr_number: 2 },
      excerpt,
      check_pack_version: 'payment-evolution-v2',
      criteria: [
        {
          id: 'payment-retry',
          source_url: issue_url,
          statement: 'A retried payment keeps its receipt and captures only once.',
        },
        {
          id: 'payment-routing-backlog',
          source_url: 'https://example.atlassian.net/browse/' + backlog,
          statement: excerpt,
        },
      ],
    };
  }
  function applyPull(run: Assessment) {
    const advisory = scenario === 'pull-advisory';
    const duplicateCapture = scenario === 'pull-fail' || advisory;
    const wrongAmount = scenario === 'pull-amount';
    const failing = duplicateCapture || wrongAmount;
    const head_sha = (failing ? 'b' : 'c').repeat(40);
    run.pull = {
      url: 'https://github.com/example/billing/pull/2',
      repository: 'example/billing',
      pr_number: 2,
      repository_id: 12,
      base_sha: run.base_sha,
      head_sha,
      snapshot_digest: 'd'.repeat(64),
    };
    run.contract_version = contract!.version;
    run.check_pack_version = contract!.check_pack_version!;
    run.freshness_unavailable = scenario === 'freshness-unavailable';
    if (advisory) run.scenario = { mode: 'advisory' };
    run.verdict =
      scenario === 'stale-head'
        ? 'stale'
        : run.freshness_unavailable
          ? 'not_verified'
          : failing && !advisory
            ? 'request_changes'
            : 'ready_to_review';
    run.source_url = contract!.criteria[1].source_url;
    run.evidence_digest = '9'.repeat(64);
    run.candidate_sha = head_sha;
    const report = run.report as AssessmentReport;
    Object.assign(report, {
      candidate_sha: head_sha,
      contract_version: run.contract_version,
      fixture_id: 'github-payment',
      check_pack_version: run.check_pack_version,
      pull: run.pull,
    });
    report.checks = [
      {
        id: 'current-retry',
        criterion: 'payment-retry',
        revision_sha: head_sha,
        status: 'passed',
        observed: 'One capture',
        trace: {
          expected: { retryCaptures: 1, sameReceipt: true },
          input: { switchProvider: false, payment: { amount: 2500 } },
          observed: { retryCaptures: 1, sameReceipt: true },
          ledger: [],
        },
      },
      {
        id: 'backlog-retry',
        criterion: 'payment-routing-backlog',
        revision_sha: head_sha,
        status: failing ? 'failed' : 'passed',
        observed: wrongAmount ? 'Wrong capture amount' : duplicateCapture ? 'Two captures' : 'One capture',
        trace: {
          expected: { retryCaptures: 1, sameReceipt: true },
          input: { switchProvider: true, payment: { amount: 2500 } },
          observed: { retryCaptures: duplicateCapture ? 2 : 1, sameReceipt: !duplicateCapture },
          ledger: wrongAmount ? [{ phase: 'initial', amount: 2501 }] : [],
        },
      },
    ];
  }

  if (
    [
      'pull-fail',
      'pull-fixed',
      'pull-amount',
      'pull-advisory',
      'freshness-unavailable',
      'stale-head',
    ].includes(scenario)
  ) {
    contract = linkedContract('EVO-102');
    applyPull([...runs.values()][3]);
  }
  if (['trial-observed', 'trial-inconclusive'].includes(scenario)) {
    contract = makeContract('b'.repeat(64), 'EVO-102');
    const run = makeRun('direct-trial', 6);
    run.type = 'stress';
    run.contract_version = contract.version;
    run.report = {
      ...(structuredClone(
        scenario === 'trial-observed' ? samples.stress : samples.stress_inconclusive,
      ) as StressReport),
      run_id: run.run_id,
      attempt_id: run.attempt_id,
      contract_version: contract.version,
    };
    runs.set(run.run_id, run);
  }
  async function delay() {
    await new Promise((resolve) => setTimeout(resolve, 220));
  }
  function read(run_id: string): Assessment {
    const run = runs.get(run_id);
    if (!run) throw new ApiError('not_found');
    return {
      ...structuredClone(run),
      stale: stale || run.verdict === 'stale' || run.contract_version !== contract?.version,
    };
  }
  function assertIssue(issue: string) {
    if (scenario === 'denied') throw new ApiError('denied');
    if (issue !== issue_key) throw new ApiError('not_found');
  }

  return {
    async issueKey() {
      return issue_key;
    },
    async context(issue) {
      await delay();
      assertIssue(issue);
      if (scenario === 'long-data' && contract) {
        contract.criteria[0].statement = 'A'.repeat(256);
        contract.approved_by = 'B'.repeat(160);
      }
      if (scenario === 'unavailable') throw new ApiError('unavailable');
      return {
        issue_key,
        issue_url,
        contract,
        stale,
        catalog: { ...catalog, revisions: scenario === 'empty' ? [] : catalog.revisions },
      };
    },
    async preview(issue, backlog, url) {
      await delay();
      assertIssue(issue);
      if (url !== pullUrl || backlog === issue) throw new ApiError('invalid_pull_url');
      const source_url = 'https://example.atlassian.net/browse/' + backlog;
      return scenario === 'unsupported-scenario'
        ? { status: 'unsupported_scenario', source_url }
        : { status: 'ready', source_url, scenario_digest: digest, excerpt };
    },
    async approve(issue, backlog, pull) {
      await delay();
      assertIssue(issue);
      if (scenario === 'approval-denied') throw new ApiError('denied');
      if (pull && (pull.scenario_digest !== digest || pull.pull_url !== pullUrl || !backlog))
        throw new ApiError('stale_contract');
      contract = pull ? linkedContract(backlog!) : makeContract('b'.repeat(64), backlog);
      stale = false;
      return contract;
    },
    async request(input: RunInput) {
      await delay();
      assertIssue(input.issue_key);
      if (scenario === 'request-denied') throw new ApiError('denied');
      if (scenario === 'request-stale' || stale || input.contract_version !== contract?.version)
        throw new ApiError('stale_contract');
      if (scenario === 'request-unavailable') throw new ApiError('unavailable');
      const candidate = contract.pull
        ? catalog.revisions.find((r) => r.name === 'fixed')
        : catalog.revisions.find((r) => r.sha === input.candidate_sha);
      if (
        !candidate ||
        (!contract.pull && (!input.base_sha || !catalog.revisions.some((r) => r.sha === input.base_sha)))
      )
        throw new ApiError('unsupported_revision');
      if (input.type === 'stress' && !contract.backlog_issue_key) throw new ApiError('missing_backlog');
      const existing = requests.get(input.request_id);
      if (existing && existing.input !== JSON.stringify(input)) throw new ApiError('request_conflict');
      if (!existing) {
        const run = makeRun(candidate.name, runs.size + 10);
        run.run_id = crypto.randomUUID();
        run.attempt_id = crypto.randomUUID();
        run.type = input.type ?? 'assessment';
        run.base_sha = input.base_sha ?? run.base_sha;
        run.contract_version = input.contract_version;
        run.created_at = new Date().toISOString();
        if (contract.pull) applyPull(run);
        let report = run.report!;
        if (run.type === 'stress') {
          const trials = input.trial_shas;
          if (
            !trials ||
            trials[0] === trials[1] ||
            trials.some((sha) => !catalog.revisions.some((r) => r.sha === sha))
          )
            throw new ApiError('unsupported_revision');
          const sample = structuredClone(
            scenario === 'inconclusive' ? samples.stress_inconclusive : samples.stress,
          ) as StressReport;
          report = {
            ...sample,
            trials: trials.map((sha) => {
              const prepared = sample.trials.find((trial) => trial.revision_sha === sha);
              if (!prepared || input.base_sha !== revision('baseline'))
                throw new ApiError('unsupported_revision');
              return prepared;
            }),
          };
        } else if (!contract.pull && input.base_sha !== revision('baseline')) {
          const baseName = catalog.revisions.find((r) => r.sha === input.base_sha)!.name;
          const base = samples[baseName as Exclude<keyof typeof samples, 'stress'>] as AssessmentReport;
          const assessment = report as AssessmentReport;
          assessment.checks[0] = { ...base.checks[1], id: 'baseline-suite' };
        }
        run.report = {
          ...report,
          run_id: run.run_id,
          attempt_id: run.attempt_id,
          base_sha: run.base_sha,
          contract_version: run.contract_version,
        };
        run.status = 'queued';
        run.evidence_status = 'not_verified';
        runs.set(run.run_id, run);
        requests.set(input.request_id, { input: JSON.stringify(input), run, started: Date.now() });
      }
      if (scenario === 'request-retry' && !lostReceipt) {
        lostReceipt = true;
        throw new ApiError('unavailable');
      }
      const run = requests.get(input.request_id)!.run;
      return {
        run_id: run.run_id,
        attempt_id: run.attempt_id,
        issue_url,
        status: run.status,
        pull: run.pull,
      };
    },
    async assessment(issue, run_id) {
      await delay();
      assertIssue(issue);
      if (scenario === 'assessment-unavailable') throw new ApiError('unavailable');
      const pending = [...requests.values()].find((item) => item.run.run_id === run_id);
      if (pending) {
        const elapsed = Date.now() - pending.started;
        pending.run.status =
          elapsed < 600
            ? 'queued'
            : elapsed < 2600
              ? 'running'
              : scenario === 'timeout'
                ? 'timed_out'
                : scenario === 'failed'
                  ? 'failed'
                  : 'completed';
        pending.run.evidence_status = pending.run.status === 'completed' ? 'available' : 'not_verified';
        pending.run.error =
          pending.run.status === 'timed_out'
            ? 'timeout'
            : pending.run.status === 'failed'
              ? 'verification_failed'
              : null;
      }
      const run = read(run_id);
      if (run.status !== 'completed') run.report = null;
      if (scenario === 'mismatched-evidence' && run.report) run.report.contract_version = '0'.repeat(64);
      if (run.report && 'checks' in run.report) {
        if (scenario === 'missing-evidence' && run.run_id.endsWith('4')) {
          run.report.checks = run.report.checks.filter((c) => c.id !== 'idempotency');
          delete run.report.checks.find((c) => c.id === 'mutation')?.witness;
        }
        if (scenario === 'wrong-revision') run.report.checks[1].revision_sha = '0'.repeat(64);
        if (scenario === 'long-data') {
          run.report.checks[2].file = 'long/path/'.repeat(25) + 'billing.ts';
        }
      }
      return run;
    },
    async history(issue, cursor) {
      await delay();
      assertIssue(issue);
      if (scenario === 'history-unavailable') throw new ApiError('unavailable');
      const sorted = [...runs.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
      const start = cursor ? Number(cursor) : 0;
      return {
        items: sorted.slice(start, start + 3).map((run) => {
          const { run_id, type, candidate_sha, contract_version, created_at, status, stale } = read(
            run.run_id,
          );
          return { run_id, type, candidate_sha, contract_version, created_at, status, stale };
        }),
        cursor: start + 3 < sorted.length ? String(start + 3) : null,
      };
    },
    async review(issue, run_id, decision, rationale) {
      await delay();
      assertIssue(issue);
      if (scenario === 'freshness-unavailable') throw new ApiError('pull_unavailable');
      if (scenario === 'review-denied') throw new ApiError('denied');
      const run = read(run_id);
      if (run.stale) throw new ApiError('stale_contract');
      if (isPending(run.status)) throw new ApiError('run_pending');
      if (decision === 'approve' && !canApprove(run)) throw new ApiError('checks_failed');
      const value = {
        reviewer: 'sample-reviewer',
        decision,
        rationale,
        candidate_sha: run.candidate_sha,
        contract_version: run.contract_version,
        recorded_at: new Date().toISOString(),
      };
      runs.get(run_id)!.decision = value;
      return value;
    },
  };
}
