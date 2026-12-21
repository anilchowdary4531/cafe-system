-- Tiffzy Customer Reviews, Star Ratings & Menu Rating Intelligence System
-- Safe, idempotent migration

ALTER TABLE "restaurants"
  ADD COLUMN IF NOT EXISTS "average_food_rating" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "total_reviews" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "menu_items"
  ADD COLUMN IF NOT EXISTS "rating_sum" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rating_1_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rating_2_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rating_3_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rating_4_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rating_5_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "last_reviewed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "canonical_item_key" TEXT;

CREATE TABLE IF NOT EXISTS "menu_item_reviews" (
  "id" SERIAL NOT NULL,
  "customer_id" INTEGER,
  "customer_account_id" INTEGER,
  "customer_phone" TEXT NOT NULL,
  "customer_name" TEXT,
  "restaurant_id" INTEGER NOT NULL,
  "menu_item_id" INTEGER NOT NULL,
  "order_id" INTEGER NOT NULL,
  "order_item_id" INTEGER NOT NULL,
  "food_rating" INTEGER NOT NULL,
  "packaging_rating" INTEGER,
  "delivery_rating" INTEGER,
  "title" TEXT,
  "description" TEXT,
  "is_verified_purchase" BOOLEAN NOT NULL DEFAULT true,
  "verification_status" TEXT NOT NULL DEFAULT 'VERIFIED',
  "moderation_status" TEXT NOT NULL DEFAULT 'PUBLISHED',
  "moderation_reason" TEXT,
  "moderated_by_user_id" INTEGER,
  "moderated_at" TIMESTAMP(3),
  "report_count" INTEGER NOT NULL DEFAULT 0,
  "edit_count" INTEGER NOT NULL DEFAULT 0,
  "last_edited_at" TIMESTAMP(3),
  "owner_reply" TEXT,
  "owner_replied_by_user_id" INTEGER,
  "owner_replied_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "menu_item_reviews_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "menu_item_reviews_food_rating_check" CHECK ("food_rating" >= 1 AND "food_rating" <= 5),
  CONSTRAINT "menu_item_reviews_packaging_rating_check" CHECK ("packaging_rating" IS NULL OR ("packaging_rating" >= 1 AND "packaging_rating" <= 5)),
  CONSTRAINT "menu_item_reviews_delivery_rating_check" CHECK ("delivery_rating" IS NULL OR ("delivery_rating" >= 1 AND "delivery_rating" <= 5))
);

CREATE UNIQUE INDEX IF NOT EXISTS "menu_item_reviews_order_item_id_key" ON "menu_item_reviews"("order_item_id");
CREATE INDEX IF NOT EXISTS "menu_item_reviews_restaurant_id_menu_item_id_moderation_status_created_at_idx" ON "menu_item_reviews"("restaurant_id", "menu_item_id", "moderation_status", "created_at");
CREATE INDEX IF NOT EXISTS "menu_item_reviews_restaurant_id_moderation_status_created_at_idx" ON "menu_item_reviews"("restaurant_id", "moderation_status", "created_at");
CREATE INDEX IF NOT EXISTS "menu_item_reviews_menu_item_id_moderation_status_food_rating_idx" ON "menu_item_reviews"("menu_item_id", "moderation_status", "food_rating");
CREATE INDEX IF NOT EXISTS "menu_item_reviews_customer_phone_created_at_idx" ON "menu_item_reviews"("customer_phone", "created_at");
CREATE INDEX IF NOT EXISTS "menu_item_reviews_order_id_idx" ON "menu_item_reviews"("order_id");
CREATE INDEX IF NOT EXISTS "menu_item_reviews_moderation_status_report_count_idx" ON "menu_item_reviews"("moderation_status", "report_count");

CREATE TABLE IF NOT EXISTS "review_images" (
  "id" SERIAL NOT NULL,
  "review_id" INTEGER NOT NULL,
  "storage_key" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "thumbnail_url" TEXT,
  "mime_type" TEXT NOT NULL,
  "file_size" INTEGER NOT NULL,
  "is_hidden" BOOLEAN NOT NULL DEFAULT false,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "review_images_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "review_images_review_id_idx" ON "review_images"("review_id");

CREATE TABLE IF NOT EXISTS "review_moderation_logs" (
  "id" SERIAL NOT NULL,
  "review_id" INTEGER NOT NULL,
  "admin_id" INTEGER NOT NULL,
  "actor_role" TEXT NOT NULL DEFAULT 'SUPER_ADMIN',
  "action" TEXT NOT NULL,
  "previous_status" TEXT,
  "new_status" TEXT,
  "reason" TEXT,
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "review_moderation_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "review_moderation_logs_review_id_created_at_idx" ON "review_moderation_logs"("review_id", "created_at");
CREATE INDEX IF NOT EXISTS "review_moderation_logs_admin_id_created_at_idx" ON "review_moderation_logs"("admin_id", "created_at");

CREATE TABLE IF NOT EXISTS "review_reports" (
  "id" SERIAL NOT NULL,
  "review_id" INTEGER NOT NULL,
  "reporter_type" TEXT NOT NULL,
  "reporter_id" INTEGER,
  "reporter_phone" TEXT,
  "restaurant_id" INTEGER,
  "reason" TEXT NOT NULL,
  "details" TEXT,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "review_reports_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "review_reports_review_id_status_idx" ON "review_reports"("review_id", "status");
CREATE INDEX IF NOT EXISTS "review_reports_restaurant_id_created_at_idx" ON "review_reports"("restaurant_id", "created_at");

-- Foreign keys (added safely)
DO $$ BEGIN
  ALTER TABLE "menu_item_reviews" ADD CONSTRAINT "menu_item_reviews_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "menu_item_reviews" ADD CONSTRAINT "menu_item_reviews_customer_account_id_fkey" FOREIGN KEY ("customer_account_id") REFERENCES "customer_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "menu_item_reviews" ADD CONSTRAINT "menu_item_reviews_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "menu_item_reviews" ADD CONSTRAINT "menu_item_reviews_menu_item_id_fkey" FOREIGN KEY ("menu_item_id") REFERENCES "menu_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "menu_item_reviews" ADD CONSTRAINT "menu_item_reviews_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "menu_item_reviews" ADD CONSTRAINT "menu_item_reviews_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "review_images" ADD CONSTRAINT "review_images_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "menu_item_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "review_moderation_logs" ADD CONSTRAINT "review_moderation_logs_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "menu_item_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "review_reports" ADD CONSTRAINT "review_reports_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "menu_item_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
