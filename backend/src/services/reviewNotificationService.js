import { NOTIFICATION_TYPES } from "../constants/notificationTypes.js";
import { createAndDispatchNotification } from "./notificationService.js";
import { getPhoneVariants, normalizePhone } from "./phoneService.js";

const GENTLE_REMINDER_DELAY_MS = 24 * 60 * 60 * 1000; // 24 hours after delivery

/**
 * Determine whether an order has at least one eligible (non-cancelled, menu-linked) item.
 */
async function orderHasReviewableItems(prisma, order) {
  if (!order || String(order.status || "").toUpperCase() !== "DELIVERED") return false;

  const items = await prisma.orderItem.findMany({
    where: { orderId: order.id },
    select: { id: true, menuItemId: true },
  });
  const linkedItems = items.filter((it) => Number(it.menuItemId || 0) > 0);
  if (linkedItems.length === 0) return false;

  const kotItems = await prisma.kitchenOrderTicketItem.findMany({
    where: { kot: { orderId: order.id } },
    select: { orderItemId: true, status: true },
  });

  if (kotItems.length === 0) return true;

  const kotByOrderItem = new Map();
  for (const ki of kotItems) {
    if (!ki.orderItemId) continue;
    const list = kotByOrderItem.get(ki.orderItemId) || [];
    list.push(String(ki.status || "").toUpperCase());
    kotByOrderItem.set(ki.orderItemId, list);
  }

  return linkedItems.some((it) => {
    const statuses = kotByOrderItem.get(it.id);
    if (!statuses || statuses.length === 0) return true;
    return statuses.some((s) => s !== "CANCELLED");
  });
}

/**
 * Resolve customer recipient ID for Notification table (prefers Customer.id on restaurant, falls back to CustomerAccount.id).
 */
async function resolveCustomerRecipient(prisma, order) {
  if (order.customerId) {
    return { recipientId: order.customerId, phone: normalizePhone(order.phone || "") };
  }
  const phone = normalizePhone(order.phone || "");
  if (!phone) return null;

  const customer = await prisma.customer.findFirst({
    where: {
      restaurantId: order.restaurantId,
      phone: { in: getPhoneVariants(phone) },
    },
    select: { id: true },
  });
  if (customer?.id) return { recipientId: customer.id, phone };

  const account = await prisma.customerAccount.findFirst({
    where: { phone: { in: getPhoneVariants(phone) } },
    select: { id: true },
  });
  if (account?.id) return { recipientId: account.id, phone };
  return null;
}

/**
 * Trigger the automatic review request when an eligible order reaches DELIVERED.
 * Uses a unique idempotencyKey so duplicate notifications are impossible.
 */
export async function triggerOrderDeliveredReviewRequest({ prisma, order, realtime } = {}) {
  try {
    if (!prisma || !order?.id) return { sent: false, reason: "INVALID_INPUT" };
    if (String(order.status || "").toUpperCase() !== "DELIVERED") {
      return { sent: false, reason: "ORDER_NOT_DELIVERED" };
    }

    const eligible = await orderHasReviewableItems(prisma, order);
    if (!eligible) return { sent: false, reason: "NO_ELIGIBLE_ITEMS" };

    const recipient = await resolveCustomerRecipient(prisma, order);
    if (!recipient?.recipientId) return { sent: false, reason: "NO_CUSTOMER_RECIPIENT" };

    const restaurant = order.restaurant?.name
      ? order.restaurant
      : await prisma.restaurant.findUnique({
          where: { id: order.restaurantId },
          select: { id: true, name: true },
        });

    const restaurantName = restaurant?.name || "the restaurant";
    const orderLabel = order.orderNo || `#${order.id}`;

    const res = await createAndDispatchNotification({
      prisma,
      realtime,
      recipientType: "CUSTOMER",
      recipientId: recipient.recipientId,
      orderId: order.id,
      restaurantId: order.restaurantId,
      notificationType: NOTIFICATION_TYPES.REVIEW_REMINDER,
      title: "How was your meal?",
      message: `Rate the dishes from your order ${orderLabel} at ${restaurantName}.`,
      data: {
        orderId: order.id,
        orderNo: order.orderNo,
        restaurantId: order.restaurantId,
        restaurantName,
        action: "OPEN_ORDER_REVIEW",
        deepLink: `tiffzy://order/${order.id}`,
      },
      idempotencyKey: `review_request:order:${order.id}`,
    });

    return { sent: Boolean(res?.id), notification: res };
  } catch (err) {
    console.warn("[reviewNotificationService] triggerOrderDeliveredReviewRequest warning:", err?.message);
    return { sent: false, reason: err?.message };
  }
}

/**
 * Send at most ONE gentle reminder for an eligible delivered order if the customer
 * has not yet submitted any review for it and enough time has elapsed.
 */
export async function sendGentleReviewReminderIfEligible({ prisma, orderId, customerPhone, realtime } = {}) {
  try {
    if (!prisma || !orderId) return { sent: false, reason: "INVALID_INPUT" };

    const order = await prisma.order.findUnique({
      where: { id: Number(orderId) },
      include: {
        restaurant: { select: { id: true, name: true } },
        reviews: { select: { id: true } },
      },
    });
    if (!order || String(order.status || "").toUpperCase() !== "DELIVERED") {
      return { sent: false, reason: "ORDER_NOT_DELIVERED" };
    }
    if (customerPhone && normalizePhone(order.phone) !== normalizePhone(customerPhone)) {
      return { sent: false, reason: "FORBIDDEN" };
    }
    if (order.reviews && order.reviews.length > 0) {
      return { sent: false, reason: "ALREADY_REVIEWED" };
    }

    const deliveredEvent = await prisma.orderStatusEvent.findFirst({
      where: { orderId: order.id, status: "DELIVERED" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    const deliveredAt = deliveredEvent?.createdAt || order.updatedAt;
    if (Date.now() - new Date(deliveredAt).getTime() < GENTLE_REMINDER_DELAY_MS) {
      return { sent: false, reason: "TOO_EARLY" };
    }

    const eligible = await orderHasReviewableItems(prisma, order);
    if (!eligible) return { sent: false, reason: "NO_ELIGIBLE_ITEMS" };

    const recipient = await resolveCustomerRecipient(prisma, order);
    if (!recipient?.recipientId) return { sent: false, reason: "NO_CUSTOMER_RECIPIENT" };

    const res = await createAndDispatchNotification({
      prisma,
      realtime,
      recipientType: "CUSTOMER",
      recipientId: recipient.recipientId,
      orderId: order.id,
      restaurantId: order.restaurantId,
      notificationType: NOTIFICATION_TYPES.REVIEW_REMINDER,
      title: "Quick reminder: Rate your order",
      message: `Share your feedback on order #${order.orderNo || order.id} from ${order.restaurant?.name || "Tiffzy"}.`,
      data: {
        orderId: order.id,
        orderNo: order.orderNo,
        restaurantId: order.restaurantId,
        restaurantName: order.restaurant?.name || "",
        action: "OPEN_ORDER_REVIEW",
        isReminder: true,
        deepLink: `tiffzy://order/${order.id}`,
      },
      idempotencyKey: `review_reminder:order:${order.id}`,
    });

    return { sent: Boolean(res?.id), notification: res };
  } catch (err) {
    console.warn("[reviewNotificationService] sendGentleReviewReminderIfEligible warning:", err?.message);
    return { sent: false, reason: err?.message };
  }
}
