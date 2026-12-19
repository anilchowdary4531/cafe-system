import { NOTIFICATION_TYPES, RECIPIENT_TYPES } from "../constants/notificationTypes.js";
import { createAndDispatchNotification } from "./notificationService.js";
import { logAuditEvent } from "./auditLogService.js";

export const LONG_OCCUPANCY_THRESHOLD_MINUTES = 90;

const ACTIVE_SESSION_STATUSES = new Set(["OPEN", "BILLING", "PAID"]);

/**
 * Compute authoritative elapsed occupancy state for a TableSession.
 */
export function computeSessionOccupancyState(session, now = new Date()) {
  if (!session || !session.openedAt) {
    return {
      elapsedMinutes: 0,
      isLongOccupancy: false,
      isTriggered: false,
      isAcknowledged: false,
      isAlertActive: false,
      occupancyAlertTriggeredAt: null,
      occupancyAlertAcknowledgedAt: null,
      occupancyAlertAcknowledgedBy: null,
      occupancyAlertStatus: null,
      occupancyAlertAction: null,
      occupancyAlertActionByUserId: null,
      occupancyAlertId: null,
    };
  }

  const status = String(session.status || "").toUpperCase();
  if (!ACTIVE_SESSION_STATUSES.has(status)) {
    return {
      elapsedMinutes: 0,
      isLongOccupancy: false,
      isTriggered: Boolean(session.occupancyAlertTriggeredAt),
      isAcknowledged: Boolean(session.occupancyAlertAcknowledgedAt),
      isAlertActive: false,
      occupancyAlertTriggeredAt: session.occupancyAlertTriggeredAt || null,
      occupancyAlertAcknowledgedAt: session.occupancyAlertAcknowledgedAt || null,
      occupancyAlertAcknowledgedBy: session.occupancyAlertAcknowledgedBy || null,
      occupancyAlertStatus: session.occupancyAlertStatus || null,
      occupancyAlertAction: session.occupancyAlertAction || null,
      occupancyAlertActionByUserId: session.occupancyAlertActionByUserId || null,
      occupancyAlertId: session.occupancyAlertId || null,
    };
  }

  const openedMs = new Date(session.openedAt).getTime();
  const elapsedMs = Number.isFinite(openedMs) ? Math.max(0, now.getTime() - openedMs) : 0;
  const elapsedMinutes = Math.floor(elapsedMs / 60000);
  const isLongOccupancy = elapsedMinutes >= LONG_OCCUPANCY_THRESHOLD_MINUTES;
  const isAcknowledged =
    Boolean(session.occupancyAlertAcknowledgedAt) ||
    session.occupancyAlertStatus === "ACKNOWLEDGED" ||
    session.occupancyAlertStatus === "RESOLVED";
  const isTriggered = Boolean(session.occupancyAlertTriggeredAt);

  return {
    elapsedMinutes,
    isLongOccupancy,
    isTriggered,
    isAcknowledged,
    isAlertActive: isLongOccupancy && !isAcknowledged,
    occupancyAlertTriggeredAt: session.occupancyAlertTriggeredAt || null,
    occupancyAlertAcknowledgedAt: session.occupancyAlertAcknowledgedAt || null,
    occupancyAlertAcknowledgedBy: session.occupancyAlertAcknowledgedBy || null,
    occupancyAlertStatus: session.occupancyAlertStatus || (isLongOccupancy && !isAcknowledged ? "ACTIVE" : null),
    occupancyAlertAction: session.occupancyAlertAction || null,
    occupancyAlertActionByUserId: session.occupancyAlertActionByUserId || null,
    occupancyAlertId: session.occupancyAlertId || null,
  };
}

/**
 * Idempotently trigger 90-minute occupancy alerts and Owner notifications
 * for active table sessions that have reached or exceeded 90 minutes.
 */
export async function evaluateAndTriggerOccupancyAlerts({
  prisma,
  realtime = null,
  restaurantId,
  activeSessions = [],
  now = new Date(),
}) {
  if (!prisma || !restaurantId || !Array.isArray(activeSessions) || activeSessions.length === 0) {
    return;
  }

  const rid = Number(restaurantId);

  for (const session of activeSessions) {
    const state = computeSessionOccupancyState(session, now);
    if (!state.isLongOccupancy || state.isTriggered || state.isAcknowledged) {
      continue;
    }

    try {
      const claim = await prisma.tableSession.updateMany({
        where: {
          id: session.id,
          restaurantId: rid,
          status: { in: ["OPEN", "BILLING", "PAID"] },
          occupancyAlertTriggeredAt: null,
          occupancyAlertAcknowledgedAt: null,
        },
        data: {
          occupancyAlertTriggeredAt: now,
          occupancyAlertStatus: "ACTIVE",
        },
      });

      if (claim?.count === 1) {
        session.occupancyAlertTriggeredAt = now;
        session.occupancyAlertStatus = "ACTIVE";

        const tableLabel = session.tableNo || `#${session.tableId}`;
        const notif = await createAndDispatchNotification({
          prisma,
          realtime,
          recipientType: RECIPIENT_TYPES.OWNER,
          recipientId: rid,
          restaurantId: rid,
          notificationType: NOTIFICATION_TYPES.LONG_OCCUPANCY_ALERT,
          title: "Long Occupancy Alert",
          message: `Long Occupancy Alert: Table ${tableLabel} has been occupied for more than 90 minutes. Please check the table.`,
          data: {
            tableId: session.tableId,
            tableNo: session.tableNo,
            sessionId: session.id,
            elapsedMinutes: state.elapsedMinutes,
            openedAt: session.openedAt,
          },
          idempotencyKey: `long_occupancy:restaurant:${rid}:session:${session.id}`,
        }).catch((err) => {
          console.error("[OccupancyAlert] Notification dispatch failed:", err?.message || err);
          return null;
        });

        if (notif?.id) {
          session.occupancyAlertId = notif.id;
          await prisma.tableSession.update({
            where: { id: session.id },
            data: { occupancyAlertId: notif.id },
          }).catch(() => {});
        }

        if (realtime?.io || realtime?.staff) {
          const payload = {
            restaurantId: rid,
            tableId: session.tableId,
            id: session.tableId,
            tableNo: session.tableNo,
            sessionId: session.id,
            status: session.status,
            openedAt: session.openedAt,
            occupancyAlertTriggeredAt: session.occupancyAlertTriggeredAt,
            occupancyAlertAcknowledgedAt: null,
            occupancyAlertAcknowledgedBy: null,
            occupancyAlertStatus: "ACTIVE",
            occupancyAlertAction: null,
            occupancyAlertId: session.occupancyAlertId || null,
            occupancyAlertActive: true,
            updatedAt: now.toISOString(),
          };
          realtime.io?.to?.(`restaurant_${rid}`)?.emit?.("table:session_updated", payload);
          realtime.io?.to?.(`restaurant:${rid}`)?.emit?.("table:session_updated", payload);
          realtime.staff?.to?.(`restaurant_${rid}`)?.emit?.("table:session_updated", payload);
          realtime.staff?.to?.(`restaurant:${rid}`)?.emit?.("table:session_updated", payload);
        }
      } else {
        const freshSession = await prisma.tableSession.findUnique({
          where: { id: session.id },
          select: {
            occupancyAlertTriggeredAt: true,
            occupancyAlertAcknowledgedAt: true,
            occupancyAlertAcknowledgedBy: true,
            occupancyAlertStatus: true,
            occupancyAlertAction: true,
            occupancyAlertActionByUserId: true,
            occupancyAlertId: true,
          },
        }).catch(() => null);
        if (freshSession) {
          Object.assign(session, freshSession);
        }
      }
    } catch (err) {
      console.error("[OccupancyAlert] Failed to claim occupancy alert:", err?.message || err);
    }
  }
}

/**
 * Acknowledge / clear an active 90-minute occupancy alert without closing the session
 * or changing the table's OCCUPIED status or resetting its timer.
 */
export async function acknowledgeTableOccupancyAlert({
  prisma,
  realtime = null,
  restaurantId,
  tableId = null,
  sessionId = null,
  actorUserId = null,
  actorName = "Owner",
  action = "CONTINUE_TABLE",
  now = new Date(),
}) {
  const rid = Number(restaurantId);
  const tid = tableId ? Number(tableId) : null;
  const sid = sessionId ? Number(sessionId) : null;
  const resolvedAction = String(action || "CONTINUE_TABLE").toUpperCase() === "FREE_TABLE"
    ? "FREE_TABLE"
    : "CONTINUE_TABLE";
  const alertStatus = resolvedAction === "FREE_TABLE" ? "RESOLVED" : "ACKNOWLEDGED";

  const where = sid
    ? { id: sid, restaurantId: rid, status: { in: ["OPEN", "BILLING", "PAID"] } }
    : { restaurantId: rid, tableId: tid, status: { in: ["OPEN", "BILLING", "PAID"] } };

  let session = await prisma.tableSession.findFirst({
    where,
    orderBy: { openedAt: "desc" },
  });

  // Fallback for occupied tables whose active orders were created without a TableSession record
  if (!session && tid && prisma.diningTable && prisma.order) {
    const diningTable = await prisma.diningTable.findFirst({
      where: { id: tid, restaurantId: rid },
    });
    if (diningTable) {
      const activeOrders = diningTable.tableNo
        ? await prisma.order.findMany({
            where: {
              restaurantId: rid,
              tableNo: diningTable.tableNo,
              status: {
                in: [
                  "PLACED",
                  "ACCEPTED",
                  "PREPARING",
                  "READY",
                  "PARTIALLY_DELIVERED",
                  "SERVED",
                  "DELIVERED",
                  "COMPLETED",
                  "PAYMENT_PENDING",
                ],
              },
              tableSessionId: null,
            },
            orderBy: { createdAt: "asc" },
          })
        : [];

      if (diningTable.isOccupied || activeOrders.length > 0) {
        const earliestAt = activeOrders[0]?.createdAt ? new Date(activeOrders[0].createdAt) : now;
        const subtotal = activeOrders.reduce((s, o) => s + Number(o?.total || 0), 0);
        session = await prisma.$transaction(async (tx) => {
          const created = await tx.tableSession.create({
            data: {
              restaurantId: rid,
              tableId: tid,
              tableNo: diningTable.tableNo,
              status: "OPEN",
              waiterId: diningTable.assignedWaiterId || null,
              waiterName: diningTable.assignedWaiterName || null,
              subtotal,
              total: subtotal,
              openedAt: earliestAt,
            },
          });
          if (activeOrders.length > 0) {
            await tx.order.updateMany({
              where: { id: { in: activeOrders.map((o) => o.id) } },
              data: { tableSessionId: created.id },
            });
          }
          return created;
        });
      }
    }
  }

  if (!session) {
    return { ok: false, statusCode: 404, message: "No active table session found." };
  }

  const alreadyAcknowledged = Boolean(session.occupancyAlertAcknowledgedAt);
  const ackAt = session.occupancyAlertAcknowledgedAt || now;
  const triggeredAt = session.occupancyAlertTriggeredAt || now;
  const resolvedActorId = actorUserId ? Number(actorUserId) : (session.occupancyAlertActionByUserId || null);
  const resolvedActorName = session.occupancyAlertAcknowledgedBy || actorName || "Owner";

  const updated = await prisma.tableSession.update({
    where: { id: session.id },
    data: {
      occupancyAlertTriggeredAt: triggeredAt,
      occupancyAlertAcknowledgedAt: ackAt,
      occupancyAlertAcknowledgedBy: resolvedActorName,
      occupancyAlertStatus: session.occupancyAlertStatus === "RESOLVED" ? "RESOLVED" : alertStatus,
      occupancyAlertAction: session.occupancyAlertAction || resolvedAction,
      occupancyAlertActionByUserId: resolvedActorId,
    },
  });

  // Mark corresponding LONG_OCCUPANCY_ALERT notification as read/acknowledged without deleting history
  const idemKey = `long_occupancy:restaurant:${rid}:session:${session.id}`;
  if (prisma.notification?.updateMany) {
    await prisma.notification.updateMany({
      where: {
        restaurantId: rid,
        idempotencyKey: idemKey,
        isRead: false,
      },
      data: {
        isRead: true,
        readAt: ackAt,
      },
    }).catch(() => {});
  }

  if (!alreadyAcknowledged && prisma.auditLog) {
    await logAuditEvent({
      prisma,
      restaurantId: rid,
      actor: { userId: resolvedActorId, userName: resolvedActorName, role: "OWNER" },
      action: resolvedAction === "FREE_TABLE" ? "LONG_OCCUPANCY_ALERT_RESOLVED" : "LONG_OCCUPANCY_ALERT_ACKNOWLEDGED",
      entity: "TableSession",
      entityId: session.id,
      severity: "INFO",
      details: {
        restaurantId: rid,
        tableId: updated.tableId,
        tableNo: updated.tableNo,
        tableSessionId: updated.id,
        alertId: updated.occupancyAlertId || null,
        alertCreatedAt: triggeredAt,
        alertStatus: updated.occupancyAlertStatus,
        actionSelected: resolvedAction,
        ownerUserId: resolvedActorId,
        actionTimestamp: ackAt,
      },
    }).catch(() => {});
  }

  if (realtime?.io || realtime?.staff) {
    const payload = {
      restaurantId: rid,
      tableId: updated.tableId,
      id: updated.tableId,
      tableNo: updated.tableNo,
      sessionId: updated.id,
      status: updated.status,
      guestCount: updated.guestCount,
      waiterId: updated.waiterId,
      waiterName: updated.waiterName,
      subtotal: updated.subtotal,
      total: updated.total,
      openedAt: updated.openedAt,
      occupancyAlertTriggeredAt: updated.occupancyAlertTriggeredAt,
      occupancyAlertAcknowledgedAt: updated.occupancyAlertAcknowledgedAt,
      occupancyAlertAcknowledgedBy: updated.occupancyAlertAcknowledgedBy,
      occupancyAlertStatus: updated.occupancyAlertStatus,
      occupancyAlertAction: updated.occupancyAlertAction,
      occupancyAlertActionByUserId: updated.occupancyAlertActionByUserId,
      occupancyAlertId: updated.occupancyAlertId,
      occupancyAlertActive: false,
      updatedAt: now.toISOString(),
    };
    if (realtime?.io) {
      realtime.io.to(`restaurant_${rid}`).emit("table:session_updated", payload);
      realtime.io.to(`restaurant:${rid}`).emit("table:session_updated", payload);
      realtime.io.to(`restaurant_${rid}`).emit("notification:updated", { restaurantId: rid, sessionId: updated.id, idempotencyKey: idemKey, isRead: true });
    }
    if (realtime?.staff) {
      realtime.staff.to(`restaurant_${rid}`).emit("table:session_updated", payload);
      realtime.staff.to(`restaurant:${rid}`).emit("table:session_updated", payload);
      realtime.staff.to(`restaurant_${rid}`).emit("notification:updated", { restaurantId: rid, sessionId: updated.id, idempotencyKey: idemKey, isRead: true });
    }
  }

  return { ok: true, session: updated };
}

/**
 * Resolve any active or acknowledged long-occupancy alert when a table session is freed.
 */
export async function resolveTableOccupancyAlertOnClear({
  prisma,
  realtime = null,
  restaurantId,
  sessionIds = [],
  actorUserId = null,
  actorName = "Owner",
  now = new Date(),
}) {
  const rid = Number(restaurantId);
  const ids = (Array.isArray(sessionIds) ? sessionIds : [sessionIds]).map(Number).filter(Boolean);
  if (!prisma || !rid || ids.length === 0) return;

  await prisma.tableSession.updateMany({
    where: {
      id: { in: ids },
      restaurantId: rid,
      occupancyAlertTriggeredAt: { not: null },
    },
    data: {
      occupancyAlertStatus: "RESOLVED",
      occupancyAlertAction: "FREE_TABLE",
      occupancyAlertAcknowledgedAt: now,
      occupancyAlertAcknowledgedBy: actorName || "Owner",
      occupancyAlertActionByUserId: actorUserId ? Number(actorUserId) : null,
    },
  }).catch(() => {});

  if (prisma.notification?.updateMany) {
    const keys = ids.map((sid) => `long_occupancy:restaurant:${rid}:session:${sid}`);
    await prisma.notification.updateMany({
      where: {
        restaurantId: rid,
        idempotencyKey: { in: keys },
        isRead: false,
      },
      data: {
        isRead: true,
        readAt: now,
      },
    }).catch(() => {});

    if (realtime?.io || realtime?.staff) {
      realtime.io?.to?.(`restaurant_${rid}`)?.emit?.("notification:updated", { restaurantId: rid, sessionIds: ids, isRead: true });
      realtime.staff?.to?.(`restaurant_${rid}`)?.emit?.("notification:updated", { restaurantId: rid, sessionIds: ids, isRead: true });
    }
  }
}
