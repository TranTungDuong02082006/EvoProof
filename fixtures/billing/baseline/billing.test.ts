// Baseline regression suite.
import assert from "node:assert/strict";
import { createBilling } from "./billing.ts";

export function runSuite() {
  let calls = 0;
  const bill = createBilling(amount => `payment-${++calls}-${amount}`);
  const request = { key: "sample", amount: 25 };
  assert.equal(bill(request), "payment-1-25");
  assert.equal(bill(request), "payment-1-25");
  assert.equal(calls, 1);
}
