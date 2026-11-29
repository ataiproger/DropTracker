import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

type Db = ReturnType<typeof drizzle<typeof schema>>;

const globalForDb = globalThis as unknown as { __dtDb?: Db; __dtSql?: postgres.Sql };

export function getDb(): Db {
  if (globalForDb.__dtDb) return globalForDb.__dtDb;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");
  // prepare:false is required by the Supabase transaction pooler (pgbouncer)
  const sql = postgres(url, { prepare: false, max: Number(process.env.DB_POOL_MAX ?? 5) });
  globalForDb.__dtSql = sql;
  globalForDb.__dtDb = drizzle(sql, { schema });
  return globalForDb.__dtDb;
}

/** Lets tests plug in another drizzle driver (e.g. PGlite) with the same schema. */
export function setDb(db: unknown) {
  globalForDb.__dtDb = db as Db;
}

export async function closeDb() {
  await globalForDb.__dtSql?.end();
  globalForDb.__dtSql = undefined;
  globalForDb.__dtDb = undefined;
}
