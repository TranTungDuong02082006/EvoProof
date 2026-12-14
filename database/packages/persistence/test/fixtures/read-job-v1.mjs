// The lookupJob projection from ee5efd5, run in a separate reader process.
import { Pool } from 'pg'

const pool = new Pool(JSON.parse(process.env.EVO_TEST_READER_PG))
const [installation, jobId] = process.argv.slice(2)
const client = await pool.connect()
try {
  await client.query('BEGIN')
  await client.query("SELECT set_config('evoproof.installation_id', $1, true)", [installation])
  const enabled = (await client.query('SELECT enabled FROM evoproof.installations WHERE id=$1', [installation])).rows[0]
  const row = enabled?.enabled && (await client.query(`
    SELECT attempt_id,scope_digest,status,result_digest FROM evoproof.remote_jobs
    WHERE installation_id=$1 AND job_id=$2
  `, [installation, jobId])).rows[0]
  console.log(JSON.stringify(row ? {
    jobId, attemptId:row.attempt_id, scopeDigest:row.scope_digest, status:row.status, resultDigest:row.result_digest,
  } : null))
  await client.query('COMMIT')
} finally {
  client.release()
  await pool.end()
}
