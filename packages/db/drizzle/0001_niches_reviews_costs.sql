CREATE TABLE "niches" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"keywords" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cac" double precision DEFAULT 15 NOT NULL,
	"payment_fee_pct" double precision DEFAULT 2.9 NOT NULL,
	"payment_fee_fixed" double precision DEFAULT 0.3 NOT NULL,
	"returns_pct" double precision DEFAULT 3 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_costs" (
	"product_id" integer PRIMARY KEY NOT NULL,
	"cogs" double precision DEFAULT 0 NOT NULL,
	"shipping" double precision DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "review_snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL,
	"review_count" integer NOT NULL,
	"rating" double precision
);
--> statement-breakpoint
CREATE TABLE "store_candidates" (
	"id" serial PRIMARY KEY NOT NULL,
	"niche_id" integer NOT NULL,
	"domain" text NOT NULL,
	"name" text NOT NULL,
	"currency" text,
	"relevance" double precision DEFAULT 0 NOT NULL,
	"products_count" integer DEFAULT 0 NOT NULL,
	"median_price" double precision,
	"oldest_product_at" timestamp with time zone,
	"status" text DEFAULT 'new' NOT NULL,
	"found_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "review_count" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "rating" double precision;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "reviews_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "niche_id" integer;--> statement-breakpoint
ALTER TABLE "product_costs" ADD CONSTRAINT "product_costs_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_snapshots" ADD CONSTRAINT "review_snapshots_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_candidates" ADD CONSTRAINT "store_candidates_niche_id_niches_id_fk" FOREIGN KEY ("niche_id") REFERENCES "public"."niches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "review_snapshots_product_idx" ON "review_snapshots" USING btree ("product_id","taken_at");--> statement-breakpoint
CREATE UNIQUE INDEX "store_candidates_niche_domain_idx" ON "store_candidates" USING btree ("niche_id","domain");--> statement-breakpoint
ALTER TABLE "stores" ADD CONSTRAINT "stores_niche_id_niches_id_fk" FOREIGN KEY ("niche_id") REFERENCES "public"."niches"("id") ON DELETE set null ON UPDATE no action;