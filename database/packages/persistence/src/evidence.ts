import { z } from 'zod'
import { assertSafeJsonKeys, canonicalJson, digest, hash, id, PersistenceError, timestamp } from './scope.ts'
import type { FrozenScope } from './scope.ts'

export const maxResultBytes = 512 * 1024
export const maxPassportBytes = 200 * 1024

export const resultIdentitySchema = z.strictObject({
  jobId: id, attemptId: id, generation: z.int().positive(), scopeDigest: hash,
})
export type ResultIdentity = z.infer<typeof resultIdentitySchema>
const checks = z.strictObject({
  id, ruleRef: id, checkerVersion: id, subject: z.enum(['base', 'candidate', 'mutant']),
  expected: z.json(), observed: z.json(), probeInputs: z.record(z.string(), z.json()).optional(), outcome: z.enum(['passed', 'failed', 'not_verified', 'timed_out']),
  durationMs: z.int().nonnegative(), location: z.string().max(2048).optional(),
})
const resultSchema = resultIdentitySchema.extend({
  outcome: z.enum(['finished', 'timed_out']),
  execution: z.strictObject({
    command: z.array(z.string().max(1024)).min(1).max(32), packDigest: hash, imageDigest: hash, observedAt: timestamp,
  }),
  checks: z.array(checks).max(256),
  findings: z.array(z.strictObject({ code: id, blocking: z.boolean(), detail: z.string().max(4096) })).max(256),
  logs: z.array(z.string().max(32 * 1024)).max(64),
})

export function validateResult(expected: ResultIdentity, input: unknown) {
  assertSafeJsonKeys(input, 24)
  const result = resultSchema.parse(input)
  for (const key of Object.keys(expected) as (keyof ResultIdentity)[]) {
    if (result[key] !== expected[key]) throw new PersistenceError('integrity')
  }
  if (new Set(result.checks.map(check => check.id)).size !== result.checks.length) {
    throw new PersistenceError('integrity')
  }
  if (Buffer.byteLength(canonicalJson(result, 'jsonb')) > maxResultBytes) throw new PersistenceError('too_large')
  return { result, acceptedResultDigest: digest(result) }
}

export class PassportBudgetError extends PersistenceError {
  readonly resultDigest: string

  constructor(resultDigest: string) {
    super('too_large')
    this.resultDigest = resultDigest
  }
}

export function buildPassport(scope: FrozenScope, expected: ResultIdentity, input: unknown, budget = maxPassportBytes) {
  const { result, acceptedResultDigest } = validateResult(expected, input)
  if (result.scopeDigest !== scope.scopeDigest || result.execution.packDigest !== scope.snapshot.packDigest) {
    throw new PersistenceError('integrity')
  }
  const byId = new Map(result.checks.filter(check => check.subject === 'candidate').map(check => [check.id, check]))
  const missing = scope.snapshot.requiredChecks
    .filter(check => byId.get(check.id)?.ruleRef !== check.ruleRef)
    .map(check => check.id)
  const complete = result.outcome === 'finished' && !missing.length &&
    scope.snapshot.requiredChecks.every(check => ['passed', 'failed'].includes(byId.get(check.id)!.outcome))
  const allPass = complete && result.checks.every(check => check.outcome === 'passed') &&
    result.findings.every(finding => !finding.blocking)
  const payload = {
    ...result, normalizationVersion: 1, acceptedResultDigest, complete, allPass, missing,
    logs: [...result.logs], logsTruncated: false,
  }
  const fits = () => Buffer.byteLength(canonicalJson({ payload, passportDigest: 'sha256:' + '0'.repeat(64) })) <= budget
  if (!fits()) {
    payload.logs = []
    payload.logsTruncated = result.logs.length > 0
    if (!fits()) throw new PassportBudgetError(acceptedResultDigest)
  }
  return { payload, acceptedResultDigest, passportDigest: digest(payload) }
}
