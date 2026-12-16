-- Add structured occupancy alert action and resolution fields to table_sessions
ALTER TABLE "table_sessions"
  ADD COLUMN IF NOT EXISTS "occupancy_alert_status" TEXT,
  ADD COLUMN IF NOT EXISTS "occupancy_alert_action" TEXT,
  ADD COLUMN IF NOT EXISTS "occupancy_alert_action_by_user_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "occupancy_alert_id" INTEGER;
