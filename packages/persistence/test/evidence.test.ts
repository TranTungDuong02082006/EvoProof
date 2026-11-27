import { expect, test } from 'vitest'
import { buildPassport } from '../src/evidence.ts'
import { freezeScope } from '../src/scope.ts'
import { scope } from './sample.ts'

const frozen = freezeScope(scope)
const identity = { jobId: 'job', attemptId: 'attempt', generation: 1, scopeDigest: frozen.scopeDigest }
const envelope = {
  ...identity, execution: { command: ['fixture-check'], imageDigest: scope.packDigest, packDigest: scope.packDigest, observedAt: '2026-11-27T00:00:00Z' },
  outcome: 'finished', checks: [{ id: 'one', ruleRef: 'criterion-1', checkerVersion: 'v1', subject: 'candidate', expected: 1, observed: 1, outcome: 'passed', durationMs: 1 }],
  findings: [{ code: 'example', blocking: true, detail: 'retained' }], logs: ['x'.repeat(5000)]
}

test('missing required observations cannot yield an all-pass and optional logs can be dropped', () => {
  const report = buildPassport(frozen, identity, envelope, 2500)
  expect(report.payload.complete).toBe(false)
  expect(report.payload.allPass).toBe(false)
  expect(report.payload.missing).toEqual(['two'])
  expect(report.payload.logsTruncated).toBe(true)
  expect(report.payload.findings).toEqual(envelope.findings)
  expect(report.passportDigest).not.toBe(report.acceptedResultDigest)
  expect(() => buildPassport(frozen, identity, envelope, 100)).toThrow()
})

test('rejects duplicate check IDs and preserves timeout granularity', () => {
  expect(() => buildPassport(frozen, identity, {...envelope, checks: [...envelope.checks, ...envelope.checks]})).toThrow()
  const checkTimeout = {...envelope, checks: [{...envelope.checks[0], outcome: 'timed_out'}]}
  expect(buildPassport(frozen, identity, checkTimeout).payload.outcome).toBe('finished')
  expect(buildPassport(frozen, identity, {...checkTimeout, outcome: 'timed_out'}).payload.outcome).toBe('timed_out')
})

test('a base observation cannot satisfy the candidate inventory', () => {
  const base = {...envelope.checks[0], subject: 'base'}
  const result = {...envelope, checks: [base, {...base, id: 'two', ruleRef: 'criterion-2', subject: 'candidate'}]}
  expect(buildPassport(frozen, identity, result).payload).toMatchObject({missing:['one'], allPass:false})
})

test('a passing check with the wrong criterion cannot satisfy the frozen inventory', () => {
  const first = {...envelope.checks[0], ruleRef: 'unrelated'}
  const second = {...envelope.checks[0], id:'two', ruleRef:'criterion-2'}
  expect(buildPassport(frozen, identity, {...envelope, checks:[first, second]}).payload)
    .toMatchObject({missing:['one'], allPass:false})
})
