import {
  bestsellerSnapshots,
  eq,
  events,
  getDb,
  inArray,
  lt,
  productDailyStats,
  products,
  reviewSnapshots,
  sql,
  storeDailyStats,
  stores,
  todayUtc,
  variants,
  variantSnapshots,
  type EventType,
  type Store,
} from "@dt/db";
import {
  fetchAllProducts,
  fetchBestSellerHandles,
  fetchProductReviews,
  fetchStoreMeta,
  fetchStoreTech,
  normalizeDomain,
  probeInventory,
  toPrice,
  type ShopifyProduct,
} from "./shopify";
import { RateLimitedError } from "./http";
import { escapeHtml } from "./telegram";

const INVENTORY_TOP_N = Number(process.env.INVENTORY_TOP_N ?? 40);
const MAX_PROBES_PER_STORE = INVENTORY_TOP_N * 4;
const SPIKE_MIN_UNITS = Number(process.env.SPIKE_MIN_UNITS ?? 5);
const BESTSELLER_SNAPSHOT_LIMIT = 50;
const REVIEWS_TOP_N = Number(process.env.REVIEWS_TOP_N ?? 20);
// slightly under a day so that a 6-hourly cron still re-checks each product daily
const REVIEWS_INTERVAL_MS = 23 * 3600e3;

interface NewEvent {
  type: EventType;
  productId: number | null;
  message: string;
}

export interface ScrapeSummary {
  storeId: number;
  domain: string;
  name: string;
  products: number;
  newProducts: number;
  unitsSold: number;
  revenue: number;
  currency: string | null;
  events: NewEvent[];
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export async function addStore(input: string): Promise<Store> {
  const db = getDb();
  const meta = await fetchStoreMeta(normalizeDomain(input));
  if (!meta) throw new Error(`${input}: не похоже на Shopify-магазин (нет /meta.json)`);
  const [existing] = await db.select().from(stores).where(eq(stores.domain, meta.domain));
  if (existing) return existing;
  const [row] = await db
    .insert(stores)
    .values({ domain: meta.domain, name: meta.name, currency: meta.currency, country: meta.country })
    .returning();
  return row;
}

export async function scrapeStore(store: Store): Promise<ScrapeSummary> {
  const db = getDb();
  const now = new Date();
  const today = todayUtc();
  const isFirstRun = store.lastScrapedAt == null;

  const meta = await fetchStoreMeta(store.domain);
  if (!meta) throw new Error("meta.json недоступен: магазин закрыт или не Shopify");
  const domain = meta.domain;
  const tech = await fetchStoreTech(domain);
  const shopProducts = await fetchAllProducts(domain);
  if (!shopProducts.length) throw new Error("products.json пустой или закрыт");
  const bestHandles = await fetchBestSellerHandles(domain);

  const existingProducts = await db.select().from(products).where(eq(products.storeId, store.id));
  const existingByShopifyId = new Map(existingProducts.map((p) => [p.shopifyId, p]));

  const rankByHandle = new Map<string, number>();
  const ranksFresh = bestHandles.length > 0;
  if (ranksFresh) {
    const handleSet = new Set(shopProducts.map((p) => p.handle));
    for (const h of bestHandles) {
      if (handleSet.has(h) && !rankByHandle.has(h)) rankByHandle.set(h, rankByHandle.size + 1);
    }
  } else {
    // ranking page blocked this run: keep the previous ranking instead of wiping it
    for (const p of existingProducts) if (p.currentRank != null) rankByHandle.set(p.handle, p.currentRank);
  }

  // --- products upsert ---
  const productRows = shopProducts.map((p) => ({
    storeId: store.id,
    shopifyId: p.id,
    handle: p.handle,
    title: p.title,
    image: p.images?.[0]?.src ?? null,
    productType: p.product_type || null,
    vendor: p.vendor || null,
    price: toPrice(p.variants?.[0]?.price),
    currentRank: rankByHandle.get(p.handle) ?? null,
    shopifyUpdatedAt: p.updated_at ? new Date(p.updated_at) : null,
    createdAt: p.created_at ? new Date(p.created_at) : null,
    lastSeenAt: now,
    removed: false,
  }));

  const productIdByShopifyId = new Map<number, number>();
  for (const part of chunk(productRows, 400)) {
    const returned = await db
      .insert(products)
      .values(part)
      .onConflictDoUpdate({
        target: [products.storeId, products.shopifyId],
        set: {
          handle: sql`excluded.handle`,
          title: sql`excluded.title`,
          image: sql`excluded.image`,
          productType: sql`excluded.product_type`,
          vendor: sql`excluded.vendor`,
          price: sql`excluded.price`,
          currentRank: sql`excluded.current_rank`,
          shopifyUpdatedAt: sql`excluded.shopify_updated_at`,
          lastSeenAt: sql`excluded.last_seen_at`,
          removed: sql`false`,
        },
      })
      .returning({ id: products.id, shopifyId: products.shopifyId });
    for (const r of returned) productIdByShopifyId.set(r.shopifyId, r.id);
  }

  const newEvents: NewEvent[] = [];
  const currency = meta.currency ?? "";
  const fmtPrice = (n: number | null) => (n == null ? "?" : `${n.toFixed(2)} ${currency}`);

  let newProductsCount = 0;
  let updatedProductsCount = 0;
  for (const p of shopProducts) {
    const old = existingByShopifyId.get(p.id);
    const id = productIdByShopifyId.get(p.id)!;
    if (!old) {
      newProductsCount++;
      if (!isFirstRun) {
        newEvents.push({ type: "new_product", productId: id, message: `Новый товар: ${p.title} (${fmtPrice(toPrice(p.variants[0]?.price))})` });
      }
      continue;
    }
    if (old.shopifyUpdatedAt && p.updated_at && new Date(p.updated_at).getTime() !== old.shopifyUpdatedAt.getTime()) {
      updatedProductsCount++;
    }
    const rank = rankByHandle.get(p.handle);
    if (!isFirstRun && ranksFresh && rank && rank <= 10 && (old.currentRank == null || old.currentRank > 10)) {
      newEvents.push({ type: "top10", productId: id, message: `Вошёл в топ-10 (#${rank}): ${p.title}` });
    }
  }

  // removed products
  const currentIds = new Set(shopProducts.map((p) => p.id));
  const removed = existingProducts.filter((p) => !p.removed && !currentIds.has(p.shopifyId));
  if (removed.length) {
    await db.update(products).set({ removed: true, currentRank: null }).where(inArray(products.id, removed.map((p) => p.id)));
    for (const p of removed) newEvents.push({ type: "removed", productId: p.id, message: `Товар снят с продажи: ${p.title}` });
  }

  // --- variants ---
  const productIds = [...productIdByShopifyId.values()];
  const existingVariants = productIds.length
    ? (await Promise.all(chunk(productIds, 1000).map((ids) => db.select().from(variants).where(inArray(variants.productId, ids))))).flat()
    : [];
  const oldVariantByShopifyId = new Map(existingVariants.map((v) => [v.shopifyId, v]));

  // inventory probe for best sellers (most sales happen there)
  const inventoryByVariant = new Map<number, number | null>();
  const ranked = shopProducts
    .filter((p) => rankByHandle.has(p.handle))
    .sort((a, b) => rankByHandle.get(a.handle)! - rankByHandle.get(b.handle)!)
    .slice(0, INVENTORY_TOP_N);
  const probeTargets: ShopifyProduct[] = ranked.length ? ranked : shopProducts.slice(0, Math.min(10, INVENTORY_TOP_N));
  let probes = 0;
  let trackedFound = false;
  outer: for (const p of probeTargets) {
    for (const v of p.variants) {
      if (probes >= MAX_PROBES_PER_STORE) break outer;
      probes++;
      let inv: number | null;
      try {
        inv = v.available ? await probeInventory(domain, v.id) : 0;
      } catch (err) {
        if (!(err instanceof RateLimitedError)) throw err;
        console.warn(`inventory probe rate-limited for ${domain}, skipping stock this run`);
        break outer;
      }
      if (inv != null && v.available) trackedFound = true;
      inventoryByVariant.set(v.id, inv);
    }
    // stop wasting requests if inventory is clearly hidden
    if (probes >= 10 && !trackedFound) break;
  }

  // --- reviews for best sellers, at most once a day per product ---
  const reviewTargets = (ranked.length ? ranked : shopProducts)
    .slice(0, REVIEWS_TOP_N)
    .filter((p) => {
      const checked = existingByShopifyId.get(p.id)?.reviewsCheckedAt;
      return !checked || now.getTime() - checked.getTime() >= REVIEWS_INTERVAL_MS;
    });
  let reviewsFound = 0;
  let reviewsTried = 0;
  for (const p of reviewTargets) {
    const productId = productIdByShopifyId.get(p.id)!;
    const old = existingByShopifyId.get(p.id);
    let found: Awaited<ReturnType<typeof fetchProductReviews>>;
    try {
      found = await fetchProductReviews(domain, p.handle, p.id);
    } catch (err) {
      if (!(err instanceof RateLimitedError)) throw err;
      console.warn(`reviews rate-limited for ${domain}, skipping reviews this run`);
      break;
    }
    reviewsTried++;
    if (!found) {
      await db.update(products).set({ reviewsCheckedAt: now }).where(eq(products.id, productId));
      // no review widget in the HTML of the first pages: the store renders reviews with JS only
      if (reviewsTried >= 5 && reviewsFound === 0) break;
      continue;
    }
    reviewsFound++;
    await db
      .update(products)
      .set({ reviewCount: found.count, rating: found.rating, reviewsCheckedAt: now })
      .where(eq(products.id, productId));
    if (old?.reviewCount !== found.count || old?.rating !== found.rating) {
      await db.insert(reviewSnapshots).values({ productId, takenAt: now, reviewCount: found.count, rating: found.rating });
    }
  }

  const variantRows: (typeof variants.$inferInsert)[] = [];
  const unitsByProduct = new Map<number, { units: number; revenue: number }>();
  const priceChanged = new Set<number>();
  const changedVariantShopifyIds = new Set<number>();

  for (const p of shopProducts) {
    const productId = productIdByShopifyId.get(p.id)!;
    for (const v of p.variants) {
      const old = oldVariantByShopifyId.get(v.id);
      const price = toPrice(v.price);
      const compareAt = toPrice(v.compare_at_price);
      const probed = inventoryByVariant.has(v.id);
      let inventory = probed ? inventoryByVariant.get(v.id)! : (old?.inventory ?? null);
      if (probed && inventory === 0 && !trackedFound) inventory = old?.inventory ?? null;

      if (old && old.inventory != null && inventory != null && inventory < old.inventory) {
        const units = old.inventory - inventory;
        const agg = unitsByProduct.get(productId) ?? { units: 0, revenue: 0 };
        agg.units += units;
        agg.revenue += units * (price ?? 0);
        unitsByProduct.set(productId, agg);
      }
      if (old && old.price != null && price != null && Math.abs(old.price - price) > 0.001 && !priceChanged.has(productId)) {
        priceChanged.add(productId);
        if (!isFirstRun) {
          const dir = price > old.price ? "подорожал" : "подешевел";
          newEvents.push({ type: "price_change", productId, message: `${p.title} ${dir}: ${fmtPrice(old.price)} -> ${fmtPrice(price)}` });
        }
      }
      if (
        !old ||
        old.price !== price ||
        old.compareAtPrice !== compareAt ||
        old.available !== v.available ||
        old.inventory !== inventory
      ) {
        changedVariantShopifyIds.add(v.id);
      }
      variantRows.push({ productId, shopifyId: v.id, title: v.title, price, compareAtPrice: compareAt, inventory, available: v.available });
    }
  }

  const variantIdByShopifyId = new Map<number, number>();
  for (const part of chunk(variantRows, 500)) {
    const returned = await db
      .insert(variants)
      .values(part)
      .onConflictDoUpdate({
        target: variants.shopifyId,
        set: {
          productId: sql`excluded.product_id`,
          title: sql`excluded.title`,
          price: sql`excluded.price`,
          compareAtPrice: sql`excluded.compare_at_price`,
          inventory: sql`excluded.inventory`,
          available: sql`excluded.available`,
        },
      })
      .returning({ id: variants.id, shopifyId: variants.shopifyId });
    for (const r of returned) variantIdByShopifyId.set(r.shopifyId, r.id);
  }

  const snapshotRows = variantRows
    .filter((v) => changedVariantShopifyIds.has(v.shopifyId))
    .map((v) => ({
      variantId: variantIdByShopifyId.get(v.shopifyId)!,
      takenAt: now,
      price: v.price ?? null,
      compareAtPrice: v.compareAtPrice ?? null,
      inventory: v.inventory ?? null,
      available: v.available ?? true,
    }));
  for (const part of chunk(snapshotRows, 1000)) await db.insert(variantSnapshots).values(part);

  // --- daily stats ---
  let totalUnits = 0;
  let totalRevenue = 0;
  const productDailyRows = [...unitsByProduct.entries()].map(([productId, agg]) => {
    totalUnits += agg.units;
    totalRevenue += agg.revenue;
    return { productId, storeId: store.id, date: today, unitsSold: agg.units, revenue: agg.revenue };
  });
  for (const part of chunk(productDailyRows, 500)) {
    await db
      .insert(productDailyStats)
      .values(part)
      .onConflictDoUpdate({
        target: [productDailyStats.productId, productDailyStats.date],
        set: {
          unitsSold: sql`${productDailyStats.unitsSold} + excluded.units_sold`,
          revenue: sql`${productDailyStats.revenue} + excluded.revenue`,
        },
      });
  }

  const titleById = new Map(shopProducts.map((p) => [productIdByShopifyId.get(p.id)!, p.title]));
  if (!isFirstRun) {
    for (const [productId, agg] of unitsByProduct) {
      if (agg.units >= SPIKE_MIN_UNITS) {
        newEvents.push({
          type: "sales_spike",
          productId,
          message: `Скачок продаж: ${titleById.get(productId)} — ${agg.units} шт (~${fmtPrice(agg.revenue)}) с прошлой проверки`,
        });
      }
    }
  }

  await db
    .insert(storeDailyStats)
    .values({
      storeId: store.id,
      date: today,
      estOrders: totalUnits,
      estRevenue: totalRevenue,
      productsCount: shopProducts.length,
      newProducts: isFirstRun ? 0 : newProductsCount,
      updatedProducts: updatedProductsCount,
    })
    .onConflictDoUpdate({
      target: [storeDailyStats.storeId, storeDailyStats.date],
      set: {
        estOrders: sql`${storeDailyStats.estOrders} + excluded.est_orders`,
        estRevenue: sql`${storeDailyStats.estRevenue} + excluded.est_revenue`,
        productsCount: sql`excluded.products_count`,
        newProducts: sql`${storeDailyStats.newProducts} + excluded.new_products`,
        updatedProducts: sql`${storeDailyStats.updatedProducts} + excluded.updated_products`,
      },
    });

  // --- best-seller ranking snapshot ---
  const rankRows = [...rankByHandle.entries()]
    .filter(([, rank]) => rank <= BESTSELLER_SNAPSHOT_LIMIT)
    .map(([handle, rank]) => {
      const p = shopProducts.find((sp) => sp.handle === handle)!;
      return { storeId: store.id, productId: productIdByShopifyId.get(p.id)!, takenAt: now, rank };
    });
  if (ranksFresh && rankRows.length) await db.insert(bestsellerSnapshots).values(rankRows);

  if (newEvents.length) {
    await db.insert(events).values(newEvents.map((e) => ({ ...e, storeId: store.id, createdAt: now })));
  }

  await db
    .update(stores)
    .set({
      domain,
      name: meta.name,
      currency: meta.currency,
      country: meta.country,
      theme: tech.theme,
      apps: tech.apps,
      adPixels: tech.adPixels,
      inventoryTracked: trackedFound || store.inventoryTracked,
      productsCount: shopProducts.length,
      lastScrapedAt: now,
      lastError: null,
    })
    .where(eq(stores.id, store.id));

  return {
    storeId: store.id,
    domain,
    name: meta.name,
    products: shopProducts.length,
    newProducts: newProductsCount,
    unitsSold: totalUnits,
    revenue: totalRevenue,
    currency: meta.currency,
    events: newEvents,
  };
}

export function formatSummaryForTelegram(s: ScrapeSummary): string | null {
  const important = s.events.filter((e) => e.type !== "removed" || s.events.length < 10);
  if (!important.length) return null;
  const icons: Record<EventType, string> = {
    new_product: "[NEW]",
    top10: "[TOP]",
    price_change: "[PRICE]",
    sales_spike: "[SALES]",
    removed: "[OFF]",
  };
  const lines = important.slice(0, 25).map((e) => `${icons[e.type]} ${escapeHtml(e.message)}`);
  if (important.length > 25) lines.push(`... и ещё ${important.length - 25}`);
  return `<b>${escapeHtml(s.name)}</b> (${escapeHtml(s.domain)})\n${lines.join("\n")}`;
}

export async function cleanupOldData(days = 120) {
  const cutoff = new Date(Date.now() - days * 864e5);
  await getDb().delete(bestsellerSnapshots).where(lt(bestsellerSnapshots.takenAt, cutoff));
}
