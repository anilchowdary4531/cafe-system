-- Add missing occupancy alert timestamp and acknowledger fields on table_sessions
ALTER TABLE "table_sessions"
  ADD COLUMN IF NOT EXISTS "occupancy_alert_triggered_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "occupancy_alert_acknowledged_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "occupancy_alert_acknowledged_by" TEXT;

-- Add missing kitchen assignment mode fields on restaurants
ALTER TABLE "restaurants"
  ADD COLUMN IF NOT EXISTS "kitchen_assignment_mode" TEXT NOT NULL DEFAULT 'DISPATCHER',
  ADD COLUMN IF NOT EXISTS "kitchen_self_pick_scope" TEXT NOT NULL DEFAULT 'ITEMS',
  ADD COLUMN IF NOT EXISTS "kitchen_quick_status_mode" BOOLEAN NOT NULL DEFAULT false;

-- Add missing notes and idempotency fields on kitchen_order_tickets
ALTER TABLE "kitchen_order_tickets"
  ADD COLUMN IF NOT EXISTS "notes" TEXT,
  ADD COLUMN IF NOT EXISTS "idempotency_key" TEXT,
  ADD COLUMN IF NOT EXISTS "client_operation_id" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "kitchen_order_tickets_idempotency_key_key"
  ON "kitchen_order_tickets"("idempotency_key");

CREATE UNIQUE INDEX IF NOT EXISTS "kitchen_order_tickets_client_operation_id_key"
  ON "kitchen_order_tickets"("client_operation_id");
