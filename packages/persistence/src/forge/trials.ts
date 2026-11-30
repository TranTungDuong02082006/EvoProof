import { z } from 'zod'
import type { buildPassport } from '../evidence.ts'
import { digest, hash, id, PersistenceError, sha } from '../scope.ts'
import type { FrozenScope } from '../scope.ts'

const referenceSchema = z.strictObject({runId:z.uuid(),attemptId:z.uuid(),passportDigest:hash})
const sideSchema = z.strictObject({
  revision:sha,
  changedModules:z.array(id).max(100),
  report:referenceSchema.optional(),
})
const trialSchema = z.strictObject({
  criterion:id, suiteDigest:hash, profileDigest:hash, sides:z.tuple([sideSchema,sideSchema]),
})

type Scope = FrozenScope['snapshot']
type Report = ReturnType<typeof buildPassport>
type Reference = z.infer<typeof referenceSchema>
type Source = { frozen: FrozenScope; report: Report }
type Definition = Omit<z.infer<typeof sideSchema>, 'report'>
type Evidence = {
  scope: Scope
  scopeDigest: string
  imageDigest: string
  complete: boolean
  suiteDigest: string
  checks: Pick<Report['payload']['checks'][number], 'id' | 'checkerVersion' | 'expected' | 'outcome'>[]
}
type RecordedSide = Definition & {
  report: Reference | null
  evidence: Pick<Evidence, 'suiteDigest' | 'scopeDigest' | 'complete'> & {profileDigest: string} | null
}
type Conclusion =
  | {status:'pending'; reason:'missing_report'}
  | {status:'incomparable'; reason:'different_profile' | 'different_suite' | 'different_baseline'}
  | {status:'inconclusive'; reason:'incomplete_evidence' | 'same_outcomes'}
  | {status:'executed'; reason:'different_outcomes'}

export type EvolutionTrialRecord = Conclusion & {
  id: string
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
  resolve: (reference: Reference) => Promise<Source>,
): Promise<EvolutionTrialRecord> {
  const {sides, ...definition} = trialSchema.parse(input)
  if (sides[0].revision === sides[1].revision) throw new PersistenceError('integrity')
  const plans = sides.map(({revision,changedModules}) => ({
    revision, changedModules:[...new Set(changedModules)].sort(),
  }))
  if (previous && digest({
    criterion:previous.criterion, suiteDigest:previous.suiteDigest, profileDigest:previous.profileDigest,
    sides:previous.sides.map(({revision,changedModules}) => ({revision,changedModules})),
  }) !== digest({...definition,sides:plans})) throw new PersistenceError('conflict')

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
    id:trialId, ...definition, ...result,
    sides:plans.map((plan,index) => {
      const observation = evidence[index]
      return {...plan,report:references[index],evidence:observation ? {
        suiteDigest:observation.suiteDigest, profileDigest:observation.scope.profileDigest,
        scopeDigest:observation.scopeDigest, complete:observation.complete,
      } : null}
    }),
  }
}

function verifySide(reference: Reference, plan: Definition, criterion: string, {frozen,report}: Source): Evidence {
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
    const {id,checkerVersion,expected,outcome} = check
    return [{id,checkerVersion,expected,outcome}]
  })
  return {
    scope, scopeDigest, suiteDigest:evolutionSuiteDigest(scope), imageDigest:payload.execution.imageDigest,
    complete:payload.complete && checks.length === scope.requiredChecks.length, checks,
  }
}

function compareEvidence(definition: {suiteDigest: string; profileDigest: string}, a: Evidence | null, b: Evidence | null): Conclusion {
  if (!a || !b) return {status:'pending',reason:'missing_report'}
  if (a.scope.profileDigest !== definition.profileDigest || b.scope.profileDigest !== definition.profileDigest ||
    a.imageDigest !== b.imageDigest) return {status:'incomparable',reason:'different_profile'}
  if (a.suiteDigest !== definition.suiteDigest || b.suiteDigest !== definition.suiteDigest) {
    return {status:'incomparable',reason:'different_suite'}
  }
  if (a.scope.repository !== b.scope.repository || a.scope.base !== b.scope.base ||
    a.scope.contractDigest !== b.scope.contractDigest) return {status:'incomparable',reason:'different_baseline'}
  if (!a.complete || !b.complete) return {status:'inconclusive',reason:'incomplete_evidence'}

  const semantics = ({checks}: Evidence) => checks.map(({id,checkerVersion,expected}) => ({id,checkerVersion,expected}))
  if (digest(semantics(a)) !== digest(semantics(b))) return {status:'incomparable',reason:'different_suite'}
  if (a.checks.some((check,index) => check.outcome !== b.checks[index].outcome)) {
    return {status:'executed',reason:'different_outcomes'}
  }
  return {status:'inconclusive',reason:'same_outcomes'}
}
