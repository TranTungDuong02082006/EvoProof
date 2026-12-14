const hash = 'sha256:' + 'd'.repeat(64)
export const scope = {
  installationId: 'install-a', issueId: '10001', repository: 'owned-fixture',
  base: 'a'.repeat(40), candidate: 'b'.repeat(40), contractId: 'contract',
  contractVersion: 1, contractDigest: hash, packDigest: hash, profileDigest: hash,
  policyDigest: hash, runType: 'standard', requiredChecks: [{id: 'one', ruleRef: 'criterion-1'}, {id:'two', ruleRef:'criterion-2'}]
}
