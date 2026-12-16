-- Add structured cancellation metadata to orders and kitchen_order_tickets
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "cancellation_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancelled_by_user_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "cancelled_by_name" TEXT,
  ADD COLUMN IF NOT EXISTS "cancelled_by_role" TEXT,
  ADD COLUMN IF NOT EXISTS "previous_status" TEXT;

ALTER TABLE "kitchen_order_tickets"
  ADD COLUMN IF NOT EXISTS "cancellation_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancelled_by_user_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "cancelled_by_name" TEXT,
  ADD COLUMN IF NOT EXISTS "cancelled_by_role" TEXT;
