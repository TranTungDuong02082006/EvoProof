import { expect, test } from 'vitest'
import { runScenario } from '../src/run.ts'

test('the independent probe separates a surviving mutant from the green original', async () => {
  const caseResult = await runScenario('weak-tests')
  expect(caseResult.observations).toMatchObject({
    candidateSuite:'passed', paymentCount:1, mutantSuite:'passed', mutantPaymentCount:2, finding:'test_weakness',
  })
  expect(caseResult.mutantRevision).not.toBe(caseResult.revision)
})
