import { afterEach, expect, test } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLocalReviewStore } from '../../packages/persistence/src/forge/local.ts'
import { ReviewPersistence } from '../../packages/persistence/src/forge/review.ts'
import { digest } from '../../packages/persistence/src/scope.ts'
import { catalog } from '../src/catalog.ts'
import { evolutionDefinitionId, evolutionRequiredChecks, resolveLocalEvolutionTrial } from '../src/evolution.ts'
import { scope } from '../../packages/persistence/test/sample.ts'

const paths: string[] = []
const manifest = await catalog()
const definition = (await resolveLocalEvolutionTrial(evolutionDefinitionId))!
const requiredChecks = [...evolutionRequiredChecks]
const shared = {definitionId:evolutionDefinitionId}
const deadline = '2026-12-01T00:00:00Z'

afterEach(async () => {
  for (const directory of paths.splice(0)) await rm(directory,{recursive:true,force:true})
})

async function setup() {
  const directory = await mkdtemp(join(tmpdir(),'evo-trial-'))
  paths.push(directory)
  const path = join(directory,'review.json')
  let allowed = true
  const store = await openLocalReviewStore(path)
  const connect = (store: Awaited<ReturnType<typeof openLocalReviewStore>>) => new ReviewPersistence(store,async () => allowed,
    async (_identity,commit) => commit(),resolveLocalEvolutionTrial)
  const reopen = async () => connect(await openLocalReviewStore(path))
  const review = connect(store)
  const principal = {installationId:scope.installationId,actorId:'trial-reviewer'}
  const issue = scope.issueId
  const contract = await review.approve(principal,issue,0,{
    summary:'Support a second provider',description:'Route secondary requests and preserve retry behavior.',
    observedAt:'2026-11-27T00:00:00Z',rules:requiredChecks.map(check => check.ruleRef),policyDigest:scope.policyDigest,
  })

  async function publish(index: number, options: {profileDigest?: string; packDigest?: string; revision?: string; region?: string; legacy?: boolean; acceptance?: 'passed' | 'failed' | 'not_verified'} = {}) {
    const {profileDigest = manifest.profileDigest, packDigest = manifest.checkPackDigest, acceptance = 'passed'} = options
    const run = await review.submit(principal,issue,'fixture-' + index + '-' + (options.revision ?? 'registered'),{
      ...scope,runType:'stress',base:definition.baseline,candidate:options.revision ?? definition.sides[index].revision,requiredChecks,profileDigest,packDigest,
      contractId:contract.id,contractDigest:contract.digest,
    },deadline)
    const jobId = 'trial-job-' + index
    await review.acknowledge(principal,issue,run.runId,run.attemptId,1,jobId)
    const envelope = {jobId,attemptId:run.attemptId,generation:1,scopeDigest:run.scopeDigest,
      outcome:'finished',findings:[],logs:[],
      execution:{command:['fixture-trial', '--region=' + (options.region ?? 'secondary')],packDigest,imageDigest:scope.packDigest,observedAt:'2026-11-27T00:00:00Z'},
      checks:requiredChecks.map(check => ({
        ...check,checkerVersion:'v1',subject:'candidate',expected:true,
        observed:check.id !== 'backlog-acceptance' || acceptance === 'passed',
        outcome:check.id === 'backlog-acceptance' ? acceptance : 'passed',durationMs:1,
        ...(options.legacy ? {} : {probeInputs:check.id === 'backlog-acceptance' && options.region
          ? {...definition.probeInputs[check.id], secondary:{key:'secondary',amount:3,region:options.region}}
          : definition.probeInputs[check.id]}),
      })),
    }
    const report = await review.publish(principal,issue,run.runId,run.attemptId,2,{
      generation:1,digest:digest(envelope),payload:envelope,
    })
    return {runId:run.runId,attemptId:run.attemptId,passportDigest:report.passportDigest}
  }

  return {review,store,reopen,principal,issue,publish,revoke:() => {allowed = false}}
}

test('retains exact historical refs and records incomplete or inconclusive pairs without claiming a winner', async () => {
  const {review,reopen,principal,issue,publish,revoke} = await setup()
  const first = await publish(0)
  const sides = [{report:first},{}]
  expect(await review.recordEvolutionTrial(principal,issue,'evolution',{...shared,sides})).toMatchObject({
    status:'pending',reason:'missing_report',sides:[{report:first},{report:null}],
  })
  await review.rerun(principal,issue,first.runId,first.attemptId,'rerun',deadline)
  const second = await publish(1)
  const input = {...shared,sides:[{},{report:second}]}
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
    {report:first},
    {report:second},
  ]})).toMatchObject({status:'incomparable',sides:[{report:first},{report:second}]})
})

test('rejects fabricated and wrong-revision refs and records an observed difference', async () => {
  const {review,principal,issue,publish} = await setup()
  const first = await publish(0)
  const second = await publish(1,{acceptance:'failed'})
  const left = {report:first}
  const right = {report:second}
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
    .rejects.toMatchObject({code:'integrity'})
})

test('two actual reports with unverified required evidence remain inconclusive', async () => {
  const {review,principal,issue,publish} = await setup()
  const first = await publish(0,{acceptance:'not_verified'})
  const second = await publish(1)
  expect(await review.recordEvolutionTrial(principal,issue,'trial',{...shared,sides:[
    {report:first},
    {report:second},
  ]})).toMatchObject({
    status:'inconclusive',reason:'incomplete_evidence',
    sides:[{report:first,evidence:{complete:false}},{report:second,evidence:{complete:true}}],
  })
})

test('different probe inputs do not yield a causal trial comparison', async () => {
  const {review,principal,issue,publish} = await setup()
  const first = await publish(0,{region:'secondary'})
  const second = await publish(1,{region:'default',acceptance:'failed'})
  const record = await review.recordEvolutionTrial(principal,issue,'trial',{...shared,sides:[
    {report:first},
    {report:second},
  ]})
  expect(record).toMatchObject({status:'incomparable',reason:'different_probe_inputs'})
})

test('rejects unregistered exact reports and fabricated module metadata on the first write', async () => {
  const {review,principal,issue,publish} = await setup()
  const unregistered = await publish(0,{revision:'e'.repeat(40)})
  const second = await publish(1,{acceptance:'failed'})
  await expect(review.recordEvolutionTrial(principal,issue,'trial',{...shared,sides:[
    {report:unregistered},{report:second},
  ]})).rejects.toMatchObject({code:'integrity'})
  const registered = await publish(0)
  await expect(review.recordEvolutionTrial(principal,issue,'trial',{...shared,sides:[
    {report:registered,changedModules:['unrelated.ts']},{report:second},
  ]})).rejects.toMatchObject({code:'integrity'})
  await expect(review.recordEvolutionTrial(principal,issue,'trial',{definitionId:'made-up',sides:[{},{}]}))
    .rejects.toMatchObject({code:'unavailable'})
  await expect(review.getEvolutionTrial(principal,issue,'trial')).rejects.toMatchObject({code:'unavailable'})

  const pending = await review.recordEvolutionTrial(principal,issue,'trusted',{...shared,sides:[{},{}]})
  expect(pending.sides.map(({revision,changedModules}) => ({revision,changedModules}))).toEqual(definition.sides)
})

test('legacy Passports with no structured probe inputs remain inconclusive', async () => {
  const {review,principal,issue,publish} = await setup()
  const first = await publish(0,{legacy:true})
  const second = await publish(1,{acceptance:'failed'})
  expect(await review.recordEvolutionTrial(principal,issue,'trial',{...shared,sides:[{report:first},{report:second}]}))
    .toMatchObject({status:'inconclusive',reason:'missing_probe_inputs'})
})

test('stored pre-registry trial conclusions are shown as unverified', async () => {
  const {review,store,principal,issue} = await setup()
  const trialId = 'legacy-trial'
  const key = digest([principal.installationId,issue]) + '#trial#' + digest(trialId)
  expect(await store.commit([{key,expected:0,value:{
    id:trialId,criterion:definition.criterion,suiteDigest:definition.suiteDigest,profileDigest:definition.profileDigest,
    status:'executed',reason:'different_outcomes',sides:definition.sides.map(side => ({...side,report:null,evidence:null})),
  }}])).toBe(true)
  expect(await review.getEvolutionTrial(principal,issue,trialId))
    .toMatchObject({status:'inconclusive',reason:'unverified_definition'})
  await expect(review.recordEvolutionTrial(principal,issue,trialId,{...shared,sides:[{},{}]}))
    .rejects.toMatchObject({code:'conflict'})
})

test('matching inputs outside the registered plan do not justify a comparison', async () => {
  const {review,principal,issue,publish} = await setup()
  const first = await publish(0,{region:'default'})
  const second = await publish(1,{region:'default',acceptance:'failed'})
  expect(await review.recordEvolutionTrial(principal,issue,'trial',{...shared,sides:[{report:first},{report:second}]}))
    .toMatchObject({status:'incomparable',reason:'different_probe_inputs'})
})
