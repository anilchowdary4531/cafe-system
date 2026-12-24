-- Tiffzy Supplies Dynamic Promotional Banners
CREATE TABLE IF NOT EXISTS "supplies_banners" (
  "id" SERIAL NOT NULL,
  "title" TEXT NOT NULL,
  "subtitle" TEXT,
  "description" TEXT,
  "desktop_image_key" TEXT NOT NULL,
  "mobile_image_key" TEXT,
  "image_alt_text" TEXT,
  "linked_product_id" INTEGER,
  "linked_category_id" INTEGER,
  "linked_supplier_id" INTEGER,
  "cta_label" TEXT NOT NULL DEFAULT 'Shop Now',
  "cta_url" TEXT,
  "banner_type" TEXT NOT NULL DEFAULT 'GENERAL',
  "display_order" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "starts_at" TIMESTAMP(3),
  "ends_at" TIMESTAMP(3),
  "created_by_user_id" INTEGER,
  "updated_by_user_id" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "supplies_banners_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "supplies_banners_linked_product_id_fkey"
    FOREIGN KEY ("linked_product_id") REFERENCES "supply_products"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "supplies_banners_linked_category_id_fkey"
    FOREIGN KEY ("linked_category_id") REFERENCES "supply_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "supplies_banners_linked_supplier_id_fkey"
    FOREIGN KEY ("linked_supplier_id") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "supplies_banners_is_active_display_order_starts_at_ends_at_idx"
  ON "supplies_banners"("is_active", "display_order", "starts_at", "ends_at");
CREATE INDEX IF NOT EXISTS "supplies_banners_banner_type_idx" ON "supplies_banners"("banner_type");
CREATE INDEX IF NOT EXISTS "supplies_banners_linked_product_id_idx" ON "supplies_banners"("linked_product_id");
CREATE INDEX IF NOT EXISTS "supplies_banners_linked_category_id_idx" ON "supplies_banners"("linked_category_id");
CREATE INDEX IF NOT EXISTS "supplies_banners_linked_supplier_id_idx" ON "supplies_banners"("linked_supplier_id");
