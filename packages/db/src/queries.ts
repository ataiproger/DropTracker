import { and, asc, desc, eq, gte, ilike, isNotNull, lte, sql, type SQL } from "drizzle-orm";
import { getDb } from "./client";
import {
  bestsellerSnapshots,
  events,
  productDailyStats,
  products,
  storeDailyStats,
  stores,
  variants,
  variantSnapshots,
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

export async function listStoresWithStats() {
  const db = getDb();
  const d7 = windowStart(7);
  const d30 = windowStart(30);
  const revenue7d = sql<number>`coalesce(sum(case when ${storeDailyStats.date} >= ${d7} then ${storeDailyStats.estRevenue} end), 0)`.mapWith(Number);
  return db
    .select({
      store: stores,
      revenue7d,
      revenue30d: sql<number>`coalesce(sum(${storeDailyStats.estRevenue}), 0)`.mapWith(Number),
      orders7d: sql<number>`coalesce(sum(case when ${storeDailyStats.date} >= ${d7} then ${storeDailyStats.estOrders} end), 0)`.mapWith(Number),
      newProducts7d: sql<number>`coalesce(sum(case when ${storeDailyStats.date} >= ${d7} then ${storeDailyStats.newProducts} end), 0)`.mapWith(Number),
    })
    .from(stores)
    .leftJoin(storeDailyStats, and(eq(storeDailyStats.storeId, stores.id), gte(storeDailyStats.date, d30)))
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
  return { ...row, variants: vars, history, ranks, daily };
}

export type ResearchSort = "sales7d" | "sales30d" | "newest" | "rank" | "price_asc" | "price_desc";

export interface ResearchFilters {
  q?: string;
  storeId?: number;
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
  if (f.newDays) conds.push(gte(products.firstSeenAt, new Date(Date.now() - f.newDays * 864e5)));
  if (f.minPrice != null) conds.push(gte(products.price, f.minPrice));
  if (f.maxPrice != null) conds.push(lte(products.price, f.maxPrice));

  const units7d = sql<number>`coalesce(${sales.units7d}, 0)`.mapWith(Number);
  const revenue7d = sql<number>`coalesce(${sales.revenue7d}, 0)`.mapWith(Number);
  const units30d = sql<number>`coalesce(${sales.units30d}, 0)`.mapWith(Number);
  const revenue30d = sql<number>`coalesce(${sales.revenue30d}, 0)`.mapWith(Number);

  const order = {
    sales7d: [desc(revenue7d), asc(products.currentRank)],
    sales30d: [desc(revenue30d), asc(products.currentRank)],
    newest: [desc(products.firstSeenAt)],
    rank: [sql`${products.currentRank} asc nulls last`],
    price_asc: [asc(products.price)],
    price_desc: [sql`${products.price} desc nulls last`],
  }[f.sort ?? "sales7d"];

  return db
    .select({ product: products, storeName: stores.name, currency: stores.currency, units7d, revenue7d, units30d, revenue30d })
    .from(products)
    .innerJoin(stores, eq(stores.id, products.storeId))
    .leftJoin(sales, eq(sales.productId, products.id))
    .where(and(...conds))
    .orderBy(...order)
    .limit(f.limit ?? 100);
}

export async function allStoresBasic() {
  return getDb().select({ id: stores.id, name: stores.name, domain: stores.domain }).from(stores).orderBy(asc(stores.name));
}
