import assert from 'node:assert/strict';
import test from 'node:test';
import { scoreStudy } from '../research/score-agent-study.js';

const session = {
  task_id: 'held-out-1', repeat: 1,
  context_ref: 'task-v1', budget_ref: 'budget-v1', oracle_ref: 'oracle-v1',
};
const baseline = { ...session, arm: 'baseline', outcome: 'timeout' };
const treatment = {
  ...session, arm: 'live_mcp', outcome: 'completed', commit_ref: 'approved-commit',
  result: { acceptance: true, regression: true, architecture: true },
};
const study = sessions => ({ version: 'test', protocol_version: 'test', sessions });

test('study counts timeouts and evaluates paired success at task level', () => {
  const scores = scoreStudy(study([baseline, treatment]));
  assert.equal(scores.task_count, 1);
  assert.equal(scores.totals.baseline.timeout, 1);
  assert.equal(scores.totals.baseline.successes, 0);
  assert.equal(scores.totals.live_mcp.successes, 1);
  assert.equal(scores.paired_task_delta_percentage_points, 100);
});

test('study rejects missing pairs and unequal budgets', () => {
  assert.throws(() => scoreStudy(study([baseline])), /Missing comparison session/);
  assert.throws(() => scoreStudy(study([baseline, { ...treatment, budget_ref: 'changed' }])), /Unmatched/);
});
