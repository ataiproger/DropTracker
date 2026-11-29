import { getNiche, listCandidates, quantile, trackedDomains, upsertCandidate } from "@dt/db";
import { RateLimitedError } from "./http";
import { fetchAllProducts, fetchStoreMeta } from "./shopify";

const SERPER_URL = "https://google.serper.dev/search";
const MAX_QUERIES = Number(process.env.DISCOVER_MAX_QUERIES ?? 12);
const MAX_CANDIDATES = Number(process.env.DISCOVER_MAX_CANDIDATES ?? 30);
const MIN_RELEVANCE = 0.02;

// marketplaces, socials and Shopify's own sites show up for any product query but are never competitors
const SKIP_HOSTS =
  /(^|\.)(amazon|ebay|etsy|aliexpress|alibaba|temu|walmart|target|wish|shein|youtube|facebook|instagram|tiktok|pinterest|reddit|quora|wikipedia|google|bing|twitter|x|linkedin|medium|trustpilot)\.[a-z.]+$|(^|\.)(shopify\.com|shopify\.dev)$/i;

export function bareDomain(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

export function domainFromUrl(url: string): string | null {
  try {
    const host = bareDomain(new URL(url).host);
    return SKIP_HOSTS.test(host) ? null : host;
  } catch {
    return null;
  }
}

export function buildQueries(keywords: string[], max = MAX_QUERIES): string[] {
  const templates = [(k: string) => `"${k}" "powered by shopify"`, (k: string) => `${k} site:myshopify.com`, (k: string) => `${k} inurl:/products/`];
  const out: string[] = [];
  // round-robin over templates so every keyword gets at least one query when the budget is tight
  for (const t of templates) for (const k of keywords) out.push(t(k));
  return out.slice(0, max);
}

/** Share of product titles that contain every word of at least one keyword. */
export function keywordRelevance(titles: string[], keywords: string[]): number {
  if (!titles.length || !keywords.length) return 0;
  const tokenized = keywords.map((k) => k.toLowerCase().split(/\s+/).filter(Boolean));
  const hits = titles.filter((t) => {
    const title = t.toLowerCase();
    return tokenized.some((words) => words.every((w) => title.includes(w)));
  }).length;
  return hits / titles.length;
}

export async function searchSerper(query: string, apiKey: string, num = 20): Promise<string[]> {
  const res = await fetch(SERPER_URL, {
    method: "POST",
    headers: { "x-api-key": apiKey, "content-type": "application/json" },
    body: JSON.stringify({ q: query, num }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new Error(`Serper ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { organic?: { link: string }[] };
  return (data.organic ?? []).map((r) => r.link);
}

export interface CandidateInfo {
  domain: string;
  name: string;
  currency: string | null;
  relevance: number;
  productsCount: number;
  medianPrice: number | null;
  oldestProductAt: Date | null;
}

export async function evaluateCandidate(domain: string, keywords: string[]): Promise<CandidateInfo | null> {
  const meta = await fetchStoreMeta(domain);
  if (!meta) return null;
  const items = await fetchAllProducts(meta.domain, 2);
  const prices = items
    .map((p) => Number(p.variants?.[0]?.price))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  const created = items.map((p) => Date.parse(p.created_at)).filter(Number.isFinite);
  return {
    domain: bareDomain(meta.domain),
    name: meta.name,
    currency: meta.currency,
    relevance: keywordRelevance(items.map((p) => p.title), keywords),
    productsCount: meta.publishedProductsCount ?? items.length,
    medianPrice: quantile(prices, 0.5),
    oldestProductAt: created.length ? new Date(Math.min(...created)) : null,
  };
}

export interface DiscoverSummary {
  nicheId: number;
  queries: number;
  domainsFound: number;
  checked: number;
  saved: CandidateInfo[];
}

export async function discoverForNiche(nicheId: number): Promise<DiscoverSummary> {
  const apiKey = process.env.SERPER_API_KEY;
  if (!apiKey) throw new Error("SERPER_API_KEY не задан (бесплатный ключ на serper.dev)");
  const niche = await getNiche(nicheId);
  if (!niche) throw new Error(`Ниша ${nicheId} не найдена`);
  if (!niche.keywords.length) throw new Error(`У ниши «${niche.name}» нет ключевых слов`);

  const known = new Set([
    ...(await trackedDomains()).map(bareDomain),
    ...(await listCandidates(nicheId, ["new", "added", "ignored"])).map((c) => bareDomain(c.domain)),
  ]);

  const queries = buildQueries(niche.keywords);
  const found = new Set<string>();
  for (const q of queries) {
    for (const link of await searchSerper(q, apiKey)) {
      const d = domainFromUrl(link);
      if (d && !known.has(d)) found.add(d);
    }
  }

  const saved: CandidateInfo[] = [];
  let checked = 0;
  for (const domain of [...found].slice(0, MAX_CANDIDATES)) {
    checked++;
    let info: CandidateInfo | null;
    try {
      info = await evaluateCandidate(domain, niche.keywords);
    } catch (err) {
      if (!(err instanceof RateLimitedError)) console.warn(`discover: ${domain} failed: ${err instanceof Error ? err.message : err}`);
      continue;
    }
    // a *.myshopify.com hit often redirects to a store we already know under its own domain
    if (!info || known.has(info.domain) || info.relevance < MIN_RELEVANCE) continue;
    known.add(info.domain);
    await upsertCandidate({ nicheId, ...info });
    saved.push(info);
  }
  return { nicheId, queries: queries.length, domainsFound: found.size, checked, saved };
}
