-- 1. Safely deduplicate existing NEW_ORDER notifications for RESTAURANT recipients,
--    keeping the row with is_read = true first (if any), then lowest id.
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY restaurant_id, order_id, recipient_type, notification_type
      ORDER BY is_read DESC, id ASC
    ) AS rn
  FROM "notifications"
  WHERE notification_type = 'NEW_ORDER'
    AND recipient_type = 'RESTAURANT'
    AND order_id IS NOT NULL
    AND restaurant_id IS NOT NULL
)
DELETE FROM "notifications"
WHERE id IN (SELECT id FROM ranked WHERE rn > 1);

-- 2. Normalize canonical idempotency_key on existing NEW_ORDER RESTAURANT rows
UPDATE "notifications"
SET "idempotency_key" = 'new_order:restaurant:' || restaurant_id::text || ':order:' || order_id::text
WHERE notification_type = 'NEW_ORDER'
  AND recipient_type = 'RESTAURANT'
  AND order_id IS NOT NULL
  AND restaurant_id IS NOT NULL
  AND (
    "idempotency_key" IS NULL
    OR "idempotency_key" <> ('new_order:restaurant:' || restaurant_id::text || ':order:' || order_id::text)
  );

-- 3. Enforce uniqueness at PostgreSQL level for NEW_ORDER per (restaurant_id, order_id)
CREATE UNIQUE INDEX IF NOT EXISTS "notifications_unique_restaurant_new_order_idx"
ON "notifications" ("restaurant_id", "order_id", "recipient_type", "notification_type")
WHERE "order_id" IS NOT NULL
  AND "restaurant_id" IS NOT NULL
  AND "recipient_type" = 'RESTAURANT'
  AND "notification_type" = 'NEW_ORDER';
