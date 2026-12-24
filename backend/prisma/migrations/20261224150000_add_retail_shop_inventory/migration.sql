-- Phase 2B: Retail Shop Inventory & Immutable Transaction Ledger

CREATE TABLE IF NOT EXISTS "shop_inventories" (
  "id" SERIAL PRIMARY KEY,
  "shop_id" INTEGER NOT NULL REFERENCES "merchant_shops"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "product_id" INTEGER NOT NULL UNIQUE REFERENCES "shop_products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "quantity_on_hand" NUMERIC(12, 3) NOT NULL DEFAULT 0,
  "reserved_quantity" NUMERIC(12, 3) NOT NULL DEFAULT 0,
  "low_stock_threshold" NUMERIC(12, 3) NOT NULL DEFAULT 5,
  "is_available" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shop_inventories_non_negative_on_hand" CHECK ("quantity_on_hand" >= 0),
  CONSTRAINT "shop_inventories_non_negative_reserved" CHECK ("reserved_quantity" >= 0),
  CONSTRAINT "shop_inventories_reserved_lte_on_hand" CHECK ("reserved_quantity" <= "quantity_on_hand"),
  CONSTRAINT "shop_inventories_non_negative_threshold" CHECK ("low_stock_threshold" >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "shop_inventories_shop_id_product_id_key"
  ON "shop_inventories" ("shop_id", "product_id");

CREATE INDEX IF NOT EXISTS "shop_inventories_shop_id_is_available_idx"
  ON "shop_inventories" ("shop_id", "is_available");

CREATE INDEX IF NOT EXISTS "shop_inventories_shop_id_quantity_on_hand_idx"
  ON "shop_inventories" ("shop_id", "quantity_on_hand");

CREATE TABLE IF NOT EXISTS "shop_inventory_transactions" (
  "id" SERIAL PRIMARY KEY,
  "shop_id" INTEGER NOT NULL REFERENCES "merchant_shops"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "product_id" INTEGER NOT NULL REFERENCES "shop_products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "inventory_id" INTEGER NOT NULL REFERENCES "shop_inventories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "transaction_type" TEXT NOT NULL,
  "quantity" NUMERIC(12, 3) NOT NULL,
  "previous_quantity" NUMERIC(12, 3) NOT NULL,
  "new_quantity" NUMERIC(12, 3) NOT NULL,
  "reason" TEXT NOT NULL,
  "notes" TEXT,
  "performed_by_user_id" INTEGER,
  "actor_type" TEXT NOT NULL,
  "reference_id" TEXT,
  "client_request_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "shop_inventory_transactions_shop_product_client_req_key"
  ON "shop_inventory_transactions" ("shop_id", "product_id", "client_request_id");

CREATE INDEX IF NOT EXISTS "shop_inventory_transactions_shop_id_created_at_idx"
  ON "shop_inventory_transactions" ("shop_id", "created_at");

CREATE INDEX IF NOT EXISTS "shop_inventory_transactions_product_id_created_at_idx"
  ON "shop_inventory_transactions" ("product_id", "created_at");

CREATE INDEX IF NOT EXISTS "shop_inventory_transactions_inventory_id_created_at_idx"
  ON "shop_inventory_transactions" ("inventory_id", "created_at");
