import { closeDb, getDb, niches } from "@dt/db";
import { discoverForNiche } from "../discover";
import { escapeHtml, sendTelegram } from "../telegram";

const arg = process.argv[2];
const all = await getDb().select().from(niches);
const targets = arg ? all.filter((n) => String(n.id) === arg) : all.filter((n) => n.keywords.length);
if (!targets.length) {
  console.error(arg ? `Niche ${arg} not found` : "No niches with keywords");
  await closeDb();
  process.exit(1);
}

let failed = 0;
for (const niche of targets) {
  try {
    const s = await discoverForNiche(niche.id);
    console.log(`OK  ${niche.name}: ${s.queries} queries, ${s.domainsFound} domains, ${s.checked} checked, ${s.saved.length} new candidates`);
    for (const c of s.saved) console.log(`    ${c.domain} (${(c.relevance * 100).toFixed(0)}% relevant, ${c.productsCount} products)`);
    if (s.saved.length) {
      const lines = s.saved.slice(0, 15).map((c) => `• ${escapeHtml(c.domain)}: ${(c.relevance * 100).toFixed(0)}%, ${c.productsCount} товаров`);
      await sendTelegram(`<b>Новые кандидаты в нише ${escapeHtml(niche.name)}</b> (${s.saved.length})\n${lines.join("\n")}`);
    }
  } catch (err) {
    failed++;
    console.error(`ERR ${niche.name}: ${err instanceof Error ? err.message : err}`);
  }
}

await closeDb();
if (failed === targets.length) process.exit(1);
