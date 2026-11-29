import { getDb, sql } from "@dt/db";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Public deploy probe: schema + DB connectivity (no secrets). */
export async function GET() {
  const body: Record<string, unknown> = {
    ok: false,
    hasDatabaseUrl: Boolean(process.env.DATABASE_URL),
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
  };
  try {
    const db = getDb();
    const tables = await db.execute(sql`
      select table_name::text as name
      from information_schema.tables
      where table_schema = 'public'
        and table_name in ('stores', 'niches', 'review_snapshots', 'product_costs', 'store_candidates')
      order by 1
    `);
    const names = [...tables].map((r) => String((r as { name: string }).name));
    body.tables = names;
    body.ok = names.includes("stores") && names.includes("niches");
    body.missing = ["niches", "review_snapshots", "product_costs", "store_candidates"].filter((t) => !names.includes(t));
    return NextResponse.json(body, { status: body.ok ? 200 : 503 });
  } catch (err) {
    body.error = err instanceof Error ? err.message : String(err);
    return NextResponse.json(body, { status: 500 });
  }
}
