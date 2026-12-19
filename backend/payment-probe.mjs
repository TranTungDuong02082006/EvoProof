import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

class AcknowledgementLost extends Error {}

function createFixture() {
  let route = 'primary';
  let phase = 'initial';
  let attempt = 0;
  const ledger = [];

  function provider(name, loseAcknowledgement) {
    const receipts = new Map();
    return ({ paymentId, amount }, key) => {
      if (receipts.has(key)) return receipts.get(key);
      const receipt = { id: `${name}-${receipts.size + 1}`, provider: name, paymentId, amount };
      receipts.set(key, receipt);
      ledger.push({ phase, provider: name, paymentId, amount, receiptId: receipt.id,
        acknowledgementLost: loseAcknowledgement });
      if (loseAcknowledgement) {
        loseAcknowledgement = false;
        throw new AcknowledgementLost('The provider captured the payment and the response was lost');
      }
      return receipt;
    };
  }

  const dependencies = {
    providers: { primary: provider('primary', true), secondary: provider('secondary', false) },
    selectProvider: () => route,
    nextAttemptKey: () => `attempt-${++attempt}`,
    // Keep the operation store across the simulated checkout restart.
    operations: new Map(),
  };
  return { dependencies, ledger,
    retry: switchProvider => { phase = 'retry'; if (switchProvider) route = 'secondary'; },
    fresh: () => { phase = 'fresh'; },
  };
}

function snapshotReceipt(receipt) {
  if (!receipt || typeof receipt !== 'object') return null;
  const { id, provider, paymentId, amount } = receipt;
  const text = value => typeof value === 'string' && value.length > 0 && value.length <= 128;
  return text(id) && text(provider) && text(paymentId) && Number.isSafeInteger(amount) && amount >= 0
    ? { id, provider, paymentId, amount } : null;
}

function sameReceipt(a, b) {
  return Boolean(a && b && a.id === b.id && a.provider === b.provider &&
    a.paymentId === b.paymentId && a.amount === b.amount);
}

function observeRetry(candidate, { payment, freshPayment, switchProvider }) {
  const fixture = createFixture();
  const firstService = candidate(fixture.dependencies);
  try {
    firstService(Object.freeze(payment));
    throw new Error('The fixture failed to inject a lost response');
  } catch (error) {
    if (!(error instanceof AcknowledgementLost)) throw error;
  }

  fixture.retry(switchProvider);
  const restartedService = candidate(fixture.dependencies);
  const firstRetry = snapshotReceipt(restartedService(Object.freeze(payment)));
  // Verify idempotency holds across a second retry after another restart (catches delete-after-retry bugs).
  const secondRestartedService = candidate(fixture.dependencies);
  const secondRetry = snapshotReceipt(secondRestartedService(Object.freeze(payment)));
  const retry = sameReceipt(firstRetry, secondRetry) ? firstRetry : (secondRetry && !firstRetry ? firstRetry : secondRetry);
  fixture.fresh();
  const fresh = snapshotReceipt(secondRestartedService(Object.freeze(freshPayment)));
  return { ledger: fixture.ledger, receipts: { retry, fresh } };
}

const [probe, directory, input] = process.argv.slice(2);
if (probe === 'verify-payment') {
  const { createCheckout } = await import(pathToFileURL(join(directory, 'checkout.mjs')).href);
  console.log(JSON.stringify(observeRetry(createCheckout, JSON.parse(input))));
}
