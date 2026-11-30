import { expect, test } from 'vitest'
import { inspectBoundary, runScenario } from '../src/run.ts'

test('a resolved forbidden edge has a location and unresolved evidence remains unverified', async () => {
  const resolved = await runScenario('forbidden-import')
  expect(resolved.observations).toMatchObject({boundary:{
    status:'failed', rule:'billing-domain-boundary', file:'billing.ts', line:1,
    edge:['billing.ts','infrastructure.ts'],
  }})
  const unresolved = await runScenario('unresolved-import')
  expect(unresolved.observations).toMatchObject({boundary:{
    status:'not_verified', rule:'billing-domain-boundary', file:'billing.ts', line:1,
  }})
  expect(unresolved.observations).not.toHaveProperty('boundary.edge')
  expect(unresolved.profileDigest).toBe(resolved.profileDigest)
})

test('unsupported module loads are unverified and do not mask a confirmed static edge', () => {
  expect(inspectBoundary("async function load() { await import('./missing.ts') }"))
    .toMatchObject({status:'not_verified',line:1})
  expect(inspectBoundary("const provider = require('./missing.ts')"))
    .toMatchObject({status:'not_verified',line:1})
  expect(inspectBoundary("import './missing.ts';\nimport './infrastructure.ts';"))
    .toMatchObject({status:'failed',line:2,edge:['billing.ts','infrastructure.ts']})
})
