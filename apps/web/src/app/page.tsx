import { listNiches, listStoresWithStats, recentEvents } from "@dt/db";
import Link from "next/link";
import { AddStoreForm } from "@/components/add-store-form";
import { Empty, EventList, Section, StatCard } from "@/components/ui";
import { ago, money, num } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function HomePage() {
  // niches is optional UI chrome: a missing migration must not take down the whole dashboard
  const [rows, events, niches] = await Promise.all([
    listStoresWithStats(),
    recentEvents({ limit: 15 }),
    listNiches()
      .then((rows) => rows.map(({ niche }) => ({ id: niche.id, name: niche.name })))
      .catch((err) => {
        console.error("listNiches failed", err);
        return [] as { id: number; name: string }[];
      }),
  ]);
  const nicheName = new Map(niches.map((n) => [n.id, n.name]));
  const totalRevenue7d = rows.reduce((s, r) => s + r.revenue7d, 0);
  const totalOrders7d = rows.reduce((s, r) => s + r.orders7d, 0);
  const totalNew7d = rows.reduce((s, r) => s + r.newProducts7d, 0);
  const mainCurrency = rows[0]?.store.currency ?? "USD";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Конкуренты</h1>
          <p className="text-sm text-zinc-400">Оценка выручки по изменению остатков, бестселлеры и новые товары.</p>
        </div>
        <div className="w-full max-w-md">
          <AddStoreForm niches={niches} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Магазинов" value={rows.length} />
        <StatCard label="Выручка за 7 дней" value={money(totalRevenue7d, mainCurrency)} hint="сумма по всем магазинам (оценка)" />
        <StatCard label="Продажи за 7 дней" value={`${num(totalOrders7d)} шт`} />
        <StatCard label="Новых товаров за 7 дней" value={num(totalNew7d)} />
      </div>

      <Section title="Отслеживаемые магазины">
        {rows.length === 0 ? (
          <Empty>Добавь первый магазин-конкурент через форму выше.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Магазин</th>
                  <th className="text-right">Выручка 7д</th>
                  <th className="text-right">Выручка 30д</th>
                  <th className="text-right">Продажи 7д</th>
                  <th className="text-right">Товаров</th>
                  <th className="text-right">Новые 7д</th>
                  <th>Обновлён</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ store, revenue7d, revenue30d, orders7d, newProducts7d }) => (
                  <tr key={store.id}>
                    <td>
                      <Link href={`/stores/${store.id}`} className="font-medium hover:text-emerald-400">
                        {store.name}
                      </Link>
                      <div className="text-xs text-zinc-500">
                        {store.domain}
                        {store.nicheId != null && ` · ${nicheName.get(store.nicheId) ?? ""}`}
                        {!store.inventoryTracked && store.lastScrapedAt && " · остатки скрыты"}
                      </div>
                    </td>
                    <td className="text-right">{money(revenue7d, store.currency)}</td>
                    <td className="text-right">{money(revenue30d, store.currency)}</td>
                    <td className="text-right">{num(orders7d)}</td>
                    <td className="text-right">{num(store.productsCount)}</td>
                    <td className="text-right">{num(newProducts7d)}</td>
                    <td className="text-xs text-zinc-400">
                      {store.lastError ? (
                        <span className="text-rose-400" title={store.lastError}>ошибка</span>
                      ) : store.lastScrapedAt ? (
                        ago(store.lastScrapedAt)
                      ) : (
                        <span className="text-amber-300">ожидает первого сбора</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Последние события" action={<Link href="/events" className="btn-ghost">Все события</Link>}>
        <EventList rows={events} />
      </Section>
    </div>
  );
}
