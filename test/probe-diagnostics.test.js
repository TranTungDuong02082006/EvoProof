import assert from 'node:assert/strict';
import test from 'node:test';
import { FIXTURE_ID, revisionNamed } from '../backend/catalog.js';
import { createVerifier } from '../backend/verify.js';

const sha = name => revisionNamed(name).sha;
const scope = {
  run_id: '7f4f8d34-0000-4000-8000-000000000001',
  attempt_id: '42285262-0000-4000-8000-000000000001',
  fixture_id: FIXTURE_ID, base_sha: sha('baseline'), contract_version: 'probe-diagnostics',
};

function failedVerifier(error, events) {
  return createVerifier({
    async runProbe() { throw error; },
    onProbeError: event => events.push(event),
  });
}

test('Docker failures log bounded, redacted stderr with the run identity', async () => {
  const events = [];
  const verifier = failedVerifier(Object.assign(new Error('command must not be logged'), {
    code: 125,
    stderr: 'docker: failed to create task\nAuthorization: Bearer test-secret\n' +
      'https://user:password@example.com\n' + 'x'.repeat(3000),
  }), events);
  const result = await verifier.verify({ ...scope, candidate_sha: sha('fixed') });
  assert.equal(result.checks[0].status, 'not_verified');
  assert.equal(result.checks[0].observed, 'Probe could not finish');
  assert.equal(events.length, 3);
  const [event] = events;
  assert.equal(event.event, 'verifier_probe_failed');
  assert.equal(event.run_id, scope.run_id);
  assert.equal(event.attempt_id, scope.attempt_id);
  assert.equal(event.probe, 'suite');
  assert.equal(event.revision_sha, scope.base_sha);
  assert.equal(event.exit_code, 125);
  assert.equal(event.timed_out, false);
  assert.equal(event.stderr.length, 2048);
  assert.match(event.stderr, /docker: failed to create task/);
  assert.doesNotMatch(JSON.stringify(event), /test-secret|user:password|command must not be logged/);
  assert.doesNotMatch(JSON.stringify(result), /docker:|test-secret/);
});

test('stress probe timeouts stay inconclusive and log run ID and signal', async () => {
  const events = [];
  const verifier = failedVerifier(Object.assign(new Error('timed out'), {
    killed: true, signal: 'SIGTERM', code: null,
  }), events);
  const result = await verifier.stress({ ...scope, trial_shas: [sha('direct-trial'), sha('adapter-trial')] });
  assert.equal(result.outcome, 'inconclusive');
  assert.equal(result.trials[0].checks[0].observed, 'Probe timed out');
  assert.equal(events.length, 4);
  for (const event of events) {
    assert.equal(event.run_id, scope.run_id);
    assert.equal(event.signal, 'SIGTERM');
    assert.equal(event.exit_code, null);
    assert.equal(event.timed_out, true);
  }
});
