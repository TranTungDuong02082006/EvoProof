import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const FIXTURE_ID = 'billing';
export const CHECK_PACK_VERSION = 'billing-v1';
export const CRITERIA = Object.freeze({
  idempotency: 'billing-idempotency',
  boundary: 'billing-domain-boundary',
  backlog: 'billing-second-provider',
});

export const FILES = Object.freeze([
  'billing.ts', 'composition.ts', 'infrastructure.ts', 'billing.test.ts',
]);

function readRevision(name) {
  const files = Object.fromEntries(FILES.map(file => [
    file, readFileSync(new URL(`../fixtures/billing/${name}/${file}`, import.meta.url), 'utf8'),
  ]));
  const sha = createHash('sha256').update(JSON.stringify(files)).digest('hex');
  return Object.freeze({ name, sha, files: Object.freeze(files) });
}

const revisions = ['baseline', 'weak', 'fixed', 'alternate', 'direct-trial', 'adapter-trial'].map(readRevision);
const indexed = new Map(revisions.map(revision => [revision.sha, revision]));

export function revisionBySha(sha) {
  return indexed.get(sha);
}

export function listRevisions() {
  return revisions.map(({ name, sha }) => ({ name, sha }));
}

export function revisionNamed(name) {
  return revisions.find(revision => revision.name === name);
}
