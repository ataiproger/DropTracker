import { EVENT_LABELS, ago } from "@/lib/format";
import Link from "next/link";

export function StatCard({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="card">
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
      {hint && <div className="mt-1 text-xs text-zinc-500">{hint}</div>}
    </div>
  );
}

export function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="py-8 text-center text-sm text-zinc-500">{children}</div>;
}

export function ProductThumb({ src, alt }: { src: string | null; alt: string }) {
  if (!src) return <div className="h-10 w-10 shrink-0 rounded-md bg-zinc-800" />;
  const url = src.includes("cdn.shopify.com") ? `${src}${src.includes("?") ? "&" : "?"}width=80` : src;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} loading="lazy" className="h-10 w-10 shrink-0 rounded-md bg-zinc-800 object-cover" />;
}

interface EventRow {
  event: { id: number; type: string; message: string; createdAt: Date; productId: number | null };
  storeName: string;
}

export function EventList({ rows, showStore = true }: { rows: EventRow[]; showStore?: boolean }) {
  if (!rows.length) return <Empty>Событий пока нет — они появятся после второй проверки магазина.</Empty>;
  return (
    <ul className="divide-y divide-zinc-800/60">
      {rows.map(({ event, storeName }) => {
        const meta = EVENT_LABELS[event.type] ?? { label: event.type, cls: "bg-zinc-800" };
        const body = event.productId ? (
          <Link href={`/products/${event.productId}`} className="hover:underline">
            {event.message}
          </Link>
        ) : (
          event.message
        );
        return (
          <li key={event.id} className="flex items-start gap-3 py-2.5 text-sm">
            <span className={`badge shrink-0 ${meta.cls}`}>{meta.label}</span>
            <span className="flex-1">
              {showStore && <span className="text-zinc-500">{storeName}: </span>}
              {body}
            </span>
            <span className="shrink-0 text-xs text-zinc-500">{ago(event.createdAt)}</span>
          </li>
        );
      })}
    </ul>
  );
}
