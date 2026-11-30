import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { buildPassport } from '../evidence.ts'
import { digest, freezeScope, hash, id, PersistenceError, sha, timestamp } from '../scope.ts'
import type { FrozenScope } from '../scope.ts'
import type { Change, ReviewStore, Stored } from './store.ts'
import type { PublicationFence } from './publication.ts'
import { buildEvolutionTrial } from './trials.ts'
import type { EvolutionTrialRecord, ResolveEvolutionTrial } from './trials.ts'

export type Principal = { installationId: string; actorId: string }
type Action = 'read' | 'approve' | 'submit' | 'dispatch' | 'publish' | 'decide' | 'select'
type Authorize = (principal: Principal, issueId: string, action: Action) => Promise<boolean>
const sourceFields = z.object({ summary: z.string().max(1024), description: z.string().max(32 * 1024) })
const approval = sourceFields.extend({ observedAt: timestamp, rules: z.array(id).min(1).max(256), policyDigest: hash })
type Contract = { id: string; contractVersion: number; digest: string; actorId: string; sourceDigest: string } & z.infer<typeof approval>
type Revision = { repository: string; base: string; candidate: string }
type IssueState = { contractId: string; contractVersion: number; target?: Revision; selectedRun?: string }
type Run = { id: string; frozen: FrozenScope; activeAttemptId: string; ordinal: number }
type Attempt = {
  id: string; runId: string; ordinal: number; status: 'pending' | 'dispatched' | 'completed' | 'timed_out' | 'failed' | 'disabled';
  deadline: string; jobId?: string; passportDigest?: string;
}
type Receipt = { runId: string; attemptId: string; scopeDigest: string }
type Intent = Receipt & { issueId: string; deadline: string; pending: boolean }
type Command = { requestDigest: string; receipt: Receipt }
type Report = ReturnType<typeof buildPassport>
type ReportRef = ReceiptRef & { passportDigest: string }
type ReceiptRef = Pick<Receipt, 'runId' | 'attemptId'>
type Decision = ReportRef & {
  id: string; actorId: string; action: string; rationale: string; decidedAt: string;
  scopeDigest: string; supersedes: string | null; requestDigest: string;
}

const limitSchema = z.int().min(1).max(100)
const objectId = z.uuid()
const revisionSchema = z.strictObject({repository: id, base: sha, candidate: sha})

export class ReviewPersistence {
  readonly #store: ReviewStore
  readonly #authorize: Authorize
  readonly #publicationFence: PublicationFence
  readonly #resolveEvolutionTrial?: ResolveEvolutionTrial

  constructor(store: ReviewStore, authorize: Authorize, publicationFence: PublicationFence,
    resolveEvolutionTrial?: ResolveEvolutionTrial) {
    this.#store = store
    this.#authorize = authorize
    this.#publicationFence = publicationFence
    this.#resolveEvolutionTrial = resolveEvolutionTrial
  }

  async #prefix(principal: Principal, issueId: string, action: Action) {
    id.parse(principal.installationId)
    id.parse(principal.actorId)
    id.parse(issueId)
    if (!await this.#authorize(principal, issueId, action)) throw new PersistenceError('denied')
    return issuePrefix(principal.installationId, issueId)
  }

  async #need<T>(key: string) {
    const record = await this.#store.get<T>(key)
    if (!record) throw new PersistenceError('unavailable')
    return record
  }

  async #write(changes: Change[]) {
    if (!await this.#store.commit(changes)) throw new PersistenceError('conflict')
  }

  async #history<T>(prefix: string, limit: number, after: string) {
    limitSchema.parse(limit)
    if (after && !after.startsWith(prefix)) throw new PersistenceError('unavailable')
    const rows = await this.#store.scan<T>(prefix, after, limit + 1)
    const records = rows.slice(0, limit)
    return {records, nextCursor: rows.length > limit ? records.at(-1)!.key : null}
  }

  async readCurrent(principal: Principal, issueId: string) {
    const prefix = await this.#prefix(principal, issueId, 'read')
    return this.#store.get<IssueState>(prefix + 'issue')
  }

  async approve(principal: Principal, issueId: string, expectedVersion: number, input: unknown) {
    const prefix = await this.#prefix(principal, issueId, 'approve')
    const source = approval.parse(input)
    const key = prefix + 'issue'
    const previous = await this.#store.get<IssueState>(key)
    if ((previous?.version ?? 0) !== expectedVersion) throw new PersistenceError('conflict')
    const contractVersion = (previous?.value.contractVersion ?? 0) + 1
    const id = String(contractVersion).padStart(12, '0')
    const original = { ...source, id, contractVersion, actorId: principal.actorId,
      sourceDigest: digest(sourceFields.parse(source)) }
    const contract = { ...original, digest: digest({ version: 1, issueId, ...original }) }
    await this.#write([
      {key, expected: expectedVersion, value: {contractId: id, contractVersion}},
      {key: prefix + 'contract#' + id, expected: 0, value: contract},
    ])
    return contract
  }

  async contractHistory(principal: Principal, issueId: string, limit: number, after = '') {
    const prefix = await this.#prefix(principal, issueId, 'read')
    return this.#history<Contract>(prefix + 'contract#', limit, after)
  }

  async isContractFresh(principal: Principal, issueId: string, contractId: string, observed: unknown) {
    const prefix = await this.#prefix(principal, issueId, 'read')
    const {value} = await this.#need<Contract>(prefix + 'contract#' + id.parse(contractId))
    return value.sourceDigest === digest(sourceFields.parse(observed))
  }

  async selectTarget(principal: Principal, issueId: string, expectedVersion: number, selection: string | Revision) {
    const prefix = await this.#prefix(principal, issueId, 'select')
    const issue = await this.#need<IssueState>(prefix + 'issue')
    if (issue.version !== expectedVersion) throw new PersistenceError('stale')
    const run = typeof selection === 'string' ? await this.#need<Run>(prefix + 'run#' + objectId.parse(selection)) : undefined
    const current = issue.value
    if (run && run.value.frozen.snapshot.contractId !== current.contractId) throw new PersistenceError('stale')
    const target = run
      ? revisionSchema.parse(pickRevision(run.value.frozen.snapshot))
      : revisionSchema.parse(selection)
    if (target.base.length !== target.candidate.length) throw new PersistenceError('integrity')
    const value = { contractId: current.contractId, contractVersion: current.contractVersion, target,
      ...(run ? {selectedRun: run.value.id} : {}) }
    await this.#write([{key: issue.key, expected: issue.version, value}])
    return {value, version: issue.version + 1}
  }

  #command(prefix: string, principal: Principal, operation: string, command: string) {
    return prefix + 'receipt#' + digest([principal.actorId, operation, id.parse(command)])
  }

  async #original(key: string, requestDigest: string) {
    const previous = await this.#store.get<Command>(key)
    if (!previous) return undefined
    if (previous.value.requestDigest !== requestDigest) throw new PersistenceError('conflict')
    return previous.value.receipt
  }

  async #createAttempt(prefix: string, run: Run, expected: number, deadline: string, commandKey: string, requestDigest: string, guards: Change[]) {
    const issueId = run.frozen.snapshot.issueId
    const intent = pendingKey(run.frozen.snapshot.installationId, issueId, run.activeAttemptId)
    const attempt: Attempt = { id: run.activeAttemptId, runId: run.id, ordinal: run.ordinal, status: 'pending', deadline }
    const receipt = {runId:run.id, attemptId:attempt.id, scopeDigest:run.frozen.scopeDigest}
    const committed = await this.#store.commit([
      ...guards, {key:prefix + 'run#' + run.id, expected, value:run},
      {key:prefix + 'attempt#' + run.id + '#' + attempt.id, expected:0, value:attempt},
      {key:intent, expected:0, value:{...receipt, issueId, deadline, pending:true}},
      {key:commandKey, expected:0, value:{requestDigest, receipt}},
    ])
    if (committed) return receipt
    const original = await this.#original(commandKey, requestDigest)
    if (!original) throw new PersistenceError('conflict')
    return original
  }

  async submit(principal: Principal, issueId: string, command: string, input: unknown, deadline: string) {
    const prefix = await this.#prefix(principal, issueId, 'submit')
    const frozen = freezeScope(input)
    if (frozen.snapshot.installationId !== principal.installationId || frozen.snapshot.issueId !== issueId) {
      throw new PersistenceError('denied')
    }
    const key = this.#command(prefix, principal, 'submit', command)
    const requestDigest = digest({scopeDigest:frozen.scopeDigest, deadline:timestamp.parse(deadline)})
    const receipt = await this.#original(key, requestDigest)
    if (receipt) return receipt
    const issue = await this.#need<IssueState>(prefix + 'issue')
    const contract = await this.#need<Contract>(prefix + 'contract#' + issue.value.contractId)
    if (frozen.snapshot.contractId !== contract.value.id || frozen.snapshot.contractVersion !== contract.value.contractVersion ||
      frozen.snapshot.contractDigest !== contract.value.digest || frozen.snapshot.policyDigest !== contract.value.policyDigest ||
      frozen.snapshot.requiredChecks.some(check => !contract.value.rules.includes(check.ruleRef)) ||
      !contract.value.rules.every(rule => frozen.snapshot.requiredChecks.some(check => check.ruleRef === rule))) {
      throw new PersistenceError('stale')
    }
    const run = {id: randomUUID(), activeAttemptId: randomUUID(), frozen, ordinal: 1}
    return this.#createAttempt(prefix, run, 0, deadline, key, requestDigest, [{key: issue.key, expected: issue.version}])
  }

  async rerun(principal: Principal, issueId: string, runId: string, expectedAttempt: string, command: string, deadline: string) {
    const prefix = await this.#prefix(principal, issueId, 'submit')
    const key = this.#command(prefix, principal, 'rerun', command)
    const requestDigest = digest([objectId.parse(runId), objectId.parse(expectedAttempt), timestamp.parse(deadline)])
    const receipt = await this.#original(key, requestDigest)
    if (receipt) return receipt
    const run = await this.#need<Run>(prefix + 'run#' + runId)
    if (run.value.activeAttemptId !== expectedAttempt) {
      const original = await this.#original(key, requestDigest)
      if (original) return original
      throw new PersistenceError('stale')
    }
    const previous = await this.#store.get<{pending: boolean}>(pendingKey(principal.installationId, issueId, expectedAttempt))
    const guards = previous?.value.pending
      ? [{key: previous.key, expected: previous.version, value:{...previous.value, pending:false}}] : []
    return this.#createAttempt(prefix, {...run.value, activeAttemptId: randomUUID(), ordinal:run.value.ordinal + 1},
      run.version, deadline, key, requestDigest, guards)
  }

  async readAttempt(principal: Principal, issueId: string, runId: string, attemptId: string) {
    const prefix = await this.#prefix(principal, issueId, 'read')
    const row = await this.#need<Attempt>(attemptKey(prefix, runId, attemptId))
    return {...row.value, version:row.version}
  }

  async pending(principal: Principal, issueId: string, limit: number, after = '') {
    await this.#prefix(principal, issueId, 'dispatch')
    const rows = await this.#history<Intent>(pendingPrefix(principal.installationId, issueId), limit, after)
    return { intents: rows.records.filter(row => row.value.pending).map(row => row.value), nextCursor: rows.nextCursor }
  }

  // For the trusted reconciler. Every returned issue still passes dispatch authorization.
  async reconcileIntents(principal: Principal, limit: number, after = '') {
    id.parse(principal.installationId)
    id.parse(principal.actorId)
    const rows = await this.#history<Intent>(pendingPrefix(principal.installationId), limit, after)
    const intents: Intent[] = []
    for (const {value} of rows.records) {
      if (value.pending && await this.#authorize(principal, value.issueId, 'dispatch')) intents.push(value)
    }
    return { intents, nextCursor:rows.nextCursor }
  }

  async readRun(principal: Principal, issueId: string, runId: string) {
    const prefix = await this.#prefix(principal, issueId, 'read')
    const row = await this.#need<Run>(prefix + 'run#' + objectId.parse(runId))
    return {...row.value, version:row.version}
  }

  async acknowledge(principal: Principal, issueId: string, runId: string, attemptId: string, expectedVersion: number, jobId: string) {
    const prefix = await this.#prefix(principal, issueId, 'dispatch')
    id.parse(jobId)
    const attempt = await this.#need<Attempt>(attemptKey(prefix, runId, attemptId))
    if (attempt.value.jobId === jobId) return attempt.value
    const run = await this.#need<Run>(prefix + 'run#' + runId)
    if (attempt.version !== expectedVersion || attempt.value.status !== 'pending' || run.value.activeAttemptId !== attemptId) {
      throw new PersistenceError('stale')
    }
    const pending = await this.#need<Intent>(pendingKey(principal.installationId, issueId, attemptId))
    const value = {...attempt.value, status:'dispatched' as const, jobId}
    const committed = await this.#store.commit([
      {key:run.key, expected:run.version}, {key:attempt.key, expected:attempt.version, value},
      {key:pending.key, expected:pending.version, value:{...pending.value, pending:false}},
    ])
    if (committed) return value
    const latest = await this.#need<Attempt>(attempt.key)
    if (latest.value.jobId === jobId) return latest.value
    throw new PersistenceError('conflict')
  }

  async endExecution(principal: Principal, issueId: string, runId: string, attemptId: string, expectedVersion: number,
    terminal: {jobId: string; status: 'failed' | 'timed_out' | 'disabled'}) {
    const prefix = await this.#prefix(principal, issueId, 'publish')
    const status = z.enum(['failed','timed_out','disabled']).parse(terminal.status)
    const attempt = await this.#need<Attempt>(attemptKey(prefix, runId, attemptId))
    if (attempt.value.jobId !== terminal.jobId) throw new PersistenceError('stale')
    if (attempt.value.status === status && !attempt.value.passportDigest) return attempt.value
    if (attempt.version !== expectedVersion || attempt.value.status !== 'dispatched') throw new PersistenceError('stale')
    const value = {...attempt.value, status}
    await this.#write([{key:attempt.key, expected:attempt.version, value}])
    return value
  }

  async publish(principal: Principal, issueId: string, runId: string, attemptId: string, expectedVersion: number,
    accepted: {generation: number; digest: string; payload: unknown}) {
    const prefix = await this.#prefix(principal, issueId, 'publish')
    const run = await this.#need<Run>(prefix + 'run#' + objectId.parse(runId))
    const attempt = await this.#need<Attempt>(attemptKey(prefix, runId, attemptId))
    const key = prefix + 'passport#' + runId + '#' + attemptId
    const original = await this.#store.get<Report>(key)
    if (original) return this.#sameReport(prefix, original.value, accepted.digest)
    if (run.value.activeAttemptId !== attemptId || attempt.version !== expectedVersion || attempt.value.status !== 'dispatched') {
      throw new PersistenceError('stale')
    }
    return this.#publicationFence({
      installationId:principal.installationId, jobId:attempt.value.jobId!,
      generation:accepted.generation, resultDigest:accepted.digest,
    }, async () => {
      const value = buildPassport(run.value.frozen, {
        jobId: attempt.value.jobId!, attemptId, generation:accepted.generation, scopeDigest:run.value.frozen.scopeDigest,
      }, accepted.payload)
      if (value.acceptedResultDigest !== accepted.digest) throw new PersistenceError('integrity')
      const committed = await this.#store.commit([
        {key:run.key, expected:run.version}, {key, expected:0, value},
        {key:attempt.key, expected:attempt.version, value:{
          ...attempt.value, status:value.payload.outcome === 'timed_out' ? 'timed_out' : 'completed',
          passportDigest:value.passportDigest,
        }},
      ])
      if (committed) return value
      const winner = await this.#store.get<Report>(key)
      if (winner) return this.#sameReport(prefix, winner.value, accepted.digest)
      throw new PersistenceError('stale')
    })
  }

  async #sameReport(prefix: string, report: Report, suppliedDigest: string) {
    if (report.acceptedResultDigest === suppliedDigest) return report
    hash.parse(suppliedDigest)
    await this.#store.commit([{key: prefix + 'integrity#' + digest([report.payload.attemptId, suppliedDigest]),
      expected: 0, value:{attemptId: report.payload.attemptId, expected: report.acceptedResultDigest, suppliedDigest}}])
    throw new PersistenceError('integrity')
  }

  async getReport(principal: Principal, issueId: string, runId: string, attemptId: string) {
    const prefix = await this.#prefix(principal, issueId, 'read')
    return (await this.#need<Report>(prefix + 'passport#' + objectId.parse(runId) + '#' + objectId.parse(attemptId))).value
  }

  async recordEvolutionTrial(principal: Principal, issueId: string, trialId: string, input: unknown) {
    const prefix = await this.#prefix(principal, issueId, 'submit')
    await this.#prefix(principal, issueId, 'read')
    const key = evolutionKey(prefix, trialId)
    const previous = await this.#store.get<EvolutionTrialRecord>(key)
    if (!this.#resolveEvolutionTrial) throw new PersistenceError('unavailable')
    const value = await buildEvolutionTrial(trialId, input, previous?.value, this.#resolveEvolutionTrial, async reference => {
      const {value: run} = await this.#need<Run>(prefix + 'run#' + reference.runId)
      const report = await this.getReport(principal, issueId, reference.runId, reference.attemptId)
      return {frozen:run.frozen,report}
    })
    if (previous && digest(previous.value) === digest(value)) return previous.value
    if (await this.#store.commit([{key, expected:previous?.version ?? 0, value}])) return value
    const winner = await this.#store.get<EvolutionTrialRecord>(key)
    if (winner && digest(winner.value) === digest(value)) return winner.value
    throw new PersistenceError('conflict')
  }

  async getEvolutionTrial(principal: Principal, issueId: string, trialId: string) {
    const prefix = await this.#prefix(principal, issueId, 'read')
    const {value} = await this.#need<EvolutionTrialRecord>(evolutionKey(prefix, trialId))
    if (!value.definitionId || !value.definitionDigest) {
      return {...value, status:'inconclusive', reason:'unverified_definition'} as const
    }
    return value
  }

  async decide(principal: Principal, issueId: string, expectedTargetVersion: number, reference: ReportRef,
    predecessor: string | null, command: string, action: 'approve' | 'request_changes', rationale: string) {
    const prefix = await this.#prefix(principal, issueId, 'decide')
    z.enum(['approve','request_changes']).parse(action)
    z.string().max(4096).parse(rationale)
    const {runId, attemptId, passportDigest} = reference
    const decisionId = digest([principal.actorId, id.parse(command)])
    const key = prefix + 'decision#' + decisionId
    const requestDigest = digest([expectedTargetVersion, reference, predecessor, action, rationale])
    const original = await this.#store.get<Decision>(key)
    if (original) return sameDecision(original.value, requestDigest)
    const issue = await this.#need<IssueState>(prefix + 'issue')
    if (issue.version !== expectedTargetVersion || issue.value.selectedRun !== runId) throw new PersistenceError('stale')
    const run = await this.#need<Run>(prefix + 'run#' + objectId.parse(runId))
    const attempt = await this.#need<Attempt>(attemptKey(prefix, runId, attemptId))
    const {value: report} = await this.#need<Report>(prefix + 'passport#' + runId + '#' + attemptId)
    if (run.value.activeAttemptId !== attemptId || attempt.value.passportDigest !== passportDigest ||
      report.passportDigest !== passportDigest || report.payload.scopeDigest !== run.value.frozen.scopeDigest) {
      throw new PersistenceError('stale')
    }
    if (action === 'approve' && !report.payload.allPass) throw new PersistenceError('conflict')
    const currentKey = prefix + 'decision-head#' + runId + '#' + attemptId
    const head = await this.#store.get<string>(currentKey)
    if ((head?.value ?? null) !== predecessor) {
      const replay = await this.#store.get<Decision>(key)
      if (replay) return sameDecision(replay.value, requestDigest)
      throw new PersistenceError('stale')
    }
    const value: Decision = {...reference, id:decisionId, actorId:principal.actorId, action, rationale,
      decidedAt:new Date().toISOString(), scopeDigest:report.payload.scopeDigest, supersedes:predecessor, requestDigest}
    const committed = await this.#store.commit([
      {key:issue.key, expected:issue.version}, {key:run.key, expected:run.version}, {key:attempt.key, expected:attempt.version},
      {key, expected:0, value}, {key:currentKey, expected:head?.version ?? 0, value:decisionId},
    ])
    if (committed) return value
    const replay = await this.#store.get<Decision>(key)
    if (replay) return sameDecision(replay.value, requestDigest)
    throw new PersistenceError('conflict')
  }

  async getDecision(principal: Principal, issueId: string, decisionId: string) {
    const prefix = await this.#prefix(principal, issueId, 'read')
    return (await this.#need<Decision>(prefix + 'decision#' + id.parse(decisionId))).value
  }
}

function issuePrefix(installationId: string, issueId: string) {
  return digest([installationId, issueId]) + '#'
}

function pendingPrefix(installationId: string, issueId?: string) {
  const namespace = digest([installationId, 'dispatch']) + '#pending#'
  return issueId === undefined ? namespace : namespace + digest(issueId) + '#'
}

function pendingKey(installationId: string, issueId: string, attemptId: string) {
  return pendingPrefix(installationId, issueId) + objectId.parse(attemptId)
}

function sameDecision(decision: Decision, requestDigest: string) {
  if (decision.requestDigest !== requestDigest) throw new PersistenceError('conflict')
  return decision
}

function evolutionKey(prefix: string, trialId: string) {
  return prefix + 'trial#' + digest(id.parse(trialId))
}

function attemptKey(prefix: string, runId: string, attemptId: string) {
  return prefix + 'attempt#' + objectId.parse(runId) + '#' + objectId.parse(attemptId)
}

function pickRevision({repository, base, candidate}: Revision) {
  return {repository, base, candidate}
}
