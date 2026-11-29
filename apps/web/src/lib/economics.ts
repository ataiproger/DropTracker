// Client-safe copy of the pure helpers (no DB imports). Keep in sync with packages/db/src/economics.ts.

export interface EconomicsInput {
  price: number;
  cogs: number;
  shipping: number;
  cac: number;
  paymentFeePct: number;
  paymentFeeFixed: number;
  returnsPct: number;
}

export type EconomicsDefaults = Pick<EconomicsInput, "cac" | "paymentFeePct" | "paymentFeeFixed" | "returnsPct">;

export const DEFAULT_ECONOMICS: EconomicsDefaults = { cac: 15, paymentFeePct: 2.9, paymentFeeFixed: 0.3, returnsPct: 3 };

export interface EconomicsResult {
  fees: number;
  returns: number;
  contribution: number;
  profit: number;
  margin: number;
  breakEvenRoas: number | null;
  maxCac: number;
}

export function unitEconomics(i: EconomicsInput): EconomicsResult {
  const fees = (i.price * i.paymentFeePct) / 100 + i.paymentFeeFixed;
  const returns = (i.price * i.returnsPct) / 100;
  const contribution = i.price - i.cogs - i.shipping - fees - returns;
  const profit = contribution - i.cac;
  return {
    fees,
    returns,
    contribution,
    profit,
    margin: i.price > 0 ? profit / i.price : 0,
    breakEvenRoas: contribution > 0 ? i.price / contribution : null,
    maxCac: contribution,
  };
}
