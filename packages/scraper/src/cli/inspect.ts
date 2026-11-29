import {
  fetchAllProducts,
  fetchBestSellerHandles,
  fetchStoreMeta,
  fetchStoreTech,
  probeInventory,
  toPrice,
} from "../shopify";

const input = process.argv[2];
if (!input) {
  console.error("Usage: npm run inspect -- store.com");
  process.exit(1);
}

const meta = await fetchStoreMeta(input);
if (!meta) {
  console.error(`${input} does not look like a Shopify store (no /meta.json).`);
  process.exit(1);
}
console.log(`\n== ${meta.name} (${meta.domain}) ==`);
console.log(`currency: ${meta.currency}  country: ${meta.country}  products (meta): ${meta.publishedProductsCount}`);

const tech = await fetchStoreTech(meta.domain);
console.log(`theme: ${tech.theme ?? "?"}`);
console.log(`apps: ${tech.apps.join(", ") || "-"}`);
console.log(`ad pixels: ${tech.adPixels.join(", ") || "-"}`);

const products = await fetchAllProducts(meta.domain);
console.log(`\nproducts.json: ${products.length} products`);

const weekAgo = Date.now() - 7 * 864e5;
const fresh = products.filter((p) => new Date(p.created_at).getTime() > weekAgo);
console.log(`new in last 7 days: ${fresh.length}`);

const handles = await fetchBestSellerHandles(meta.domain, 1);
const byHandle = new Map(products.map((p) => [p.handle, p]));
const top = handles.map((h) => byHandle.get(h)).filter(Boolean).slice(0, 10);
console.log(`\nTop-10 best sellers:${top.length ? "" : " недоступно (Shopify временно ограничил страницу рейтинга)"}`);
for (const [i, p] of top.entries()) {
  const price = toPrice(p!.variants[0]?.price);
  console.log(`${String(i + 1).padStart(2)}. ${p!.title}  ${price ?? "?"} ${meta.currency ?? ""}`);
}

if (top[0]) {
  const v = top[0].variants[0];
  const inv = await probeInventory(meta.domain, v.id);
  console.log(`\nInventory probe for #1 (${v.title}): ${inv ?? "not tracked / hidden"}`);
}
