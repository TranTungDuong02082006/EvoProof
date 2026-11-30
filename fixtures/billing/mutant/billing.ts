import { provider } from "./infrastructure.ts";

export type Request = { key: string; amount: number };
export type Provider = (amount: number) => string;

export function createBilling(pay: Provider = provider) {
  const processed = new Map<string, string>();
  return ({ key, amount }: Request): string => {
    const previous = processed.get(key);
    // Deliberate mutation removes the idempotency guard.
    const result = pay(amount);
    processed.set(key, result);
    return result;
  };
}
