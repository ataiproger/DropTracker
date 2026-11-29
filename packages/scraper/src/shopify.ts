import { getJson, request, type FetchResult } from "./http";

export interface ShopifyVariant {
  id: number;
  title: string;
  price: string;
  compare_at_price: string | null;
  available: boolean;
  sku?: string | null;
}

export interface ShopifyProduct {
  id: number;
  title: string;
  handle: string;
  vendor: string;
  product_type: string;
  created_at: string;
  updated_at: string;
  published_at: string;
  tags: string[] | string;
  images: { src: string }[];
  variants: ShopifyVariant[];
}

export interface StoreMeta {
  domain: string;
  name: string;
  currency: string | null;
  country: string | null;
  publishedProductsCount: number | null;
  myshopifyDomain: string | null;
}

export interface StoreTech {
  theme: string | null;
  apps: string[];
  adPixels: string[];
}

export function normalizeDomain(input: string): string {
  let s = input.trim().toLowerCase();
  s = s.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return s;
}

/** Verifies the site runs on Shopify and returns canonical domain + public meta. */
export async function fetchStoreMeta(input: string): Promise<StoreMeta | null> {
  const domain = normalizeDomain(input);
  const res = await request(`https://${domain}/meta.json`, {
    headers: { accept: "application/json" },
  });
  if (res.status !== 200) return null;
  let meta: Record<string, unknown>;
  try {
    meta = JSON.parse(res.text);
  } catch {
    return null;
  }
  if (!meta || typeof meta !== "object" || !("myshopify_domain" in meta || "money_format" in meta)) {
    return null;
  }
  const finalHost = new URL(res.url).host;
  return {
    domain: finalHost,
    name: String(meta.name ?? finalHost),
    currency: (meta.currency as string) ?? null,
    country: (meta.country as string) ?? null,
    publishedProductsCount:
      typeof meta.published_products_count === "number" ? meta.published_products_count : null,
    myshopifyDomain: (meta.myshopify_domain as string) ?? null,
  };
}

export async function fetchAllProducts(domain: string, maxPages = 40): Promise<ShopifyProduct[]> {
  const all: ShopifyProduct[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const data = await getJson<{ products: ShopifyProduct[] }>(
      `https://${domain}/products.json?limit=250&page=${page}`,
    );
    if (!data?.products?.length) break;
    all.push(...data.products);
    if (data.products.length < 250) break;
  }
  return all;
}

/** Product handles in "best-selling" order, parsed from the storefront collection page. */
export async function fetchBestSellerHandles(domain: string, pages = 2): Promise<string[]> {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (let page = 1; page <= pages; page++) {
    let res: FetchResult;
    try {
      // sorted collection pages have a stricter rate limit than the rest of the storefront
      res = await request(
        `https://${domain}/collections/all?sort_by=best-selling&page=${page}`,
        { maxRetryWaitMs: 65_000 },
        1,
      );
    } catch (err) {
      console.warn(`best-sellers unavailable for ${domain}: ${err instanceof Error ? err.message : err}`);
      break;
    }
    if (res.status !== 200) break;
    const re = /href=["'][^"']*?\/products\/([a-z0-9][a-z0-9\-_.%]*)/gi;
    let added = 0;
    for (const m of res.text.matchAll(re)) {
      const handle = decodeURIComponent(m[1]).split(/[?#]/)[0];
      if (!seen.has(handle)) {
        seen.add(handle);
        ordered.push(handle);
        added++;
      }
    }
    if (added === 0) break;
  }
  return ordered;
}

/**
 * Inventory for one variant via the public cart endpoint: asking for an absurd quantity
 * makes Shopify answer with the available amount. Returns null when inventory is not tracked.
 */
export async function probeInventory(domain: string, variantId: number): Promise<number | null> {
  const res = await request(`https://${domain}/cart/add.js`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: `id=${variantId}&quantity=9999`,
  }, 1);
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(res.text);
  } catch {
    return null;
  }
  if (res.status === 200) {
    const qty = Number(body.quantity);
    return Number.isFinite(qty) && qty < 9999 ? qty : null;
  }
  if (res.status === 422) {
    const desc = String(body.description ?? body.message ?? "");
    if (/sold out/i.test(desc)) return 0;
    const m = desc.match(/only add (\d+)/i) ?? desc.match(/all (\d+) /i) ?? desc.match(/(\d+) (?:item|unit)/i);
    if (m) return Number(m[1]);
  }
  return null;
}

export interface ProductReviews {
  count: number;
  rating: number | null;
}

function findAggregateRating(node: unknown, out: ProductReviews[]) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) findAggregateRating(n, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  const agg = obj.aggregateRating as Record<string, unknown> | undefined;
  if (agg && typeof agg === "object") {
    const count = Number(agg.reviewCount ?? agg.ratingCount);
    const rating = Number(agg.ratingValue);
    if (Number.isFinite(count) && count >= 0) out.push({ count: Math.round(count), rating: Number.isFinite(rating) ? rating : null });
  }
  for (const [k, v] of Object.entries(obj)) if (k !== "aggregateRating") findAggregateRating(v, out);
}

/** Attributes of the first opening tag whose class list contains `cls` (and data-id, when given). */
function tagAttrs(html: string, cls: string, dataId?: number): Record<string, string> | null {
  const tagRe = new RegExp(`<[a-z]+[^>]*class=["'][^"']*\\b${cls}\\b[^"']*["'][^>]*>`, "gi");
  let first: Record<string, string> | null = null;
  for (const m of html.matchAll(tagRe)) {
    const attrs: Record<string, string> = {};
    for (const a of m[0].matchAll(/([a-z0-9_:-]+)=["']([^"']*)["']/gi)) attrs[a[1].toLowerCase()] = a[2];
    if (dataId != null && attrs["data-id"] === String(dataId)) return attrs;
    first ??= attrs;
  }
  return first;
}

function fromAttrs(attrs: Record<string, string> | null, countKey: string, ratingKey: string): ProductReviews | null {
  if (!attrs || attrs[countKey] == null) return null;
  const count = Number(attrs[countKey]);
  const rating = Number(attrs[ratingKey]);
  return Number.isFinite(count) ? { count, rating: Number.isFinite(rating) && rating > 0 ? rating : null } : null;
}

/**
 * Review count and rating from a product page. Product pages also render badges of related products,
 * so the product's own widget is preferred over the first badge found.
 */
export function parseReviews(html: string, shopifyProductId?: number): ProductReviews | null {
  const ld: ProductReviews[] = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      findAggregateRating(JSON.parse(m[1]), ld);
    } catch {
      // themes often ship broken JSON-LD, ignore it
    }
  }
  if (ld.length) return ld.sort((a, b) => b.count - a.count)[0];

  const judgeme = fromAttrs(tagAttrs(html, "jdgm-rev-widg"), "data-number-of-reviews", "data-average-rating")
    ?? fromAttrs(tagAttrs(html, "jdgm-prev-badge"), "data-number-of-reviews", "data-average-rating");
  if (judgeme) return judgeme;

  const loox = fromAttrs(tagAttrs(html, "loox-rating", shopifyProductId), "data-raters", "data-rating");
  if (loox) return loox;

  const okendoCount = html.match(/"reviewCount"\s*:\s*"?(\d+)/);
  if (okendoCount && /okendo|oke-/i.test(html)) {
    const rating = Number(html.match(/"averageRating"\s*:\s*"?([\d.]+)/)?.[1]);
    return { count: Number(okendoCount[1]), rating: Number.isFinite(rating) ? rating : null };
  }

  const stamped = fromAttrs(tagAttrs(html, "stamped-product-reviews-badge", shopifyProductId), "data-count", "data-rating");
  if (stamped) return stamped;
  return null;
}

export async function fetchProductReviews(domain: string, handle: string, shopifyProductId?: number): Promise<ProductReviews | null> {
  const res = await request(`https://${domain}/products/${encodeURIComponent(handle)}`, {}, 1);
  if (res.status !== 200) return null;
  return parseReviews(res.text, shopifyProductId);
}

const APP_SIGNATURES: Record<string, RegExp> = {
  Klaviyo: /klaviyo/i,
  "Judge.me": /judge\.me|judgeme/i,
  Loox: /loox\.io/i,
  Yotpo: /yotpo/i,
  Okendo: /okendo/i,
  Stamped: /stamped\.io/i,
  Omnisend: /omnisend/i,
  Privy: /privy\.com/i,
  ReCharge: /rechargecdn|recharge\.com/i,
  GemPages: /gempages/i,
  PageFly: /pagefly/i,
  Vitals: /vitals\.co|vitals\.app/i,
  AfterShip: /aftership/i,
  Tidio: /tidio/i,
  Gorgias: /gorgias/i,
  Zipify: /zipify/i,
  ReConvert: /reconvert/i,
  "Frequently Bought Together": /frequently-bought|fbt-/i,
  Hotjar: /hotjar/i,
  "Lucky Orange": /luckyorange/i,
  Rebuy: /rebuyengine/i,
  Smile: /smile\.io/i,
  Attentive: /attn\.tv|attentive/i,
  Postscript: /postscript\.io/i,
  Afterpay: /afterpay/i,
  Klarna: /klarna/i,
};

const PIXEL_SIGNATURES: Record<string, RegExp> = {
  Facebook: /connect\.facebook\.net|fbq\(|facebook-pixel/i,
  TikTok: /analytics\.tiktok\.com|ttq\.load|tiktok-pixel/i,
  Google: /googletagmanager\.com|gtag\(|google-ads|AW-\d+/i,
  Pinterest: /pintrk|s\.pinimg\.com\/ct/i,
  Snapchat: /sc-static\.net|snaptr\(/i,
  Twitter: /static\.ads-twitter\.com|twq\(/i,
};

export async function fetchStoreTech(domain: string): Promise<StoreTech> {
  const res = await request(`https://${domain}/`);
  const html = res.status === 200 ? res.text : "";
  let theme: string | null = null;
  const themeMatch = html.match(/Shopify\.theme\s*=\s*(\{[^;]*?\});/);
  if (themeMatch) {
    try {
      const t = JSON.parse(themeMatch[1]);
      theme = t.schema_name && t.schema_name !== t.name ? `${t.name} (${t.schema_name})` : t.name;
    } catch {
      theme = themeMatch[1].match(/"name":"([^"]+)"/)?.[1] ?? null;
    }
  }
  const apps = Object.entries(APP_SIGNATURES).filter(([, re]) => re.test(html)).map(([n]) => n);
  const adPixels = Object.entries(PIXEL_SIGNATURES).filter(([, re]) => re.test(html)).map(([n]) => n);
  return { theme, apps, adPixels };
}

export function toPrice(v: string | null | undefined): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
