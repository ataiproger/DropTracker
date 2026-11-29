import { recentEvents } from "@dt/db";
import Link from "next/link";
import { EventList, Section } from "@/components/ui";
import { EVENT_LABELS } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const { type } = await searchParams;
  const validType = type && type in EVENT_LABELS ? type : undefined;
  const rows = await recentEvents({ type: validType, limit: 200 });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">События</h1>
      <div className="flex flex-wrap gap-2">
        <Link href="/events" className={`btn-ghost ${!validType ? "border-emerald-500 text-emerald-300" : ""}`}>Все</Link>
        {Object.entries(EVENT_LABELS).map(([key, meta]) => (
          <Link key={key} href={`/events?type=${key}`} className={`btn-ghost ${validType === key ? "border-emerald-500 text-emerald-300" : ""}`}>
            {meta.label}
          </Link>
        ))}
      </div>
      <Section title={`Последние ${rows.length}`}>
        <EventList rows={rows} />
      </Section>
    </div>
  );
}
