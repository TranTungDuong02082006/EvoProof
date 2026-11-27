import { afterEach, expect, test } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLocalReviewStore } from '../src/forge/local.ts'
import { ReviewPersistence } from '../src/forge/review.ts'
import { digest } from '../src/scope.ts'
import { scope } from './sample.ts'

const directories: string[] = []
afterEach(async () => {
  for (const path of directories.splice(0)) await rm(path, {recursive: true, force: true})
})
async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'review-'))
  directories.push(dir)
  const path = join(dir, 'review.json')
  let allowed = true
  const reopen = async () => new ReviewPersistence(await openLocalReviewStore(path), async () => allowed, async (_identity, commit) => commit())
  const review = await reopen()
  const principal = { installationId: scope.installationId, actorId: 'synthetic-user' }
  const issue = scope.issueId
  const approve = () => review.approve(principal, issue, 0, {
    summary: 'Billing', description: 'Retry makes one charge', observedAt: '2026-11-27T00:00:00Z',
    rules: ['criterion-1', 'criterion-2'], policyDigest: scope.policyDigest,
  })
  return { review, reopen, principal, issue, approve, revoke: () => { allowed = false } }
}

test('conditional approvals, replay after rerun, exact history, and refreshed permission', async () => {
  const {review, reopen, principal, issue, approve, revoke} = await setup()
  const examples = JSON.parse(await readFile(new URL('../contracts/assessment-examples.json', import.meta.url), 'utf8'))
  expect(examples).toMatchObject({version:1,caller:principal.actorId,issueId:issue})
  const [submitExample, rerunExample, retryExample, , conflictExample, deniedExample] = examples.cases
  const approvals = await Promise.allSettled([approve(), approve()])
  expect(approvals.filter(x => x.status === 'fulfilled')).toHaveLength(1)
  const contract = (await review.contractHistory(principal, issue, 10)).records[0].value
  expect(await review.isContractFresh(principal, issue, contract.id, { summary: 'Billing', description: 'Retry makes one charge', labels: ['unrelated'] })).toBe(true)
  expect(await review.isContractFresh(principal, issue, contract.id, { summary: 'Billing', description: 'Changed' })).toBe(false)
  const request = {...scope, contractId: contract.id, contractDigest: contract.digest}
  await expect(review.submit(principal, issue, 'incomplete', {...request,requiredChecks:[request.requiredChecks[0]]}, '2026-12-01T00:00:00Z'))
    .rejects.toMatchObject({code:'stale'})
  const first = await review.submit(principal, issue, submitExample.command, request, '2026-12-01T00:00:00Z')
  expect((await review.pending(principal, issue, 10)).intents).toHaveLength(1)
  expect((await (await reopen()).reconcileIntents(principal, 10)).intents).toMatchObject([{attemptId:first.attemptId, issueId:issue}])
  const next = await Promise.allSettled([rerunExample.command,'U'].map(command =>
    review.rerun(principal, issue, first.runId, first.attemptId, command, '2026-12-01T00:00:00Z')))
  expect(next.filter(x => x.status === 'fulfilled')).toHaveLength(1)
  expect(await review.submit(principal, issue, retryExample.command, request, '2026-12-01T00:00:00Z')).toEqual(first)
  expect(await (await reopen()).readAttempt(principal, issue, first.runId, first.attemptId)).toMatchObject({id:first.attemptId})
  await expect(review.submit(principal, issue, conflictExample.command, {...request, candidate:'c'.repeat(40)}, '2026-12-01T00:00:00Z')).rejects.toMatchObject({code:conflictExample.error})
  await expect(review.readAttempt({...principal, installationId:'other'}, issue, first.runId, first.attemptId)).rejects.toMatchObject({code:'unavailable'})
  revoke()
  await expect(review.submit(principal, issue, deniedExample.command, request, '2026-12-01T00:00:00Z')).rejects.toMatchObject({code:deniedExample.error})
})

test('publishes atomically, retains historical Passport and decision, and rejects stale tabs', async () => {
  const {review, reopen, principal, issue, approve} = await setup()
  const contract = await approve()
  const request = {...scope, contractId: contract.id, contractDigest: contract.digest}
  const first = await review.submit(principal, issue, 'S', request, '2026-12-01T00:00:00Z')
  const selected = await review.selectTarget(principal, issue, 1, first.runId)
  await review.acknowledge(principal, issue, first.runId, first.attemptId, 1, 'job-1')
  await review.acknowledge(principal, issue, first.runId, first.attemptId, 1, 'job-1')
  expect((await review.pending(principal, issue, 10)).intents).toEqual([])
  const result = {jobId:'job-1', attemptId:first.attemptId, generation:1, scopeDigest:first.scopeDigest,
    outcome:'finished', checks:[], findings:[], logs:[],
    execution:{command:['fixture-check'],packDigest:scope.packDigest,imageDigest:scope.packDigest,observedAt:'2026-11-27T00:00:00Z'}}
  const receipt = {generation:1, digest:digest(result), payload:result}
  const report = await review.publish(principal, issue, first.runId, first.attemptId, 2, receipt)
  const ref = {runId:first.runId, attemptId:first.attemptId, passportDigest:report.passportDigest}
  const decision = await review.decide(principal, issue, selected.version, ref, null, 'decision-1', 'request_changes', 'Missing checks')
  await expect(review.decide(principal, issue, selected.version, ref, null, 'competing', 'request_changes', 'Old predecessor')).rejects.toMatchObject({code:'stale'})
  await review.selectTarget(principal, issue, selected.version, {
    repository:scope.repository, base:scope.base, candidate:'c'.repeat(40),
  })
  await expect(review.decide(principal, issue, selected.version, ref, decision.id, 'decision-old-target', 'request_changes', 'Old target'))
    .rejects.toMatchObject({code:'stale'})
  await review.rerun(principal, issue, first.runId, first.attemptId, 'T', '2026-12-01T00:00:00Z')
  await expect(review.decide(principal, issue, selected.version, ref, decision.id, 'decision-2', 'request_changes', 'Old tab')).rejects.toMatchObject({code:'stale'})
  expect(await review.publish(principal, issue, first.runId, first.attemptId, 2, receipt)).toEqual(report)
  const changed = {...result, logs: ['different']}
  await expect(review.publish(principal, issue, first.runId, first.attemptId, 2, {...receipt, payload:changed, digest:digest(changed)})).rejects.toMatchObject({code:'integrity'})
  const restarted = await reopen()
  expect(await restarted.getReport(principal, issue, first.runId, first.attemptId)).toEqual(report)
  expect(await restarted.getDecision(principal, issue, decision.id)).toEqual(decision)
})

test('a rerun fences publication of a prior unpublished attempt', async () => {
  const {review, principal, issue, approve} = await setup()
  const contract = await approve()
  const first = await review.submit(principal, issue, 'S', {...scope,contractId:contract.id,contractDigest:contract.digest},'2026-12-01T00:00:00Z')
  await review.acknowledge(principal, issue, first.runId, first.attemptId, 1, 'job-1')
  await review.rerun(principal, issue, first.runId, first.attemptId, 'T', '2026-12-01T00:00:00Z')
  await expect(review.publish(principal, issue, first.runId, first.attemptId, 2, {generation:1,digest:scope.packDigest,payload:{}}))
    .rejects.toMatchObject({code:'stale'})
})
