import { z } from 'zod'
import { evolutionSuiteDigest } from '../../packages/persistence/src/forge/trials.ts'
import type { ResolveEvolutionTrial } from '../../packages/persistence/src/forge/trials.ts'
import { catalog, files, fixtureUrl, readJson, revisionName, sourceFiles } from './catalog.ts'

export const evolutionDefinitionId = 'billing-second-provider-v1'
export const trialNames = ['direct-trial','adapter-trial'] as const
type TrialName = typeof trialNames[number]

const payment = z.strictObject({key:z.string().min(1),amount:z.int().positive()})
const regionalPayment = payment.extend({region:z.literal('secondary')})
const probeInputsSchema = z.strictObject({
  'baseline-behavior':payment,
  'backlog-acceptance':z.strictObject({default:payment,secondary:regionalPayment}),
  boundary:z.strictObject({}),
})
const side = z.strictObject({
  revision:revisionName, probe:z.literal('evolution'), input:payment, changedModules:z.array(z.string()),
})
const scenarioSchema = z.strictObject({
  criterion:z.literal('billing-second-provider'), baseline:revisionName, patchSource:z.literal('pre-authored'),
  effort:z.string(), probeInputs:probeInputsSchema, 'direct-trial':side, 'adapter-trial':side,
})
export const evolutionRequiredChecks = [
  {id:'backlog-acceptance',ruleRef:'billing-second-provider'},
  {id:'baseline-behavior',ruleRef:'billing-idempotency'},
  {id:'boundary',ruleRef:'billing-domain-boundary'},
] as const

export async function loadEvolutionScenario() {
  const trial = scenarioSchema.parse(await readJson(fixtureUrl('catalog/evolution.json')))
  const [base, direct, adapter] = await Promise.all([
    sourceFiles(trial.baseline), sourceFiles(trial['direct-trial'].revision), sourceFiles(trial['adapter-trial'].revision),
  ])
  if (direct['billing.test.ts'] !== adapter['billing.test.ts']) throw new Error('trial candidate suites differ')
  for (const [name,snapshot] of [[trialNames[0],direct],[trialNames[1],adapter]] as const) {
    const plan = trial[name]
    const changed = files.filter(file => !file.endsWith('.test.ts') && base[file] !== snapshot[file]).sort()
    if (plan.revision !== name || JSON.stringify(changed) !== JSON.stringify(plan.changedModules) ||
        plan.input.amount !== trial.probeInputs['baseline-behavior'].amount ||
        plan.input.key !== trial.probeInputs['baseline-behavior'].key) {
      throw new Error('trial source or probe scope differs from the catalog')
    }
  }
  return trial
}

export const resolveLocalEvolutionTrial: ResolveEvolutionTrial = async definitionId => {
  if (definitionId !== evolutionDefinitionId) return undefined
  const manifest = await catalog()
  const trial = await loadEvolutionScenario()
  const resolveSide = (name: TrialName) => ({
    revision:manifest.revisions[trial[name].revision].commit,
    changedModules:trial[name].changedModules,
  })
  return {
    criterion:trial.criterion, baseline:manifest.revisions[trial.baseline].commit,
    suiteDigest:evolutionSuiteDigest({packDigest:manifest.checkPackDigest,requiredChecks:[...evolutionRequiredChecks]}),
    profileDigest:manifest.profileDigest, probeInputs:trial.probeInputs,
    sides:[resolveSide(trialNames[0]),resolveSide(trialNames[1])],
  }
}
