import { createBilling } from "./billing.ts";
import { provider, secondaryProvider } from "./infrastructure.ts";

const primary = createBilling(provider);
const secondary = createBilling(secondaryProvider);
export const charge = ({ key, amount, region }: {
  key: string;
  amount: number;
  region?: "secondary";
}) => (region === "secondary" ? secondary : primary)({ key, amount });
