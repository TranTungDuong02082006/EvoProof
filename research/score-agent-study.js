import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const arms = ['baseline', 'live_mcp'];
const outcomes = ['completed', 'timeout', 'incomplete', 'tool_error'];
const checks = ['acceptance', 'regression', 'architecture'];

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

export function scoreStudy(study) {
  requireValue(study?.version && study?.protocol_version && Array.isArray(study.sessions) &&
    study.sessions.length > 0, 'Study version, protocol version and sessions are required');
  const sessions = new Set();
  const tasks = new Map();
  for (const session of study.sessions) {
    const { task_id, arm, repeat, outcome, context_ref, budget_ref, oracle_ref, result } = session;
    const key = JSON.stringify([task_id, arm, repeat]);
    requireValue(typeof task_id === 'string' && task_id && arms.includes(arm) &&
      Number.isInteger(repeat) && repeat >= 1 && outcomes.includes(outcome) &&
      [context_ref, budget_ref, oracle_ref].every(value => typeof value === 'string' && value),
    'Invalid session identity, outcome or protocol reference');
    requireValue(!sessions.has(key), `Duplicate session: ${key}`);
    sessions.add(key);
    if (outcome === 'completed') {
      requireValue(typeof session.commit_ref === 'string' && session.commit_ref &&
        checks.every(check => typeof result?.[check] === 'boolean'),
      `Completed sessions require commit and independent oracle results: ${key}`);
    }
    if (!tasks.has(task_id)) tasks.set(task_id, new Map());
    const byRepeat = tasks.get(task_id);
    if (!byRepeat.has(repeat)) byRepeat.set(repeat, {});
    byRepeat.get(repeat)[arm] = session;
  }

  const totals = Object.fromEntries(arms.map(arm => [arm, {
    sessions: 0, successes: 0, completed: 0, timeout: 0, incomplete: 0, tool_error: 0,
  }]));
  const byTask = [];
  for (const [task_id, byRepeat] of tasks) {
    const wins = Object.fromEntries(arms.map(arm => [arm, 0]));
    for (const [repeat, pair] of byRepeat) {
      const { baseline, live_mcp } = pair;
      requireValue(baseline && live_mcp, `Missing comparison session for ${task_id} repeat ${repeat}`);
      requireValue(['context_ref', 'budget_ref', 'oracle_ref'].every(field => baseline[field] === live_mcp[field]),
        `Unmatched protocol inputs for ${task_id} repeat ${repeat}`);
      for (const arm of arms) {
        const session = pair[arm];
        totals[arm].sessions++;
        totals[arm][session.outcome]++;
        if (session.outcome === 'completed' && checks.every(check => session.result[check])) {
          totals[arm].successes++;
          wins[arm]++;
        }
      }
    }
    byTask.push({
      task_id, repeats: byRepeat.size,
      baseline_successes: wins.baseline, live_mcp_successes: wins.live_mcp,
      delta_percentage_points: 100 * (wins.live_mcp - wins.baseline) / byRepeat.size,
    });
  }
  return {
    dataset_version: study.version,
    protocol_version: study.protocol_version,
    task_count: byTask.length,
    totals,
    paired_task_delta_percentage_points:
      byTask.reduce((sum, task) => sum + task.delta_percentage_points, 0) / byTask.length,
    tasks: byTask,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (!process.argv[2]) throw new Error('Usage: npm run research:score -- path/to/study.json');
    const study = JSON.parse(await readFile(process.argv[2], 'utf8'));
    console.log(JSON.stringify(scoreStudy(study), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
