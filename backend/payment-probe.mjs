class AcknowledgementLost extends Error {}

function createProvider(name, ledger, loseAcknowledgement) {
  const receipts = new Map();
  return ({ paymentId, amount }, key) => {
    if (receipts.has(key)) return receipts.get(key);

    const receipt = { id: `${name}-${receipts.size + 1}`, provider: name, paymentId, amount };
    receipts.set(key, receipt);
    ledger.push({ provider: name, key, paymentId, amount, receiptId: receipt.id });
    if (loseAcknowledgement) {
      loseAcknowledgement = false;
      throw new AcknowledgementLost('The provider captured the payment and the response was lost');
    }
    return receipt;
  };
}

function createFixture(loseAcknowledgement) {
  let route = 'primary';
  let attempt = 0;
  const ledger = [];
  const dependencies = {
    providers: {
      primary: createProvider('primary', ledger, loseAcknowledgement),
      secondary: createProvider('secondary', ledger, false),
    },
    selectProvider: () => route,
    nextAttemptKey: () => `attempt-${++attempt}`,
    // This store survives a checkout service restart in the fixture.
    operations: new Map(),
  };
  return { dependencies, ledger, switchRoute: () => { route = 'secondary'; } };
}

const originalRequest = Object.freeze({ paymentId: 'checkout-1', amount: 2500 });
const freshRequest = Object.freeze({ paymentId: 'checkout-2', amount: 2500 });

function observeRetry(candidate, { switchProvider = false } = {}) {
  const fixture = createFixture(true);
  const firstService = candidate(fixture.dependencies);
  try {
    firstService(originalRequest);
    throw new Error('The fixture failed to inject a lost response');
  } catch (error) {
    if (!(error instanceof AcknowledgementLost)) throw error;
  }

  if (switchProvider) fixture.switchRoute();
  const restartedService = candidate(fixture.dependencies);
  const retryReceipt = restartedService(originalRequest);
  const freshReceipt = restartedService(freshRequest);
  const originalCaptures = fixture.ledger.filter(event => event.paymentId === originalRequest.paymentId);
  const freshCaptures = fixture.ledger.filter(event => event.paymentId === freshRequest.paymentId);

  return {
    input: { payment: originalRequest, freshPayment: freshRequest, switchProvider },
    expected: { retryCaptures: 1, sameReceipt: true, freshCaptures: 1,
      freshProvider: switchProvider ? 'secondary' : 'primary' },
    observed: {
      retryCaptures: originalCaptures.length,
      sameReceipt: originalCaptures[0]?.receiptId === retryReceipt.id,
      freshCaptures: freshCaptures.length,
      freshProvider: freshReceipt.provider,
    },
    ledger: fixture.ledger,
  };
}

// Only the trusted check pack launches the executable probe.
if (process.argv[2] === 'verify-payment') {
  const { pathToFileURL } = await import('node:url');
  const { join } = await import('node:path');
  const assert = await import('node:assert/strict');
  const { createCheckout } = await import(pathToFileURL(join(process.argv[3], 'checkout.mjs')).href);
  const trace = observeRetry(createCheckout, { switchProvider: process.argv[4] === 'switch' });
  const expected = JSON.parse(process.argv[5]);
  let status = 'passed';
  try {
    assert.deepStrictEqual(trace.observed, expected);
  } catch (error) {
    if (!(error instanceof assert.AssertionError)) throw error;
    status = 'failed';
  }
  console.log(JSON.stringify({ status, observed: JSON.stringify(trace.observed), trace: { ...trace, expected } }));
}
