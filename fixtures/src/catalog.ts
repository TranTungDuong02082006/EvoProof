import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'

const exec = promisify(execFile)
export const files = ['billing.ts','composition.ts','infrastructure.ts','billing.test.ts'] as const
export const revisionName = z.enum(['baseline','weak','fixed','alternate','direct-trial','adapter-trial','broken','mutant','unresolved'])
export type RevisionName = z.infer<typeof revisionName>
const fullCommit = z.string().regex(/^[a-f0-9]{40}$/)
const prefixedHash = z.string().regex(/^sha256:[a-f0-9]{64}$/)
const revisionSchema = z.strictObject({
  commit:fullCommit, sourceDigest:prefixedHash,
  backendDigest:z.string().regex(/^[a-f0-9]{64}$/).nullable(),
})
const manifestSchema = z.strictObject({
  version:z.literal(1), family:z.literal('billing'), split:z.literal('demo'),
  permission:z.strictObject({owner:z.literal('EvoProof project'), scope:z.literal('local project development and verification')}),
  provenance:z.strictObject({sourceCommit:fullCommit, kind:z.literal('constructed')}),
  checkPackDigest:prefixedHash, profileDigest:prefixedHash, lockfileDigest:prefixedHash, seedDigest:prefixedHash,
  oracleDigest:prefixedHash, contractDigest:prefixedHash, scenarioDigest:prefixedHash,
  revisions:z.record(revisionName, revisionSchema),
})
export type Catalog = z.infer<typeof manifestSchema>
export const profileSchema = z.strictObject({
  version:z.literal(1),runtime:z.literal('node'),minimumMajor:z.literal(22),timezone:z.literal('UTC'),
  probeTimeoutMs:z.int().positive(),controlledTimeoutMs:z.int().positive(),controlledDelayMs:z.int().positive(),
  fixtureDependencies:z.tuple([]),
})

const manifestUrl = new URL('../catalog/revisions.json',import.meta.url)
export const fixtureUrl = (path: string) => new URL('../' + path,import.meta.url)
export const sha256 = (input: string | Buffer) => 'sha256:' + createHash('sha256').update(input).digest('hex')
export const readJson = async (url: URL) => JSON.parse(await readFile(url,'utf8'))

export async function sourceFiles(name: RevisionName) {
  revisionName.parse(name)
  const contents = await Promise.all(files.map(async file => {
    const path = fixtureUrl('billing/' + name + '/' + file)
    if (!(await lstat(path)).isFile()) throw new Error('fixture source must be a regular file')
    return [file, new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await readFile(path))] as const
  }))
  return Object.fromEntries(contents)
}

export async function trustedDigests() {
  const digestOf = async (...paths: string[]) => {
    const contents = await Promise.all(paths.map(async path => [path,sha256(await readFile(fixtureUrl(path)))]))
    return sha256(JSON.stringify(contents))
  }
  const [checkPackDigest,profileDigest,lockfileDigest,seedDigest,oracleDigest,contractDigest,scenarioDigest] = await Promise.all([
    digestOf('src/probe.mjs','src/run.ts','src/catalog.ts','src/evolution.ts'),digestOf('runner/profile.json'),digestOf('runner/package-lock.json'),
    digestOf('seed/billing.md'),digestOf('oracles/demo-v1.json'),digestOf('seed/contract.json'),
    digestOf('catalog/control.json','catalog/idempotency.json','catalog/weak-tests.json','catalog/imports.json',
      'catalog/timeout.json','catalog/alternate.json','catalog/evolution.json'),
  ])
  return {checkPackDigest,profileDigest,lockfileDigest,seedDigest,oracleDigest,contractDigest,scenarioDigest}
}

export async function catalog(input?: unknown) {
  const manifest = manifestSchema.parse(input ?? await readJson(manifestUrl))
  const current = await trustedDigests()
  for (const [key, digest] of Object.entries(current)) {
    if (manifest[key as keyof typeof current] !== digest) throw new Error('trusted input digest mismatch for ' + key)
  }
  const commitIds = new Set<string>()
  for (const name of revisionName.options) {
    const record = manifest.revisions[name]
    if (commitIds.has(record.commit)) throw new Error('ambiguous revision commit')
    commitIds.add(record.commit)
    if (sha256(JSON.stringify(await sourceFiles(name))) !== record.sourceDigest) throw new Error('source digest mismatch for ' + name)
    if (record.backendDigest !== null && 'sha256:' + record.backendDigest !== record.sourceDigest) {
      throw new Error('backend digest mismatch for ' + name)
    }
  }
  return manifest
}

export function resolveRevision(manifest: Catalog, commit: string): RevisionName {
  fullCommit.parse(commit)
  const result = revisionName.options.find(name => manifest.revisions[name].commit === commit)
  if (!result) throw new Error('unregistered fixture revision')
  return result
}

export async function withRevision<T>(name: RevisionName, expected: Catalog['revisions'][RevisionName] | undefined,
  callback: (directory: string, record: {commit:string; sourceDigest:string}) => Promise<T>) {
  const source = await sourceFiles(name)
  const sourceDigest = sha256(JSON.stringify(source))
  if (expected && expected.sourceDigest !== sourceDigest) throw new Error('source digest mismatch for ' + name)
  const directory = await mkdtemp(join(tmpdir(),'evoproof-fixture-'))
  const env = {
    PATH:process.env.PATH, GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
    GIT_AUTHOR_NAME:'EvoProof fixture catalog', GIT_AUTHOR_EMAIL:'fixtures@evoproof.invalid',
    GIT_COMMITTER_NAME:'EvoProof fixture catalog', GIT_COMMITTER_EMAIL:'fixtures@evoproof.invalid',
    GIT_AUTHOR_DATE:'2026-11-27T00:00:00Z', GIT_COMMITTER_DATE:'2026-11-27T00:00:00Z',
  }
  const git = async (...args: string[]) => (await exec('git',args,{cwd:directory,env})).stdout.trim()
  try {
    await git('init','--quiet','--object-format=sha1','--template=','--initial-branch=fixtures')
    for (const [file, contents] of Object.entries(source)) await writeFile(join(directory,file),contents,{flag:'wx',mode:0o644})
    await git('-c','core.autocrlf=false','add','--',...files)
    const tree = await git('write-tree')
    const commit = await git('commit-tree',tree,'-m','EvoProof fixture ' + name)
    if (expected && expected.commit !== commit) throw new Error('Git commit mismatch for ' + name)
    await git('checkout','--quiet','--detach',commit)
    return await callback(directory,{commit,sourceDigest})
  } finally {
    await rm(directory,{recursive:true,force:true})
  }
}
