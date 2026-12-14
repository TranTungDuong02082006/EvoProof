import { provider, secondaryProvider } from "./infrastructure.ts";

export type Request = { key: string; amount: number; region?: "secondary" };
export type Provider = (amount: number) => string;

export function createBilling(pay: Provider = provider) {
  const processed = new Map<string, string>();
  return ({ key, amount, region }: Request): string => {
    const previous = processed.get(key);
    if (previous !== undefined) return previous; // evoproof:idempotency
    const result = region === "secondary" ? secondaryProvider(amount) : pay(amount);
    processed.set(key, result);
    return result;
  };
}
