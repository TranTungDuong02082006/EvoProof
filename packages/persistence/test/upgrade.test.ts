import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, test } from 'vitest'

const seed = fileURLToPath(new URL('./fixtures/history-v1.json', import.meta.url))
const worker = fileURLToPath(new URL('./fixtures/backfill-v2.mjs', import.meta.url))

test('the old bytes survive a process kill and the derived backfill resumes at its checkpoint', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'evo-upgrade-'))
  const sidecar = join(dir, 'test-backfill.json')
  let child: ReturnType<typeof spawn> | undefined
  try {
    const sourceBytes = await readFile(seed, 'utf8')
    await writeFile(sidecar, '{"checkpoint":0,"records":{}}')
    child = spawn(process.execPath,[worker,seed,sidecar,'pause'], {stdio:['ignore','pipe','inherit']})
    const closed = once(child,'close')
    const checkpoint = once(child.stdout!,'data')
    const message = await Promise.race([checkpoint,closed])
    expect(String(message[0])).toBe('checkpoint persisted\n')
    child.kill('SIGKILL')
    expect(await closed).toEqual([null,'SIGKILL'])
    expect(JSON.parse(await readFile(sidecar, 'utf8')).checkpoint).toBe(1)
    const batch = (mode = '') => promisify(execFile)(process.execPath,[worker,seed,sidecar,mode])
    await expect(batch('corrupt')).rejects.toThrow('history validation failed')
    expect(JSON.parse(await readFile(sidecar, 'utf8')).checkpoint).toBe(1)
    expect(await readFile(seed, 'utf8')).toBe(sourceBytes)
    await batch()
    const migrated = await readFile(sidecar, 'utf8')
    await batch()
    expect(await readFile(sidecar, 'utf8')).toBe(migrated)
    expect(JSON.parse(migrated).checkpoint).toBe(2)
    expect(Object.keys(JSON.parse(migrated).records)).toEqual(['install-1','install-2'])
    expect(await readFile(seed, 'utf8')).toBe(sourceBytes)
  } finally {
    child?.kill()
    await rm(dir, {recursive:true, force:true})
  }
})
