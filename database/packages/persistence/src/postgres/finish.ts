import type { Pool } from 'pg'
import { validateResult } from '../evidence.ts'
import { freezeScope, PersistenceError } from '../scope.ts'
import { installationEnabled, transact } from './db.ts'
import { event, leaseSchema, liveLease, lockJob, matchesLease } from './lease.ts'
import type { Lease } from './lease.ts'

export function complete(pool: Pool, input: Lease, envelope: unknown) {
  const lease = leaseSchema.parse(input)
  const {jobId, attemptId, generation, scopeDigest} = lease
  const { result, acceptedResultDigest } = validateResult({jobId, attemptId, generation, scopeDigest}, envelope)
  return transact(pool, async client => {
    const job = await lockJob(client, lease)
    if (!job) return null
    if (job.status === 'completed' && job.completed_by === lease.owner && matchesLease(job, lease)) {
      if (!await installationEnabled(client, lease.installationId)) return null
      if (job.result_digest !== acceptedResultDigest) throw new PersistenceError('integrity')
      return { acceptedResultDigest }
    }
    if (!await liveLease(client, job, lease)) {
      await event(client, job, 'rejected', generation)
      return null
    }
    if (result.execution.packDigest !== freezeScope(job.snapshot).snapshot.packDigest) {
      throw new PersistenceError('integrity')
    }
    const updated = await client.query<{terminal_at: string}>(`
      UPDATE evoproof.remote_jobs SET status='completed', terminal_at=clock_timestamp(),
        lease_owner=NULL, lease_expires_at=NULL, result_digest=$3, completed_by=$4
      WHERE installation_id=$1 AND job_id=$2 AND lease_expires_at > clock_timestamp() AND deadline > clock_timestamp()
      RETURNING terminal_at::text
    `, [lease.installationId, jobId, acceptedResultDigest, lease.owner])
    if (!updated.rowCount) {
      await event(client, job, 'rejected', generation)
      return null
    }
    await client.query(`
      INSERT INTO evoproof.job_results (installation_id,job_id,generation,scope_digest,result_digest,payload,accepted_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7)
    `, [lease.installationId, jobId, generation, scopeDigest, acceptedResultDigest, result, updated.rows[0].terminal_at])
    await event(client, job, 'completed', generation)
    return { acceptedResultDigest }
  })
}

export function fail(pool: Pool, input: Lease) {
  const lease = leaseSchema.parse(input)
  return transact(pool, async client => {
    const job = await lockJob(client, lease)
    if (!job) return false
    if (!await liveLease(client, job, lease)) {
      await event(client, job, 'rejected', lease.generation)
      return false
    }
    const updated = await client.query(`
      UPDATE evoproof.remote_jobs SET status='failed',terminal_at=clock_timestamp(),lease_owner=NULL,lease_expires_at=NULL
      WHERE installation_id=$1 AND job_id=$2 AND lease_expires_at > clock_timestamp() AND deadline > clock_timestamp()
    `, [lease.installationId, lease.jobId])
    await event(client, job, updated.rowCount ? 'failed' : 'rejected', lease.generation)
    return updated.rowCount === 1
  })
}
