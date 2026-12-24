-- Tiffzy Retail Shop Management (Phase 1B: Onboarding, KYC & Super Admin Approval)
-- Safe, idempotent migration

CREATE TABLE IF NOT EXISTS "shop_categories" (
  "id" SERIAL NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "description" TEXT,
  "required_documents" JSONB,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shop_categories_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "shop_categories_name_key" ON "shop_categories"("name");
CREATE UNIQUE INDEX IF NOT EXISTS "shop_categories_slug_key" ON "shop_categories"("slug");
CREATE INDEX IF NOT EXISTS "shop_categories_is_active_sort_order_idx" ON "shop_categories"("is_active", "sort_order");

CREATE TABLE IF NOT EXISTS "merchant_shops" (
  "id" SERIAL NOT NULL,
  "owner_supplier_id" INTEGER,
  "owner_user_id" INTEGER,
  "owner_name" TEXT NOT NULL,
  "shop_name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "description" TEXT,
  "category_id" INTEGER NOT NULL,
  "contact_phone" TEXT NOT NULL,
  "contact_email" TEXT NOT NULL,
  "gst_number" TEXT,
  "business_registration_no" TEXT,
  "license_number" TEXT,
  "bank_account_number" TEXT,
  "bank_ifsc_code" TEXT,
  "bank_account_name" TEXT,
  "approval_status" TEXT NOT NULL DEFAULT 'DRAFT',
  "rejection_reason" TEXT,
  "suspension_reason" TEXT,
  "submitted_at" TIMESTAMP(3),
  "reviewed_by_user_id" INTEGER,
  "reviewed_at" TIMESTAMP(3),
  "is_active" BOOLEAN NOT NULL DEFAULT false,
  "client_request_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "merchant_shops_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "merchant_shops_single_owner_check" CHECK (
    ("owner_supplier_id" IS NOT NULL AND "owner_user_id" IS NULL) OR
    ("owner_supplier_id" IS NULL AND "owner_user_id" IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS "merchant_shops_slug_key" ON "merchant_shops"("slug");
CREATE UNIQUE INDEX IF NOT EXISTS "merchant_shops_client_request_id_key" ON "merchant_shops"("client_request_id");
CREATE INDEX IF NOT EXISTS "merchant_shops_owner_supplier_id_approval_status_idx" ON "merchant_shops"("owner_supplier_id", "approval_status");
CREATE INDEX IF NOT EXISTS "merchant_shops_owner_user_id_approval_status_idx" ON "merchant_shops"("owner_user_id", "approval_status");
CREATE INDEX IF NOT EXISTS "merchant_shops_approval_status_created_at_idx" ON "merchant_shops"("approval_status", "created_at");
CREATE INDEX IF NOT EXISTS "merchant_shops_category_id_idx" ON "merchant_shops"("category_id");

CREATE TABLE IF NOT EXISTS "shop_addresses" (
  "id" SERIAL NOT NULL,
  "shop_id" INTEGER NOT NULL,
  "branch_name" TEXT NOT NULL DEFAULT 'Main Branch',
  "address_line1" TEXT NOT NULL,
  "address_line2" TEXT,
  "city" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "country" TEXT NOT NULL DEFAULT 'India',
  "pincode" TEXT NOT NULL,
  "latitude" DOUBLE PRECISION NOT NULL,
  "longitude" DOUBLE PRECISION NOT NULL,
  "is_primary" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shop_addresses_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "shop_addresses_shop_id_is_primary_idx" ON "shop_addresses"("shop_id", "is_primary");

CREATE TABLE IF NOT EXISTS "shop_documents" (
  "id" SERIAL NOT NULL,
  "shop_id" INTEGER NOT NULL,
  "doc_type" TEXT NOT NULL,
  "file_name" TEXT NOT NULL,
  "storage_key" TEXT NOT NULL,
  "mime_type" TEXT NOT NULL,
  "file_size" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'UPLOADED',
  "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shop_documents_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "shop_documents_shop_id_doc_type_idx" ON "shop_documents"("shop_id", "doc_type");

CREATE TABLE IF NOT EXISTS "shop_approval_logs" (
  "id" SERIAL NOT NULL,
  "shop_id" INTEGER NOT NULL,
  "actor_user_id" INTEGER NOT NULL,
  "action" TEXT NOT NULL,
  "previous_status" TEXT,
  "new_status" TEXT NOT NULL,
  "reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shop_approval_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "shop_approval_logs_shop_id_created_at_idx" ON "shop_approval_logs"("shop_id", "created_at");

DO $$ BEGIN
  ALTER TABLE "merchant_shops" ADD CONSTRAINT "merchant_shops_owner_supplier_id_fkey" FOREIGN KEY ("owner_supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "merchant_shops" ADD CONSTRAINT "merchant_shops_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "merchant_shops" ADD CONSTRAINT "merchant_shops_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "shop_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "merchant_shops" ADD CONSTRAINT "merchant_shops_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "shop_addresses" ADD CONSTRAINT "shop_addresses_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "merchant_shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "shop_documents" ADD CONSTRAINT "shop_documents_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "merchant_shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "shop_approval_logs" ADD CONSTRAINT "shop_approval_logs_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "merchant_shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
