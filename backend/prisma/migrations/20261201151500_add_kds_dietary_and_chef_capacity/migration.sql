-- Add Veg/Non-Veg dietary classification and configurable chef capacity with safe defaults
ALTER TABLE "users"
ADD COLUMN IF NOT EXISTS "max_active_items" INTEGER NOT NULL DEFAULT 10;

ALTER TABLE "menu_items"
ADD COLUMN IF NOT EXISTS "dietary_type" TEXT NOT NULL DEFAULT 'VEG';

ALTER TABLE "kitchen_order_ticket_items"
ADD COLUMN IF NOT EXISTS "dietary_type" TEXT NOT NULL DEFAULT 'VEG';
