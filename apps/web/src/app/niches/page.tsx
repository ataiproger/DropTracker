import { listNiches } from "@dt/db";
import Link from "next/link";
import { createNicheAction } from "@/app/actions";
import { Empty, Section } from "@/components/ui";
import { money, num } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function NichesPage() {
  let rows: Awaited<ReturnType<typeof listNiches>> = [];
  let schemaError: string | null = null;
  try {
    rows = await listNiches();
  } catch (err) {
    schemaError = err instanceof Error ? err.message : String(err);
  }
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Ниши</h1>
        <p className="text-sm text-zinc-400">
          Группируй конкурентов по нишам: сводная выручка, концентрация рынка, цены, отзывы и юнит-экономика.
        </p>
      </div>

      {schemaError && (
        <div className="card border-rose-500/40 text-sm text-rose-200">
          Таблицы ниш ещё нет в базе Vercel (`{schemaError}`). Нужно накатить миграцию
          `packages/db/drizzle/0001_niches_reviews_costs.sql` на тот же `DATABASE_URL`, что стоит в Environment Variables проекта.
        </div>
      )}

      <form action={createNicheAction} className="card flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-zinc-400">
          Название
          <input name="name" placeholder="Товары для собак" className="input w-56" required />
        </label>
        <label className="flex flex-1 flex-col gap-1 text-xs text-zinc-400">
          Ключевые слова через запятую (для поиска конкурентов и оценки релевантности)
          <input name="keywords" placeholder="dog bed, dog harness, pet grooming" className="input" />
        </label>
        <button className="btn">Создать нишу</button>
      </form>

      <Section title={`Ниши (${rows.length})`}>
        {rows.length === 0 ? (
          <Empty>Создай первую нишу, затем привяжи к ней магазины или найди конкурентов автоматически.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Ниша</th>
                  <th>Ключевые слова</th>
                  <th className="text-right">Магазинов</th>
                  <th className="text-right">Выручка 7д</th>
                  <th className="text-right">Выручка 30д</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ niche, storesCount, revenue7d, revenue30d, currency }) => (
                  <tr key={niche.id}>
                    <td>
                      <Link href={`/niches/${niche.id}`} className="font-medium hover:text-emerald-400">
                        {niche.name}
                      </Link>
                    </td>
                    <td className="max-w-md truncate text-xs text-zinc-400">{niche.keywords.join(", ") || "—"}</td>
                    <td className="text-right">{num(storesCount)}</td>
                    <td className="text-right">{money(revenue7d, currency)}</td>
                    <td className="text-right">{money(revenue30d, currency)}</td>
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
