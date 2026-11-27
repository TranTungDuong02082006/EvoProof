import type { Pool } from 'pg'
import { z } from 'zod'
import { hash } from '../scope.ts'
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

export function pendingResults(pool: Pool, installation: string, publicationWindowMs: number, limit: number) {
  windowSize.parse(publicationWindowMs)
  batchSize.parse(limit)
  return tenant(pool, installation, async client => {
    if (!await installationEnabled(client, installation)) return []
    return (await client.query<{job_id: string; result_digest: string}>(`
      SELECT job_id,result_digest FROM evoproof.job_results WHERE installation_id=$1 AND acknowledged_at IS NULL
        AND accepted_at > statement_timestamp()-$2::int*interval '1 millisecond'
      ORDER BY accepted_at,job_id LIMIT $3
    `, [installation, publicationWindowMs, limit])).rows
  })
}

export function acknowledgeResult(pool: Pool, installation: string, jobId: string, resultDigest: string) {
  jobKey.parse(jobId)
  hash.parse(resultDigest)
  return tenant(pool, installation, async client => {
    if (!await installationEnabled(client, installation)) return false
    const result = await client.query(`
      UPDATE evoproof.job_results SET acknowledged_at=coalesce(acknowledged_at,clock_timestamp())
      WHERE installation_id=$1 AND job_id=$2 AND result_digest=$3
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
    }>(`
      SELECT attempt_id,scope_digest,status,result_digest FROM evoproof.remote_jobs
      WHERE installation_id=$1 AND job_id=$2
    `, [installation, jobId])).rows[0]
    return row ? {jobId, attemptId:row.attempt_id, scopeDigest:row.scope_digest, status:row.status,
      resultDigest:row.result_digest} : null
  })
}
