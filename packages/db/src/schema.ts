import {
  bigint,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/** A market segment; its economics defaults feed the unit-economics calculator. */
export const niches = pgTable("niches", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  keywords: jsonb("keywords").$type<string[]>().notNull().default([]),
  cac: doublePrecision("cac").notNull().default(15),
  paymentFeePct: doublePrecision("payment_fee_pct").notNull().default(2.9),
  paymentFeeFixed: doublePrecision("payment_fee_fixed").notNull().default(0.3),
  returnsPct: doublePrecision("returns_pct").notNull().default(3),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stores = pgTable("stores", {
  id: serial("id").primaryKey(),
  domain: text("domain").notNull().unique(),
  name: text("name").notNull(),
  nicheId: integer("niche_id").references(() => niches.id, { onDelete: "set null" }),
  currency: text("currency"),
  country: text("country"),
  theme: text("theme"),
  apps: jsonb("apps").$type<string[]>().notNull().default([]),
  adPixels: jsonb("ad_pixels").$type<string[]>().notNull().default([]),
  inventoryTracked: boolean("inventory_tracked").notNull().default(false),
  productsCount: integer("products_count").notNull().default(0),
  active: boolean("active").notNull().default(true),
  lastScrapedAt: timestamp("last_scraped_at", { withTimezone: true }),
  lastError: text("last_error"),
  addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
});

export const products = pgTable(
  "products",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    shopifyId: bigint("shopify_id", { mode: "number" }).notNull(),
    handle: text("handle").notNull(),
    title: text("title").notNull(),
    image: text("image"),
    productType: text("product_type"),
    vendor: text("vendor"),
    price: doublePrecision("price"),
    currentRank: integer("current_rank"),
    shopifyUpdatedAt: timestamp("shopify_updated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    removed: boolean("removed").notNull().default(false),
    reviewCount: integer("review_count"),
    rating: doublePrecision("rating"),
    reviewsCheckedAt: timestamp("reviews_checked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("products_store_shopify_idx").on(t.storeId, t.shopifyId),
    index("products_store_idx").on(t.storeId),
  ],
);

/** Current state of each variant; history lives in variant_snapshots (written only on change). */
export const variants = pgTable(
  "variants",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    shopifyId: bigint("shopify_id", { mode: "number" }).notNull().unique(),
    title: text("title").notNull(),
    price: doublePrecision("price"),
    compareAtPrice: doublePrecision("compare_at_price"),
    inventory: integer("inventory"),
    available: boolean("available").notNull().default(true),
  },
  (t) => [index("variants_product_idx").on(t.productId)],
);

export const variantSnapshots = pgTable(
  "variant_snapshots",
  {
    id: serial("id").primaryKey(),
    variantId: integer("variant_id").notNull().references(() => variants.id, { onDelete: "cascade" }),
    takenAt: timestamp("taken_at", { withTimezone: true }).notNull().defaultNow(),
    price: doublePrecision("price"),
    compareAtPrice: doublePrecision("compare_at_price"),
    inventory: integer("inventory"),
    available: boolean("available").notNull(),
  },
  (t) => [index("variant_snapshots_variant_idx").on(t.variantId, t.takenAt)],
);

export const bestsellerSnapshots = pgTable(
  "bestseller_snapshots",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    takenAt: timestamp("taken_at", { withTimezone: true }).notNull().defaultNow(),
    rank: integer("rank").notNull(),
  },
  (t) => [
    index("bestseller_store_idx").on(t.storeId, t.takenAt),
    index("bestseller_product_idx").on(t.productId, t.takenAt),
  ],
);

export const storeDailyStats = pgTable(
  "store_daily_stats",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    estOrders: integer("est_orders").notNull().default(0),
    estRevenue: doublePrecision("est_revenue").notNull().default(0),
    productsCount: integer("products_count").notNull().default(0),
    newProducts: integer("new_products").notNull().default(0),
    updatedProducts: integer("updated_products").notNull().default(0),
  },
  (t) => [uniqueIndex("store_daily_idx").on(t.storeId, t.date)],
);

export const productDailyStats = pgTable(
  "product_daily_stats",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    storeId: integer("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    unitsSold: integer("units_sold").notNull().default(0),
    revenue: doublePrecision("revenue").notNull().default(0),
  },
  (t) => [
    uniqueIndex("product_daily_idx").on(t.productId, t.date),
    index("product_daily_store_idx").on(t.storeId, t.date),
  ],
);

export type EventType = "new_product" | "top10" | "price_change" | "sales_spike" | "removed";

export const events = pgTable(
  "events",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    productId: integer("product_id").references(() => products.id, { onDelete: "cascade" }),
    type: text("type").$type<EventType>().notNull(),
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("events_created_idx").on(t.createdAt)],
);

/** Review count history, written only when the count or rating changes. */
export const reviewSnapshots = pgTable(
  "review_snapshots",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    takenAt: timestamp("taken_at", { withTimezone: true }).notNull().defaultNow(),
    reviewCount: integer("review_count").notNull(),
    rating: doublePrecision("rating"),
  },
  (t) => [index("review_snapshots_product_idx").on(t.productId, t.takenAt)],
);

export const productCosts = pgTable("product_costs", {
  productId: integer("product_id").primaryKey().references(() => products.id, { onDelete: "cascade" }),
  cogs: doublePrecision("cogs").notNull().default(0),
  shipping: doublePrecision("shipping").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type CandidateStatus = "new" | "added" | "ignored";

export const storeCandidates = pgTable(
  "store_candidates",
  {
    id: serial("id").primaryKey(),
    nicheId: integer("niche_id").notNull().references(() => niches.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    name: text("name").notNull(),
    currency: text("currency"),
    relevance: doublePrecision("relevance").notNull().default(0),
    productsCount: integer("products_count").notNull().default(0),
    medianPrice: doublePrecision("median_price"),
    oldestProductAt: timestamp("oldest_product_at", { withTimezone: true }),
    status: text("status").$type<CandidateStatus>().notNull().default("new"),
    foundAt: timestamp("found_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("store_candidates_niche_domain_idx").on(t.nicheId, t.domain)],
);

export const tgChats = pgTable("tg_chats", {
  chatId: bigint("chat_id", { mode: "number" }).primaryKey(),
  username: text("username"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Store = typeof stores.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Variant = typeof variants.$inferSelect;
export type StoreEvent = typeof events.$inferSelect;
export type Niche = typeof niches.$inferSelect;
export type StoreCandidate = typeof storeCandidates.$inferSelect;
