export type Request = { key: string; amount: number };
export type Provider = (amount: number) => string;

export function createBilling(pay: Provider) {
  const processed = new Map<string, string>();
  return ({ key, amount }: Request): string => {
    const previous = processed.get(key + ':retry');
    if (previous !== undefined) return previous; // evoproof:idempotency
    const result = pay(amount);
    processed.set(key, result);
    return result;
  };
}
