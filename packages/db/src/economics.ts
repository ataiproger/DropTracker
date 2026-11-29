// Pure helpers without DB imports, safe to use from client components via "@dt/db/economics".

export interface EconomicsInput {
  price: number;
  cogs: number;
  shipping: number;
  cac: number;
  /** percent of price, e.g. 2.9 */
  paymentFeePct: number;
  paymentFeeFixed: number;
  /** percent of price lost to returns and refunds */
  returnsPct: number;
}

export type EconomicsDefaults = Pick<EconomicsInput, "cac" | "paymentFeePct" | "paymentFeeFixed" | "returnsPct">;

/** Used for stores without a niche; mirrors the column defaults of the niches table. */
export const DEFAULT_ECONOMICS: EconomicsDefaults = { cac: 15, paymentFeePct: 2.9, paymentFeeFixed: 0.3, returnsPct: 3 };

export interface EconomicsResult {
  fees: number;
  returns: number;
  /** what is left from one order before paying for the customer */
  contribution: number;
  profit: number;
  margin: number;
  /** ROAS at which ads exactly pay for themselves; null when the product loses money before ads */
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

/** Linear-interpolated quantile (same as percentile_cont) of an ascending-sorted array. */
export function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface Concentration {
  top1Share: number;
  top3Share: number;
  /** Herfindahl-Hirschman index on 0..10000: below 1500 competitive, above 2500 concentrated */
  hhi: number;
}

export function concentration(values: number[]): Concentration {
  const total = values.reduce((s, v) => s + v, 0);
  if (total <= 0) return { top1Share: 0, top3Share: 0, hhi: 0 };
  const shares = values.map((v) => v / total).sort((a, b) => b - a);
  return {
    top1Share: shares[0],
    top3Share: shares.slice(0, 3).reduce((s, v) => s + v, 0),
    hhi: Math.round(shares.reduce((s, v) => s + (v * 100) ** 2, 0)),
  };
}

export function priceBuckets(prices: number[], count = 8): { label: string; from: number; to: number; count: number }[] {
  if (!prices.length) return [];
  const sorted = [...prices].sort((a, b) => a - b);
  // the top 5% are usually bundles and outliers that would squash the chart
  const max = quantile(sorted, 0.95)!;
  const min = sorted[0];
  const raw = (max - min) / count || 1;
  const step = raw < 5 ? Math.ceil(raw) : Math.ceil(raw / 5) * 5;
  const start = Math.floor(min / step) * step;
  const buckets = Array.from({ length: count }, (_, i) => ({
    from: start + i * step,
    to: start + (i + 1) * step,
    count: 0,
    label: `${start + i * step}–${start + (i + 1) * step}`,
  }));
  for (const p of sorted) {
    const idx = Math.min(count - 1, Math.max(0, Math.floor((p - start) / step)));
    buckets[idx].count++;
  }
  buckets[count - 1].label = `${buckets[count - 1].from}+`;
  return buckets;
}

export const DEFAULT_REVIEW_RATE = 0.02;

/** Very rough order estimate: only a small share of buyers leave a review. */
export function ordersFromReviews(newReviews: number, reviewRate = DEFAULT_REVIEW_RATE): number {
  return reviewRate > 0 ? Math.round(newReviews / reviewRate) : 0;
}
