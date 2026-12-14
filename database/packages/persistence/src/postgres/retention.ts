import type { Pool, PoolClient } from 'pg'
import { z } from 'zod'
import { PassportBudgetError } from '../evidence.ts'
import type { PublicationFence } from '../forge/publication.ts'
import { digest, hash, PersistenceError, timestamp } from '../scope.ts'
import { installationEnabled, tenant, transact } from './db.ts'
import { batchSize } from './lease.ts'

const windowSize = z.int().min(1).max(2_147_483_647)
const jobKey = z.uuid()

export function lookupResult(pool: Pool, installation: string, jobId: string, publicationWindowMs: number) {
  jobKey.parse(jobId)
  windowSize.parse(publicationWindowMs)
  return tenant(pool, installation, async client => {
    if (!await installationEnabled(client, installation)) return { state: 'unavailable' as const }
    const row = (await client.query<{result_digest: string; generation: number; payload: unknown}>(`
      SELECT result_digest,generation,payload FROM evoproof.job_results WHERE installation_id=$1 AND job_id=$2
        AND accepted_at > statement_timestamp()-$3::int*interval '1 millisecond'
    `, [installation, jobId, publicationWindowMs])).rows[0]
    return row ? { state: 'available' as const, digest: row.result_digest, generation: row.generation, payload: row.payload }
      : { state: 'unavailable' as const }
  })
}

const pendingCursor = z.strictObject({installationDigest: hash, acceptedAt: timestamp, jobId: jobKey})

export function pendingResults(pool: Pool, installation: string, publicationWindowMs: number, limit: number, cursor?: string) {
  windowSize.parse(publicationWindowMs)
  batchSize.parse(limit)
  const after = decodeCursor(installation, cursor)
  return tenant(pool, installation, async client => {
    if (!await installationEnabled(client, installation)) return { records: [], nextCursor: null }
    const {rows} = await client.query<{job_id: string; result_digest: string; accepted_at: string}>(`
      SELECT r.job_id,r.result_digest,
        to_char(r.accepted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS accepted_at
      FROM evoproof.job_results r
      WHERE r.installation_id=$1 AND r.acknowledged_at IS NULL
        AND r.accepted_at > statement_timestamp()-$2::int*interval '1 millisecond'
        AND ($3::timestamptz IS NULL OR (r.accepted_at,r.job_id) > ($3::timestamptz,$4::uuid))
        AND NOT EXISTS (SELECT 1 FROM evoproof.publication_failures f
          WHERE (f.installation_id,f.job_id)=(r.installation_id,r.job_id))
      ORDER BY r.accepted_at,r.job_id LIMIT $5
    `, [installation, publicationWindowMs, after?.acceptedAt ?? null, after?.jobId ?? null, limit + 1])
    const page = rows.slice(0, limit)
    const last = page.at(-1)
    const nextCursor = last && rows.length > limit
      ? Buffer.from(JSON.stringify({installationDigest:digest(installation), acceptedAt:last.accepted_at, jobId:last.job_id})).toString('base64url')
      : null
    return { records: page.map(({job_id,result_digest}) => ({job_id,result_digest})), nextCursor }
  })
}

function decodeCursor(installation: string, cursor?: string) {
  if (cursor === undefined) return null
  if (cursor.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new PersistenceError('integrity')
  try {
    const value = pendingCursor.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')))
    if (value.installationDigest === digest(installation)) return value
  } catch {
    throw new PersistenceError('integrity')
  }
  throw new PersistenceError('integrity')
}

export function publicationFence(pool: Pool, publicationWindowMs: number): PublicationFence {
  windowSize.parse(publicationWindowMs)
  return async ({installationId, jobId, resultDigest, generation}, commit) => {
    jobKey.parse(jobId)
    hash.parse(resultDigest)
    z.int().positive().parse(generation)
    const outcome = await tenant(pool, installationId, async client => {
      // The lock stays held until the review write settles, so disable and publication have one order.
      if (!await installationEnabled(client, installationId)) throw new PersistenceError('denied')
      const key = [installationId, jobId, resultDigest]
      if (!await lockResult(client, installationId, jobId, resultDigest, generation)) {
        throw new PersistenceError('unavailable')
      }
      const eligible = await client.query(`
        SELECT 1 FROM evoproof.job_results r
        WHERE r.installation_id=$1 AND r.job_id=$2
          AND r.accepted_at > clock_timestamp()-$3::int*interval '1 millisecond'
      `, [installationId, jobId, publicationWindowMs])
      if (eligible.rowCount !== 1) throw new PersistenceError('unavailable')
      const failure = await client.query(`
        SELECT 1 FROM evoproof.publication_failures WHERE installation_id=$1 AND job_id=$2
      `, [installationId, jobId])
      if (failure.rowCount) return {error: new PassportBudgetError(resultDigest)}
      try {
        return {value: await commit()}
      } catch (error) {
        if (!(error instanceof PassportBudgetError)) throw error
        if (error.resultDigest !== resultDigest) throw new PersistenceError('integrity')
        await client.query(`
          INSERT INTO evoproof.publication_failures (installation_id,job_id,result_digest,reason)
          VALUES ($1,$2,$3,'passport_too_large')
        `, key)
        return {error}
      }
    })
    if ('error' in outcome) throw outcome.error
    return outcome.value
  }
}

async function lockResult(client: PoolClient, installation: string, jobId: string, resultDigest: string, generation?: number) {
  const locked = await client.query(`
    SELECT 1 FROM evoproof.job_results
    WHERE installation_id=$1 AND job_id=$2 AND result_digest=$3
      AND ($4::integer IS NULL OR generation=$4) FOR UPDATE
  `, [installation, jobId, resultDigest, generation ?? null])
  return locked.rowCount === 1
}

export function acknowledgeResult(pool: Pool, installation: string, jobId: string, resultDigest: string) {
  jobKey.parse(jobId)
  hash.parse(resultDigest)
  return tenant(pool, installation, async client => {
    if (!await installationEnabled(client, installation)) return false
    if (!await lockResult(client, installation, jobId, resultDigest)) return false
    const result = await client.query(`
      UPDATE evoproof.job_results r SET acknowledged_at=coalesce(acknowledged_at,clock_timestamp())
      WHERE r.installation_id=$1 AND r.job_id=$2 AND r.result_digest=$3
        AND NOT EXISTS (SELECT 1 FROM evoproof.publication_failures f
          WHERE (f.installation_id,f.job_id)=(r.installation_id,r.job_id))
    `, [installation, jobId, resultDigest])
    return result.rowCount === 1
  })
}

export function collectResults(pool: Pool, minimumAgeMs: number, limit: number) {
  windowSize.parse(minimumAgeMs)
  batchSize.parse(limit)
  return transact(pool, async client => {
    const result = await client.query(`
      WITH expired AS (
        SELECT installation_id,job_id FROM evoproof.job_results
        WHERE accepted_at <= statement_timestamp()-$1::int*interval '1 millisecond'
        ORDER BY accepted_at,installation_id,job_id LIMIT $2 FOR UPDATE SKIP LOCKED
      ) DELETE FROM evoproof.job_results r USING expired e
      WHERE (r.installation_id,r.job_id)=(e.installation_id,e.job_id)
    `, [minimumAgeMs, limit])
    return result.rowCount ?? 0
  })
}

export function lookupJob(pool: Pool, installation: string, jobId: string) {
  jobKey.parse(jobId)
  return tenant(pool, installation, async client => {
    if (!await installationEnabled(client, installation)) return null
    const row = (await client.query<{
      attempt_id: string; scope_digest: string; status: string; result_digest: string | null;
      publication_failure: 'passport_too_large' | null;
    }>(`
      SELECT j.attempt_id,j.scope_digest,j.status,j.result_digest,f.reason AS publication_failure
      FROM evoproof.remote_jobs j LEFT JOIN evoproof.publication_failures f USING (installation_id,job_id)
      WHERE j.installation_id=$1 AND j.job_id=$2
    `, [installation, jobId])).rows[0]
    return row ? {jobId, attemptId:row.attempt_id, scopeDigest:row.scope_digest, status:row.status,
      resultDigest:row.result_digest, publicationFailure:row.publication_failure} : null
  })
}
