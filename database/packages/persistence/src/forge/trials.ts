import { z } from 'zod'
import type { buildPassport } from '../evidence.ts'
import { digest, hash, id, PersistenceError, sha } from '../scope.ts'
import type { FrozenScope } from '../scope.ts'

const referenceSchema = z.strictObject({runId:z.uuid(),attemptId:z.uuid(),passportDigest:hash})
const sideSchema = z.strictObject({revision:sha, changedModules:z.array(id).max(100)})
const trialSchema = z.strictObject({
  definitionId:id, sides:z.tuple([
    z.strictObject({report:referenceSchema.optional()}), z.strictObject({report:referenceSchema.optional()}),
  ]),
})
const probeInputsSchema = z.record(z.string(),z.record(z.string(),z.json()))
const definitionSchema = z.strictObject({
  criterion:id, baseline:sha, suiteDigest:hash, profileDigest:hash, probeInputs:probeInputsSchema,
  sides:z.tuple([sideSchema,sideSchema]),
})
export type EvolutionTrialDefinition = z.infer<typeof definitionSchema>
export type ResolveEvolutionTrial = (definitionId: string) => Promise<EvolutionTrialDefinition | undefined>

type Scope = FrozenScope['snapshot']
type Report = ReturnType<typeof buildPassport>
type Reference = z.infer<typeof referenceSchema>
type Source = { frozen: FrozenScope; report: Report }
type Side = z.infer<typeof sideSchema>
type Evidence = {
  scope: Scope
  scopeDigest: string
  imageDigest: string
  complete: boolean
  suiteDigest: string
  checks: Pick<Report['payload']['checks'][number], 'id' | 'checkerVersion' | 'expected' | 'outcome' | 'probeInputs'>[]
}
type RecordedSide = Side & {
  report: Reference | null
  evidence: Pick<Evidence, 'suiteDigest' | 'scopeDigest' | 'complete'> & {profileDigest: string} | null
}
type Conclusion =
  | {status:'pending'; reason:'missing_report'}
  | {status:'incomparable'; reason:'different_profile' | 'different_suite' | 'different_baseline' | 'different_probe_inputs'}
  | {status:'inconclusive'; reason:'incomplete_evidence' | 'same_outcomes' | 'missing_probe_inputs' | 'unverified_definition'}
  | {status:'executed'; reason:'different_outcomes'}

export type EvolutionTrialRecord = Conclusion & {
  id: string
  definitionId?: string
  definitionDigest?: string
  criterion: string
  suiteDigest: string
  profileDigest: string
  sides: RecordedSide[]
}

export function evolutionSuiteDigest({packDigest,requiredChecks}: Pick<Scope, 'packDigest' | 'requiredChecks'>) {
  return digest({
    version:1,
    packDigest,
    requiredChecks:[...requiredChecks].sort((a,b) => a.id < b.id ? -1 : Number(a.id > b.id)),
  })
}

export async function buildEvolutionTrial(
  trialId: string, input: unknown, previous: EvolutionTrialRecord | undefined,
  resolveDefinition: ResolveEvolutionTrial,
  resolve: (reference: Reference) => Promise<Source>,
): Promise<EvolutionTrialRecord> {
  const parsed = trialSchema.safeParse(input)
  if (!parsed.success) throw new PersistenceError('integrity')
  const {definitionId, sides} = parsed.data
  const trusted = await resolveDefinition(definitionId)
  if (!trusted) throw new PersistenceError('unavailable')
  const definition = definitionSchema.parse(trusted)
  const plans = definition.sides
  if (plans[0].revision === plans[1].revision) throw new PersistenceError('integrity')
  const definitionDigest = digest(definition)
  if (previous && (previous.definitionId !== definitionId || previous.definitionDigest !== definitionDigest)) {
    throw new PersistenceError('conflict')
  }

  const references = sides.map(({report},index) => {
    const stored = previous?.sides[index].report
    if (stored && report && digest(stored) !== digest(report)) throw new PersistenceError('conflict')
    return stored ?? report ?? null
  })
  const evidence = await Promise.all(references.map((reference,index) =>
    reference ? resolve(reference).then(source => verifySide(reference,plans[index],definition.criterion,source)) : null,
  ))
  const result = compareEvidence(definition,evidence[0],evidence[1])
  return {
    id:trialId, definitionId, definitionDigest, criterion:definition.criterion,
    suiteDigest:definition.suiteDigest, profileDigest:definition.profileDigest, ...result,
    sides:plans.map((plan,index) => {
      const observation = evidence[index]
      return {...plan,report:references[index],evidence:observation ? {
        suiteDigest:observation.suiteDigest, profileDigest:observation.scope.profileDigest,
        scopeDigest:observation.scopeDigest, complete:observation.complete,
      } : null}
    }),
  }
}

function verifySide(reference: Reference, plan: Side, criterion: string, {frozen,report}: Source): Evidence {
  const {snapshot:scope,scopeDigest} = frozen
  const {payload} = report
  if (report.passportDigest !== reference.passportDigest || payload.attemptId !== reference.attemptId ||
    payload.scopeDigest !== scopeDigest || scope.candidate !== plan.revision || scope.runType !== 'stress' ||
    !scope.requiredChecks.some(check => check.ruleRef === criterion) ||
    digest(payload) !== reference.passportDigest) throw new PersistenceError('integrity')

  const candidates = new Map(payload.checks.filter(check => check.subject === 'candidate').map(check => [check.id,check]))
  const checks = scope.requiredChecks.flatMap(required => {
    const check = candidates.get(required.id)
    if (check?.ruleRef !== required.ruleRef) return []
    const {id,checkerVersion,expected,outcome,probeInputs} = check
    return [{id,checkerVersion,expected,outcome,probeInputs}]
  })
  return {
    scope, scopeDigest, suiteDigest:evolutionSuiteDigest(scope), imageDigest:payload.execution.imageDigest,
    complete:payload.complete && checks.length === scope.requiredChecks.length, checks,
  }
}

function compareEvidence(definition: EvolutionTrialDefinition, a: Evidence | null, b: Evidence | null): Conclusion {
  if (!a || !b) return {status:'pending',reason:'missing_report'}
  if (a.scope.profileDigest !== definition.profileDigest || b.scope.profileDigest !== definition.profileDigest ||
    a.imageDigest !== b.imageDigest) return {status:'incomparable',reason:'different_profile'}
  if (a.suiteDigest !== definition.suiteDigest || b.suiteDigest !== definition.suiteDigest) {
    return {status:'incomparable',reason:'different_suite'}
  }
  if (a.scope.repository !== b.scope.repository || a.scope.base !== definition.baseline || b.scope.base !== definition.baseline ||
    a.scope.contractDigest !== b.scope.contractDigest) return {status:'incomparable',reason:'different_baseline'}
  if (!a.complete || !b.complete) return {status:'inconclusive',reason:'incomplete_evidence'}

  const semantics = ({checks}: Evidence) => checks.map(({id,checkerVersion,expected}) => ({id,checkerVersion,expected}))
  if (digest(semantics(a)) !== digest(semantics(b))) return {status:'incomparable',reason:'different_suite'}
  if ([...a.checks,...b.checks].some(check => check.probeInputs === undefined)) {
    return {status:'inconclusive',reason:'missing_probe_inputs'}
  }
  const inputs = ({checks}: Evidence) => digest(Object.fromEntries(checks.map(check => [check.id,check.probeInputs])))
  const expectedInputs = digest(definition.probeInputs)
  if (inputs(a) !== expectedInputs || inputs(b) !== expectedInputs) {
    return {status:'incomparable',reason:'different_probe_inputs'}
  }
  if (a.checks.some((check,index) => check.outcome !== b.checks[index].outcome)) {
    return {status:'executed',reason:'different_outcomes'}
  }
  return {status:'inconclusive',reason:'same_outcomes'}
}
