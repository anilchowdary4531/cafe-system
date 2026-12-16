-- AlterTable: Add assigned_station_id to users for line-chef station scoping
ALTER TABLE "users"
ADD COLUMN IF NOT EXISTS "assigned_station_id" INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_assigned_station_id_fkey'
  ) THEN
    ALTER TABLE "users"
    ADD CONSTRAINT "users_assigned_station_id_fkey"
    FOREIGN KEY ("assigned_station_id") REFERENCES "kitchen_stations"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
