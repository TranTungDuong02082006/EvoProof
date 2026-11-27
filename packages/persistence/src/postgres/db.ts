import type { Pool, PoolClient } from 'pg'
import { id } from '../scope.ts'

export async function transact<T>(pool: Pool, execute: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  let discard = false
  // PostgreSQL can disconnect while a transaction is awaiting the review store.
  const onClientError = () => { discard = true }
  client.on('error', onClientError)
  try {
    await client.query('BEGIN')
    const result = await execute(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      discard = true
    }
    throw error
  } finally {
    client.off('error', onClientError)
    client.release(discard)
  }
}

export function tenant<T>(pool: Pool, installation: string, execute: (client: PoolClient) => Promise<T>) {
  id.parse(installation)
  return transact(pool, async client => {
    await client.query("SELECT set_config('evoproof.installation_id', $1, true)", [installation])
    return execute(client)
  })
}

export async function installationEnabled(client: PoolClient, installation: string) {
  // Lifecycle calls share the same lock with the exclusive disable transaction.
  await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1, 9687))", [installation])
  const result = await client.query<{ enabled: boolean }>(
    'SELECT enabled FROM evoproof.installations WHERE id=$1', [installation],
  )
  return result.rows[0]?.enabled === true
}

export function setEnabled(pool: Pool, installation: string, enabled: boolean) {
  id.parse(installation)
  return transact(pool, async client => {
    const result = await client.query('UPDATE evoproof.installations SET enabled=$2 WHERE id=$1', [installation, enabled])
    return result.rowCount === 1
  })
}
