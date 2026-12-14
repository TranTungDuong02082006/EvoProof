import assert from 'node:assert/strict';
import test from 'node:test';

const { createCheckout } = await import(new URL(process.env.PROOF_SUBJECT ?? './checkout.mjs', import.meta.url));
test('a retry after a lost response preserves the receipt with the current provider', () => {
  const receipts = new Map();
  let returned = false;
  const charge = (request, key) => {
    if (!receipts.has(key)) receipts.set(key, { id: 'receipt-1', amount: request.amount });
    if (!returned) {
      returned = true;
      throw new Error('acknowledgement lost');
    }
    return receipts.get(key);
  };
  const dependencies = { providers: { primary: charge }, selectProvider: () => 'primary', operations: new Map() };
  const request = { paymentId: 'ci-payment-18', amount: 740 };
  assert.throws(() => createCheckout(dependencies)(request), /acknowledgement lost/);
  assert.deepEqual(createCheckout(dependencies)(request), { id: 'receipt-1', amount: 740 });
  assert.equal(receipts.size, 1);
});
