export const createCheckout = ({ providers, selectProvider, operations }) => request => {
  let provider = operations.get(request.paymentId);
  if (provider === undefined) {
    provider = selectProvider();
    operations.set(request.paymentId, provider);
  }
  return providers[provider](request, request.paymentId);
};
