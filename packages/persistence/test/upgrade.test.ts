import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdtemp, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { canonicalJson } from '../src/scope.ts'

type OldRecord = {
  sequence: number; installationId: string; serializedPassport: string; passportDigest: string;
  decision: { reportDigest: string; action: string };
}
type Derived = { checkpoint: number; records: Record<string, unknown> }
const seed = new URL('./fixtures/history-v1.json', import.meta.url)

test('a synthetic predecessor can read original bytes during interrupted derived backfill', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'evo-upgrade-'))
  try {
    const old = JSON.parse(await readFile(seed, 'utf8')) as OldRecord[]
    const sourceBytes = await readFile(seed, 'utf8')
    const oldRead = (sequence: number) => old.find(row => row.sequence === sequence)!.serializedPassport
    const sidecar = join(dir, 'test-backfill.json')
    await writeFile(sidecar, '{"checkpoint":0,"records":{}}')

    const batch = async (alter: (row: OldRecord) => string = row => row.serializedPassport) => {
      const previous = JSON.parse(await readFile(sidecar, 'utf8')) as Derived
      const row = old.find(entry => entry.sequence > previous.checkpoint)
      if (!row) return
      const bytes = alter(row)
      const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
      if (digest !== row.passportDigest || digest !== row.decision.reportDigest) throw new Error('history validation failed')
      const next = sidecar + '.next'
      await writeFile(next, canonicalJson({checkpoint:row.sequence, records:{
        ...previous.records, [row.installationId]:JSON.parse(bytes),
      }}))
      await rename(next, sidecar)
    }

    await batch()
    expect(JSON.parse(await readFile(sidecar, 'utf8')).checkpoint).toBe(1)
    await expect(batch(row => row.serializedPassport + ' ')).rejects.toThrow('history validation failed')
    expect(JSON.parse(await readFile(sidecar, 'utf8')).checkpoint).toBe(1)
    expect(oldRead(2)).toBe(old[1].serializedPassport)
    await batch()
    const migrated = await readFile(sidecar, 'utf8')
    await batch()
    expect(await readFile(sidecar, 'utf8')).toBe(migrated)
    expect(Object.keys(JSON.parse(migrated).records)).toEqual(['install-1','install-2'])
    expect(await readFile(seed, 'utf8')).toBe(sourceBytes)
  } finally {
    await rm(dir, {recursive:true, force:true})
  }
})
