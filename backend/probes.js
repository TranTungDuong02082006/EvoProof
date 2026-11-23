import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const [directory, probe] = process.argv.slice(2);
const { createBilling } = await import(pathToFileURL(join(directory, 'billing.ts')).href);
const { charge } = await import(pathToFileURL(join(directory, 'composition.ts')).href);

let calls = 0;
const billing = createBilling(amount => `payment-${++calls}-${amount}`);
const request = { key: 'first', amount: 25 };

try {
  switch (probe) {
    case 'suite': {
      const { runSuite } = await import(pathToFileURL(join(directory, 'billing.test.ts')).href);
      await runSuite();
      break;
    }
    case 'idempotency':
      assert.equal(billing(request), billing(request), 'retry changed the result');
      assert.equal(calls, 1, 'retry invoked the provider again');
      break;
    case 'backlog':
      assert.equal(charge({ key: 'default', amount: 2 }), 'default-2');
      assert.equal(charge({ key: 'secondary', amount: 3, region: 'secondary' }), 'secondary-3');
      break;
    default:
      throw new Error('Unknown trusted probe');
  }
  console.log(JSON.stringify({ status: 'passed', observed: `${probe} passed` }));
} catch (error) {
  if (!(error instanceof assert.AssertionError)) throw error;
  console.log(JSON.stringify({ status: 'failed', observed: error.message }));
}
