-- AlterTable
ALTER TABLE "kitchen_order_tickets"
ADD COLUMN IF NOT EXISTS "print_status" TEXT NOT NULL DEFAULT 'NOT_PRINTED';

-- CreateTable
CREATE TABLE IF NOT EXISTS "kot_print_logs" (
    "id" SERIAL NOT NULL,
    "restaurant_id" INTEGER NOT NULL,
    "kot_id" INTEGER NOT NULL,
    "printer_id" INTEGER,
    "printer_name" TEXT,
    "event_type" TEXT NOT NULL DEFAULT 'AUTO_PRINT',
    "status" TEXT NOT NULL DEFAULT 'SUCCESS',
    "error_message" TEXT,
    "attempt_number" INTEGER NOT NULL DEFAULT 1,
    "triggered_by_user_id" INTEGER,
    "triggered_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kot_print_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "kot_print_logs_restaurant_id_created_at_idx" ON "kot_print_logs"("restaurant_id", "created_at");
CREATE INDEX IF NOT EXISTS "kot_print_logs_kot_id_created_at_idx" ON "kot_print_logs"("kot_id", "created_at");

-- AddForeignKey
ALTER TABLE "kot_print_logs" ADD CONSTRAINT "kot_print_logs_kot_id_fkey" FOREIGN KEY ("kot_id") REFERENCES "kitchen_order_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "kot_print_logs" ADD CONSTRAINT "kot_print_logs_printer_id_fkey" FOREIGN KEY ("printer_id") REFERENCES "printers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
