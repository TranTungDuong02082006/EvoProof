import { FIXTURE_ID, listRevisions, revisionNamed } from './catalog.js';
import { createVerifier } from './verify.js';

const sha = name => revisionNamed(name).sha;
const verifier = createVerifier();
const scope = { fixture_id: FIXTURE_ID, base_sha: sha('baseline'), contract_version: 'local-demo' };
const assessments = [];
for (const name of ['weak', 'fixed', 'alternate']) {
  const evaluation = await verifier.verify({ ...scope, candidate_sha: sha(name) });
  assessments.push({ name, ...evaluation });
}
const stress = await verifier.stress({ ...scope, trial_shas: [sha('direct-trial'), sha('adapter-trial')] });
console.log(JSON.stringify({ revisions: listRevisions(), assessments, stress }, null, 2));
