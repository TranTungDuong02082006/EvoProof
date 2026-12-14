export const createCheckout = ({ providers, selectProvider }) => request =>
  providers[selectProvider()](request, request.paymentId);
