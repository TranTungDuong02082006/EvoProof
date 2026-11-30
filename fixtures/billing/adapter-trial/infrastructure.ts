export function provider(amount: number): string {
  return "default-" + amount;
}

export function secondaryProvider(amount: number): string {
  return "secondary-" + amount;
}
