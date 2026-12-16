import test from "node:test";
import assert from "node:assert/strict";
import { createAndDispatchNotification } from "../services/notificationService.js";
import { NOTIFICATION_TYPES, RECIPIENT_TYPES } from "../constants/notificationTypes.js";

test("NEW_ORDER notifications deduplicate across callers/retries while preserving distinct orders and events", async () => {
  const rows = [];
  const byKey = new Map();

  const mockPrisma = {
    notificationPreference: { findFirst: async () => null },
    notification: {
      findUnique: async ({ where }) => byKey.get(where.idempotencyKey) || null,
      findFirst: async ({ where }) =>
        rows.find(
          (r) =>
            r.restaurantId === where.restaurantId &&
            r.orderId === where.orderId &&
            r.notificationType === where.notificationType
        ) || null,
      create: async ({ data }) => {
        if (data.idempotencyKey && byKey.has(data.idempotencyKey)) {
          const err = new Error("Unique constraint failed on the fields: (`idempotency_key`)");
          err.code = "P2002";
          throw err;
        }
        const created = { id: rows.length + 1, isRead: false, createdAt: new Date(), ...data };
        rows.push(created);
        if (data.idempotencyKey) byKey.set(data.idempotencyKey, created);
        return created;
      },
    },
  };

  // 1. Order 1004 via socketServer key + customer route key -> only 1 DB row
  const first = await createAndDispatchNotification({
    prisma: mockPrisma,
    recipientType: RECIPIENT_TYPES.RESTAURANT,
    recipientId: 5,
    restaurantId: 5,
    orderId: 1004,
    notificationType: NOTIFICATION_TYPES.NEW_ORDER,
    title: "🔔 New Order Received!",
    message: "New order BH-1004",
    idempotencyKey: "staff_order_rest_1004",
  });

  const second = await createAndDispatchNotification({
    prisma: mockPrisma,
    recipientType: RECIPIENT_TYPES.RESTAURANT,
    recipientId: 5,
    restaurantId: 5,
    orderId: 1004,
    notificationType: NOTIFICATION_TYPES.NEW_ORDER,
    title: "🔔 New Order Received!",
    message: "New order #BH-1004",
    idempotencyKey: "cust_route_order_rest_1004",
  });

  assert.equal(first.id, second.id);
  assert.equal(first.idempotencyKey, "new_order:restaurant:5:order:1004");
  assert.equal(rows.length, 1);

  // 2. Different order (1005) -> independent notification
  const otherOrder = await createAndDispatchNotification({
    prisma: mockPrisma,
    recipientType: RECIPIENT_TYPES.RESTAURANT,
    recipientId: 5,
    restaurantId: 5,
    orderId: 1005,
    notificationType: NOTIFICATION_TYPES.NEW_ORDER,
    title: "🔔 New Order Received!",
    message: "New order BH-1005",
    idempotencyKey: "staff_order_rest_1005",
  });
  assert.notEqual(otherOrder.id, first.id);
  assert.equal(rows.length, 2);

  // 3. Different event type for same order (1004) -> preserved as separate event
  const delivered = await createAndDispatchNotification({
    prisma: mockPrisma,
    recipientType: RECIPIENT_TYPES.RESTAURANT,
    recipientId: 5,
    restaurantId: 5,
    orderId: 1004,
    notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
    title: "Order Delivered",
    message: "Order BH-1004 delivered",
    idempotencyKey: "order_delivered_5_1004",
  });
  assert.notEqual(delivered.id, first.id);
  assert.equal(rows.length, 3);
});
