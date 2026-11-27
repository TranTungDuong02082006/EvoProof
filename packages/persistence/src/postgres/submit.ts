import { randomUUID } from 'node:crypto'
import type { Pool } from 'pg'
import { z } from 'zod'
import { canonicalJson, digest, freezeScope, id, PersistenceError, timestamp } from '../scope.ts'
import { installationEnabled, tenant } from './db.ts'

const requestSchema = z.strictObject({
  scope: z.unknown(), attemptId: id, idempotencyKey: id,
  deadline: timestamp, maxAttempts: z.int().min(1).max(20),
})

export function submit(pool: Pool, installation: string, input: unknown) {
  const { scope, ...command } = requestSchema.parse(input)
  const frozen = freezeScope(scope)
  if (frozen.snapshot.installationId !== installation) throw new PersistenceError('denied')
  const requestDigest = digest({ version: 1, ...command, scopeDigest: frozen.scopeDigest })
  const snapshot = canonicalJson(frozen.snapshot)
  if (Buffer.byteLength(snapshot) > 64 * 1024) throw new PersistenceError('too_large')

  return tenant(pool, installation, async client => {
    if (!await installationEnabled(client, installation)) throw new PersistenceError('denied')
    const jobId = randomUUID()
    await client.query(`
      INSERT INTO evoproof.remote_jobs
        (installation_id,job_id,attempt_id,idempotency_key,scope_digest,request_digest,snapshot,deadline,max_attempts)
      SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9 WHERE $8::timestamptz > clock_timestamp()
      ON CONFLICT DO NOTHING
    `, [installation, jobId, command.attemptId, command.idempotencyKey,
      frozen.scopeDigest, requestDigest, snapshot, command.deadline, command.maxAttempts])
    const rows = (await client.query<{job_id: string; request_digest: string; idempotency_key: string}>(`
      SELECT job_id,request_digest,idempotency_key FROM evoproof.remote_jobs
      WHERE installation_id=$1 AND (attempt_id=$2 OR idempotency_key=$3)
    `, [installation, command.attemptId, command.idempotencyKey])).rows
    if (!rows.length) throw new PersistenceError('stale')
    if (rows.length !== 1 || rows[0].request_digest !== requestDigest || rows[0].idempotency_key !== command.idempotencyKey) {
      throw new PersistenceError('conflict')
    }
    return { jobId: rows[0].job_id, attemptId: command.attemptId, scopeDigest: frozen.scopeDigest }
  })
}
