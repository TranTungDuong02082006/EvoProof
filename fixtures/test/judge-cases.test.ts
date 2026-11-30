import { expect, test } from 'vitest'
import { runScenario } from '../src/run.ts'

test('controlled timeout remains unverified and the alternate case has another revision and input', async () => {
  expect((await runScenario('timeout')).observations).toMatchObject({status:'not_verified',reason:'timeout'})
  const main = await runScenario('defect')
  const alternate = await runScenario('alternate')
  expect(alternate.revision).not.toBe(main.revision)
  expect(alternate.input).not.toEqual(main.input)
  expect(alternate.observations).toMatchObject({candidateSuite:'failed',paymentCount:2})
})
