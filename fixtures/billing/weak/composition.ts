import { createBilling } from "./billing.ts";
import { provider } from "./infrastructure.ts";

export const charge = createBilling(provider);
