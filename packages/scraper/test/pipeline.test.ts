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
  reviews: new Map<string, { count: number; rating: number }>([["alpha", { count: 10, rating: 4.8 }]]),
};
const CANDIDATE = "hoodie-candidate.com";
process.env.SERPER_API_KEY = "test-serper";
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
  if (url.host === "google.serper.dev") {
    return respond(url.href, 200, {
      organic: [
        { link: `https://www.${CANDIDATE}/products/warm-hoodie` },
        { link: "https://www.amazon.com/hoodie/dp/123" },
        { link: `https://${DOMAIN}/products/alpha` },
        { link: "https://not-a-shop.com/hoodies" },
      ],
    });
  }
  if (url.host === "not-a-shop.com") return respond(url.href, 404, "not found", "text/plain");
  if (url.host === CANDIDATE) {
    if (url.pathname === "/meta.json") return respond(url.href, 200, { name: "Hoodie Candidate", currency: "EUR", myshopify_domain: "hc.myshopify.com", published_products_count: 2 });
    if (url.pathname === "/products.json") {
      const items = [
        { ...shopifyProduct({ id: 100, handle: "warm-hoodie", title: "Warm Hoodie", price: "30.00" }), created_at: "2025-03-01T00:00:00Z" },
        shopifyProduct({ id: 101, handle: "mug", title: "Coffee Mug", price: "10.00" }),
      ];
      return respond(url.href, 200, { products: Number(url.searchParams.get("page") ?? 1) === 1 ? items : [] });
    }
    return respond(url.href, 404, "not found", "text/plain");
  }
  assert.equal(url.host, DOMAIN);
  const page = Number(url.searchParams.get("page") ?? 1);
  if (url.pathname.startsWith("/products/")) {
    const r = state.reviews.get(url.pathname.slice("/products/".length));
    const ld = r ? `<script type="application/ld+json">{"@type":"Product","aggregateRating":{"@type":"AggregateRating","ratingValue":"${r.rating}","reviewCount":"${r.count}"}}</script>` : "";
    return respond(url.href, 200, `<html><head>${ld}</head><body>product</body></html>`, "text/html");
  }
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
  const reviewsBefore4 = (await db.select().from(dbPkg.reviewSnapshots)).length;
  const s4 = await scrapeStore(again2);
  assert.equal((await db.select().from(dbPkg.reviewSnapshots)).length, reviewsBefore4);
  assert.equal(s4.events.filter((e) => e.type === "top10").length, 0);
  assert.equal(s4.unitsSold, 0);
  const [alphaVariant] = await db.select().from(dbPkg.variants).where(dbPkg.eq(dbPkg.variants.shopifyId, 11));
  assert.equal(alphaVariant.inventory, 90);
  assert.deepEqual((await dbPkg.topByRank(store.id)).map((p) => p.handle), ["beta", "alpha", "gamma"]);
  assert.equal((await db.select().from(dbPkg.bestsellerSnapshots)).length, rankSnapsBefore);

  // reviews: checked on run 1, skipped while fresh, re-checked after a day, snapshot only on change
  const reviewRows = () => db.select().from(dbPkg.reviewSnapshots);
  assert.equal((await reviewRows()).length, 1);
  let [alphaRow] = await db.select().from(dbPkg.products).where(dbPkg.eq(dbPkg.products.handle, "alpha"));
  assert.equal(alphaRow.reviewCount, 10);
  assert.equal(alphaRow.rating, 4.8);

  state.blockBestSellers = false;
  state.blockCart = false;
  state.reviews.set("alpha", { count: 15, rating: 4.8 });
  const expireReviewChecks = () => db.update(dbPkg.products).set({ reviewsCheckedAt: new Date(Date.now() - 2 * 864e5) });
  await expireReviewChecks();
  await scrapeStore((await db.select().from(dbPkg.stores))[0]);
  [alphaRow] = await db.select().from(dbPkg.products).where(dbPkg.eq(dbPkg.products.handle, "alpha"));
  assert.equal(alphaRow.reviewCount, 15);
  assert.equal((await reviewRows()).length, 2);

  await expireReviewChecks();
  await scrapeStore((await db.select().from(dbPkg.stores))[0]);
  assert.equal((await reviewRows()).length, 2);

  const byReviews = await dbPkg.researchProducts({ sort: "reviews30d" });
  assert.equal(byReviews[0].product.handle, "alpha");
  assert.equal(byReviews[0].reviews30d, 5);

  // niche overview
  const niche = await dbPkg.createNiche({ name: "Apparel", keywords: ["hoodie"] });
  await dbPkg.setStoreNiche(store.id, niche.id);
  const overview = await dbPkg.nicheOverview(niche.id);
  assert.ok(overview);
  assert.equal(overview.stores.length, 1);
  assert.equal(overview.stores[0].share, 1);
  assert.equal(overview.concentration.top1Share, 1);
  assert.equal(overview.concentration.hhi, 10000);
  assert.equal(overview.prices.median, 8);
  assert.equal(overview.inventoryCoverage, 1);
  assert.equal(overview.reviews.newReviews30d, 5);
  assert.ok(overview.revenue30d >= 200);
  assert.equal((await dbPkg.researchProducts({ nicheId: niche.id })).length, 3);
  assert.equal((await dbPkg.researchProducts({ nicheId: niche.id + 1 })).length, 0);
  assert.equal((await dbPkg.listNiches())[0].storesCount, 1);

  await dbPkg.setProductCost(alphaRow.id, 5, 3);
  await dbPkg.setProductCost(alphaRow.id, 6, 3);
  const costed = await dbPkg.nicheCostedProducts(niche.id);
  assert.equal(costed.length, 1);
  assert.equal(costed[0].cogs, 6);

  // competitor discovery: marketplaces, tracked stores and non-Shopify sites are filtered out
  const { discoverForNiche } = await import("../src/discover");
  const found = await discoverForNiche(niche.id);
  assert.deepEqual(found.saved.map((c) => c.domain), [CANDIDATE]);
  const [cand] = await dbPkg.listCandidates(niche.id);
  assert.equal(cand.relevance, 0.5);
  assert.equal(cand.medianPrice, 20);
  assert.equal(cand.productsCount, 2);
  assert.equal(cand.currency, "EUR");
  assert.equal((await discoverForNiche(niche.id)).saved.length, 0);
  await dbPkg.setCandidateStatus(cand.id, "ignored");
  assert.equal((await dbPkg.listCandidates(niche.id)).length, 0);

  await pg.close();
});

test("parseReviews: JSON-LD, Judge.me, Loox, nothing", async () => {
  const { parseReviews } = await import("../src/shopify");
  assert.deepEqual(
    parseReviews(`<script type="application/ld+json">[{"@type":"Product","offers":{},"aggregateRating":{"ratingValue":4.6,"ratingCount":"321"}}]</script>`),
    { count: 321, rating: 4.6 },
  );
  assert.deepEqual(
    parseReviews(`<div class='jdgm-prev-badge' data-average-rating='4.10' data-number-of-reviews='7'></div><div class="jdgm-widget jdgm-rev-widg" data-average-rating="4.90" data-number-of-reviews="88"></div>`),
    { count: 88, rating: 4.9 },
  );
  assert.deepEqual(
    parseReviews(`<div class="loox-rating" data-id="5" data-rating="3.0" data-raters="2"></div><div class="loox-rating" data-id="42" data-rating="4.7" data-raters="150"></div>`, 42),
    { count: 150, rating: 4.7 },
  );
  assert.equal(parseReviews(`<script type="application/ld+json">{broken</script><div>no reviews</div>`), null);
});

test("economics and discover helpers", async () => {
  const { unitEconomics, concentration, quantile, priceBuckets, ordersFromReviews } = await import("@dt/db");
  const { buildQueries, domainFromUrl, keywordRelevance } = await import("../src/discover");

  const e = unitEconomics({ price: 40, cogs: 10, shipping: 5, cac: 12, paymentFeePct: 2.9, paymentFeeFixed: 0.3, returnsPct: 3 });
  assert.ok(Math.abs(e.fees - 1.46) < 1e-9);
  assert.ok(Math.abs(e.contribution - 22.34) < 1e-9);
  assert.ok(Math.abs(e.profit - 10.34) < 1e-9);
  assert.ok(Math.abs(e.breakEvenRoas! - 40 / 22.34) < 1e-9);
  assert.equal(unitEconomics({ price: 10, cogs: 12, shipping: 0, cac: 0, paymentFeePct: 0, paymentFeeFixed: 0, returnsPct: 0 }).breakEvenRoas, null);

  assert.deepEqual(concentration([50, 30, 20]), { top1Share: 0.5, top3Share: 1, hhi: 3800 });
  assert.deepEqual(concentration([]), { top1Share: 0, top3Share: 0, hhi: 0 });
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([], 0.5), null);
  assert.equal(priceBuckets([10, 12, 15, 20, 30, 45]).reduce((s, b) => s + b.count, 0), 6);
  assert.equal(ordersFromReviews(10, 0.02), 500);

  assert.equal(keywordRelevance(["Dog Bed Large", "Cat Toy", "Orthopedic dog bed"], ["dog bed"]), 2 / 3);
  assert.equal(domainFromUrl("https://www.Cool-Shop.com/products/x"), "cool-shop.com");
  assert.equal(domainFromUrl("https://www.amazon.co.uk/x"), null);
  assert.equal(domainFromUrl("https://apps.shopify.com/judgeme"), null);
  assert.deepEqual(buildQueries(["a", "b"], 3), ['"a" "powered by shopify"', '"b" "powered by shopify"', "a site:myshopify.com"]);
});
