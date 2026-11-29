/**
 * Fills an EMPTY local database with fake competitors so the dashboard can be explored
 * before real scrapes accumulate. Never run against production.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import {
  bestsellerSnapshots,
  closeDb,
  eq as eqId,
  events,
  getDb,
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
} from "@dt/db";

const url = process.env.DATABASE_URL;
if (!url || !/localhost|127\.0\.0\.1/.test(url)) {
  console.error("seed-demo only runs against a local DATABASE_URL (localhost).");
  process.exit(1);
}

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const day = (n: number) => new Date(Date.now() - n * 864e5);

// duplicate table / column / object / index: that part of a migration is already applied
const ALREADY_APPLIED = new Set(["42P07", "42701", "42710", "42P16"]);
const raw = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
const dir = join(import.meta.dirname, "../../../db/drizzle");
for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
  for (const stmt of readFileSync(join(dir, f), "utf8").split("--> statement-breakpoint")) {
    if (!stmt.trim()) continue;
    try {
      await raw.unsafe(stmt);
    } catch (err) {
      if (!ALREADY_APPLIED.has((err as { code?: string }).code ?? "")) throw err;
    }
  }
}
console.log("schema up to date");
await raw.end();

const db = getDb();
if ((await db.select().from(stores)).length) {
  console.error("Database is not empty, refusing to seed.");
  process.exit(1);
}

const CATALOG: Record<string, string[]> = {
  "Glow Pets": ["Self-Cleaning Slicker Brush", "Calming Donut Bed", "LED Safety Collar", "Pet Hair Remover Roller", "Slow Feeder Bowl", "Cat Window Hammock", "Dog Paw Cleaner Cup", "Interactive Laser Toy", "Travel Water Bottle", "Orthopedic Dog Bed"],
  "Urban Nomad": ["Anti-Theft Backpack", "Packing Cubes Set", "Neck Pillow Pro", "Magnetic Phone Mount", "Waterproof Dry Bag", "RFID Slim Wallet", "Compression Socks", "Portable Blender", "Collapsible Bottle", "Mini Power Bank"],
  "Cozy Corner Home": ["Sunset Lamp", "Cloud Slides", "Heated Throw Blanket", "Aroma Diffuser", "Galaxy Projector", "Floating Shelves", "Velvet Pillow Covers", "Ice Roller", "Electric Spin Scrubber", "Moon Lamp"],
};

const [cozyNiche] = await db
  .insert(niches)
  .values({ name: "Уют и питомцы", keywords: ["pet bed", "dog", "lamp", "blanket"], cac: 14 })
  .returning();

const storeMeta = [
  { name: "Glow Pets", domain: "glowpets-demo.com", theme: "Dawn", apps: ["Klaviyo", "Judge.me", "ReConvert"], adPixels: ["Facebook", "TikTok"], nicheId: cozyNiche.id },
  { name: "Urban Nomad", domain: "urbannomad-demo.com", theme: "Impulse", apps: ["Loox", "Omnisend", "Vitals"], adPixels: ["Facebook", "Google"], nicheId: null },
  { name: "Cozy Corner Home", domain: "cozycorner-demo.com", theme: "Sense", apps: ["Klaviyo", "Rebuy", "Okendo"], adPixels: ["TikTok", "Pinterest"], nicheId: cozyNiche.id },
];

for (const m of storeMeta) {
  const [store] = await db
    .insert(stores)
    .values({ ...m, currency: "USD", country: "US", inventoryTracked: true, productsCount: 10, lastScrapedAt: day(0.1) })
    .returning();

  const titles = CATALOG[m.name];
  const popularity = titles.map(() => rand() ** 2);
  for (const [i, title] of titles.entries()) {
    const price = Math.round((15 + rand() * 45) * 100) / 100 - 0.01;
    const [p] = await db
      .insert(products)
      .values({
        storeId: store.id,
        shopifyId: store.id * 1000 + i,
        handle: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        title,
        image: null,
        productType: m.name.split(" ")[1],
        vendor: m.name,
        price,
        currentRank: null,
        createdAt: day(20 + i * 7),
        firstSeenAt: i >= 8 ? day(2 + i - 8) : day(30),
      })
      .returning();

    const [v] = await db
      .insert(variants)
      .values({ productId: p.id, shopifyId: p.shopifyId * 10, title: "Default", price, inventory: 300, available: true })
      .returning();

    let inventory = 400;
    for (let d = 29; d >= 0; d--) {
      if (i >= 8 && d > 10 - i) continue;
      const units = Math.round(popularity[i] * 25 * (0.6 + rand() * 0.8) * (1 + (29 - d) / 40));
      inventory = inventory - units < 20 ? 400 : inventory - units;
      const date = day(d).toISOString().slice(0, 10);
      if (units > 0) {
        await db.insert(productDailyStats).values({ productId: p.id, storeId: store.id, date, unitsSold: units, revenue: units * price });
      }
      await db.insert(variantSnapshots).values({ variantId: v.id, takenAt: day(d), price: d < 5 && i === 2 ? price - 5 : price, inventory, available: true });
    }
    await db.update(variants).set({ inventory }).where(eqId(variants.id, v.id));

    let reviewCount = Math.round(popularity[i] * 400 + rand() * 20);
    const rating = Math.round((4 + rand()) * 10) / 10;
    for (let d = 35; d >= 0; d -= 5) {
      await db.insert(reviewSnapshots).values({ productId: p.id, takenAt: day(d), reviewCount, rating });
      reviewCount += Math.round(popularity[i] * 6 * rand());
    }
    await db.update(products).set({ reviewCount, rating, reviewsCheckedAt: day(0.1) }).where(eqId(products.id, p.id));
    await db.insert(reviewSnapshots).values({ productId: p.id, takenAt: day(0.1), reviewCount, rating });
    if (i < 3) await db.insert(productCosts).values({ productId: p.id, cogs: Math.round(price * (0.2 + rand() * 0.2) * 100) / 100, shipping: 4.5 });
  }

  const ranked = titles.map((t, i) => ({ i, pop: popularity[i] })).sort((a, b) => b.pop - a.pop);
  const storeProducts = await db.select().from(products).where(eqId(products.storeId, store.id));
  for (const [rank, r] of ranked.entries()) {
    const prod = storeProducts.find((sp) => sp.shopifyId === store.id * 1000 + r.i)!;
    await db.update(products).set({ currentRank: rank + 1 }).where(eqId(products.id, prod.id));
    for (let d = 14; d >= 0; d--) {
      const jitter = Math.max(1, rank + 1 + Math.round((rand() - 0.5) * 3));
      await db.insert(bestsellerSnapshots).values({ storeId: store.id, productId: prod.id, takenAt: day(d), rank: jitter });
    }
  }

  const daily = await db.select().from(productDailyStats).where(eqId(productDailyStats.storeId, store.id));
  const byDate = new Map<string, { units: number; revenue: number }>();
  for (const r of daily) {
    const agg = byDate.get(r.date) ?? { units: 0, revenue: 0 };
    agg.units += r.unitsSold;
    agg.revenue += r.revenue;
    byDate.set(r.date, agg);
  }
  for (const [date, agg] of byDate) {
    await db.insert(storeDailyStats).values({ storeId: store.id, date, estOrders: agg.units, estRevenue: agg.revenue, productsCount: 10, newProducts: 0 });
  }

  const top = storeProducts.slice(0, 4);
  await db.insert(events).values([
    { storeId: store.id, productId: top[0].id, type: "sales_spike", message: `Скачок продаж: ${top[0].title} — 14 шт с прошлой проверки`, createdAt: day(0.2) },
    { storeId: store.id, productId: top[2].id, type: "price_change", message: `${top[2].title} подешевел: ${(top[2].price! ).toFixed(2)} USD -> ${(top[2].price! - 5).toFixed(2)} USD`, createdAt: day(4) },
    { storeId: store.id, productId: storeProducts[9].id, type: "new_product", message: `Новый товар: ${storeProducts[9].title}`, createdAt: day(1) },
    { storeId: store.id, productId: top[1].id, type: "top10", message: `Вошёл в топ-10 (#${Math.ceil(rand() * 10)}): ${top[1].title}`, createdAt: day(2) },
  ]);
  console.log(`seeded ${m.name}`);
}

await db.insert(storeCandidates).values([
  { nicheId: cozyNiche.id, domain: "pawsome-demo.com", name: "Pawsome Supply", currency: "USD", relevance: 0.42, productsCount: 64, medianPrice: 27.5, oldestProductAt: day(400) },
  { nicheId: cozyNiche.id, domain: "lumen-nest-demo.com", name: "Lumen Nest", currency: "USD", relevance: 0.18, productsCount: 120, medianPrice: 39.9, oldestProductAt: day(90) },
]);
console.log("seeded niche, reviews, costs and candidates");

await closeDb();
