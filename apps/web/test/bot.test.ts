import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

process.env.TELEGRAM_BOT_TOKEN = "123:test";
process.env.TELEGRAM_ALLOWED_IDS = "42";

test("telegram bot commands", async () => {
  const dbPkg = await import("@dt/db");
  const { getBot } = await import("../src/lib/bot");

  const pg = new PGlite();
  const dir = join(import.meta.dirname, "../../../packages/db/drizzle");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    for (const stmt of readFileSync(join(dir, f), "utf8").split("--> statement-breakpoint")) {
      if (stmt.trim()) await pg.exec(stmt);
    }
  }
  dbPkg.setDb(drizzle(pg, { schema: dbPkg }));
  const db = dbPkg.getDb();
  const [store] = await db.insert(dbPkg.stores).values({ domain: "shop.com", name: "Shop", currency: "USD", inventoryTracked: true }).returning();
  const [p] = await db.insert(dbPkg.products).values({ storeId: store.id, shopifyId: 1, handle: "tee", title: "Tee <b>", price: 20, currentRank: 1 }).returning();
  await db.insert(dbPkg.productDailyStats).values({ productId: p.id, storeId: store.id, date: dbPkg.todayUtc(), unitsSold: 3, revenue: 60 });
  await db.insert(dbPkg.storeDailyStats).values({ storeId: store.id, date: dbPkg.todayUtc(), estOrders: 3, estRevenue: 60 });

  const bot = getBot();
  bot.botInfo = {
    id: 1, is_bot: true, first_name: "DT", username: "dt_bot", can_join_groups: false,
    can_read_all_group_messages: false, supports_inline_queries: false,
    can_connect_to_business: false, has_main_web_app: false,
  } as typeof bot.botInfo;
  const sent: { chat_id: number; text: string }[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    if (method === "sendMessage") sent.push(payload as never);
    return { ok: true, result: true } as never;
  });

  let updateId = 1;
  const send = (chatId: number, text: string) =>
    bot.handleUpdate({
      update_id: updateId++,
      message: {
        message_id: updateId,
        date: Math.floor(Date.now() / 1000),
        chat: { id: chatId, type: "private", first_name: "U" },
        from: { id: chatId, is_bot: false, first_name: "U" },
        text,
        entities: text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }] : [],
      },
    });

  await send(999, "/list");
  assert.match(sent.at(-1)!.text, /Доступ закрыт/);

  await send(42, "/start");
  assert.match(sent.at(-1)!.text, /DropTracker/);
  assert.equal((await db.select().from(dbPkg.tgChats)).length, 1);

  await send(42, "/list");
  assert.match(sent.at(-1)!.text, /Shop/);
  assert.match(sent.at(-1)!.text, /60/);

  await send(42, "/top shop.com");
  assert.match(sent.at(-1)!.text, /#1 Tee &lt;b&gt;/);
  assert.match(sent.at(-1)!.text, /3 шт/);

  await send(42, "/top unknown.com");
  assert.match(sent.at(-1)!.text, /Укажи отслеживаемый домен/);

  await send(42, "/remove shop.com");
  assert.equal((await db.select().from(dbPkg.stores)).length, 0);

  await pg.close();
});
