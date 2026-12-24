-- Phase 2A: Retail Shop Product Catalogue & Multi-Shop Context

CREATE TABLE IF NOT EXISTS "shop_product_categories" (
  "id" SERIAL PRIMARY KEY,
  "name" TEXT NOT NULL UNIQUE,
  "slug" TEXT NOT NULL UNIQUE,
  "description" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "shop_product_categories_is_active_sort_order_idx"
  ON "shop_product_categories" ("is_active", "sort_order");

CREATE TABLE IF NOT EXISTS "shop_products" (
  "id" SERIAL PRIMARY KEY,
  "shop_id" INTEGER NOT NULL REFERENCES "merchant_shops"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "category_id" INTEGER REFERENCES "shop_product_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "product_name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "description" TEXT,
  "sku" TEXT NOT NULL,
  "brand" TEXT,
  "unit" TEXT NOT NULL DEFAULT 'PIECE',
  "selling_price" DOUBLE PRECISION NOT NULL,
  "mrp" DOUBLE PRECISION,
  "tax_rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "is_tax_inclusive" BOOLEAN NOT NULL DEFAULT true,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "is_deleted" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shop_products_selling_price_positive" CHECK ("selling_price" > 0),
  CONSTRAINT "shop_products_mrp_check" CHECK ("mrp" IS NULL OR "mrp" >= "selling_price")
);

CREATE UNIQUE INDEX IF NOT EXISTS "shop_products_shop_id_slug_key"
  ON "shop_products" ("shop_id", "slug");

CREATE UNIQUE INDEX IF NOT EXISTS "shop_products_shop_id_sku_key"
  ON "shop_products" ("shop_id", "sku");

CREATE INDEX IF NOT EXISTS "shop_products_shop_id_is_active_is_deleted_idx"
  ON "shop_products" ("shop_id", "is_active", "is_deleted");

CREATE INDEX IF NOT EXISTS "shop_products_category_id_is_active_idx"
  ON "shop_products" ("category_id", "is_active");

CREATE TABLE IF NOT EXISTS "shop_product_images" (
  "id" SERIAL PRIMARY KEY,
  "product_id" INTEGER NOT NULL REFERENCES "shop_products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "storage_key" TEXT NOT NULL,
  "mime_type" TEXT NOT NULL,
  "file_size" INTEGER NOT NULL,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "shop_product_images_product_id_sort_order_idx"
  ON "shop_product_images" ("product_id", "sort_order");

CREATE INDEX IF NOT EXISTS "shop_product_images_product_id_is_primary_idx"
  ON "shop_product_images" ("product_id", "is_primary");
