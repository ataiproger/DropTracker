import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, lte, sql, type SQL } from "drizzle-orm";
import { getDb } from "./client";
import { concentration, priceBuckets, quantile } from "./economics";
import {
  bestsellerSnapshots,
  events,
  niches,
  productCosts,
  productDailyStats,
  products,
  reviewSnapshots,
  storeCandidates,
  storeDailyStats,
  stores,
  variants,
  variantSnapshots,
  type CandidateStatus,
  type Niche,
} from "./schema";

export function dateDaysAgo(days: number): string {
  return new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
}

/** First date of a "last N days including today" window. */
export function windowStart(days: number): string {
  return dateDaysAgo(days - 1);
}

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function listStoresWithStats(nicheId?: number) {
  const db = getDb();
  const d7 = windowStart(7);
  const d14 = windowStart(14);
  const d28 = windowStart(28);
  const d30 = windowStart(30);
  const revenue7d = sql<number>`coalesce(sum(case when ${storeDailyStats.date} >= ${d7} then ${storeDailyStats.estRevenue} end), 0)`.mapWith(Number);
  return db
    .select({
      store: stores,
      revenue7d,
      revenuePrev7d: sql<number>`coalesce(sum(case when ${storeDailyStats.date} >= ${d14} and ${storeDailyStats.date} < ${d7} then ${storeDailyStats.estRevenue} end), 0)`.mapWith(Number),
      revenue30d: sql<number>`coalesce(sum(${storeDailyStats.estRevenue}), 0)`.mapWith(Number),
      orders7d: sql<number>`coalesce(sum(case when ${storeDailyStats.date} >= ${d7} then ${storeDailyStats.estOrders} end), 0)`.mapWith(Number),
      newProducts7d: sql<number>`coalesce(sum(case when ${storeDailyStats.date} >= ${d7} then ${storeDailyStats.newProducts} end), 0)`.mapWith(Number),
      newProducts28d: sql<number>`coalesce(sum(case when ${storeDailyStats.date} >= ${d28} then ${storeDailyStats.newProducts} end), 0)`.mapWith(Number),
    })
    .from(stores)
    .leftJoin(storeDailyStats, and(eq(storeDailyStats.storeId, stores.id), gte(storeDailyStats.date, d30)))
    .where(nicheId != null ? eq(stores.nicheId, nicheId) : undefined)
    .groupBy(stores.id)
    .orderBy(desc(revenue7d), asc(stores.name));
}

export async function getStore(id: number) {
  const [row] = await getDb().select().from(stores).where(eq(stores.id, id));
  return row ?? null;
}

export async function getStoreByDomain(domain: string) {
  const [row] = await getDb().select().from(stores).where(eq(stores.domain, domain));
  return row ?? null;
}

export async function deleteStore(id: number) {
  await getDb().delete(stores).where(eq(stores.id, id));
}

export async function storeDailySeries(storeId: number, days = 30) {
  return getDb()
    .select()
    .from(storeDailyStats)
    .where(and(eq(storeDailyStats.storeId, storeId), gte(storeDailyStats.date, windowStart(days))))
    .orderBy(asc(storeDailyStats.date));
}

export async function topByRank(storeId: number, limit = 20) {
  return getDb()
    .select()
    .from(products)
    .where(and(eq(products.storeId, storeId), isNotNull(products.currentRank), eq(products.removed, false)))
    .orderBy(asc(products.currentRank))
    .limit(limit);
}

export async function topBySales(storeId: number | null, days = 30, limit = 20) {
  const conds: SQL[] = [gte(productDailyStats.date, windowStart(days))];
  if (storeId != null) conds.push(eq(productDailyStats.storeId, storeId));
  const revenue = sql<number>`sum(${productDailyStats.revenue})`.mapWith(Number);
  return getDb()
    .select({
      product: products,
      units: sql<number>`sum(${productDailyStats.unitsSold})`.mapWith(Number),
      revenue,
    })
    .from(productDailyStats)
    .innerJoin(products, eq(products.id, productDailyStats.productId))
    .where(and(...conds))
    .groupBy(products.id)
    .orderBy(desc(revenue))
    .limit(limit);
}

export async function newProducts(storeId: number, days = 7, limit = 30) {
  const since = new Date(Date.now() - days * 864e5);
  return getDb()
    .select()
    .from(products)
    .where(and(eq(products.storeId, storeId), gte(products.firstSeenAt, since)))
    .orderBy(desc(products.firstSeenAt))
    .limit(limit);
}

export async function recentEvents(opts: { storeId?: number; productId?: number; type?: string; limit?: number } = {}) {
  const conds: SQL[] = [];
  if (opts.storeId) conds.push(eq(events.storeId, opts.storeId));
  if (opts.productId) conds.push(eq(events.productId, opts.productId));
  if (opts.type) conds.push(eq(events.type, opts.type as never));
  return getDb()
    .select({ event: events, storeName: stores.name, storeDomain: stores.domain })
    .from(events)
    .innerJoin(stores, eq(stores.id, events.storeId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(events.createdAt))
    .limit(opts.limit ?? 50);
}

export async function getProductDetails(id: number) {
  const db = getDb();
  const [row] = await db
    .select({ product: products, store: stores })
    .from(products)
    .innerJoin(stores, eq(stores.id, products.storeId))
    .where(eq(products.id, id));
  if (!row) return null;
  const vars = await db.select().from(variants).where(eq(variants.productId, id)).orderBy(asc(variants.id));
  const history = await db
    .select({ snap: variantSnapshots, variantTitle: variants.title })
    .from(variantSnapshots)
    .innerJoin(variants, eq(variants.id, variantSnapshots.variantId))
    .where(eq(variants.productId, id))
    .orderBy(asc(variantSnapshots.takenAt));
  const ranks = await db
    .select({ takenAt: bestsellerSnapshots.takenAt, rank: bestsellerSnapshots.rank })
    .from(bestsellerSnapshots)
    .where(eq(bestsellerSnapshots.productId, id))
    .orderBy(asc(bestsellerSnapshots.takenAt));
  const daily = await db
    .select()
    .from(productDailyStats)
    .where(eq(productDailyStats.productId, id))
    .orderBy(asc(productDailyStats.date));
  const reviews = await db
    .select()
    .from(reviewSnapshots)
    .where(eq(reviewSnapshots.productId, id))
    .orderBy(asc(reviewSnapshots.takenAt));
  const [cost] = await db.select().from(productCosts).where(eq(productCosts.productId, id));
  const [niche] = row.store.nicheId ? await db.select().from(niches).where(eq(niches.id, row.store.nicheId)) : [];
  return { ...row, variants: vars, history, ranks, daily, reviews, cost: cost ?? null, niche: niche ?? null };
}

/**
 * Reviews gained per product during the last `days`. The baseline is the last snapshot before the
 * window, or the first one inside it, so a product first seen with 500 reviews counts as 0, not 500.
 */
function reviewGrowthSubquery(days: number) {
  const since = new Date(Date.now() - days * 864e5);
  const before = sql`(select r2.review_count from review_snapshots r2 where r2.product_id = ${reviewSnapshots.productId} and r2.taken_at < ${since.toISOString()}::timestamptz order by r2.taken_at desc limit 1)`;
  return getDb()
    .select({
      productId: reviewSnapshots.productId,
      growth: sql<number>`max(${reviewSnapshots.reviewCount}) - coalesce(${before}, min(${reviewSnapshots.reviewCount}))`.as("growth"),
    })
    .from(reviewSnapshots)
    .where(gte(reviewSnapshots.takenAt, since))
    .groupBy(reviewSnapshots.productId)
    .as("review_growth");
}

export type ResearchSort = "sales7d" | "sales30d" | "reviews30d" | "newest" | "rank" | "price_asc" | "price_desc";

export interface ResearchFilters {
  q?: string;
  storeId?: number;
  nicheId?: number;
  newDays?: number;
  minPrice?: number;
  maxPrice?: number;
  sort?: ResearchSort;
  limit?: number;
}

export async function researchProducts(f: ResearchFilters) {
  const db = getDb();
  const d7 = windowStart(7);
  const d30 = windowStart(30);
  const sales = db
    .select({
      productId: productDailyStats.productId,
      units7d: sql<number>`sum(case when ${productDailyStats.date} >= ${d7} then ${productDailyStats.unitsSold} else 0 end)`.as("units7d"),
      revenue7d: sql<number>`sum(case when ${productDailyStats.date} >= ${d7} then ${productDailyStats.revenue} else 0 end)`.as("revenue7d"),
      units30d: sql<number>`sum(${productDailyStats.unitsSold})`.as("units30d"),
      revenue30d: sql<number>`sum(${productDailyStats.revenue})`.as("revenue30d"),
    })
    .from(productDailyStats)
    .where(gte(productDailyStats.date, d30))
    .groupBy(productDailyStats.productId)
    .as("sales");

  const conds: SQL[] = [eq(products.removed, false)];
  if (f.q) conds.push(ilike(products.title, `%${f.q}%`));
  if (f.storeId) conds.push(eq(products.storeId, f.storeId));
  if (f.nicheId) conds.push(eq(stores.nicheId, f.nicheId));
  if (f.newDays) conds.push(gte(products.firstSeenAt, new Date(Date.now() - f.newDays * 864e5)));
  if (f.minPrice != null) conds.push(gte(products.price, f.minPrice));
  if (f.maxPrice != null) conds.push(lte(products.price, f.maxPrice));

  const units7d = sql<number>`coalesce(${sales.units7d}, 0)`.mapWith(Number);
  const revenue7d = sql<number>`coalesce(${sales.revenue7d}, 0)`.mapWith(Number);
  const units30d = sql<number>`coalesce(${sales.units30d}, 0)`.mapWith(Number);
  const revenue30d = sql<number>`coalesce(${sales.revenue30d}, 0)`.mapWith(Number);
  const reviewGrowth = reviewGrowthSubquery(30);
  const reviews30d = sql<number>`coalesce(${reviewGrowth.growth}, 0)`.mapWith(Number);

  const order = {
    sales7d: [desc(revenue7d), asc(products.currentRank)],
    sales30d: [desc(revenue30d), asc(products.currentRank)],
    reviews30d: [desc(reviews30d), sql`${products.reviewCount} desc nulls last`],
    newest: [desc(products.firstSeenAt)],
    rank: [sql`${products.currentRank} asc nulls last`],
    price_asc: [asc(products.price)],
    price_desc: [sql`${products.price} desc nulls last`],
  }[f.sort ?? "sales7d"];

  return db
    .select({ product: products, storeName: stores.name, currency: stores.currency, units7d, revenue7d, units30d, revenue30d, reviews30d })
    .from(products)
    .innerJoin(stores, eq(stores.id, products.storeId))
    .leftJoin(sales, eq(sales.productId, products.id))
    .leftJoin(reviewGrowth, eq(reviewGrowth.productId, products.id))
    .where(and(...conds))
    .orderBy(...order)
    .limit(f.limit ?? 100);
}

export async function allStoresBasic() {
  return getDb().select({ id: stores.id, name: stores.name, domain: stores.domain }).from(stores).orderBy(asc(stores.name));
}

// --- niches ---

export async function listNiches() {
  const db = getDb();
  const all = await db.select().from(niches).orderBy(asc(niches.name));
  const rows = await listStoresWithStats();
  return all.map((niche) => {
    const own = rows.filter((r) => r.store.nicheId === niche.id);
    return {
      niche,
      storesCount: own.length,
      revenue7d: own.reduce((s, r) => s + r.revenue7d, 0),
      revenue30d: own.reduce((s, r) => s + r.revenue30d, 0),
      currency: mostCommon(own.map((r) => r.store.currency)),
    };
  });
}

export async function getNiche(id: number) {
  const [row] = await getDb().select().from(niches).where(eq(niches.id, id));
  return row ?? null;
}

export type NicheInput = Partial<Pick<Niche, "name" | "keywords" | "cac" | "paymentFeePct" | "paymentFeeFixed" | "returnsPct">>;

export async function createNiche(input: NicheInput & { name: string }) {
  const [row] = await getDb().insert(niches).values(input).returning();
  return row;
}

export async function updateNiche(id: number, patch: NicheInput) {
  await getDb().update(niches).set(patch).where(eq(niches.id, id));
}

export async function deleteNiche(id: number) {
  await getDb().delete(niches).where(eq(niches.id, id));
}

export async function setStoreNiche(storeId: number, nicheId: number | null) {
  await getDb().update(stores).set({ nicheId }).where(eq(stores.id, storeId));
}

function mostCommon(values: (string | null)[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export async function nicheOverview(id: number) {
  const db = getDb();
  const niche = await getNiche(id);
  if (!niche) return null;

  const storeRows = await listStoresWithStats(id);
  const storeIds = storeRows.map((r) => r.store.id);
  const revenue7d = storeRows.reduce((s, r) => s + r.revenue7d, 0);
  const revenuePrev7d = storeRows.reduce((s, r) => s + r.revenuePrev7d, 0);
  const revenue30d = storeRows.reduce((s, r) => s + r.revenue30d, 0);
  const scraped = storeRows.filter((r) => r.store.lastScrapedAt);

  const series = storeIds.length
    ? await db
        .select({
          date: storeDailyStats.date,
          revenue: sql<number>`sum(${storeDailyStats.estRevenue})`.mapWith(Number),
          units: sql<number>`sum(${storeDailyStats.estOrders})`.mapWith(Number),
        })
        .from(storeDailyStats)
        .where(and(inArray(storeDailyStats.storeId, storeIds), gte(storeDailyStats.date, windowStart(30))))
        .groupBy(storeDailyStats.date)
        .orderBy(asc(storeDailyStats.date))
    : [];

  const priceRows = await db
    .select({
      price: products.price,
      discounted: sql<boolean>`coalesce(bool_or(${variants.compareAtPrice} > ${variants.price}), false)`,
      depth: sql<number | null>`max((${variants.compareAtPrice} - ${variants.price}) / nullif(${variants.compareAtPrice}, 0)) filter (where ${variants.compareAtPrice} > ${variants.price})`.mapWith(Number),
    })
    .from(products)
    .innerJoin(stores, eq(stores.id, products.storeId))
    .leftJoin(variants, eq(variants.productId, products.id))
    .where(and(eq(stores.nicheId, id), eq(products.removed, false)))
    .groupBy(products.id);
  const prices = priceRows.map((r) => r.price).filter((p): p is number => p != null && p > 0).sort((a, b) => a - b);
  const depths = priceRows.map((r) => r.depth).filter((d): d is number => d != null);

  const growth = reviewGrowthSubquery(30);
  const [reviews] = await db
    .select({
      newReviews30d: sql<number>`coalesce(sum(${growth.growth}), 0)`.mapWith(Number),
      totalReviews: sql<number>`coalesce(sum(${products.reviewCount}), 0)`.mapWith(Number),
      productsWithReviews: sql<number>`count(${products.reviewCount})`.mapWith(Number),
      avgRating: sql<number | null>`avg(${products.rating})`.mapWith(Number),
    })
    .from(products)
    .innerJoin(stores, eq(stores.id, products.storeId))
    .leftJoin(growth, eq(growth.productId, products.id))
    .where(and(eq(stores.nicheId, id), eq(products.removed, false)));

  return {
    niche,
    currency: mostCommon(storeRows.map((r) => r.store.currency)),
    stores: storeRows.map((r) => ({ ...r, share: revenue30d > 0 ? r.revenue30d / revenue30d : 0 })),
    revenue7d,
    revenuePrev7d,
    revenue30d,
    growthWoW: revenuePrev7d > 0 ? (revenue7d - revenuePrev7d) / revenuePrev7d : null,
    concentration: concentration(storeRows.map((r) => r.revenue30d)),
    series,
    prices: {
      count: prices.length,
      median: quantile(prices, 0.5),
      p25: quantile(prices, 0.25),
      p75: quantile(prices, 0.75),
      buckets: priceBuckets(prices),
    },
    discountShare: priceRows.length ? priceRows.filter((r) => r.discounted).length / priceRows.length : 0,
    avgDiscountDepth: depths.length ? depths.reduce((s, d) => s + d, 0) / depths.length : null,
    newProductsPerWeek: storeRows.reduce((s, r) => s + r.newProducts28d, 0) / 4,
    inventoryCoverage: scraped.length ? scraped.filter((r) => r.store.inventoryTracked).length / scraped.length : null,
    reviews,
  };
}

// --- unit economics ---

export async function setProductCost(productId: number, cogs: number, shipping: number) {
  await getDb()
    .insert(productCosts)
    .values({ productId, cogs, shipping, updatedAt: new Date() })
    .onConflictDoUpdate({ target: productCosts.productId, set: { cogs, shipping, updatedAt: new Date() } });
}

export async function nicheCostedProducts(nicheId: number) {
  return getDb()
    .select({ product: products, storeName: stores.name, currency: stores.currency, cogs: productCosts.cogs, shipping: productCosts.shipping })
    .from(productCosts)
    .innerJoin(products, eq(products.id, productCosts.productId))
    .innerJoin(stores, eq(stores.id, products.storeId))
    .where(eq(stores.nicheId, nicheId));
}

// --- competitor discovery ---

export async function trackedDomains(): Promise<string[]> {
  return (await getDb().select({ domain: stores.domain }).from(stores)).map((r) => r.domain);
}

export async function listCandidates(nicheId: number, statuses: CandidateStatus[] = ["new"]) {
  return getDb()
    .select()
    .from(storeCandidates)
    .where(and(eq(storeCandidates.nicheId, nicheId), inArray(storeCandidates.status, statuses)))
    .orderBy(desc(storeCandidates.relevance), desc(storeCandidates.productsCount));
}

export async function getCandidate(id: number) {
  const [row] = await getDb().select().from(storeCandidates).where(eq(storeCandidates.id, id));
  return row ?? null;
}

export async function setCandidateStatus(id: number, status: CandidateStatus) {
  await getDb().update(storeCandidates).set({ status }).where(eq(storeCandidates.id, id));
}

export async function upsertCandidate(row: typeof storeCandidates.$inferInsert) {
  await getDb()
    .insert(storeCandidates)
    .values(row)
    .onConflictDoUpdate({
      target: [storeCandidates.nicheId, storeCandidates.domain],
      set: {
        name: row.name,
        currency: row.currency,
        relevance: row.relevance,
        productsCount: row.productsCount,
        medianPrice: row.medianPrice,
        oldestProductAt: row.oldestProductAt,
      },
    });
}
