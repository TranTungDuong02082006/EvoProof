import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, promisify } from 'node:util'
import ts from 'typescript'
import { z } from 'zod'
import { catalog, files, fixtureUrl, profileSchema, readJson, resolveRevision, revisionName, sourceFiles, withRevision } from './catalog.ts'

const exec = promisify(execFile)
const probeFile = fileURLToPath(fixtureUrl('src/probe.mjs'))
const requestSchema = z.strictObject({key:z.string().min(1),amount:z.int().positive()})
const scenarioSchema = z.strictObject({
  revision:revisionName, probe:z.enum(['billing','boundary','timeout','evolution']),
  input:requestSchema.optional(), mutant:revisionName.optional(), predecessor:revisionName.optional(), changedModules:z.array(z.string()).optional(),
})
const scenarioGroups = {
  control:'control',defect:'idempotency',repair:'idempotency','weak-tests':'weak-tests',
  'forbidden-import':'imports','unresolved-import':'imports',timeout:'timeout',alternate:'alternate',
  'direct-trial':'evolution','adapter-trial':'evolution',
} as const
const scenarioId = z.enum(Object.keys(scenarioGroups) as (keyof typeof scenarioGroups)[])
const outcomes = z.strictObject({status:z.enum(['passed','failed'])})
const payment = z.strictObject({paymentCount:z.int().nonnegative(),samePaymentId:z.boolean()})
export type ScenarioId = keyof typeof scenarioGroups

async function probe(directory: string, name: string, input: unknown, timeout: number) {
  const {stdout,stderr} = await exec(process.execPath,
    ['--disable-warning=ExperimentalWarning','--experimental-strip-types',probeFile,directory,name,JSON.stringify(input)],
    {cwd:directory, timeout, maxBuffer:8192, env:{TZ:'UTC',PATH:process.env.PATH}},
  )
  if (!stdout.trim()) throw new Error("fixture probe produced no output: " + stderr)
  return JSON.parse(stdout)
}

export function inspectBoundary(source: string) {
  const file = 'billing.ts'
  const rule = 'billing-domain-boundary'
  const parsed = ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true)
  let unresolvedLine: number | undefined
  let forbiddenLine: number | undefined
  const lineOf = (node: ts.Node) => parsed.getLineAndCharacterOfPosition(node.getStart(parsed)).line + 1
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const module = node.moduleSpecifier
      if (module) {
        const target = ts.isStringLiteral(module) && module.text.startsWith('./') ? module.text.slice(2) : ''
        if (!files.some(path => path === target)) unresolvedLine ??= lineOf(node)
        if (target === 'infrastructure.ts') forbiddenLine ??= lineOf(node)
      }
    } else if (ts.isImportEqualsDeclaration(node) ||
      (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require')))) {
      unresolvedLine ??= lineOf(node)
    }
    ts.forEachChild(node,visit)
  }
  visit(parsed)
  if (forbiddenLine !== undefined) {
    return {status:'failed',rule,file,line:forbiddenLine,edge:[file,'infrastructure.ts']}
  }
  if (unresolvedLine !== undefined) return {status:'not_verified',rule,file,line:unresolvedLine}
  return {status:'passed',rule,file}
}

export async function runScenario(name: string) {
  const id = scenarioId.parse(name)
  const manifest = await catalog()
  const loaded = await readJson(fixtureUrl('catalog/' + scenarioGroups[id] + '.json'))
  const scenario = scenarioSchema.parse(loaded[id])
  const profile = profileSchema.parse(await readJson(fixtureUrl('runner/profile.json')))
  const revision = manifest.revisions[scenario.revision]
  const registeredName = resolveRevision(manifest,revision.commit)
  const changedModules = scenario.probe === 'evolution' ? await trialModules(loaded, registeredName) : null
  if (changedModules && !isDeepStrictEqual(changedModules,scenario.changedModules)) {
    throw new Error('trial module scope differs from the catalog')
  }
  const input = scenario.input ?? null
  const runChecks = async (directory: string) => {
    const candidateSuite = outcomes.parse(await probe(directory,'suite',null,profile.probeTimeoutMs)).status
    const behavior = payment.parse(await probe(directory,'payment',requestSchema.parse(input),profile.probeTimeoutMs))
    return {candidateSuite,...behavior}
  }

  const observations = await withRevision(registeredName,revision,async directory => {
    const readBoundary = async () => inspectBoundary(await readFile(join(directory,'billing.ts'),'utf8'))
    if (scenario.probe === 'boundary') return {boundary:await readBoundary()}
    if (scenario.probe === 'timeout') {
      try {
        await probe(directory,'timeout',{delayMs:profile.controlledDelayMs},profile.controlledTimeoutMs)
        throw new Error('controlled timeout did not fire')
      } catch (error) {
        if (!(error instanceof Error) || !('killed' in error) || error.killed !== true) throw error
        return {status:'not_verified',reason:'timeout'}
      }
    }
    const actual = await runChecks(directory)
    if (scenario.probe === 'evolution') {
      const backlog = outcomes.parse(await probe(directory,'backlog',null,profile.probeTimeoutMs)).status
      return {...actual,backlog,boundary:await readBoundary()}
    }
    if (!scenario.mutant) return actual
    const mutant = manifest.revisions[scenario.mutant]
    if (!mutant || mutant.commit === revision.commit) throw new Error('expected a distinct registered mutant')
    const mutantName = resolveRevision(manifest,mutant.commit)
    await verifyMutation(registeredName,mutantName)
    const altered = await withRevision(mutantName,mutant,runChecks)
    const finding = actual.candidateSuite === 'passed' && actual.paymentCount === 1 &&
      altered.candidateSuite === 'passed' && altered.paymentCount !== actual.paymentCount ? 'test_weakness' : null
    return {...actual,mutantSuite:altered.candidateSuite,mutantPaymentCount:altered.paymentCount,finding}
  })
  const oracle = await readJson(fixtureUrl('oracles/demo-v1.json'))
  if (oracle.version !== 1 || oracle.family !== manifest.family || oracle.split !== manifest.split ||
      !isDeepStrictEqual(oracle.expectations[id],observations)) throw new Error('independent expectation mismatch for ' + id)
  return {
    scenario:id, revision:revision.commit, backendDigest:revision.backendDigest, changedModules,
    checkPackDigest:manifest.checkPackDigest, profileDigest:manifest.profileDigest, runtime:process.version, input, observations,
    predecessor:scenario.predecessor ? manifest.revisions[scenario.predecessor].commit : null,
    mutantRevision:scenario.mutant ? manifest.revisions[scenario.mutant].commit : null,
  }
}

async function trialModules(manifest: unknown, name: z.infer<typeof revisionName>) {
  const evolution = z.object({
    baseline:revisionName, criterion:z.literal('billing-second-provider'),patchSource:z.literal('pre-authored'),
  }).parse(manifest)
  const [base, side, other] = await Promise.all([
    sourceFiles(evolution.baseline),sourceFiles(name),sourceFiles(name === 'direct-trial' ? 'adapter-trial' : 'direct-trial'),
  ])
  if (side['billing.test.ts'] !== other['billing.test.ts']) throw new Error('trial candidate suites differ')
  return files.filter(file => !file.endsWith('.test.ts') && base[file] !== side[file]).sort()
}

async function verifyMutation(candidate: z.infer<typeof revisionName>, mutant: z.infer<typeof revisionName>) {
  const [source, altered] = await Promise.all([sourceFiles(candidate),sourceFiles(mutant)])
  const guard = '    if (previous !== undefined) return previous; // evoproof:idempotency'
  const billing = source['billing.ts']
  if (billing.split(guard).length !== 2 ||
      altered['billing.ts'] !== billing.replace(guard,'    // Deliberate mutation removes the idempotency guard.') ||
      files.some(file => file !== 'billing.ts' && source[file] !== altered[file])) {
    throw new Error('mutant must change only the reviewed guard and retain the candidate suite')
  }
}
