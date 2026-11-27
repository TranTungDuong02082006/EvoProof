import { afterAll, beforeAll, expect, test } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import EmbeddedPostgres from 'embedded-postgres'
import { Pool } from 'pg'
import type { PoolConfig } from 'pg'
import { setEnabled, tenant } from '../../src/postgres/db.ts'
import { migrate } from '../../src/postgres/migrate.ts'
import { submit } from '../../src/postgres/submit.ts'
import { claim, heartbeat, reap } from '../../src/postgres/lease.ts'
import { complete, fail } from '../../src/postgres/finish.ts'
import { acknowledgeResult, collectResults, lookupJob, lookupResult, pendingResults } from '../../src/postgres/retention.ts'
import { digest } from '../../src/scope.ts'
import { scope } from '../sample.ts'

let pg: EmbeddedPostgres
let pool: Pool
let directory: string
let configuration: PoolConfig
let started = false
const connections = new Set<Promise<void>>()
function createPool(options: PoolConfig) {
  const instance = new Pool(options)
  instance.on('connect', client => {
    const ended = new Promise<void>(resolve => client.once('end', resolve))
    connections.add(ended)
    void ended.then(() => connections.delete(ended))
  })
  return instance
}
const input = (key: string) => ({
  scope, attemptId: key, idempotencyKey: key,
  deadline: new Date(Date.now() + 60_000).toISOString(), maxAttempts: 2,
})
beforeAll(async () => {
  if (process.env.TEST_DATABASE_URL) {
    configuration = { connectionString: process.env.TEST_DATABASE_URL, max: 24 }
  } else {
    directory = await mkdtemp(join(tmpdir(), 'evo-db1-'))
    const port = 39000 + Math.floor(Math.random() * 10000)
    pg = new EmbeddedPostgres({ databaseDir: join(directory, 'data'), port, user: 'postgres', password: 'test', postgresFlags: ['-h', '127.0.0.1', '-k', directory], onLog: message => { if (message.includes('FATAL')) console.error(message) } })
    await pg.initialise()
    await pg.start()
    started = true
    configuration = { host: '127.0.0.1', port, user: 'postgres', password: 'test', database: 'postgres', max: 24 }
  }
  pool = createPool(configuration)
}, 30_000)
afterAll(async () => {
  await pool?.end()
  await Promise.all(connections)
  if (started) await pg.stop()
  if (directory) await rm(directory, { recursive: true, force: true })
})

test('fresh and concurrent reapply, rollback, and tenant FK', async () => {
  await Promise.all([migrate(pool, 1), migrate(pool, 1), migrate(pool, 1)])
  expect((await pool.query('select * from evoproof.schema_migrations')).rowCount).toBe(1)
  await pool.query("insert into evoproof.installations(id) values ('install-a'), ('install-b')")
  const oldJob = await submit(pool, 'install-a', input('prior'))
  await expect(pool.query("update evoproof.remote_jobs set status='running'")).rejects.toMatchObject({ code: '23514' })
  const historical = (await claim(pool, 'predecessor-worker', 30_000))!
  const {jobId, attemptId, generation, scopeDigest} = historical
  const envelope = {jobId, attemptId, generation, scopeDigest, outcome:'finished', checks:[], findings:[], logs:[],
    execution:{command:['fixture-check'],packDigest:scope.packDigest,imageDigest:scope.packDigest,observedAt:'2026-11-27T00:00:00Z'}}
  await complete(pool,historical,envelope)
  await submit(pool, 'install-b', {...input('queued-prior'),scope:{...scope,installationId:'install-b'}})
  const before = await pool.query('select job_id,status,scope_digest,result_digest from evoproof.remote_jobs order by installation_id')
  await migrate(pool)
  expect((await pool.query('select job_id,status,scope_digest,result_digest from evoproof.remote_jobs order by installation_id')).rows).toEqual(before.rows)
  expect(await lookupResult(pool,'install-a',oldJob.jobId,60_000))
    .toMatchObject({state:'available',digest:digest(envelope),generation})
  await expect(pool.query("insert into evoproof.job_events(installation_id,job_id,kind,generation) values ('install-b',$1,'rejected',0)", [oldJob.jobId])).rejects.toMatchObject({ code: '23503' })
  await expect(migrate(pool, 3, [{version: 3, sql: 'create table evoproof.broken (id int); select 1/0;'}])).rejects.toThrow()
  expect((await pool.query("select to_regclass('evoproof.broken') as name")).rows[0].name).toBeNull()
  await pool.query('delete from evoproof.job_results where job_id=$1',[oldJob.jobId])
  await pool.query('delete from evoproof.job_events where job_id=$1',[oldJob.jobId])
  await pool.query("delete from evoproof.remote_jobs where attempt_id in ('prior','queued-prior')")
})

test('replayed submissions, competing workers, lease fencing, and bounded retention', async () => {
  const request = input('a')
  const receipts = await Promise.all(Array.from({length: 8}, () => submit(pool, 'install-a', request)))
  expect(new Set(receipts.map(x => x.jobId)).size).toBe(1)
  await expect(submit(pool, 'install-a', {...request, maxAttempts: 3})).rejects.toMatchObject({code:'conflict'})
  await expect(submit(pool, 'install-a', {...request, idempotencyKey: 'different'})).rejects.toMatchObject({code:'conflict'})
  const claims = (await Promise.all(Array.from({length: 20}, (_, i) => claim(pool, 'worker-' + i, 6000)))).filter(x => x !== null)
  expect(claims).toHaveLength(1)
  const stale = claims[0]
  await pool.query("update evoproof.remote_jobs set lease_expires_at = clock_timestamp() - interval '1 second'")
  const lease = (await claim(pool, 'replacement', 10000))!
  expect(lease.generation).toBe(2)
  expect(await heartbeat(pool, stale, 10000)).toBe(false)
  expect(await fail(pool, stale)).toBe(false)
  expect(await heartbeat(pool, lease, 10000)).toBe(true)
  const {jobId, attemptId, generation, scopeDigest} = lease
  const result = {jobId, attemptId, generation, scopeDigest, outcome: 'finished', checks: [], findings: [], logs: [],
    execution: {command:['fixture-check'],packDigest:scope.packDigest,imageDigest:scope.packDigest,observedAt:'2026-11-27T00:00:00Z'}}
  expect(await complete(pool, lease, result)).toEqual({acceptedResultDigest: digest(result)})
  expect(await complete(pool, lease, result)).toEqual({acceptedResultDigest: digest(result)})
  await expect(complete(pool, lease, {...result, logs: ['changed']})).rejects.toMatchObject({code:'integrity'})
  expect((await lookupResult(pool, 'install-a', jobId, 60_000)).state).toBe('available')
  expect((await lookupResult(pool, 'install-b', jobId, 60_000)).state).toBe('unavailable')
  expect(await collectResults(pool, 60_000, 10)).toBe(0)
  await pool.query("update evoproof.job_results set accepted_at = clock_timestamp() - interval '2 minutes'")
  expect((await lookupResult(pool, 'install-a', jobId, 60_000)).state).toBe('unavailable')
  expect(await collectResults(pool, 60_000, 10)).toBe(1)
  expect((await lookupResult(pool, 'install-a', jobId, 60_000)).state).toBe('unavailable')
  expect(await complete(pool, lease, result)).toEqual({acceptedResultDigest: digest(result)})
})

test('completion uses the database clock after acquiring the job lock', async () => {
  const request = {...input('deadline'), deadline: new Date(Date.now() + 1500).toISOString()}
  await submit(pool, 'install-a', request)
  const lease = (await claim(pool, 'deadline-worker', 5000))!
  const blocker = await pool.connect()
  try {
    await blocker.query('begin')
    await blocker.query('select 1 from evoproof.remote_jobs where job_id=$1 for update', [lease.jobId])
    const failure = complete(pool, lease, resultFor(lease))
    await blocker.query('select pg_sleep(1.6)')
    await blocker.query('commit')
    expect(await failure).toBeNull()
  } finally {
    await blocker.query('rollback')
    blocker.release()
  }
  expect(await reap(pool, 5)).toBe(1)
})

test('restricted roles and a reused request connection isolate tenants', async () => {
  const requests = createPool({...configuration, options:'-c role=evoproof_request', max:1})
  const scheduler = createPool({...configuration, options:'-c role=evoproof_scheduler', max:1})
  const operator = createPool({...configuration, options:'-c role=evoproof_operator', max:1})
  try {
    const receiptB = await submit(requests,'install-b',{...input('b'), scope:{...scope,installationId:'install-b'}})
    const lease = (await claim(scheduler,'worker-b',60_000))!
    expect(lease.jobId).toBe(receiptB.jobId)
    const accepted = (await complete(scheduler, lease, resultFor(lease)))!
    expect(await pendingResults(requests,'install-b',60_000,10)).toEqual([{job_id:lease.jobId,result_digest:accepted.acceptedResultDigest}])
    expect(await lookupResult(requests,'install-a',lease.jobId,60_000)).toEqual({state:'unavailable'})
    expect(await lookupResult(requests,'install-b',lease.jobId,60_000)).toMatchObject({state:'available',generation:lease.generation})
    expect(await acknowledgeResult(requests,'install-b',lease.jobId,accepted.acceptedResultDigest)).toBe(true)
    expect(await pendingResults(requests,'install-b',60_000,10)).toEqual([])
    const seen = (installation: string) => tenant(requests,installation,async client => {
      const jobs = await client.query('select installation_id from evoproof.remote_jobs')
      const events = await client.query('select installation_id from evoproof.job_events')
      return [...jobs.rows, ...events.rows].map(row => row.installation_id)
    })
    expect(new Set(await seen('install-a'))).toEqual(new Set(['install-a']))
    expect(new Set(await seen('install-b'))).toEqual(new Set(['install-b']))
    expect((await requests.query('select * from evoproof.remote_jobs')).rows).toEqual([])
    expect((await requests.query('select * from evoproof.job_events')).rows).toEqual([])
    expect((await requests.query('select * from evoproof.job_results')).rows).toEqual([])
    await expect(scheduler.query("update evoproof.installations set enabled=false")).rejects.toMatchObject({code:'42501'})
    const beforeDisable = await submit(requests,'install-b',{...input('before-disable'),scope:{...scope,installationId:'install-b'}})
    const running = (await claim(scheduler,'disable-race-worker',60_000))!
    expect(running.jobId).toBe(beforeDisable.jobId)
    const writer = await operator.connect()
    try {
      await writer.query('begin')
      await writer.query("update evoproof.installations set enabled=false where id='install-b'")
      const late = complete(scheduler,running,resultFor(running))
      await writer.query('commit')
      expect(await late).toBeNull()
    } finally {
      await writer.query('rollback')
      writer.release()
    }
    expect(await setEnabled(operator,'install-b',false)).toBe(true)
    expect(await lookupResult(requests,'install-b',lease.jobId,60_000)).toEqual({state:'unavailable'})
    expect(await reap(scheduler,10)).toBe(1)
    await expect(submit(requests,'install-b',{...input('c'),scope:{...scope,installationId:'install-b'}}))
      .rejects.toMatchObject({code:'denied'})
  } finally {
    await Promise.all([requests.end(),scheduler.end(),operator.end()])
  }
})

test('a failed result insert rolls back both completion and its operational event', async () => {
  await submit(pool,'install-a',input('rollback'))
  const lease = (await claim(pool,'rollback-worker',10_000))!
  const {attemptId,jobId,generation,scopeDigest} = lease
  const result = {attemptId,jobId,generation,scopeDigest,outcome:'finished',checks:[],findings:[],logs:[],
    execution:{command:['fixture-check'],packDigest:scope.packDigest,imageDigest:scope.packDigest,observedAt:'2026-11-27T00:00:00Z'}}
  await pool.query('ALTER TABLE evoproof.job_results ADD CONSTRAINT test_reject_insert CHECK (false) NOT VALID')
  try {
    await expect(complete(pool,lease,result)).rejects.toMatchObject({code:'23514'})
    const row = (await pool.query('SELECT status,result_digest FROM evoproof.remote_jobs WHERE job_id=$1',[jobId])).rows[0]
    expect(row).toEqual({status:'running',result_digest:null})
    expect((await pool.query("SELECT 1 FROM evoproof.job_events WHERE job_id=$1 AND kind='completed'",[jobId])).rowCount).toBe(0)
  } finally {
    await pool.query('ALTER TABLE evoproof.job_results DROP CONSTRAINT test_reject_insert')
  }
  expect(await complete(pool,lease,result)).toEqual({acceptedResultDigest:digest(result)})
})

function resultFor({attemptId,jobId,generation,scopeDigest}: NonNullable<Awaited<ReturnType<typeof claim>>>) {
  return {attemptId,jobId,generation,scopeDigest,outcome:'finished',checks:[],findings:[],logs:[],
    execution:{command:['fixture-check'],packDigest:scope.packDigest,imageDigest:scope.packDigest,observedAt:'2026-11-27T00:00:00Z'}}
}

test('an expired final lease exhausts its retry budget', async () => {
  const receipt = await submit(pool,'install-a',{...input('exhausted'),maxAttempts:1})
  const lease = (await claim(pool,'last-worker',30_000))!
  expect(lease.jobId).toBe(receipt.jobId)
  await pool.query("UPDATE evoproof.remote_jobs SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE job_id=$1",[lease.jobId])
  expect(await claim(pool,'extra-worker',30_000)).toBeNull()
  expect(await reap(pool,10)).toBe(1)
  expect(await lookupJob(pool,'install-a',lease.jobId)).toMatchObject({status:'failed'})
})
