import type { Pool, PoolClient } from 'pg'
import { z } from 'zod'
import { freezeScope, id } from '../scope.ts'
import { installationEnabled, transact } from './db.ts'
import { resultIdentitySchema } from '../evidence.ts'

export const leaseSchema = resultIdentitySchema.extend({ installationId: id, owner: id }).strip()
export type Lease = z.infer<typeof leaseSchema>
type Job = {
  installation_id: string; job_id: string; attempt_id: string; scope_digest: string;
  status: string; generation: number; lease_owner: string | null; snapshot: unknown;
  result_digest: string | null; completed_by: string | null;
}
type JobKey = Pick<Job, 'installation_id' | 'job_id'>

const leaseLength = z.int().min(1).max(300_000)
export const batchSize = z.int().min(1).max(500)

export async function event(client: PoolClient, job: JobKey, kind: string, generation: number) {
  await client.query('INSERT INTO evoproof.job_events (installation_id,job_id,kind,generation) VALUES ($1,$2,$3,$4)',
    [job.installation_id, job.job_id, kind, generation])
}

export function claim(pool: Pool, owner: string, durationMs: number) {
  id.parse(owner)
  leaseLength.parse(durationMs)
  return transact(pool, async client => {
    const job = (await client.query<Job>(`
      SELECT j.* FROM evoproof.remote_jobs j JOIN evoproof.installations i ON i.id=j.installation_id
      WHERE i.enabled AND j.deadline > clock_timestamp() AND j.generation < j.max_attempts
        AND ((j.status='queued' AND j.available_at <= clock_timestamp())
          OR (j.status='running' AND j.lease_expires_at <= clock_timestamp()))
      ORDER BY j.available_at,j.installation_id,j.job_id LIMIT 1 FOR UPDATE OF j SKIP LOCKED
    `)).rows[0]
    if (!job || !await installationEnabled(client, job.installation_id)) return null
    const update = await client.query(`
      UPDATE evoproof.remote_jobs SET status='running', lease_owner=$3, generation=generation+1,
        lease_expires_at=least(deadline,clock_timestamp()+$4::int*interval '1 millisecond')
      WHERE installation_id=$1 AND job_id=$2 AND deadline > clock_timestamp()
    `, [job.installation_id, job.job_id, owner, durationMs])
    if (!update.rowCount) return null
    const generation = job.generation + 1
    await event(client, job, job.status === 'queued' ? 'claimed' : 'reclaimed', generation)
    return {
      installationId: job.installation_id, jobId: job.job_id, attemptId: job.attempt_id,
      scopeDigest: job.scope_digest, owner, generation, scope: freezeScope(job.snapshot).snapshot,
    }
  })
}

export async function lockJob(client: PoolClient, lease: Lease) {
  return (await client.query<Job>(`
    SELECT * FROM evoproof.remote_jobs WHERE installation_id=$1 AND job_id=$2 FOR NO KEY UPDATE
  `, [lease.installationId, lease.jobId])).rows[0]
}

export function matchesLease(job: Job, lease: Lease) {
  return job.generation === lease.generation && job.attempt_id === lease.attemptId && job.scope_digest === lease.scopeDigest
}

export async function liveLease(client: PoolClient, job: Job, lease: Lease) {
  if (job.status !== 'running' || job.lease_owner !== lease.owner || !matchesLease(job, lease)) return false
  if (!await installationEnabled(client, lease.installationId)) return false
  const check = await client.query<{live: boolean}>(`
    SELECT lease_expires_at > clock_timestamp() AND deadline > clock_timestamp() AS live
    FROM evoproof.remote_jobs WHERE installation_id=$1 AND job_id=$2
  `, [lease.installationId, lease.jobId])
  return check.rows[0].live
}

export function heartbeat(pool: Pool, input: Lease, durationMs: number) {
  const lease = leaseSchema.parse(input)
  leaseLength.parse(durationMs)
  return transact(pool, async client => {
    const job = await lockJob(client, lease)
    if (!job || !await liveLease(client, job, lease)) return false
    const result = await client.query(`
      UPDATE evoproof.remote_jobs SET lease_expires_at=least(deadline,
        greatest(lease_expires_at,clock_timestamp()+$3::int*interval '1 millisecond'))
      WHERE installation_id=$1 AND job_id=$2 AND lease_expires_at > clock_timestamp() AND deadline > clock_timestamp()
    `, [lease.installationId, lease.jobId, durationMs])
    return result.rowCount === 1
  })
}

export function reap(pool: Pool, limit: number) {
  batchSize.parse(limit)
  return transact(pool, async client => {
    const jobs = (await client.query<Job>(`
      SELECT j.* FROM evoproof.remote_jobs j JOIN evoproof.installations i ON i.id=j.installation_id
      WHERE j.status IN ('queued','running') AND
        (NOT i.enabled OR j.deadline <= clock_timestamp()
          OR (j.generation=j.max_attempts AND j.lease_expires_at <= clock_timestamp()))
      ORDER BY j.deadline,j.installation_id,j.job_id LIMIT $1 FOR UPDATE OF j SKIP LOCKED
    `, [limit])).rows
    let changed = 0
    for (const job of jobs) {
      const enabled = await installationEnabled(client, job.installation_id)
      const result = await client.query<{status: string}>(`
        UPDATE evoproof.remote_jobs SET
          status=CASE WHEN NOT $3 THEN 'disabled' WHEN deadline <= clock_timestamp() THEN 'timed_out' ELSE 'failed' END,
          lease_owner=NULL, lease_expires_at=NULL, terminal_at=clock_timestamp()
        WHERE installation_id=$1 AND job_id=$2 AND (NOT $3 OR deadline <= clock_timestamp()
          OR (generation=max_attempts AND lease_expires_at <= clock_timestamp())) RETURNING status
      `, [job.installation_id, job.job_id, enabled])
      if (!result.rows.length) continue
      await event(client, job, result.rows[0].status, job.generation)
      changed++
    }
    return changed
  })
}
