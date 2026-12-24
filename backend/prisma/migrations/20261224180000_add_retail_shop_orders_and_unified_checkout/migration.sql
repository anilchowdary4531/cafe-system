-- Unified Cart & Checkout: Retail ShopOrder, ShopOrderItem & Idempotency Keys

ALTER TABLE "customer_supply_orders"
  ADD COLUMN IF NOT EXISTS "client_request_id" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "customer_supply_orders_client_request_id_key"
  ON "customer_supply_orders" ("client_request_id");

CREATE TABLE IF NOT EXISTS "shop_orders" (
  "id" SERIAL PRIMARY KEY,
  "order_no" TEXT NOT NULL UNIQUE,
  "shop_id" INTEGER NOT NULL REFERENCES "merchant_shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "customer_account_id" INTEGER NOT NULL REFERENCES "customer_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "subtotal" DOUBLE PRECISION NOT NULL,
  "tax_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "delivery_fee" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "total_amount" DOUBLE PRECISION NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PLACED',
  "payment_status" TEXT NOT NULL DEFAULT 'PENDING',
  "payment_mode" TEXT NOT NULL DEFAULT 'CASH_ON_DELIVERY',
  "cashfree_order_id" TEXT,
  "client_request_id" TEXT UNIQUE,
  "delivery_address" TEXT NOT NULL,
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "shop_orders_customer_account_id_created_at_idx"
  ON "shop_orders" ("customer_account_id", "created_at");

CREATE INDEX IF NOT EXISTS "shop_orders_shop_id_status_created_at_idx"
  ON "shop_orders" ("shop_id", "status", "created_at");

CREATE TABLE IF NOT EXISTS "shop_order_items" (
  "id" SERIAL PRIMARY KEY,
  "order_id" INTEGER NOT NULL REFERENCES "shop_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "product_id" INTEGER REFERENCES "shop_products"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "product_name" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "quantity" DOUBLE PRECISION NOT NULL,
  "unit_price" DOUBLE PRECISION NOT NULL,
  "total_price" DOUBLE PRECISION NOT NULL
);

CREATE INDEX IF NOT EXISTS "shop_order_items_order_id_idx"
  ON "shop_order_items" ("order_id");
