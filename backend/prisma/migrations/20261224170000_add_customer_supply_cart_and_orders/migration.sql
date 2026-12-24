-- B2C + B2B Open Supplies Marketplace: Customer Supply Cart & Orders

CREATE TABLE IF NOT EXISTS "customer_supply_carts" (
  "id" SERIAL PRIMARY KEY,
  "customer_account_id" INTEGER NOT NULL UNIQUE REFERENCES "customer_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "customer_supply_cart_items" (
  "id" SERIAL PRIMARY KEY,
  "cart_id" INTEGER NOT NULL REFERENCES "customer_supply_carts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "product_id" INTEGER NOT NULL REFERENCES "supply_products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "quantity" DOUBLE PRECISION NOT NULL,
  "unit_price" DOUBLE PRECISION NOT NULL,
  "discount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "final_price" DOUBLE PRECISION NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_supply_cart_items_quantity_positive" CHECK ("quantity" > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "customer_supply_cart_items_cart_id_product_id_key"
  ON "customer_supply_cart_items" ("cart_id", "product_id");

CREATE TABLE IF NOT EXISTS "customer_supply_orders" (
  "id" SERIAL PRIMARY KEY,
  "order_no" TEXT NOT NULL UNIQUE,
  "customer_account_id" INTEGER NOT NULL REFERENCES "customer_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "supplier_id" INTEGER NOT NULL,
  "subtotal" DOUBLE PRECISION NOT NULL,
  "discount_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "tax_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "delivery_fee" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "total_amount" DOUBLE PRECISION NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PLACED',
  "payment_status" TEXT NOT NULL DEFAULT 'PENDING',
  "payment_mode" TEXT NOT NULL DEFAULT 'CASHFREE',
  "cashfree_order_id" TEXT,
  "delivery_address" TEXT,
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "customer_supply_orders_customer_account_id_created_at_idx"
  ON "customer_supply_orders" ("customer_account_id", "created_at");

CREATE INDEX IF NOT EXISTS "customer_supply_orders_supplier_id_status_created_at_idx"
  ON "customer_supply_orders" ("supplier_id", "status", "created_at");

CREATE TABLE IF NOT EXISTS "customer_supply_order_items" (
  "id" SERIAL PRIMARY KEY,
  "order_id" INTEGER NOT NULL REFERENCES "customer_supply_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "product_id" INTEGER REFERENCES "supply_products"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "product_name" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "quantity" DOUBLE PRECISION NOT NULL,
  "unit_price" DOUBLE PRECISION NOT NULL,
  "discount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "final_price" DOUBLE PRECISION NOT NULL,
  "total_price" DOUBLE PRECISION NOT NULL
);

CREATE INDEX IF NOT EXISTS "customer_supply_order_items_order_id_idx"
  ON "customer_supply_order_items" ("order_id");
