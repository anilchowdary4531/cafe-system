-- AlterTable
ALTER TABLE "restaurants"
ADD COLUMN IF NOT EXISTS "kitchen_print_serving_mode" BOOLEAN NOT NULL DEFAULT false;
