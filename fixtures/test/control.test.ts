import { expect, test } from 'vitest'
import { catalog, resolveRevision } from '../src/catalog.ts'
import { runScenario } from '../src/run.ts'

test('two isolated resets recreate the pinned Git control and one recorded payment', async () => {
  const manifest = await catalog()
  const control = manifest.revisions.baseline
  expect(control.commit).toMatch(/^[0-9a-f]{40}$/)
  expect(control.sourceDigest).toMatch(/^sha256:[0-9a-f]{64}$/)
  const first = await runScenario('control')
  const second = await runScenario('control')
  expect(first).toEqual(second)
  expect(first.observations).toMatchObject({candidateSuite:'passed',paymentCount:1})
})

test('registry rejects abbreviated and unregistered IDs, absent permission and modified source', async () => {
  const manifest = await catalog()
  const control = manifest.revisions.baseline
  expect(resolveRevision(manifest,control.commit)).toBe('baseline')
  expect(() => resolveRevision(manifest,control.commit.slice(0,8))).toThrow()
  expect(() => resolveRevision(manifest,'a'.repeat(40))).toThrow()
  await expect(catalog({...manifest,permission:undefined})).rejects.toThrow()
  await expect(catalog({...manifest,revisions:{...manifest.revisions,baseline:{...control,sourceDigest:'sha256:'+'a'.repeat(64)}}}))
    .rejects.toThrow()
})
