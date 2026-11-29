import { getProductDetails, recentEvents, windowStart } from "@dt/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HistoryChart } from "@/components/charts";
import { Empty, EventList, ProductThumb, Section, StatCard } from "@/components/ui";
import { ago, money, num, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";

type Details = NonNullable<Awaited<ReturnType<typeof getProductDetails>>>;

/** Snapshots are stored only on change, so carry each variant's last value forward. */
function buildStateSeries(history: Details["history"]) {
  const current = new Map<number, { price: number | null; inventory: number | null }>();
  const points: { t: string; price: number | null; inventory: number | null }[] = [];
  const byTime = new Map<number, Details["history"]>();
  for (const h of history) {
    const key = new Date(h.snap.takenAt).getTime();
    byTime.set(key, [...(byTime.get(key) ?? []), h]);
  }
  for (const [time, group] of [...byTime.entries()].sort((a, b) => a[0] - b[0])) {
    for (const { snap } of group) current.set(snap.variantId, { price: snap.price, inventory: snap.inventory });
    const values = [...current.values()];
    const prices = values.map((v) => v.price).filter((p): p is number => p != null);
    const invs = values.map((v) => v.inventory).filter((i): i is number => i != null);
    points.push({
      t: shortDate(new Date(time)),
      price: prices.length ? Math.min(...prices) : null,
      inventory: invs.length ? invs.reduce((s, i) => s + i, 0) : null,
    });
  }
  return points;
}

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const data = Number.isFinite(id) ? await getProductDetails(id) : null;
  if (!data) notFound();
  const { product, store, variants, history, ranks, daily } = data;
  const cur = store.currency;
  const events = await recentEvents({ productId: id, limit: 20 });

  const stateSeries = buildStateSeries(history);
  const rankSeries = ranks.map((r) => ({ t: shortDate(r.takenAt), rank: r.rank }));
  const salesSeries = daily.map((d) => ({ t: shortDate(d.date), units: d.unitsSold }));
  const d30 = windowStart(30);
  const last30 = daily.filter((d) => d.date >= d30);
  const units30 = last30.reduce((s, d) => s + d.unitsSold, 0);
  const revenue30 = last30.reduce((s, d) => s + d.revenue, 0);
  const hasInventory = stateSeries.some((p) => p.inventory != null);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start gap-4">
        <ProductThumb src={product.image} alt={product.title} />
        <div className="flex-1">
          <h1 className="text-2xl font-semibold">{product.title}</h1>
          <div className="mt-1 flex flex-wrap gap-x-4 text-sm text-zinc-400">
            <Link href={`/stores/${store.id}`} className="hover:text-emerald-400">{store.name}</Link>
            <a href={`https://${store.domain}/products/${product.handle}`} target="_blank" rel="noreferrer" className="hover:text-emerald-400">
              Открыть в магазине ↗
            </a>
            {product.productType && <span>{product.productType}</span>}
            {product.vendor && <span>{product.vendor}</span>}
          </div>
          {product.removed && <div className="mt-2 text-sm text-rose-400">Товар снят с продажи</div>}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Цена" value={money(product.price, cur)} />
        <StatCard label="Место в бестселлерах" value={product.currentRank ? `#${product.currentRank}` : "—"} />
        <StatCard label="Продажи 30 дней" value={`${num(units30)} шт`} hint={money(revenue30, cur)} />
        <StatCard label="В магазине с" value={product.createdAt ? new Date(product.createdAt).toLocaleDateString("ru-RU") : "?"} hint={`мы видим его ${ago(product.firstSeenAt)}`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Продажи по дням, шт">
          {salesSeries.length ? <HistoryChart data={salesSeries} lines={[{ key: "units", label: "Продано", color: "#10b981" }]} /> : <Empty>Продаж пока не зафиксировано.</Empty>}
        </Section>
        <Section title="Место в бестселлерах">
          {rankSeries.length ? <HistoryChart data={rankSeries} lines={[{ key: "rank", label: "Место", color: "#f59e0b" }]} reversed /> : <Empty>Товар не попадал в рейтинг.</Empty>}
        </Section>
        <Section title="История цены (минимальная по вариантам)">
          {stateSeries.length ? <HistoryChart data={stateSeries} lines={[{ key: "price", label: "Цена", color: "#a78bfa" }]} /> : <Empty>Нет истории.</Empty>}
        </Section>
        <Section title="Остатки (сумма по вариантам)">
          {hasInventory ? <HistoryChart data={stateSeries} lines={[{ key: "inventory", label: "Остаток", color: "#38bdf8" }]} /> : <Empty>Остатки скрыты или товар не входит в топ для проверки.</Empty>}
        </Section>
      </div>

      <Section title={`Варианты (${variants.length})`}>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Вариант</th>
                <th className="text-right">Цена</th>
                <th className="text-right">Старая цена</th>
                <th className="text-right">Остаток</th>
                <th>Наличие</th>
              </tr>
            </thead>
            <tbody>
              {variants.map((v) => (
                <tr key={v.id}>
                  <td>{v.title}</td>
                  <td className="text-right">{money(v.price, cur)}</td>
                  <td className="text-right text-zinc-500">{v.compareAtPrice ? money(v.compareAtPrice, cur) : "—"}</td>
                  <td className="text-right">{v.inventory ?? "—"}</td>
                  <td>{v.available ? <span className="text-emerald-400">есть</span> : <span className="text-zinc-500">нет</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="События товара">
        <EventList rows={events} showStore={false} />
      </Section>
    </div>
  );
}
