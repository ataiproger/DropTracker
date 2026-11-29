import { closeDb, eq, getDb, stores } from "@dt/db";
import { cleanupOldData, formatSummaryForTelegram, scrapeStore } from "../run";
import { RateLimitedError, sleep } from "../http";
import { sendTelegram } from "../telegram";

const onlyDomain = process.argv[2];
const db = getDb();
const list = await db.select().from(stores).where(eq(stores.active, true));
const targets = onlyDomain ? list.filter((s) => s.domain.includes(onlyDomain)) : list;

console.log(`Scraping ${targets.length} store(s)...`);
let failed = 0;
for (const store of targets) {
  const started = Date.now();
  try {
    const s = await scrapeStore(store);
    console.log(
      `OK  ${s.domain}: ${s.products} products, +${s.newProducts} new, ${s.unitsSold} units / ${s.revenue.toFixed(2)} ${s.currency ?? ""}, ${s.events.length} events (${((Date.now() - started) / 1000).toFixed(1)}s)`,
    );
    const text = formatSummaryForTelegram(s);
    if (text) await sendTelegram(text);
  } catch (err) {
    failed++;
    const message = err instanceof Error ? err.message : String(err);
    console.error(`ERR ${store.domain}: ${message}`);
    await db.update(stores).set({ lastError: message.slice(0, 500) }).where(eq(stores.id, store.id));
    if (err instanceof RateLimitedError) {
      console.error("Shopify rate limit, cooling down 60s before the next store.");
      await sleep(60_000);
    }
  }
}

await cleanupOldData();
await closeDb();
if (failed && failed === targets.length) process.exit(1);
