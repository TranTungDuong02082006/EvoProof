import { afterEach, expect, test } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLocalReviewStore } from '../../packages/persistence/src/forge/local.ts'
import { ReviewPersistence } from '../../packages/persistence/src/forge/review.ts'
import { digest } from '../../packages/persistence/src/scope.ts'
import { scope } from '../../packages/persistence/test/sample.ts'

const paths: string[] = []
const criterion = 'billing-second-provider'
const revisions = ['c'.repeat(40), 'd'.repeat(40)] as const
const requiredChecks = [
  {id:'acceptance',ruleRef:criterion},
  {id:'regression',ruleRef:'billing-idempotency'},
]
const suiteDigest = digest({version:1,packDigest:scope.packDigest,requiredChecks})
const shared = {criterion,suiteDigest,profileDigest:scope.profileDigest}
const deadline = '2026-12-01T00:00:00Z'

afterEach(async () => {
  for (const directory of paths.splice(0)) await rm(directory,{recursive:true,force:true})
})

async function setup() {
  const directory = await mkdtemp(join(tmpdir(),'evo-trial-'))
  paths.push(directory)
  const path = join(directory,'review.json')
  let allowed = true
  const reopen = async () => new ReviewPersistence(await openLocalReviewStore(path),async () => allowed,
    async (_identity,commit) => commit())
  const review = await reopen()
  const principal = {installationId:scope.installationId,actorId:'trial-reviewer'}
  const issue = scope.issueId
  const contract = await review.approve(principal,issue,0,{
    summary:'Support a second provider',description:'Route secondary requests and preserve retry behavior.',
    observedAt:'2026-11-27T00:00:00Z',rules:requiredChecks.map(check => check.ruleRef),policyDigest:scope.policyDigest,
  })

  async function publish(index: number, options: {profileDigest?: string; packDigest?: string; acceptance?: 'passed' | 'failed' | 'not_verified'} = {}) {
    const {profileDigest = scope.profileDigest, packDigest = scope.packDigest, acceptance = 'passed'} = options
    const run = await review.submit(principal,issue,'fixture-' + index,{
      ...scope,runType:'stress',candidate:revisions[index],requiredChecks,profileDigest,packDigest,
      contractId:contract.id,contractDigest:contract.digest,
    },deadline)
    const jobId = 'trial-job-' + index
    await review.acknowledge(principal,issue,run.runId,run.attemptId,1,jobId)
    const envelope = {jobId,attemptId:run.attemptId,generation:1,scopeDigest:run.scopeDigest,
      outcome:'finished',findings:[],logs:[],
      execution:{command:['fixture-trial'],packDigest,imageDigest:scope.packDigest,observedAt:'2026-11-27T00:00:00Z'},
      checks:requiredChecks.map(check => ({
        ...check,checkerVersion:'v1',subject:'candidate',expected:true,
        observed:check.id === 'regression' || acceptance === 'passed',
        outcome:check.id === 'acceptance' ? acceptance : 'passed',durationMs:1,
      })),
    }
    const report = await review.publish(principal,issue,run.runId,run.attemptId,2,{
      generation:1,digest:digest(envelope),payload:envelope,
    })
    return {runId:run.runId,attemptId:run.attemptId,passportDigest:report.passportDigest}
  }

  return {review,reopen,principal,issue,publish,revoke:() => {allowed = false}}
}

test('retains exact historical refs and records incomplete or inconclusive pairs without claiming a winner', async () => {
  const {review,reopen,principal,issue,publish,revoke} = await setup()
  const first = await publish(0)
  const sides = [{revision:revisions[0],changedModules:['billing.ts'],report:first},
    {revision:revisions[1],changedModules:['composition.ts']}]
  expect(await review.recordEvolutionTrial(principal,issue,'evolution',{...shared,sides})).toMatchObject({
    status:'pending',reason:'missing_report',sides:[{report:first},{report:null}],
  })
  await review.rerun(principal,issue,first.runId,first.attemptId,'rerun',deadline)
  const second = await publish(1)
  const input = {...shared,sides:[{revision:revisions[0],changedModules:['billing.ts']},
    {...sides[1],report:second}]}
  const record = await review.recordEvolutionTrial(principal,issue,'evolution',input)
  expect(record).toMatchObject({status:'inconclusive',reason:'same_outcomes',sides:[{report:first},{report:second}]})
  expect(await review.recordEvolutionTrial(principal,issue,'evolution',input)).toEqual(record)
  expect(await (await reopen()).getEvolutionTrial(principal,issue,'evolution')).toEqual(record)
  await expect(review.getEvolutionTrial({...principal,installationId:'other'},issue,'evolution'))
    .rejects.toMatchObject({code:'unavailable'})
  revoke()
  await expect(review.getEvolutionTrial(principal,issue,'evolution')).rejects.toMatchObject({code:'denied'})
})

test.each(['profile','suite'] as const)('preserves both actual reports when their %s is incomparable', async difference => {
  const {review,principal,issue,publish} = await setup()
  const first = await publish(0)
  const different = 'sha256:' + 'f'.repeat(64)
  const second = await publish(1,difference === 'profile' ? {profileDigest:different} : {packDigest:different})
  expect(await review.recordEvolutionTrial(principal,issue,'mismatched',{...shared,sides:[
    {revision:revisions[0],changedModules:['billing.ts'],report:first},
    {revision:revisions[1],changedModules:['composition.ts'],report:second},
  ]})).toMatchObject({status:'incomparable',sides:[{report:first},{report:second}]})
})

test('rejects fabricated and wrong-revision refs and records an observed difference', async () => {
  const {review,principal,issue,publish} = await setup()
  const first = await publish(0)
  const second = await publish(1,{acceptance:'failed'})
  const left = {revision:revisions[0],changedModules:['billing.ts'],report:first}
  const right = {revision:revisions[1],changedModules:['composition.ts'],report:second}
  await expect(review.recordEvolutionTrial(principal,issue,'trial',{
    ...shared,sides:[{...left,report:{...first,passportDigest:scope.packDigest}},right],
  })).rejects.toMatchObject({code:'integrity'})
  await expect(review.recordEvolutionTrial(principal,issue,'trial',{
    ...shared,sides:[{...left,report:second},{...right,report:first}],
  })).rejects.toMatchObject({code:'integrity'})
  expect(await review.recordEvolutionTrial(principal,issue,'trial',{...shared,sides:[left,right]})).toMatchObject({
    status:'executed',reason:'different_outcomes',
  })
  await expect(review.recordEvolutionTrial(principal,issue,'trial',{...shared,sides:[{...left,changedModules:[]},right]}))
    .rejects.toMatchObject({code:'conflict'})
})

test('two actual reports with unverified required evidence remain inconclusive', async () => {
  const {review,principal,issue,publish} = await setup()
  const first = await publish(0,{acceptance:'not_verified'})
  const second = await publish(1)
  expect(await review.recordEvolutionTrial(principal,issue,'trial',{...shared,sides:[
    {revision:revisions[0],changedModules:['billing.ts'],report:first},
    {revision:revisions[1],changedModules:['composition.ts'],report:second},
  ]})).toMatchObject({
    status:'inconclusive',reason:'incomplete_evidence',
    sides:[{report:first,evidence:{complete:false}},{report:second,evidence:{complete:true}}],
  })
})
