import { createHash } from 'node:crypto'
import { canonicalize } from 'json-canonicalize'
import { z } from 'zod'

export const id = z.string().min(1).max(512).regex(/^[!-~]+$/)
export const sha = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
export const hash = z.string().regex(/^sha256:[a-f0-9]{64}$/)
export const timestamp = z.iso.datetime()
export const scopeSchema = z.strictObject({
  installationId: id, issueId: id, repository: id, base: sha, candidate: sha,
  contractId: id, contractVersion: z.int().positive(), contractDigest: hash,
  packDigest: hash, profileDigest: hash, policyDigest: hash,
  runType: z.enum(['standard', 'stress']),
  requiredChecks: z.array(z.strictObject({ id, ruleRef: id })).min(1).max(256),
})
export type FrozenScope = ReturnType<typeof freezeScope>

export function canonicalJson(value: unknown, format: 'json' | 'jsonb' = 'json') {
  assertSafeJsonKeys(value)
  const parsed = z.json().parse(value)
  const serialized = canonicalize(parsed)
  // JSON.stringify escapes lone surrogates. JCS rejects them.
  JSON.parse(serialized, (key, item) => {
    if (format === 'jsonb' && (key.includes('\0') || (typeof item === 'string' && item.includes('\0')))) {
      throw new PersistenceError('integrity')
    }
    if (key.isWellFormed() && (typeof item !== 'string' || item.isWellFormed())) return item
    throw new TypeError('invalid Unicode in canonical input')
  })
  return serialized
}

// Zod omits __proto__ properties when parsing an object. Reject them before any schema transforms.
export function assertSafeJsonKeys(value: unknown, maxDepth = 128) {
  const stack = [{value, depth: 0}]
  const seen = new Set<object>()
  while (stack.length) {
    const {value: item, depth} = stack.pop()!
    if (depth > maxDepth) throw new PersistenceError('too_large')
    if (!item || typeof item !== 'object' || seen.has(item)) continue
    seen.add(item)
    if (Object.hasOwn(item, '__proto__')) throw new TypeError('unsupported JSON property __proto__')
    for (const child of Object.values(item)) stack.push({value:child, depth:depth + 1})
  }
}

export function digest(value: unknown) {
  return 'sha256:' + createHash('sha256').update(canonicalJson(value)).digest('hex')
}

export function freezeScope(input: unknown) {
  assertSafeJsonKeys(input)
  const scope = scopeSchema.parse(input)
  const requiredChecks = [...scope.requiredChecks].sort((a, b) => a.id < b.id ? -1 : Number(a.id > b.id))
  if (new Set(requiredChecks.map(check => check.id)).size !== requiredChecks.length) {
    throw new PersistenceError('integrity')
  }
  if (scope.base.length !== scope.candidate.length) throw new TypeError('revision formats differ')
  const snapshot = { ...scope, requiredChecks }
  return { snapshot, scopeDigest: digest({ version: 1, ...snapshot }) }
}

export class PersistenceError extends Error {
  readonly code: 'conflict' | 'denied' | 'stale' | 'integrity' | 'unavailable' | 'too_large'

  constructor(code: PersistenceError['code']) {
    super(code)
    this.code = code
  }
}
