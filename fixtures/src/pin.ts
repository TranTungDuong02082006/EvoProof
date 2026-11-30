import { writeFile } from 'node:fs/promises'
import { fixtureUrl, revisionName, trustedDigests, withRevision } from './catalog.ts'
import type { RevisionName } from './catalog.ts'

// Published by the backend catalog at the provenance commit below.
const backendDigests: Partial<Record<RevisionName,string>> = {
  baseline:'dafa741c815cbddff5a711b5bf4af973ea59462db3323714080833ae073b896a',
  weak:'d2c02c31560ce557a59d90961f411865cdc7258fc6e13a8dad1852c1435d9b73',
  fixed:'f1d9d5934c977dd49d74b7f10175f06de34a113690b17e8c3e0becb7ed086514',
  alternate:'828ad7204c063035c4471e2a2cd5d41009f54b2fdbf2bcde6f743fa3ecdefea1',
  'direct-trial':'b17d61b9096f0573497fd9d9ad9c167ea27252141eedcc41ccf37252a9dd4994',
  'adapter-trial':'5796cf16a941074966019926c3ecb533d4611e5870f5ec4d2fb300db20fb6c9d',
}
const revisions = Object.fromEntries(await Promise.all(revisionName.options.map(name =>
  withRevision(name,undefined,async (_directory,record) => {
    const backendDigest = backendDigests[name] ?? null
    if (backendDigest && 'sha256:' + backendDigest !== record.sourceDigest) {
      throw new Error('snapshot differs from the backend registration for ' + name)
    }
    return [name,{...record,backendDigest}]
  }),
)))
const manifest = {
  version:1,family:'billing',split:'demo',
  permission:{owner:'EvoProof project',scope:'local project development and verification'},
  provenance:{sourceCommit:'f445cbb0a0a5e5e148b9b44d2f05d2cc81155276',kind:'constructed'},
  ...await trustedDigests(), revisions,
}
await writeFile(fixtureUrl('catalog/revisions.json'),JSON.stringify(manifest,null,2) + '\n')
