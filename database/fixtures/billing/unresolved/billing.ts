import { provider } from "./missing-provider.ts";

export type Request = { key: string; amount: number };
export type Provider = (amount: number) => string;

export function createBilling(pay: Provider = provider) {
  const processed = new Map<string, string>();
  return ({ key, amount }: Request): string => {
    const previous = processed.get(key);
    if (previous !== undefined) return previous; // evoproof:idempotency
    const result = pay(amount);
    processed.set(key, result);
    return result;
  };
}
