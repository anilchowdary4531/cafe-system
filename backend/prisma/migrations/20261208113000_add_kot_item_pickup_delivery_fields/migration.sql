-- Add server pickup (OUT_FOR_SERVICE) and delivery (DELIVERED) audit fields to kitchen_order_ticket_items
ALTER TABLE "kitchen_order_ticket_items"
ADD COLUMN IF NOT EXISTS "picked_up_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "picked_up_by_user_id" INTEGER,
ADD COLUMN IF NOT EXISTS "picked_up_by_name" TEXT,
ADD COLUMN IF NOT EXISTS "delivered_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "delivered_by_user_id" INTEGER,
ADD COLUMN IF NOT EXISTS "delivered_by_name" TEXT;
