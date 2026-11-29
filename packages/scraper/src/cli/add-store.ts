import { closeDb } from "@dt/db";
import { addStore, scrapeStore } from "../run";

const inputs = process.argv.slice(2);
if (!inputs.length) {
  console.error("Usage: npm run add-store -- store1.com store2.com");
  process.exit(1);
}

for (const input of inputs) {
  try {
    const store = await addStore(input);
    console.log(`Added ${store.name} (${store.domain}), running first scrape...`);
    const s = await scrapeStore(store);
    console.log(`  ${s.products} products saved. Sales estimates appear after the next scrape.`);
  } catch (err) {
    console.error(`ERR ${input}: ${err instanceof Error ? err.message : err}`);
  }
}
await closeDb();
