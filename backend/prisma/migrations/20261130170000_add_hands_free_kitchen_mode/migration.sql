-- AlterTable: Add Hands-Free Kitchen Mode configuration and durable KOT estimation timestamps
ALTER TABLE "restaurants"
ADD COLUMN IF NOT EXISTS "kitchen_hands_free_mode" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "kitchen_default_prep_minutes" INTEGER NOT NULL DEFAULT 15;

ALTER TABLE "kitchen_order_tickets"
ADD COLUMN IF NOT EXISTS "started_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "estimated_ready_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "estimated_ready_at_reached_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "readiness_source" TEXT;

CREATE INDEX IF NOT EXISTS "kitchen_order_tickets_restaurant_id_status_estimated_ready_at_idx"
ON "kitchen_order_tickets"("restaurant_id", "status", "estimated_ready_at");
