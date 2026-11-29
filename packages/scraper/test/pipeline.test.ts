import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

process.env.REQUEST_DELAY_MS = "0";
process.env.HTTP_CLIENT = "fetch";
process.env.TELEGRAM_BOT_TOKEN = "test-token";
process.env.TELEGRAM_ALLOWED_IDS = "42";

const DOMAIN = "fake-store.com";

// mutable fake store state
const state = {
  inventory: new Map<number, number>([[11, 100], [21, 50]]),
  products: [
    { id: 1, handle: "alpha", title: "Alpha Hoodie", price: "20.00" },
    { id: 2, handle: "beta", title: "Beta Cap", price: "10.00" },
  ],
  bestSellers: ["alpha"],
  blockBestSellers: false,
  blockCart: false,
};
const telegramMessages: string[] = [];

function shopifyProduct(p: (typeof state.products)[number]) {
  return {
    id: p.id,
    title: p.title,
    handle: p.handle,
    vendor: "Fake",
    product_type: "Apparel",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: new Date().toISOString(),
    published_at: "2026-01-01T00:00:00Z",
    tags: [],
    images: [{ src: `https://cdn.shopify.com/${p.handle}.jpg` }],
    variants: [{ id: p.id * 10 + 1, title: "Default", price: p.price, compare_at_price: null, available: true }],
  };
}

function respond(url: string, status: number, body: unknown, type = "application/json") {
  const res = new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": type },
  });
  Object.defineProperty(res, "url", { value: url });
  return res;
}

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (url.host === "api.telegram.org") {
    telegramMessages.push(JSON.parse(String(init?.body)).text);
    return respond(url.href, 200, { ok: true });
  }
  assert.equal(url.host, DOMAIN);
  const page = Number(url.searchParams.get("page") ?? 1);
  switch (url.pathname) {
    case "/meta.json":
      return respond(url.href, 200, { name: "Fake Store", currency: "USD", country: "US", myshopify_domain: "fake.myshopify.com", published_products_count: state.products.length });
    case "/":
      return respond(url.href, 200, `<script>Shopify.theme = {"name":"Dawn","id":1,"schema_name":"Dawn"};</script><script src="https://static.klaviyo.com/x.js"></script><script>fbq('init')</script>`, "text/html");
    case "/products.json":
      return respond(url.href, 200, { products: page === 1 ? state.products.map(shopifyProduct) : [] });
    case "/collections/all":
      if (state.blockBestSellers) {
        const res = respond(url.href, 429, "Too many requests", "text/plain");
        res.headers.set("retry-after", "120");
        return res;
      }
      return respond(url.href, 200, page === 1 ? state.bestSellers.map((h) => `<a href="/products/${h}">x</a>`).join("") : "<p>empty</p>", "text/html");
    case "/cart/add.js": {
      if (state.blockCart) return respond(url.href, 429, { errors: "Too many requests" });
      const id = Number(new URLSearchParams(String(init?.body)).get("id"));
      const inv = state.inventory.get(id);
      if (inv == null) return respond(url.href, 200, { quantity: 9999 });
      return respond(url.href, 422, { status: 422, message: "Cart Error", description: `You can only add ${inv} Item to the cart.` });
    }
  }
  return respond(url.href, 404, "not found", "text/plain");
}) as typeof fetch;

test("scrape pipeline: snapshots, sales estimate, events, queries", async () => {
  const dbPkg = await import("@dt/db");
  const { addStore, scrapeStore, formatSummaryForTelegram } = await import("../src/run");
  const { sendTelegram } = await import("../src/telegram");

  const pg = new PGlite();
  const migrationsDir = join(import.meta.dirname, "../../db/drizzle");
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
    for (const stmt of readFileSync(join(migrationsDir, file), "utf8").split("--> statement-breakpoint")) {
      if (stmt.trim()) await pg.exec(stmt);
    }
  }
  dbPkg.setDb(drizzle(pg, { schema: dbPkg }));
  const db = dbPkg.getDb();

  const store = await addStore("https://www.Fake-Store.com/".replace("www.", ""));
  assert.equal(store.domain, DOMAIN);

  // run 1: baseline, no events expected
  const s1 = await scrapeStore(store);
  assert.equal(s1.products, 2);
  assert.equal(s1.unitsSold, 0);
  assert.equal(s1.events.length, 0);

  // between runs: Alpha sells 10, Beta gets cheaper and enters best sellers, Gamma launches
  state.inventory.set(11, 90);
  state.products[1].price = "8.00";
  state.products.push({ id: 3, handle: "gamma", title: "Gamma Socks", price: "5.00" });
  state.inventory.set(31, 30);
  state.bestSellers = ["beta", "alpha", "gamma"];

  const [fresh] = await db.select().from(dbPkg.stores);
  const s2 = await scrapeStore(fresh);
  assert.equal(s2.unitsSold, 10);
  assert.equal(s2.revenue, 200);
  const types = s2.events.map((e) => e.type).sort();
  assert.deepEqual(types, ["new_product", "price_change", "sales_spike", "top10"]);

  const [updated] = await db.select().from(dbPkg.stores);
  assert.equal(updated.theme, "Dawn");
  assert.deepEqual(updated.apps, ["Klaviyo"]);
  assert.deepEqual(updated.adPixels, ["Facebook"]);
  assert.equal(updated.inventoryTracked, true);

  const list = await dbPkg.listStoresWithStats();
  assert.equal(list[0].revenue7d, 200);
  assert.equal(list[0].orders7d, 10);

  const research = await dbPkg.researchProducts({ sort: "sales7d" });
  assert.equal(research[0].product.title, "Alpha Hoodie");
  assert.equal(research[0].units7d, 10);

  const top = await dbPkg.topByRank(store.id);
  assert.deepEqual(top.map((p) => p.handle), ["beta", "alpha", "gamma"]);

  const alpha = research[0].product;
  const details = await dbPkg.getProductDetails(alpha.id);
  assert.ok(details);
  assert.equal(details.history.length, 2);
  assert.equal(details.ranks.length, 2);

  const ev = await dbPkg.recentEvents({ storeId: store.id });
  assert.equal(ev.length, 4);

  const text = formatSummaryForTelegram(s2);
  assert.ok(text?.includes("Fake Store"));
  await sendTelegram(text!);
  assert.equal(telegramMessages.length, 1);

  // run 3 with no changes: snapshots are only written on change
  const before = (await db.select().from(dbPkg.variantSnapshots)).length;
  const [again] = await db.select().from(dbPkg.stores);
  const s3 = await scrapeStore(again);
  assert.equal(s3.unitsSold, 0);
  assert.equal((await db.select().from(dbPkg.variantSnapshots)).length, before);

  // run 4: ranking page and cart rate-limited, store still scraped, previous ranks and stock kept
  state.blockBestSellers = true;
  state.blockCart = true;
  state.inventory.set(11, 1);
  const rankSnapsBefore = (await db.select().from(dbPkg.bestsellerSnapshots)).length;
  const [again2] = await db.select().from(dbPkg.stores);
  const s4 = await scrapeStore(again2);
  assert.equal(s4.events.filter((e) => e.type === "top10").length, 0);
  assert.equal(s4.unitsSold, 0);
  const [alphaVariant] = await db.select().from(dbPkg.variants).where(dbPkg.eq(dbPkg.variants.shopifyId, 11));
  assert.equal(alphaVariant.inventory, 90);
  assert.deepEqual((await dbPkg.topByRank(store.id)).map((p) => p.handle), ["beta", "alpha", "gamma"]);
  assert.equal((await db.select().from(dbPkg.bestsellerSnapshots)).length, rankSnapsBefore);

  await pg.close();
});
