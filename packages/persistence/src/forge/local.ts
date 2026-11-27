import { randomUUID } from 'node:crypto'
import { open, readFile, rename, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { canonicalJson, PersistenceError } from '../scope.ts'
import type { ReviewStore, Stored } from './store.ts'

/** Single-opener adapter for development and restart rehearsals. */
export async function openLocalReviewStore(path: string): Promise<ReviewStore> {
  const source = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '{"version":1,"records":[]}'
    throw error
  })
  const snapshot = JSON.parse(source) as { version: number; records: Stored<unknown>[] }
  if (snapshot.version !== 1 || !Array.isArray(snapshot.records)) throw new PersistenceError('integrity')
  let records = new Map(snapshot.records.map(record => [record.key, record]))
  let previous = Promise.resolve()

  return {
    async get<T>(key: string) {
      return structuredClone(records.get(key)) as Stored<T> | undefined
    },
    async scan<T>(prefix: string, after: string, limit: number) {
      const keys = [...records.keys()].filter(key => key.startsWith(prefix) && key > after).sort().slice(0, limit)
      return structuredClone(keys.map(key => records.get(key)!)) as Stored<T>[]
    },
    commit(changes) {
      const operation = previous.then(async () => {
        if (changes.length > 25 || new Set(changes.map(change => change.key)).size !== changes.length) {
          throw new PersistenceError('integrity')
        }
        if (!changes.every(change => (records.get(change.key)?.version ?? 0) === change.expected)) return false
        const copy = new Map(records)
        for (const {key, expected, value} of changes) {
          if (value === undefined) continue
          if (Buffer.byteLength(canonicalJson(value)) > 220 * 1024) throw new PersistenceError('too_large')
          copy.set(key, {key, version: expected + 1, value: structuredClone(value)})
        }
        const temporary = path + '.' + randomUUID() + '.tmp'
        const handle = await open(temporary, 'wx', 0o600)
        try {
          try {
            await handle.writeFile(canonicalJson({ version: 1, records: [...copy.values()] }))
            await handle.sync()
          } finally {
            await handle.close()
          }
          await rename(temporary, path)
          records = copy
          const directory = await open(dirname(path), 'r')
          try {
            await directory.sync()
          } finally {
            await directory.close()
          }
        } finally {
          await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error
          })
        }
        return true
      })
      previous = operation.then(() => {}, () => {})
      return operation
    },
  }
}
