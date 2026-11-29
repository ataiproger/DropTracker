import { getStore, listNiches, newProducts, recentEvents, storeDailySeries, topByRank, topBySales, windowStart } from "@dt/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteStoreAction, refreshStoreAction, setStoreNicheAction } from "@/app/actions";
import { RevenueChart } from "@/components/charts";
import { Empty, EventList, ProductThumb, Section, StatCard } from "@/components/ui";
import { ago, money, num, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function StorePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const store = Number.isFinite(id) ? await getStore(id) : null;
  if (!store) notFound();

  const [series, ranked, selling, fresh, priceEvents, allEvents, nicheRows] = await Promise.all([
    storeDailySeries(id, 30),
    topByRank(id, 20),
    topBySales(id, 30, 20),
    newProducts(id, 14, 20),
    recentEvents({ storeId: id, type: "price_change", limit: 15 }),
    recentEvents({ storeId: id, limit: 20 }),
    listNiches().catch(() => []),
  ]);
  const cur = store.currency;
  const d7 = windowStart(7);
  const rev7 = series.filter((d) => d.date >= d7).reduce((s, d) => s + d.estRevenue, 0);
  const rev30 = series.reduce((s, d) => s + d.estRevenue, 0);
  const units30 = series.reduce((s, d) => s + d.estOrders, 0);
  const chartData = series.map((d) => ({ date: shortDate(d.date), revenue: Math.round(d.estRevenue * 100) / 100, units: d.estOrders }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{store.name}</h1>
          <a href={`https://${store.domain}`} target="_blank" rel="noreferrer" className="text-sm text-zinc-400 hover:text-emerald-400">
            {store.domain} ↗
          </a>
          <div className="mt-1 text-xs text-zinc-500">
            Обновлён {ago(store.lastScrapedAt)} · {store.country ?? "?"} · {cur ?? "?"}
          </div>
          {store.lastError && <div className="mt-2 text-sm text-rose-400">Ошибка последнего сбора: {store.lastError}</div>}
        </div>
        <div className="flex flex-wrap gap-2">
          <form action={setStoreNicheAction} className="flex gap-2">
            <input type="hidden" name="storeId" value={store.id} />
            <select name="nicheId" defaultValue={store.nicheId ?? ""} className="input w-44">
              <option value="">Без ниши</option>
              {nicheRows.map(({ niche }) => (
                <option key={niche.id} value={niche.id}>{niche.name}</option>
              ))}
            </select>
            <button className="btn-ghost">Сохранить нишу</button>
          </form>
          <form action={refreshStoreAction}>
            <input type="hidden" name="id" value={store.id} />
            <button className="btn-ghost">Обновить сейчас</button>
          </form>
          <form action={deleteStoreAction}>
            <input type="hidden" name="id" value={store.id} />
            <button className="btn-ghost text-rose-400">Удалить</button>
          </form>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Выручка 7 дней" value={money(rev7, cur)} hint="оценка" />
        <StatCard label="Выручка 30 дней" value={money(rev30, cur)} hint="оценка, ≈ месячный оборот" />
        <StatCard label="Продажи 30 дней" value={`${num(units30)} шт`} />
        <StatCard label="Товаров" value={num(store.productsCount)} />
      </div>

      {!store.inventoryTracked && store.lastScrapedAt && (
        <div className="card border-amber-500/30 text-sm text-amber-200">
          Магазин скрывает остатки, поэтому выручку посчитать нельзя. Ориентируйся на рейтинг бестселлеров и новые товары.
        </div>
      )}

      <Section title="Выручка и продажи по дням">
        {chartData.length ? <RevenueChart data={chartData} currency={cur ?? ""} /> : <Empty>Данные появятся после нескольких проверок.</Empty>}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Бестселлеры (рейтинг магазина)">
          <ProductTable rows={ranked.map((p) => ({ product: p, right: `#${p.currentRank}` }))} currency={cur} />
        </Section>
        <Section title="Топ по продажам за 30 дней">
          <ProductTable
            rows={selling.map((r) => ({ product: r.product, right: `${num(r.units)} шт · ${money(r.revenue, cur)}` }))}
            currency={cur}
            empty="Нужно минимум две проверки с открытыми остатками."
          />
        </Section>
        <Section title="Новые товары (14 дней)">
          <ProductTable rows={fresh.map((p) => ({ product: p, right: ago(p.firstSeenAt) }))} currency={cur} empty="Новых товаров не было." />
        </Section>
        <Section title="Изменения цен">
          <EventList rows={priceEvents} showStore={false} />
        </Section>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Section title="Тема">
          <p className="text-sm">{store.theme ?? "не определена"}</p>
        </Section>
        <Section title="Приложения">
          <Badges items={store.apps} empty="не найдены" />
        </Section>
        <Section title="Рекламные пиксели">
          <Badges items={store.adPixels} empty="не найдены" />
          {store.adPixels.length > 0 && <p className="mt-2 text-xs text-zinc-500">Пиксели значат, что магазин, скорее всего, крутит рекламу в этих сетях.</p>}
        </Section>
      </div>

      <Section title="События магазина">
        <EventList rows={allEvents} showStore={false} />
      </Section>
    </div>
  );
}

function Badges({ items, empty }: { items: string[]; empty: string }) {
  if (!items.length) return <p className="text-sm text-zinc-500">{empty}</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((i) => (
        <span key={i} className="badge">{i}</span>
      ))}
    </div>
  );
}

function ProductTable({
  rows,
  currency,
  empty = "Нет данных.",
}: {
  rows: { product: { id: number; title: string; image: string | null; price: number | null }; right: string }[];
  currency: string | null;
  empty?: string;
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="divide-y divide-zinc-800/60">
      {rows.map(({ product, right }) => (
        <li key={product.id} className="flex items-center gap-3 py-2">
          <ProductThumb src={product.image} alt={product.title} />
          <Link href={`/products/${product.id}`} className="flex-1 truncate text-sm hover:text-emerald-400">
            {product.title}
            <div className="text-xs text-zinc-500">{money(product.price, currency)}</div>
          </Link>
          <span className="shrink-0 text-sm text-zinc-300">{right}</span>
        </li>
      ))}
    </ul>
  );
}
