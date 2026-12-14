import { expect, test } from 'vitest'
import { runScenario } from '../src/run.ts'

test('both pinned trials use the same suite and exhibit different boundary behavior', async () => {
  const [direct, adapter] = await Promise.all([runScenario('direct-trial'),runScenario('adapter-trial')])
  expect(direct.revision).not.toBe(adapter.revision)
  expect(direct.runtime).toBe(adapter.runtime)
  expect(direct.profileDigest).toBe(adapter.profileDigest)
  expect(direct.checkPackDigest).toBe(adapter.checkPackDigest)
  expect(direct.probeInputs).toEqual(adapter.probeInputs)
  expect(direct.probeInputs).toMatchObject({
    'baseline-behavior':{key:'first',amount:25},
    'backlog-acceptance':{secondary:{key:'secondary',amount:3,region:'secondary'}},
    boundary:{},
  })
  expect(direct.changedModules).toEqual(['billing.ts','infrastructure.ts'])
  expect(adapter.changedModules).toEqual(['composition.ts','infrastructure.ts'])
  expect(direct.observations).toMatchObject({candidateSuite:'passed',paymentCount:1,backlog:'passed',boundary:{status:'failed'}})
  expect(adapter.observations).toMatchObject({candidateSuite:'passed',paymentCount:1,backlog:'passed',boundary:{status:'passed'}})
})
