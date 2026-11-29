import { allStoresBasic, listNiches, researchProducts, type ResearchSort } from "@dt/db";
import Link from "next/link";
import { Empty, ProductThumb, Section } from "@/components/ui";
import { ago, money, num } from "@/lib/format";

export const dynamic = "force-dynamic";

const SORTS: { value: ResearchSort; label: string }[] = [
  { value: "sales7d", label: "Выручка за 7 дней" },
  { value: "sales30d", label: "Выручка за 30 дней" },
  { value: "reviews30d", label: "Новые отзывы за 30 дней" },
  { value: "rank", label: "Место в бестселлерах" },
  { value: "newest", label: "Сначала новые" },
  { value: "price_asc", label: "Цена по возрастанию" },
  { value: "price_desc", label: "Цена по убыванию" },
];

type Search = Record<string, string | undefined>;

const optNum = (v?: string) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);

export default async function ResearchPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const sort = (SORTS.find((s) => s.value === sp.sort)?.value ?? "sales7d") as ResearchSort;
  const [stores, nicheRows, rows] = await Promise.all([
    allStoresBasic(),
    listNiches().catch(() => []),
    researchProducts({
      q: sp.q || undefined,
      storeId: optNum(sp.store),
      nicheId: optNum(sp.niche),
      newDays: optNum(sp.new),
      minPrice: optNum(sp.min),
      maxPrice: optNum(sp.max),
      sort,
      limit: 200,
    }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Поиск товаров</h1>
        <p className="text-sm text-zinc-400">Все товары всех конкурентов: ищи то, что продаётся, и новые запуски.</p>
      </div>

      <form className="card flex flex-wrap items-end gap-3" method="get">
        <label className="flex flex-col gap-1 text-xs text-zinc-400">
          Название
          <input name="q" defaultValue={sp.q} placeholder="hoodie" className="input w-48" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-400">
          Магазин
          <select name="store" defaultValue={sp.store ?? ""} className="input w-48">
            <option value="">Все</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        {nicheRows.length > 0 && (
          <label className="flex flex-col gap-1 text-xs text-zinc-400">
            Ниша
            <select name="niche" defaultValue={sp.niche ?? ""} className="input w-40">
              <option value="">Все</option>
              {nicheRows.map(({ niche }) => (
                <option key={niche.id} value={niche.id}>{niche.name}</option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1 text-xs text-zinc-400">
          Новые за
          <select name="new" defaultValue={sp.new ?? ""} className="input w-32">
            <option value="">любое время</option>
            <option value="3">3 дня</option>
            <option value="7">7 дней</option>
            <option value="30">30 дней</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-400">
          Цена от
          <input name="min" type="number" step="0.01" defaultValue={sp.min} className="input w-24" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-400">
          до
          <input name="max" type="number" step="0.01" defaultValue={sp.max} className="input w-24" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-400">
          Сортировка
          <select name="sort" defaultValue={sort} className="input w-52">
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <button className="btn">Найти</button>
      </form>

      <Section title={`Найдено: ${rows.length}`}>
        {rows.length === 0 ? (
          <Empty>Ничего не найдено. Добавь магазины на главной или ослабь фильтры.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Товар</th>
                  <th>Магазин</th>
                  <th className="text-right">Цена</th>
                  <th className="text-right">Ранг</th>
                  <th className="text-right">Продажи 7д</th>
                  <th className="text-right">Выручка 7д</th>
                  <th className="text-right">Выручка 30д</th>
                  <th className="text-right">Отзывы</th>
                  <th className="text-right">Рейтинг</th>
                  <th>Замечен</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.product.id}>
                    <td>
                      <Link href={`/products/${r.product.id}`} className="flex items-center gap-3 hover:text-emerald-400">
                        <ProductThumb src={r.product.image} alt={r.product.title} />
                        <span className="max-w-xs truncate">{r.product.title}</span>
                      </Link>
                    </td>
                    <td className="text-zinc-400">{r.storeName}</td>
                    <td className="text-right">{money(r.product.price, r.currency)}</td>
                    <td className="text-right">{r.product.currentRank ? `#${r.product.currentRank}` : "—"}</td>
                    <td className="text-right">{num(r.units7d)}</td>
                    <td className="text-right">{money(r.revenue7d, r.currency)}</td>
                    <td className="text-right">{money(r.revenue30d, r.currency)}</td>
                    <td className="text-right">
                      {num(r.product.reviewCount)}
                      {r.reviews30d > 0 && <div className="text-xs text-emerald-400">+{num(r.reviews30d)} за 30д</div>}
                    </td>
                    <td className="text-right">{r.product.rating != null ? r.product.rating.toFixed(1) : "—"}</td>
                    <td className="text-xs text-zinc-400">{ago(r.product.firstSeenAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
