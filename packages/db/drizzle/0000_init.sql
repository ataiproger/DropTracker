CREATE TABLE "bestseller_snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rank" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"product_id" integer,
	"type" text NOT NULL,
	"message" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_daily_stats" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"store_id" integer NOT NULL,
	"date" date NOT NULL,
	"units_sold" integer DEFAULT 0 NOT NULL,
	"revenue" double precision DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"shopify_id" bigint NOT NULL,
	"handle" text NOT NULL,
	"title" text NOT NULL,
	"image" text,
	"product_type" text,
	"vendor" text,
	"price" double precision,
	"current_rank" integer,
	"shopify_updated_at" timestamp with time zone,
	"created_at" timestamp with time zone,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_daily_stats" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"date" date NOT NULL,
	"est_orders" integer DEFAULT 0 NOT NULL,
	"est_revenue" double precision DEFAULT 0 NOT NULL,
	"products_count" integer DEFAULT 0 NOT NULL,
	"new_products" integer DEFAULT 0 NOT NULL,
	"updated_products" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stores" (
	"id" serial PRIMARY KEY NOT NULL,
	"domain" text NOT NULL,
	"name" text NOT NULL,
	"currency" text,
	"country" text,
	"theme" text,
	"apps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ad_pixels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"inventory_tracked" boolean DEFAULT false NOT NULL,
	"products_count" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"last_scraped_at" timestamp with time zone,
	"last_error" text,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stores_domain_unique" UNIQUE("domain")
);
--> statement-breakpoint
CREATE TABLE "tg_chats" (
	"chat_id" bigint PRIMARY KEY NOT NULL,
	"username" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "variant_snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"variant_id" integer NOT NULL,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL,
	"price" double precision,
	"compare_at_price" double precision,
	"inventory" integer,
	"available" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "variants" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"shopify_id" bigint NOT NULL,
	"title" text NOT NULL,
	"price" double precision,
	"compare_at_price" double precision,
	"inventory" integer,
	"available" boolean DEFAULT true NOT NULL,
	CONSTRAINT "variants_shopify_id_unique" UNIQUE("shopify_id")
);
--> statement-breakpoint
ALTER TABLE "bestseller_snapshots" ADD CONSTRAINT "bestseller_snapshots_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bestseller_snapshots" ADD CONSTRAINT "bestseller_snapshots_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_daily_stats" ADD CONSTRAINT "product_daily_stats_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_daily_stats" ADD CONSTRAINT "product_daily_stats_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_daily_stats" ADD CONSTRAINT "store_daily_stats_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variant_snapshots" ADD CONSTRAINT "variant_snapshots_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bestseller_store_idx" ON "bestseller_snapshots" USING btree ("store_id","taken_at");--> statement-breakpoint
CREATE INDEX "bestseller_product_idx" ON "bestseller_snapshots" USING btree ("product_id","taken_at");--> statement-breakpoint
CREATE INDEX "events_created_idx" ON "events" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "product_daily_idx" ON "product_daily_stats" USING btree ("product_id","date");--> statement-breakpoint
CREATE INDEX "product_daily_store_idx" ON "product_daily_stats" USING btree ("store_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "products_store_shopify_idx" ON "products" USING btree ("store_id","shopify_id");--> statement-breakpoint
CREATE INDEX "products_store_idx" ON "products" USING btree ("store_id");--> statement-breakpoint
CREATE UNIQUE INDEX "store_daily_idx" ON "store_daily_stats" USING btree ("store_id","date");--> statement-breakpoint
CREATE INDEX "variant_snapshots_variant_idx" ON "variant_snapshots" USING btree ("variant_id","taken_at");--> statement-breakpoint
CREATE INDEX "variants_product_idx" ON "variants" USING btree ("product_id");