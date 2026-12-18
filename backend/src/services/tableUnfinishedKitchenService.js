import { NOTIFICATION_TYPES, RECIPIENT_TYPES } from "../constants/notificationTypes.js";
import { createAndDispatchNotification } from "./notificationService.js";
import { logAuditEvent } from "./auditLogService.js";
import { syncParentOrderStatusFromKots } from "./kotService.js";

const TERMINAL_ITEM_STATUSES = new Set(["SERVED", "DELIVERED", "CANCELLED"]);
const TERMINAL_KOT_STATUSES = new Set(["SERVED", "DELIVERED", "CANCELLED", "ARCHIVED"]);
const TERMINAL_ORDER_STATUSES = new Set(["DELIVERED", "COMPLETED", "CANCELLED"]);
const ACTIVE_SESSION_STATUSES = new Set(["OPEN", "BILLING", "PAID"]);

/**
 * Compute pending minutes from item or KOT creation timestamp.
 */
function computePendingMinutes(createdAt, now = new Date()) {
  if (!createdAt) return 0;
  const ms = now.getTime() - new Date(createdAt).getTime();
  return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 60000)) : 0;
}

/**
 * Detect unfinished kitchen items (NEW, PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_SERVICE)
 * for a set of table sessions being closed/freed.
 */
export async function detectUnfinishedKitchenItemsForSessions({
  prisma,
  restaurantId,
  sessionIds = [],
  tableId = null,
  tableNo = null,
  now = new Date(),
}) {
  const rid = Number(restaurantId);
  const validSessionIds = (sessionIds || []).map((id) => Number(id)).filter(Boolean);
  if (!rid || validSessionIds.length === 0 || typeof prisma?.kitchenOrderTicket?.findMany !== "function") {
    return [];
  }

  const kots = await prisma.kitchenOrderTicket.findMany({
    where: {
      restaurantId: rid,
      status: { notIn: ["CANCELLED", "SERVED", "DELIVERED"] },
      OR: [
        { tableSessionId: { in: validSessionIds } },
        { order: { tableSessionId: { in: validSessionIds } } },
      ],
    },
    include: {
      items: true,
      order: {
        select: {
          id: true,
          orderNo: true,
          status: true,
          paymentStatus: true,
          tableSessionId: true,
        },
      },
    },
  }).catch(() => []);

  const unfinished = [];
  const seenItemIds = new Set();

  for (const kot of kots || []) {
    if (!kot?.id) continue;
    if (TERMINAL_KOT_STATUSES.has(String(kot.status || "").toUpperCase())) continue;

    const items = Array.isArray(kot.items) ? kot.items : [];
    for (const item of items) {
      if (!item?.id || seenItemIds.has(item.id)) continue;
      const itemStatus = String(item.status || kot.status || "PENDING").toUpperCase();
      if (TERMINAL_ITEM_STATUSES.has(itemStatus)) continue;

      seenItemIds.add(item.id);
      unfinished.push({
        kotItemId: item.id,
        kotId: kot.id,
        kotNo: kot.kotNo || `KOT-${kot.id}`,
        orderId: kot.orderId || kot.order?.id || null,
        orderNo: kot.order?.orderNo || (kot.orderId ? `ORD-${kot.orderId}` : null),
        tableId: tableId ? Number(tableId) : null,
        tableNo: kot.tableNo || tableNo || null,
        sessionId: kot.tableSessionId || kot.order?.tableSessionId || validSessionIds[0] || null,
        itemName: item.itemName || "Item",
        qty: Number(item.qty || 1),
        status: itemStatus,
        createdAt: item.createdAt || kot.createdAt || now,
        pendingMinutes: computePendingMinutes(item.createdAt || kot.createdAt, now),
        resolutionState: "UNRESOLVED",
      });
    }
  }

  return unfinished;
}

/**
 * Create and dispatch a deduplicated Owner notification when a table is freed
 * with unfinished kitchen items.
 */
export async function notifyOwnerOfUnfinishedKitchenItems({
  prisma,
  realtime = null,
  restaurantId,
  table,
  sessionIds = [],
  unfinishedItems = [],
  releasedBy = null,
  now = new Date(),
}) {
  const rid = Number(restaurantId);
  if (!rid || !table?.id || !Array.isArray(unfinishedItems) || unfinishedItems.length === 0) {
    return null;
  }

  const sortedSessions = [...new Set((sessionIds || []).map((id) => Number(id)).filter(Boolean))].sort((a, b) => a - b);
  const sessionKey = sortedSessions.length > 0 ? sortedSessions.join("_") : `t_${table.id}`;
  const idempotencyKey = `unfinished_kitchen:rest_${rid}:table_${table.id}:sess_${sessionKey}`;
  const totalCount = unfinishedItems.length;
  const tableLabel = table.tableNo || `#${table.id}`;
  const message = `Table ${tableLabel} has been marked FREE, but ${totalCount} kitchen item${totalCount === 1 ? " is" : "s are"} still unfinished.`;

  const notif = await createAndDispatchNotification({
    prisma,
    realtime,
    recipientType: RECIPIENT_TYPES.OWNER,
    recipientId: rid,
    restaurantId: rid,
    orderId: unfinishedItems[0]?.orderId || null,
    notificationType: NOTIFICATION_TYPES.UNFINISHED_KITCHEN_ITEMS_ALERT,
    title: `Unfinished Kitchen Items — Table ${tableLabel}`,
    message,
    data: {
      alertType: "UNFINISHED_KITCHEN_ITEMS",
      resolutionStatus: "UNRESOLVED",
      tableId: table.id,
      tableNo: tableLabel,
      sessionIds: sortedSessions,
      totalUnfinishedItems: totalCount,
      releasedAt: now.toISOString(),
      releasedBy: releasedBy || null,
      items: unfinishedItems,
    },
    idempotencyKey,
  }).catch((err) => {
    console.warn("[UnfinishedKitchen] Failed to dispatch owner notification:", err?.message);
    return null;
  });

  if (realtime?.io || realtime?.staff) {
    const evtPayload = {
      restaurantId: rid,
      notificationId: notif?.id || null,
      tableId: table.id,
      tableNo: tableLabel,
      sessionIds: sortedSessions,
      totalUnfinishedItems: totalCount,
      items: unfinishedItems,
      resolutionStatus: "UNRESOLVED",
    };
    realtime.io?.to?.(`restaurant_${rid}`)?.emit?.("kitchen:unfinished_items_alert", evtPayload);
    realtime.io?.to?.(`restaurant:${rid}`)?.emit?.("kitchen:unfinished_items_alert", evtPayload);
    realtime.staff?.to?.(`restaurant_${rid}`)?.emit?.("kitchen:unfinished_items_alert", evtPayload);
    realtime.staff?.to?.(`restaurant:${rid}`)?.emit?.("kitchen:unfinished_items_alert", evtPayload);
  }

  return notif;
}

/**
 * Resolve unfinished kitchen items from an Owner notification:
 * - KEEP_IN_KITCHEN: preserves item/KOT statuses, marks notification items as KEPT_IN_KITCHEN.
 * - REMOVE_FROM_KITCHEN: cancels selected items (and KOT if all items cancelled), records audit log,
 *   updates Kitchen KDS & Owner Panel via Socket.IO.
 */
export async function resolveUnfinishedKitchenItems({
  prisma,
  realtime = null,
  restaurantId,
  notificationId = null,
  itemIds = [],
  action,
  reason = null,
  actor = null,
  now = new Date(),
}) {
  const rid = Number(restaurantId);
  const normalizedAction = String(action || "").trim().toUpperCase();
  if (!rid || !["KEEP_IN_KITCHEN", "REMOVE_FROM_KITCHEN"].includes(normalizedAction)) {
    const err = new Error("Invalid resolution action. Must be KEEP_IN_KITCHEN or REMOVE_FROM_KITCHEN.");
    err.status = 400;
    err.code = "INVALID_RESOLUTION_ACTION";
    throw err;
  }

  const targetItemIds = [...new Set((itemIds || []).map((id) => Number(id)).filter(Boolean))];
  if (targetItemIds.length === 0 && !notificationId) {
    const err = new Error("At least one itemId or notificationId is required.");
    err.status = 400;
    err.code = "MISSING_RESOLUTION_TARGETS";
    throw err;
  }

  const actorUserId = Number(actor?.userId || actor?.id || 0) || null;
  const actorName = actor?.userName || actor?.name || "Owner";
  const actorRole = String(actor?.role || "OWNER").toUpperCase();
  const resolvedReason = String(reason || "").trim() || (
    normalizedAction === "REMOVE_FROM_KITCHEN"
      ? "Removed from kitchen after table was marked free"
      : "Kept in kitchen by owner after table was marked free"
  );

  let notification = null;
  if (notificationId && typeof prisma?.notification?.findFirst === "function") {
    notification = await prisma.notification.findFirst({
      where: {
        id: Number(notificationId),
        restaurantId: rid,
      },
    }).catch(() => null);
  }

  const effectiveItemIds = targetItemIds.length > 0
    ? targetItemIds
    : (Array.isArray(notification?.data?.items)
        ? notification.data.items.map((it) => Number(it.kotItemId)).filter(Boolean)
        : []);

  const updatedKots = [];
  const updatedOrders = [];
  let cancelledItemIds = [];

  if (normalizedAction === "REMOVE_FROM_KITCHEN" && effectiveItemIds.length > 0) {
    const runCancelTx = async (tx) => {
      // Atomic update: only cancel items that are not already SERVED/DELIVERED/CANCELLED
      if (typeof tx.kitchenOrderTicketItem?.updateMany === "function") {
        await tx.kitchenOrderTicketItem.updateMany({
          where: {
            id: { in: effectiveItemIds },
            status: { notIn: ["SERVED", "DELIVERED", "CANCELLED"] },
            kot: { restaurantId: rid },
          },
          data: { status: "CANCELLED" },
        });
      } else if (typeof tx.kitchenOrderTicketItem?.update === "function") {
        for (const id of effectiveItemIds) {
          await tx.kitchenOrderTicketItem.update({
            where: { id },
            data: { status: "CANCELLED" },
          }).catch(() => null);
        }
      }

      const affectedItems = typeof tx.kitchenOrderTicketItem?.findMany === "function"
        ? await tx.kitchenOrderTicketItem.findMany({
            where: { id: { in: effectiveItemIds } },
            select: { id: true, kotId: true, status: true },
          }).catch(() => [])
        : [];

      cancelledItemIds = affectedItems
        .filter((it) => String(it.status || "").toUpperCase() === "CANCELLED")
        .map((it) => it.id);

      const affectedKotIds = [...new Set(affectedItems.map((it) => Number(it.kotId)).filter(Boolean))];
      const affectedOrderIds = new Set();

      for (const kId of affectedKotIds) {
        const kot = await tx.kitchenOrderTicket.findUnique({
          where: { id: kId },
          include: { items: true, station: { include: { printer: true } } },
        });
        if (!kot || Number(kot.restaurantId) !== rid) continue;
        if (kot.orderId) affectedOrderIds.add(Number(kot.orderId));

        const items = Array.isArray(kot.items) ? kot.items : [];
        const activeItems = items.filter((it) => String(it.status || "").toUpperCase() !== "CANCELLED");

        let savedKot = kot;
        if (activeItems.length === 0) {
          savedKot = await tx.kitchenOrderTicket.update({
            where: { id: kId },
            data: {
              status: "CANCELLED",
              cancellationReason: resolvedReason,
              cancelledAt: now,
              cancelledByUserId: actorUserId,
              cancelledByName: actorName,
              cancelledByRole: actorRole,
            },
            include: { items: true, station: { include: { printer: true } } },
          });
        } else {
          let nextKotStatus = kot.status;
          if (activeItems.every((it) => it.status === "SERVED" || it.status === "DELIVERED")) {
            nextKotStatus = "SERVED";
          } else if (activeItems.every((it) => it.status === "READY" || it.status === "SERVED" || it.status === "DELIVERED")) {
            nextKotStatus = "READY";
          } else if (activeItems.some((it) => it.status === "PREPARING")) {
            nextKotStatus = "PREPARING";
          }
          if (nextKotStatus !== kot.status) {
            savedKot = await tx.kitchenOrderTicket.update({
              where: { id: kId },
              data: { status: nextKotStatus },
              include: { items: true, station: { include: { printer: true } } },
            });
          }
        }
        updatedKots.push(savedKot);
      }

      for (const ordId of affectedOrderIds) {
        const synced = await syncParentOrderStatusFromKots({ prisma: tx, orderId: ordId }).catch(() => null);
        if (synced) updatedOrders.push(synced);
      }
    };

    if (typeof prisma.$transaction === "function") {
      await prisma.$transaction(runCancelTx);
    } else {
      await runCancelTx(prisma);
    }
  }

  // Update Notification metadata & read state
  let updatedNotification = notification;
  if (notification && typeof prisma?.notification?.update === "function") {
    const existingData = notification.data && typeof notification.data === "object" ? notification.data : {};
    const existingItems = Array.isArray(existingData.items) ? existingData.items : [];
    const targetSet = new Set(effectiveItemIds);
    const nextItemState = normalizedAction === "REMOVE_FROM_KITCHEN" ? "CANCELLED" : "KEPT_IN_KITCHEN";

    const nextItems = existingItems.map((it) => {
      if (!targetSet.has(Number(it.kotItemId))) return it;
      return {
        ...it,
        status: normalizedAction === "REMOVE_FROM_KITCHEN" ? "CANCELLED" : it.status,
        resolutionState: nextItemState,
        resolvedAt: now.toISOString(),
        resolvedBy: actorName,
        resolutionReason: resolvedReason,
      };
    });

    const allResolved = nextItems.length === 0 || nextItems.every((it) => it.resolutionState && it.resolutionState !== "UNRESOLVED");
    updatedNotification = await prisma.notification.update({
      where: { id: notification.id },
      data: {
        isRead: allResolved ? true : notification.isRead,
        readAt: allResolved ? (notification.readAt || now) : notification.readAt,
        data: {
          ...existingData,
          resolutionStatus: allResolved ? "RESOLVED" : "PARTIALLY_RESOLVED",
          lastResolvedAt: now.toISOString(),
          lastResolvedBy: actorName,
          lastAction: normalizedAction,
          items: nextItems,
        },
      },
    }).catch(() => notification);
  }

  await logAuditEvent({
    prisma,
    restaurantId: rid,
    actor: { userId: actorUserId, userName: actorName, role: actorRole },
    action: normalizedAction === "REMOVE_FROM_KITCHEN"
      ? "UNFINISHED_KITCHEN_ITEMS_CANCELLED"
      : "UNFINISHED_KITCHEN_ITEMS_KEPT",
    entity: "KITCHEN_ORDER_TICKET_ITEM",
    entityId: effectiveItemIds.join(",") || String(notificationId || ""),
    details: {
      notificationId: notificationId ? Number(notificationId) : null,
      itemIds: effectiveItemIds,
      cancelledItemIds,
      action: normalizedAction,
      reason: resolvedReason,
    },
  }).catch(() => {});

  if (realtime?.io || realtime?.staff) {
    const targets = [realtime?.staff, realtime?.io].filter(Boolean);
    for (const target of targets) {
      for (const kot of updatedKots) {
        target.to(`restaurant_${rid}`).emit("kot:updated", kot);
        target.to(`restaurant:${rid}`).emit("kot:updated", kot);
        target.to(`restaurant_${rid}`).emit("kot:status_updated", kot);
        target.to(`restaurant:${rid}`).emit("kot:status_updated", kot);
      }
      for (const itemId of cancelledItemIds) {
        const kot = updatedKots.find((k) => (k.items || []).some((it) => it.id === itemId)) || null;
        const item = kot?.items?.find((it) => it.id === itemId) || { id: itemId, status: "CANCELLED" };
        target.to(`restaurant_${rid}`).emit("kot:item_updated", { kotId: kot?.id || null, itemId, status: "CANCELLED", kot, item });
        target.to(`restaurant:${rid}`).emit("kot:item_updated", { kotId: kot?.id || null, itemId, status: "CANCELLED", kot, item });
        target.to(`restaurant_${rid}`).emit("kitchen:item_status_updated", { kotId: kot?.id || null, itemId, status: "CANCELLED", kot, item });
        target.to(`restaurant:${rid}`).emit("kitchen:item_status_updated", { kotId: kot?.id || null, itemId, status: "CANCELLED", kot, item });
      }
      for (const ord of updatedOrders) {
        target.to(`restaurant_${rid}`).emit("order:updated", ord);
        target.to(`restaurant:${rid}`).emit("order:updated", ord);
        target.to(`restaurant_${rid}`).emit("order.status.updated", { orderId: ord.id, status: ord.status, order: ord });
        target.to(`restaurant:${rid}`).emit("order.status.updated", { orderId: ord.id, status: ord.status, order: ord });
      }
      target.to(`restaurant_${rid}`).emit("notification:updated", {
        restaurantId: rid,
        notificationId: updatedNotification?.id || notificationId || null,
        action: normalizedAction,
      });
      target.to(`restaurant:${rid}`).emit("notification:updated", {
        restaurantId: rid,
        notificationId: updatedNotification?.id || notificationId || null,
        action: normalizedAction,
      });
    }
  }

  return {
    ok: true,
    success: true,
    action: normalizedAction,
    itemIds: effectiveItemIds,
    cancelledItemIds,
    updatedKots,
    updatedOrders,
    notification: updatedNotification,
  };
}

/**
 * Audit non-terminal KOTs in the restaurant and classify them into:
 * - genuinelyActive: linked to an active TableSession or active non-table order
 * - closedSessionStale: linked to a CLOSED TableSession or terminal order
 * - orphanedOrDuplicate: missing order or duplicate idempotencyKey
 * Never mutates or deletes any record.
 */
export async function auditStaleKots({ prisma, restaurantId, now = new Date() }) {
  const rid = Number(restaurantId);
  if (!rid || typeof prisma?.kitchenOrderTicket?.findMany !== "function") {
    return {
      ok: true,
      summary: { totalOpenKots: 0, genuinelyActiveCount: 0, closedSessionStaleCount: 0, orphanedCount: 0 },
      genuinelyActive: [],
      closedSessionStale: [],
      orphanedOrDuplicate: [],
    };
  }

  const openKots = await prisma.kitchenOrderTicket.findMany({
    where: {
      restaurantId: rid,
      status: { in: ["NEW", "PENDING", "ACCEPTED", "PRINTED", "PRINT_FAILED", "PREPARING", "READY", "READY_ESTIMATED", "OUT_FOR_SERVICE"] },
    },
    include: {
      items: true,
      tableSession: { select: { id: true, status: true, tableId: true, tableNo: true, closedAt: true } },
      order: {
        select: {
          id: true,
          orderNo: true,
          status: true,
          paymentStatus: true,
          tableSessionId: true,
          tableSession: { select: { id: true, status: true, tableId: true, tableNo: true, closedAt: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  }).catch(() => []);

  const genuinelyActive = [];
  const closedSessionStale = [];
  const orphanedOrDuplicate = [];

  for (const kot of openKots || []) {
    const activeItems = (kot.items || []).filter((it) => !TERMINAL_ITEM_STATUSES.has(String(it.status || "").toUpperCase()));
    const session = kot.tableSession || kot.order?.tableSession || null;
    const sessionStatus = session ? String(session.status || "").toUpperCase() : null;
    const orderStatus = kot.order ? String(kot.order.status || "").toUpperCase() : null;

    const record = {
      kotId: kot.id,
      kotNo: kot.kotNo,
      orderId: kot.orderId,
      orderNo: kot.order?.orderNo || null,
      orderStatus,
      tableNo: kot.tableNo || session?.tableNo || null,
      sessionId: session?.id || null,
      sessionStatus,
      sessionClosedAt: session?.closedAt || null,
      kotStatus: kot.status,
      createdAt: kot.createdAt,
      ageMinutes: computePendingMinutes(kot.createdAt, now),
      unfinishedItemCount: activeItems.length,
      items: activeItems.map((it) => ({
        id: it.id,
        itemName: it.itemName,
        qty: it.qty,
        status: it.status,
      })),
    };

    if (!kot.order) {
      orphanedOrDuplicate.push(record);
    } else if ((sessionStatus && !ACTIVE_SESSION_STATUSES.has(sessionStatus)) || TERMINAL_ORDER_STATUSES.has(orderStatus)) {
      closedSessionStale.push(record);
    } else {
      genuinelyActive.push(record);
    }
  }

  return {
    ok: true,
    summary: {
      totalOpenKots: (openKots || []).length,
      genuinelyActiveCount: genuinelyActive.length,
      closedSessionStaleCount: closedSessionStale.length,
      orphanedCount: orphanedOrDuplicate.length,
    },
    genuinelyActive,
    closedSessionStale,
    orphanedOrDuplicate,
  };
}

/**
 * Safely reconcile selected stale KOTs after explicit owner confirmation.
 * Never deletes historical records.
 */
export async function reconcileStaleKots({
  prisma,
  realtime = null,
  restaurantId,
  kotIds = [],
  action = "CANCEL_STALE",
  confirm = false,
  reason = "Reconciled stale KOT from closed table session",
  actor = null,
  now = new Date(),
}) {
  const rid = Number(restaurantId);
  const ids = [...new Set((kotIds || []).map((id) => Number(id)).filter(Boolean))];
  if (!confirm) {
    const err = new Error("Explicit confirmation is required before reconciling stale KOTs.");
    err.status = 400;
    err.code = "CONFIRMATION_REQUIRED";
    throw err;
  }
  if (!rid || ids.length === 0) {
    const err = new Error("At least one KOT ID is required.");
    err.status = 400;
    err.code = "MISSING_KOT_IDS";
    throw err;
  }

  const kots = await prisma.kitchenOrderTicket.findMany({
    where: { id: { in: ids }, restaurantId: rid },
    include: { items: true },
  });

  const targetItemIds = [];
  for (const k of kots || []) {
    for (const it of k.items || []) {
      if (!TERMINAL_ITEM_STATUSES.has(String(it.status || "").toUpperCase())) {
        targetItemIds.push(it.id);
      }
    }
  }

  const resolutionAction = String(action).toUpperCase() === "KEEP_IN_KITCHEN"
    ? "KEEP_IN_KITCHEN"
    : "REMOVE_FROM_KITCHEN";

  return resolveUnfinishedKitchenItems({
    prisma,
    realtime,
    restaurantId: rid,
    itemIds: targetItemIds,
    action: resolutionAction,
    reason,
    actor,
    now,
  });
}
