import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import type { Pool } from 'pg'
import { transact } from './db.ts'

type Migration = { version: number; sql: string }
const migrationsDir = new URL('../../migrations/postgres/', import.meta.url)

export async function migrate(pool: Pool, target = Infinity, extra: Migration[] = []) {
  const names = (await readdir(migrationsDir)).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()
  const files = await Promise.all(names.map(async name => ({
    version: Number(name.slice(0, 4)), sql: await readFile(new URL(name, migrationsDir), 'utf8'),
  })))
  const migrations = [...files, ...extra].sort((a, b) => a.version - b.version)
  if (migrations.some((migration, i) => migration.version !== i + 1)) {
    throw new Error('migration versions must form one continuous sequence')
  }
  await transact(pool, async client => {
    await client.query('SELECT pg_advisory_xact_lock(357142910)')
    await client.query('CREATE SCHEMA IF NOT EXISTS evoproof')
    await client.query(`CREATE TABLE IF NOT EXISTS evoproof.schema_migrations (
      version integer PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
    )`)
    const ledger = (await client.query<{version: number; checksum: string}>(
      'SELECT version, checksum FROM evoproof.schema_migrations ORDER BY version',
    )).rows
    for (const [index, row] of ledger.entries()) {
      const migration = migrations[index]
      if (!migration || migration.version !== row.version || checksum(migration.sql) !== row.checksum) {
        throw new Error(`migration ledger mismatch at version ${row.version}`)
      }
    }
    for (const {version, sql} of migrations.slice(ledger.length)) {
      if (version > target) break
      await client.query(sql)
      await client.query('INSERT INTO evoproof.schema_migrations (version,checksum) VALUES ($1,$2)', [version, checksum(sql)])
    }
  })
}

function checksum(sql: string) {
  return createHash('sha256').update(sql).digest('hex')
}
