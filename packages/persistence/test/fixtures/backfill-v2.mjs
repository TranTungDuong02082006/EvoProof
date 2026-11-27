import { createHash } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'

const [seed, sidecar, mode] = process.argv.slice(2)
const source = JSON.parse(await readFile(seed, 'utf8'))
const previous = JSON.parse(await readFile(sidecar, 'utf8'))
const row = source.find(entry => entry.sequence > previous.checkpoint)
if (row) {
  const bytes = row.serializedPassport + (mode === 'corrupt' ? ' ' : '')
  const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
  if (digest !== row.passportDigest || digest !== row.decision.reportDigest) throw new Error('history validation failed')
  const next = sidecar + '.next'
  await writeFile(next, JSON.stringify({checkpoint:row.sequence, records:{
    ...previous.records, [row.installationId]:JSON.parse(bytes),
  }}))
  await rename(next, sidecar)
}
if (mode === 'pause') {
  process.stdout.write('checkpoint persisted\n')
  setInterval(() => {}, 1000)
}
