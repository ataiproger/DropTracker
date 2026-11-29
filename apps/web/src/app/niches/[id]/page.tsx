import {
  DEFAULT_REVIEW_RATE,
  listCandidates,
  nicheCostedProducts,
  nicheOverview,
  ordersFromReviews,
  researchProducts,
  unitEconomics,
} from "@dt/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { addCandidateAction, deleteNicheAction, ignoreCandidateAction, updateNicheAction } from "@/app/actions";
import { AddStoreForm } from "@/components/add-store-form";
import { BarsChart, RevenueChart } from "@/components/charts";
import { DiscoverButton } from "@/components/discover-button";
import { Empty, ProductThumb, Section, StatCard } from "@/components/ui";
import { UnitEconomics } from "@/components/unit-economics";
import { ago, money, num, shortDate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Overview = NonNullable<Awaited<ReturnType<typeof nicheOverview>>>;

const pct = (v: number | null | undefined, digits = 0) => (v == null ? "—" : `${(v * 100).toFixed(digits)}%`);

function signals(o: Overview): { tone: "good" | "bad" | "info"; text: string }[] {
  const out: { tone: "good" | "bad" | "info"; text: string }[] = [];
  const scraped = o.stores.filter((s) => s.store.lastScrapedAt).length;
  if (scraped < 5) out.push({ tone: "info", text: `В выборке ${scraped} магазин(ов) с данными. Для надёжного вывода нужно хотя бы 5–10 конкурентов.` });
  if (o.inventoryCoverage != null && o.inventoryCoverage < 0.5) {
    out.push({ tone: "info", text: `Остатки видны только у ${pct(o.inventoryCoverage)} магазинов, выручка занижена. Смотри на отзывы и рейтинг бестселлеров.` });
  }
  if (o.growthWoW != null) {
    if (o.growthWoW > 0.1) out.push({ tone: "good", text: `Выручка ниши растёт: ${pct(o.growthWoW)} к прошлой неделе.` });
    else if (o.growthWoW < -0.1) out.push({ tone: "bad", text: `Выручка ниши падает: ${pct(o.growthWoW)} к прошлой неделе.` });
  }
  // with one or two stores HHI is high by construction and says nothing about the market
  if (o.revenue30d > 0 && scraped >= 3) {
    const { hhi, top1Share } = o.concentration;
    if (hhi > 2500) out.push({ tone: "bad", text: `Рынок сконцентрирован: лидер держит ${pct(top1Share)} выручки (HHI ${hhi}). Отбить долю будет дорого.` });
    else if (hhi < 1500) out.push({ tone: "good", text: `Рынок раздроблен (HHI ${hhi}): нет явного монополиста, новичку проще зайти.` });
    else out.push({ tone: "info", text: `Умеренная концентрация (HHI ${hhi}), лидер держит ${pct(top1Share)} выручки.` });
  }
  if (o.discountShare > 0.5) out.push({ tone: "bad", text: `${pct(o.discountShare)} товаров продаются со скидкой: похоже на ценовую войну.` });
  if (o.reviews.newReviews30d > 0) out.push({ tone: "good", text: `За 30 дней у конкурентов появилось ${num(o.reviews.newReviews30d)} новых отзывов: спрос живой.` });
  return out;
}

export default async function NichePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const o = Number.isFinite(id) ? await nicheOverview(id) : null;
  if (!o) notFound();
  const { niche } = o;
  const cur = o.currency;
  const reviewRate = Number(process.env.REVIEW_RATE) || DEFAULT_REVIEW_RATE;

  const [top, costed, candidates] = await Promise.all([
    researchProducts({ nicheId: id, sort: "sales30d", limit: 15 }),
    nicheCostedProducts(id),
    listCandidates(id),
  ]);

  const chartData = o.series.map((d) => ({ date: shortDate(d.date), revenue: Math.round(d.revenue * 100) / 100, units: d.units }));
  const avgCogs = costed.length ? costed.reduce((s, c) => s + c.cogs, 0) / costed.length : null;
  const avgShipping = costed.length ? costed.reduce((s, c) => s + c.shipping, 0) / costed.length : null;
  const costedRows = costed
    .filter((c) => c.product.price != null)
    .map((c) => ({ ...c, econ: unitEconomics({ price: c.product.price!, cogs: c.cogs, shipping: c.shipping, ...niche }) }))
    .sort((a, b) => b.econ.profit - a.econ.profit);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/niches" className="text-xs text-zinc-500 hover:text-emerald-400">← Ниши</Link>
          <h1 className="text-2xl font-semibold">{niche.name}</h1>
          <p className="text-sm text-zinc-400">{niche.keywords.length ? niche.keywords.join(", ") : "ключевые слова не заданы"}</p>
        </div>
        <form action={deleteNicheAction}>
          <input type="hidden" name="id" value={niche.id} />
          <button className="btn-ghost text-rose-400">Удалить нишу</button>
        </form>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Выручка 30 дней"
          value={money(o.revenue30d, cur)}
          hint={o.growthWoW != null ? `${o.growthWoW >= 0 ? "+" : ""}${pct(o.growthWoW)} неделя к неделе` : "нужно 2 недели данных для роста"}
        />
        <StatCard label="Магазинов" value={num(o.stores.length)} hint={`остатки видны у ${pct(o.inventoryCoverage)}`} />
        <StatCard
          label="Медианная цена"
          value={money(o.prices.median, cur)}
          hint={o.prices.p25 != null ? `половина товаров ${money(o.prices.p25, cur)} – ${money(o.prices.p75, cur)}` : undefined}
        />
        <StatCard
          label="Доля лидера"
          value={pct(o.concentration.top1Share)}
          hint={`топ-3: ${pct(o.concentration.top3Share)} · HHI ${o.concentration.hhi}`}
        />
        <StatCard label="Новинок в неделю" value={o.newProductsPerWeek.toFixed(1)} hint="по всем магазинам ниши, среднее за 4 недели" />
        <StatCard label="Товаров со скидкой" value={pct(o.discountShare)} hint={o.avgDiscountDepth != null ? `средняя скидка ${pct(o.avgDiscountDepth)}` : undefined} />
        <StatCard
          label="Новых отзывов за 30 дней"
          value={num(o.reviews.newReviews30d)}
          hint={`≈ ${num(ordersFromReviews(o.reviews.newReviews30d, reviewRate))} заказов (грубая оценка, ${pct(reviewRate, 1)} оставляют отзыв)`}
        />
        <StatCard
          label="Средний рейтинг"
          value={o.reviews.avgRating != null ? o.reviews.avgRating.toFixed(2) : "—"}
          hint={`${num(o.reviews.totalReviews)} отзывов у ${num(o.reviews.productsWithReviews)} товаров`}
        />
      </div>

      <Section title="Сигналы">
        {(() => {
          const list = signals(o);
          if (!list.length) return <Empty>Сигналы появятся, когда накопятся данные по магазинам ниши.</Empty>;
          const cls = { good: "text-emerald-300", bad: "text-rose-300", info: "text-amber-200" };
          const mark = { good: "+", bad: "−", info: "!" };
          return (
            <ul className="flex flex-col gap-2 text-sm">
              {list.map((s) => (
                <li key={s.text} className={`flex gap-2 ${cls[s.tone]}`}>
                  <span className="w-4 shrink-0 text-center font-semibold">{mark[s.tone]}</span>
                  <span>{s.text}</span>
                </li>
              ))}
            </ul>
          );
        })()}
      </Section>

      <Section title="Выручка ниши по дням">
        {chartData.length ? <RevenueChart data={chartData} currency={cur ?? ""} /> : <Empty>Данные появятся после нескольких проверок магазинов ниши.</Empty>}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Магазины и доля рынка (30 дней)">
          {o.stores.length === 0 ? (
            <Empty>Добавь магазины в нишу ниже или найди конкурентов автоматически.</Empty>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Магазин</th>
                  <th className="text-right">Выручка 30д</th>
                  <th className="text-right">Доля</th>
                  <th className="text-right">Новинки 7д</th>
                </tr>
              </thead>
              <tbody>
                {o.stores.map(({ store, revenue30d, share, newProducts7d }) => (
                  <tr key={store.id}>
                    <td>
                      <Link href={`/stores/${store.id}`} className="hover:text-emerald-400">{store.name}</Link>
                      <div className="text-xs text-zinc-500">
                        {store.domain}
                        {!store.inventoryTracked && store.lastScrapedAt && " · остатки скрыты"}
                      </div>
                    </td>
                    <td className="text-right">{money(revenue30d, store.currency)}</td>
                    <td className="text-right">{pct(share)}</td>
                    <td className="text-right">{num(newProducts7d)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
        <Section title={`Распределение цен (${num(o.prices.count)} товаров)`}>
          {o.prices.buckets.length ? <BarsChart data={o.prices.buckets} label="Товаров" /> : <Empty>Нет товаров с ценой.</Empty>}
        </Section>
      </div>

      <Section title="Топ товаров ниши за 30 дней" action={<Link href={`/research?niche=${id}`} className="btn-ghost">Все товары ниши</Link>}>
        {top.length === 0 ? (
          <Empty>Нет товаров.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Товар</th>
                  <th>Магазин</th>
                  <th className="text-right">Цена</th>
                  <th className="text-right">Выручка 30д</th>
                  <th className="text-right">Отзывы</th>
                  <th className="text-right">+ за 30д</th>
                </tr>
              </thead>
              <tbody>
                {top.map((r) => (
                  <tr key={r.product.id}>
                    <td>
                      <Link href={`/products/${r.product.id}`} className="flex items-center gap-3 hover:text-emerald-400">
                        <ProductThumb src={r.product.image} alt={r.product.title} />
                        <span className="max-w-xs truncate">{r.product.title}</span>
                      </Link>
                    </td>
                    <td className="text-zinc-400">{r.storeName}</td>
                    <td className="text-right">{money(r.product.price, r.currency)}</td>
                    <td className="text-right">{money(r.revenue30d, r.currency)}</td>
                    <td className="text-right">{num(r.product.reviewCount)}</td>
                    <td className="text-right">{r.reviews30d ? `+${num(r.reviews30d)}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Юнит-экономика ниши">
        <p className="mb-4 text-sm text-zinc-400">
          Цена взята медианная по нише, закупка средняя по товарам, для которых ты её ввёл ({costed.length}). Закупку отдельного товара вводи на его странице.
        </p>
        <UnitEconomics
          price={Math.round((o.prices.median ?? 0) * 100) / 100}
          cogs={avgCogs != null ? Math.round(avgCogs * 100) / 100 : null}
          shipping={avgShipping != null ? Math.round(avgShipping * 100) / 100 : null}
          defaults={{ cac: niche.cac, paymentFeePct: niche.paymentFeePct, paymentFeeFixed: niche.paymentFeeFixed, returnsPct: niche.returnsPct }}
          currency={cur}
        />
        {costedRows.length > 0 && (
          <div className="mt-6 overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Товар</th>
                  <th className="text-right">Цена</th>
                  <th className="text-right">Закупка + доставка</th>
                  <th className="text-right">Прибыль с заказа</th>
                  <th className="text-right">Маржа</th>
                  <th className="text-right">ROAS безуб.</th>
                </tr>
              </thead>
              <tbody>
                {costedRows.map((c) => (
                  <tr key={c.product.id}>
                    <td>
                      <Link href={`/products/${c.product.id}`} className="hover:text-emerald-400">{c.product.title}</Link>
                      <div className="text-xs text-zinc-500">{c.storeName}</div>
                    </td>
                    <td className="text-right">{money(c.product.price, c.currency)}</td>
                    <td className="text-right">{money(c.cogs + c.shipping, c.currency)}</td>
                    <td className={`text-right ${c.econ.profit > 0 ? "text-emerald-400" : "text-rose-400"}`}>{money(c.econ.profit, c.currency)}</td>
                    <td className="text-right">{pct(c.econ.margin, 1)}</td>
                    <td className="text-right">{c.econ.breakEvenRoas != null ? c.econ.breakEvenRoas.toFixed(2) : "∞"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section
        title={`Кандидаты в конкуренты (${candidates.length})`}
        action={<DiscoverButton nicheId={id} disabled={!niche.keywords.length} />}
      >
        <div className="mb-4 max-w-xl">
          <AddStoreForm fixedNicheId={id} />
        </div>
        {candidates.length === 0 ? (
          <Empty>
            {niche.keywords.length
              ? "Новых кандидатов нет. Нажми «Найти конкурентов», чтобы поискать Shopify-магазины по ключевым словам ниши."
              : "Добавь ключевые слова в настройках ниши ниже, чтобы искать конкурентов автоматически."}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Магазин</th>
                  <th className="text-right">Релевантность</th>
                  <th className="text-right">Товаров</th>
                  <th className="text-right">Медианная цена</th>
                  <th>Первый товар</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {candidates.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <a href={`https://${c.domain}`} target="_blank" rel="noreferrer" className="hover:text-emerald-400">{c.name}</a>
                      <div className="text-xs text-zinc-500">{c.domain} · найден {ago(c.foundAt)}</div>
                    </td>
                    <td className="text-right">{pct(c.relevance)}</td>
                    <td className="text-right">{num(c.productsCount)}</td>
                    <td className="text-right">{money(c.medianPrice, c.currency)}</td>
                    <td className="text-xs text-zinc-400">{c.oldestProductAt ? ago(c.oldestProductAt) : "—"}</td>
                    <td>
                      <div className="flex justify-end gap-2">
                        <form action={addCandidateAction}>
                          <input type="hidden" name="id" value={c.id} />
                          <button className="btn-ghost text-emerald-400">Добавить</button>
                        </form>
                        <form action={ignoreCandidateAction}>
                          <input type="hidden" name="id" value={c.id} />
                          <button className="btn-ghost text-zinc-500">Скрыть</button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Настройки ниши">
        <form action={updateNicheAction} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="id" value={niche.id} />
          <label className="flex flex-col gap-1 text-xs text-zinc-400">
            Название
            <input name="name" defaultValue={niche.name} className="input w-48" />
          </label>
          <label className="flex min-w-64 flex-1 flex-col gap-1 text-xs text-zinc-400">
            Ключевые слова через запятую
            <input name="keywords" defaultValue={niche.keywords.join(", ")} className="input" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-zinc-400">
            CAC
            <input name="cac" defaultValue={niche.cac} inputMode="decimal" className="input w-20" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-zinc-400">
            Комиссия, %
            <input name="paymentFeePct" defaultValue={niche.paymentFeePct} inputMode="decimal" className="input w-20" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-zinc-400">
            Комиссия, фикс
            <input name="paymentFeeFixed" defaultValue={niche.paymentFeeFixed} inputMode="decimal" className="input w-20" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-zinc-400">
            Возвраты, %
            <input name="returnsPct" defaultValue={niche.returnsPct} inputMode="decimal" className="input w-20" />
          </label>
          <button className="btn">Сохранить</button>
        </form>
      </Section>
    </div>
  );
}
