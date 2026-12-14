import { expect, test } from 'vitest'
import { canonicalJson, digest, freezeScope } from '../src/scope.ts'
import { scope } from './sample.ts'

test('canonicalizes the RFC 8785 example and preserves ordered arrays', () => {
  expect(canonicalJson({ numbers: [333333333.33333329, 1e30, 4.50, 2e-3, 1e-27], literals: [null, true, false] }))
    .toBe('{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27]}')
  expect(digest(['first', 'second'])).not.toBe(digest(['second', 'first']))
  expect(() => canonicalJson({ bad: Infinity })).toThrow()
  expect(() => canonicalJson(JSON.parse('{"nested":{"__proto__":{"a":"b"}}}'))).toThrow()
  expect(() => canonicalJson({ bad: '\uD800' })).toThrow()
})

test('pins full revision and policy scope and normalizes the check inventory', () => {
  expect(freezeScope({...scope, requiredChecks: [...scope.requiredChecks].reverse()}).scopeDigest)
    .toBe(freezeScope({...scope, requiredChecks: scope.requiredChecks}).scopeDigest)
  expect(freezeScope(scope).scopeDigest).not.toBe(freezeScope({...scope, candidate: 'c'.repeat(40)}).scopeDigest)
  expect(freezeScope(scope).scopeDigest).not.toBe(freezeScope({...scope, policyDigest: 'sha256:'+'e'.repeat(64)}).scopeDigest)
  expect(() => freezeScope({...scope, candidate: 'abc'})).toThrow()
})
