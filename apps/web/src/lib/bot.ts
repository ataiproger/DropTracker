import {
  deleteStore,
  getDb,
  getStoreByDomain,
  listStoresWithStats,
  recentEvents,
  tgChats,
  topByRank,
  topBySales,
} from "@dt/db";
import { addStore, allowedChatIds, escapeHtml, normalizeDomain } from "@dt/scraper";
import { Bot, type Context } from "grammy";
import { dispatchScrape } from "./github";
import { money, num } from "./format";

const HELP = [
  "<b>DropTracker</b> — аналитика Shopify-конкурентов",
  "",
  "/list — отслеживаемые магазины и выручка",
  "/add store.com — начать отслеживать магазин",
  "/top store.com — бестселлеры и топ по продажам",
  "/report — события за последние 24 часа",
  "/remove store.com — перестать отслеживать",
  "",
  "Алерты (новые товары, топ-10, цены, скачки продаж) приходят сами после каждой проверки.",
].join("\n");

function isAllowed(ctx: Context): boolean {
  const allowed = allowedChatIds();
  return ctx.chat != null && allowed.includes(ctx.chat.id);
}

const reply = (ctx: Context, text: string) =>
  ctx.reply(text, { parse_mode: "HTML", link_preview_options: { is_disabled: true } });

function storeLink(id: number, name: string): string {
  const base = process.env.PUBLIC_URL?.replace(/\/$/, "");
  return base ? `<a href="${base}/stores/${id}">${escapeHtml(name)}</a>` : `<b>${escapeHtml(name)}</b>`;
}

function createBot(token: string) {
  const bot = new Bot(token);

  bot.use(async (ctx, next) => {
    if (!isAllowed(ctx)) {
      await ctx.reply(`Доступ закрыт. Твой chat id: ${ctx.chat?.id}. Добавь его в TELEGRAM_ALLOWED_IDS.`);
      return;
    }
    await next();
  });

  bot.command(["start", "help"], async (ctx) => {
    await getDb()
      .insert(tgChats)
      .values({ chatId: ctx.chat.id, username: ctx.from?.username ?? null })
      .onConflictDoNothing();
    await reply(ctx, HELP);
  });

  bot.command("list", async (ctx) => {
    const rows = await listStoresWithStats();
    if (!rows.length) return reply(ctx, "Пока пусто. Добавь магазин: /add store.com");
    const lines = rows.map(
      ({ store, revenue7d, revenue30d, orders7d }, i) =>
        `${i + 1}. ${storeLink(store.id, store.name)} — 7д: ${money(revenue7d, store.currency)} (${num(orders7d)} шт), 30д: ${money(revenue30d, store.currency)}${store.lastError ? " [ошибка]" : ""}`,
    );
    await reply(ctx, `<b>Магазины</b>\n${lines.join("\n")}`);
  });

  bot.command("add", async (ctx) => {
    const input = ctx.match.trim();
    if (!input) return reply(ctx, "Укажи домен: /add store.com");
    try {
      const store = await addStore(input);
      const dispatched = await dispatchScrape(store.domain);
      await reply(
        ctx,
        `Добавлен ${storeLink(store.id, store.name)}.\n` +
          (dispatched ? "Первый сбор данных уже запущен." : "Данные соберутся при следующем запуске по расписанию.") +
          "\nОценка продаж появится после второй проверки.",
      );
    } catch (e) {
      await reply(ctx, escapeHtml(e instanceof Error ? e.message : String(e)));
    }
  });

  bot.command("remove", async (ctx) => {
    const store = await getStoreByDomain(normalizeDomain(ctx.match));
    if (!store) return reply(ctx, "Такой магазин не отслеживается. Список: /list");
    await deleteStore(store.id);
    await reply(ctx, `Удалён ${escapeHtml(store.name)}`);
  });

  bot.command("top", async (ctx) => {
    const store = await getStoreByDomain(normalizeDomain(ctx.match));
    if (!store) return reply(ctx, "Укажи отслеживаемый домен: /top store.com (список: /list)");
    const [ranked, selling] = await Promise.all([topByRank(store.id, 10), topBySales(store.id, 7, 10)]);
    const parts = [`<b>${escapeHtml(store.name)}</b>`];
    parts.push(
      "\n<b>Бестселлеры (рейтинг магазина):</b>",
      ranked.length
        ? ranked.map((p) => `#${p.currentRank} ${escapeHtml(p.title)} — ${money(p.price, store.currency)}`).join("\n")
        : "нет данных",
    );
    parts.push(
      "\n<b>Топ продаж за 7 дней (оценка):</b>",
      selling.length
        ? selling.map((r, i) => `${i + 1}. ${escapeHtml(r.product.title)} — ${num(r.units)} шт, ${money(r.revenue, store.currency)}`).join("\n")
        : store.inventoryTracked ? "пока нет продаж" : "остатки скрыты, смотри рейтинг выше",
    );
    await reply(ctx, parts.join("\n"));
  });

  bot.command("report", async (ctx) => {
    const since = Date.now() - 864e5;
    const rows = (await recentEvents({ limit: 100 })).filter((r) => new Date(r.event.createdAt).getTime() > since);
    if (!rows.length) return reply(ctx, "За последние 24 часа событий нет.");
    const byStore = new Map<string, string[]>();
    for (const r of rows) byStore.set(r.storeName, [...(byStore.get(r.storeName) ?? []), r.event.message]);
    const text = [...byStore.entries()]
      .map(([name, msgs]) => `<b>${escapeHtml(name)}</b>\n${msgs.slice(0, 15).map((m) => `• ${escapeHtml(m)}`).join("\n")}`)
      .join("\n\n");
    await reply(ctx, text.slice(0, 4000));
  });

  bot.catch((err) => console.error("bot error", err.error));
  return bot;
}

let instance: Bot | null = null;

export function getBot(): Bot {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set");
  instance ??= createBot(token);
  return instance;
}
