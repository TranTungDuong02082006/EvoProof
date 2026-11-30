export type Request = { key: string; amount: number };
export type Provider = (amount: number) => string;

export function createBilling(pay: Provider) {
  const processed = new Map<string, string>();
  return ({ key, amount }: Request): string => {
    // Defect fixture intentionally omits the idempotency guard.
    const result = pay(amount);
    processed.set(key, result);
    return result;
  };
}
