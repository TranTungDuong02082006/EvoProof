import { expect, test } from 'vitest'
import { runScenario } from '../src/run.ts'

test('a CI-green candidate duplicates payment and the repair preserves comparable history', async () => {
  const broken = await runScenario('defect')
  const fixed = await runScenario('repair')
  expect(broken.revision).not.toBe(fixed.revision)
  expect(broken.observations).toMatchObject({candidateSuite:'passed',paymentCount:2})
  expect(fixed.observations).toMatchObject({candidateSuite:'passed',paymentCount:1})
  expect(broken.input).toEqual(fixed.input)
  expect(broken.profileDigest).toBe(fixed.profileDigest)
  expect(broken.checkPackDigest).toBe(fixed.checkPackDigest)
  expect(fixed.predecessor).toBe(broken.revision)
})
