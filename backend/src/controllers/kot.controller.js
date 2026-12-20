import { testPrinterConnection } from "../services/escposService.js";
import { dispatchKotPrint, reprintKot, getKotPrintLogs, updateKotStatus, updateKotItemStatus, updateKotPriority, createKotsForOrder, ensurePrintModeRoutedKotsPreparing, getCanonicalReadyItems, getKitchenServiceQueue } from "../services/kotService.js";
import prisma from "../prisma.js";
import { emitToKitchen } from "../realtime/socketServer.js";
import { getKitchenWorkload } from "../services/kitchenAssignmentService.js";
import { createAndDispatchNotification } from "../services/notificationService.js";
import { NOTIFICATION_TYPES, RECIPIENT_TYPES } from "../constants/notificationTypes.js";

/**
 * Fetch KOTs for a restaurant with status, station, priority, source, table & search query filters
 */
const getStartOfBusinessDay = (dateStrOrObj = new Date(), timezone = "Asia/Kolkata") => {
  let year, month, day;
  if (typeof dateStrOrObj === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateStrOrObj)) {
    [year, month, day] = dateStrOrObj.split("-");
  } else {
    const d = dateStrOrObj instanceof Date ? dateStrOrObj : new Date(dateStrOrObj);
    const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: timezone });
    const parts = formatter.format(d);
    [year, month, day] = parts.split("-");
  }
  return new Date(`${year}-${month}-${day}T00:00:00.000+05:30`);
};

const getEndOfBusinessDay = (dateStrOrObj = new Date(), timezone = "Asia/Kolkata") => {
  let year, month, day;
  if (typeof dateStrOrObj === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateStrOrObj)) {
    [year, month, day] = dateStrOrObj.split("-");
  } else {
    const d = dateStrOrObj instanceof Date ? dateStrOrObj : new Date(dateStrOrObj);
    const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: timezone });
    const parts = formatter.format(d);
    [year, month, day] = parts.split("-");
  }
  return new Date(`${year}-${month}-${day}T23:59:59.999+05:30`);
};

/**
 * Fetch KOTs for a restaurant with status, station, priority, source, table, scope, date & search query filters
 */
export const getKots = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    if (!restaurantId) return res.status(400).send({ message: "Restaurant ID required" });

    const {
      status,
      stationId,
      chefId,
      priority,
      source,
      tableNo,
      tableSessionId,
      q,
      scope = "today",
      preset = "yesterday",
      startDate,
      endDate,
      page = 1,
      limit,
    } = req.query;

    const db = req.prisma || prisma;

    // Determine timezone (default Asia/Kolkata)
    let timezone = "Asia/Kolkata";
    try {
      const rest = await db.restaurantProfile.findUnique({
        where: { restaurantId },
        select: { timezone: true },
      });
      if (rest?.timezone) timezone = rest.timezone;
    } catch (_) {}

    const where = { restaurantId };

    let startTodayRef = null;
    if (scope === "history") {
      let start, end;
      if (startDate || endDate) {
        start = startDate ? getStartOfBusinessDay(startDate, timezone) : getStartOfBusinessDay(new Date(Date.now() - 30 * 86400000), timezone);
        end = endDate ? getEndOfBusinessDay(endDate, timezone) : getEndOfBusinessDay(new Date(), timezone);
      } else if (preset === "today") {
        start = getStartOfBusinessDay(new Date(), timezone);
        end = getEndOfBusinessDay(new Date(), timezone);
      } else if (preset === "last7days") {
        start = getStartOfBusinessDay(new Date(Date.now() - 6 * 86400000), timezone);
        end = getEndOfBusinessDay(new Date(), timezone);
      } else if (preset === "last30days") {
        start = getStartOfBusinessDay(new Date(Date.now() - 29 * 86400000), timezone);
        end = getEndOfBusinessDay(new Date(), timezone);
      } else {
        // Default preset for History: "yesterday"
        const yday = new Date(Date.now() - 86400000);
        start = getStartOfBusinessDay(yday, timezone);
        end = getEndOfBusinessDay(yday, timezone);
      }
      where.createdAt = { gte: start, lte: end };
    } else if (scope === "today" || scope === "live") {
      // Live KOTs (Today + active unserved KOTs)
      const startToday = getStartOfBusinessDay(new Date(), timezone);
      startTodayRef = startToday;
      where.OR = [
        { createdAt: { gte: startToday } },
        { cancelledAt: { gte: startToday } },
        {
          status: {
            in: [
              "PENDING",
              "ACCEPTED",
              "PRINTED",
              "PRINT_FAILED",
              "PREPARING",
              "READY",
              "READY_ESTIMATED",
            ],
          },
        },
      ];
    }

    if (status && status !== "ALL") {
      const upperStatus = String(status).toUpperCase();
      if (upperStatus === "PRINT_FAILED" || upperStatus === "FAILED") {
        where.AND = where.AND || [];
        where.AND.push({
          OR: [{ status: "PRINT_FAILED" }, { printStatus: "FAILED" }],
        });
      } else if (upperStatus === "CANCELLED") {
        where.AND = where.AND || [];
        where.AND.push({
          OR: [
            { status: "CANCELLED" },
            { items: { some: { status: "CANCELLED" } } },
          ],
        });
      } else {
        where.status = upperStatus;
      }
    }
    let resolvedStation = null;
    if (stationId && stationId !== "ALL") {
      where.stationId = Number(stationId);
    } else if (chefId && Number(chefId) > 0 && typeof db.user?.findFirst === "function") {
      const targetChef = await db.user.findFirst({
        where: { id: Number(chefId), restaurantId },
        select: {
          id: true,
          role: true,
          designation: true,
          assignedStationId: true,
          assignedStation: { select: { id: true, name: true, code: true, isDefault: true } },
        },
      }).catch(() => null);

      const desigUpper = String(targetChef?.designation || "").toUpperCase();
      const roleUpper = String(targetChef?.role || "").toUpperCase();
      const isSeniorChef =
        targetChef &&
        (["OWNER", "MANAGER", "SUPER_ADMIN"].includes(roleUpper) ||
          desigUpper.includes("SENIOR") ||
          desigUpper.includes("HEAD") ||
          desigUpper.includes("EXECUTIVE") ||
          desigUpper.includes("LEAD"));

      if (targetChef && !isSeniorChef) {
        let station = targetChef.assignedStation || null;
        if (!station && targetChef.designation && typeof db.kitchenStation?.findMany === "function") {
          const stations = await db.kitchenStation.findMany({
            where: { restaurantId, isActive: true },
            select: { id: true, name: true, code: true, isDefault: true },
          }).catch(() => []);
          const desigLower = String(targetChef.designation).toLowerCase();
          station =
            stations.find(
              (s) =>
                (s.name && desigLower.includes(String(s.name).toLowerCase())) ||
                (s.code && desigLower.includes(String(s.code).toLowerCase()))
            ) || null;
        }
        if (station?.id) {
          resolvedStation = station;
          where.AND = where.AND || [];
          where.AND.push(
            station.isDefault
              ? { OR: [{ stationId: Number(station.id) }, { stationId: null }] }
              : { stationId: Number(station.id) }
          );
        }
      }
    }
    if (priority && priority !== "ALL") where.priority = String(priority).toUpperCase();
    if (tableNo && tableNo !== "ALL") where.tableNo = String(tableNo).trim();
    if (tableSessionId) where.tableSessionId = Number(tableSessionId);

    const orderWhere = {};
    if (source && source !== "ALL") {
      const srcUpper = String(source).toUpperCase();
      orderWhere.orderSource = srcUpper.includes("QR") ? "QR_ORDER" : srcUpper.includes("WAITER") ? "WAITER" : srcUpper.includes("POS") ? "POS" : srcUpper;
    }

    if (Object.keys(orderWhere).length > 0) {
      where.order = orderWhere;
    }

    if (q) {
      const queryStr = String(q).trim();
      where.AND = where.AND || [];
      where.AND.push({
        OR: [
          { kotNo: { contains: queryStr, mode: "insensitive" } },
          { tableNo: { contains: queryStr, mode: "insensitive" } },
          { order: { orderNo: { contains: queryStr, mode: "insensitive" } } },
          { order: { customerName: { contains: queryStr, mode: "insensitive" } } },
          { items: { some: { itemName: { contains: queryStr, mode: "insensitive" } } } },
        ],
      });
    }

    // Auto-backfill KOT records for unlinked orders
    try {
      const unlinkedOrders = await db.order.findMany({
        where: { restaurantId, kots: { none: {} } },
        include: { items: true },
        take: 50,
        orderBy: { createdAt: "desc" },
      });
      if (unlinkedOrders.length > 0) {
        for (const order of unlinkedOrders) {
          await createKotsForOrder({ prisma: db, order }).catch(() => {});
        }
      }
    } catch (e) {
      console.warn("[getKots] Auto backfill warning:", e?.message);
    }

    if (scope === "today" || scope === "live") {
      const io = req.server?.io || req.server?.realtime?.io || req.app?.get?.("io");
      const staff = req.server?.staff || req.server?.realtime?.staff;
      await ensurePrintModeRoutedKotsPreparing({
        prisma: db,
        restaurantId,
        realtime: io || staff ? { io, staff } : null,
      }).catch(() => {});
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const defaultLimit = scope === "history" ? 20 : 200;
    const limitNum = Math.min(200, Math.max(1, Number(limit) || defaultLimit));

    const startTodayForSummary = startTodayRef || getStartOfBusinessDay(new Date(), timezone);
    const ACTIVE_KOT_STATUSES = new Set([
      "PENDING",
      "ACCEPTED",
      "PRINTED",
      "PRINT_FAILED",
      "PREPARING",
      "READY",
      "READY_ESTIMATED",
    ]);

    const [kots, total, todayCount] = await Promise.all([
      db.kitchenOrderTicket.findMany({
        where,
        skip: scope === "history" ? (pageNum - 1) * limitNum : 0,
        take: limitNum,
        orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
        include: {
          items: true,
          station: { include: { printer: true } },
          tableSession: {
            select: {
              id: true,
              tableId: true,
              table: { select: { id: true, tableNo: true, section: true } },
            },
          },
          order: {
            select: {
              id: true,
              orderNo: true,
              orderSource: true,
              fulfillment: true,
              notes: true,
              customerName: true,
              tableNo: true,
              tableSessionId: true,
              tableSession: {
                select: {
                  id: true,
                  tableId: true,
                  table: { select: { id: true, tableNo: true, section: true } },
                },
              },
              status: true,
              priority: true,
              total: true,
              subtotal: true,
              taxAmount: true,
              discountAmount: true,
              createdAt: true,
              items: true,
              statusEvents: { orderBy: { createdAt: "asc" } },
            },
          },
        },
      }),
      db.kitchenOrderTicket.count({ where }),
      typeof db.kitchenOrderTicket?.count === "function"
        ? db.kitchenOrderTicket.count({
            where: {
              restaurantId,
              createdAt: { gte: startTodayForSummary },
            },
          }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const enrichedKots = (kots || []).map((k) => {
      const resolvedTableId =
        k.tableSession?.tableId ||
        k.tableSession?.table?.id ||
        k.order?.tableSession?.tableId ||
        k.order?.tableSession?.table?.id ||
        null;
      const resolvedSection =
        k.tableSession?.table?.section ||
        k.order?.tableSession?.table?.section ||
        null;

      const orderItems = Array.isArray(k.order?.items) ? k.order.items : [];
      const orderItemById = new Map();
      for (const oi of orderItems) {
        if (oi?.id != null) orderItemById.set(Number(oi.id), oi);
      }

      const usedFallbackOrderItemIds = new Set();
      const enrichedItems = Array.isArray(k.items)
        ? k.items.map((it) => {
            let matchedOrderItem =
              it?.orderItemId != null ? orderItemById.get(Number(it.orderItemId)) || null : null;

            if (!matchedOrderItem && orderItems.length > 0) {
              const itName = String(it?.itemName || it?.name || "").trim().toLowerCase();
              matchedOrderItem =
                orderItems.find((oi) => {
                  if (oi?.id != null && usedFallbackOrderItemIds.has(Number(oi.id))) return false;
                  const sameMenu =
                    it?.menuItemId != null && oi?.menuItemId != null
                      ? Number(it.menuItemId) === Number(oi.menuItemId)
                      : false;
                  const sameVariant =
                    (it?.variantId ?? null) === (oi?.variantId ?? null) &&
                    String(it?.variantName || "").trim().toLowerCase() ===
                      String(oi?.variantName || "").trim().toLowerCase();
                  const sameName =
                    itName && String(oi?.itemName || oi?.name || "").trim().toLowerCase() === itName;
                  return (sameMenu && sameVariant) || (sameName && sameVariant);
                }) || null;
              if (matchedOrderItem?.id != null) {
                usedFallbackOrderItemIds.add(Number(matchedOrderItem.id));
              }
            }

            const qty = Number(it?.qty ?? it?.quantity ?? matchedOrderItem?.qty ?? 1);
            const rawUnitPrice =
              matchedOrderItem?.price != null
                ? Number(matchedOrderItem.price)
                : matchedOrderItem?.total != null && Number(matchedOrderItem?.qty || qty) > 0
                  ? Number(matchedOrderItem.total) / Number(matchedOrderItem.qty || qty)
                  : it?.unitPrice != null
                    ? Number(it.unitPrice)
                    : it?.price != null
                      ? Number(it.price)
                      : null;
            const unitPrice = rawUnitPrice != null && Number.isFinite(rawUnitPrice) ? rawUnitPrice : null;

            const rawLineTotal =
              matchedOrderItem != null &&
              matchedOrderItem.total != null &&
              Number(matchedOrderItem.qty ?? qty) === qty
                ? Number(matchedOrderItem.total)
                : unitPrice != null
                  ? Number((unitPrice * qty).toFixed(2))
                  : it?.total != null
                    ? Number(it.total)
                    : it?.totalPrice != null
                      ? Number(it.totalPrice)
                      : null;
            const lineTotal = rawLineTotal != null && Number.isFinite(rawLineTotal) ? rawLineTotal : null;

            return {
              ...it,
              selectedModifiers: it?.selectedModifiers ?? matchedOrderItem?.selectedModifiers ?? null,
              variantName: it?.variantName ?? matchedOrderItem?.variantName ?? null,
              variantPrice: it?.variantPrice ?? matchedOrderItem?.variantPrice ?? null,
              unitPrice,
              price: unitPrice,
              total: lineTotal,
              totalPrice: lineTotal,
            };
          })
        : k.items;

      const enrichedOrder = k.order
        ? {
            ...k.order,
            totalAmount: k.order.totalAmount ?? k.order.total ?? null,
          }
        : k.order;

      const kotStatusUpper = String(k.status || "").toUpperCase();
      const createdMs = k.createdAt ? new Date(k.createdAt).getTime() : NaN;
      const isCarryover =
        Number.isFinite(createdMs) &&
        createdMs < startTodayForSummary.getTime() &&
        ACTIVE_KOT_STATUSES.has(kotStatusUpper);
      const isPrintFailed =
        k.printStatus === "FAILED" ||
        kotStatusUpper === "PRINT_FAILED" ||
        Boolean(k.printError);

      const itemsList = Array.isArray(enrichedItems) ? enrichedItems : [];
      const cancelledItems = itemsList.filter(
        (it) => String(it?.status || "").toUpperCase() === "CANCELLED"
      );
      const activeItemCount = Math.max(0, itemsList.length - cancelledItems.length);
      const cancellationType =
        kotStatusUpper === "CANCELLED"
          ? "FULL"
          : cancelledItems.length > 0
            ? "PARTIAL"
            : null;

      return {
        ...k,
        items: enrichedItems,
        order: enrichedOrder,
        tableId: resolvedTableId,
        section: resolvedSection,
        isCarryover,
        isPrintFailed,
        cancelledItems,
        cancelledItemCount: cancelledItems.length,
        activeItemCount,
        cancellationType,
      };
    });

    const summary = {
      todayCount:
        typeof todayCount === "number"
          ? todayCount
          : enrichedKots.filter((k) => {
              const ms = k.createdAt ? new Date(k.createdAt).getTime() : NaN;
              return Number.isFinite(ms) && ms >= startTodayForSummary.getTime();
            }).length,
      activeCount: enrichedKots.filter((k) => ACTIVE_KOT_STATUSES.has(String(k.status || "").toUpperCase())).length,
      pendingCount: enrichedKots.filter((k) => ["PENDING", "ACCEPTED", "PRINTED", "PRINT_FAILED"].includes(String(k.status || "").toUpperCase())).length,
      preparingCount: enrichedKots.filter((k) => String(k.status || "").toUpperCase() === "PREPARING").length,
      readyCount: enrichedKots.filter((k) => ["READY", "READY_ESTIMATED"].includes(String(k.status || "").toUpperCase())).length,
      servedCount: enrichedKots.filter((k) => ["SERVED", "DELIVERED"].includes(String(k.status || "").toUpperCase())).length,
      cancelledCount: enrichedKots.filter((k) => String(k.status || "").toUpperCase() === "CANCELLED" || k.cancelledItemCount > 0).length,
      fullCancelledCount: enrichedKots.filter((k) => String(k.status || "").toUpperCase() === "CANCELLED").length,
      partialCancelledCount: enrichedKots.filter((k) => k.cancellationType === "PARTIAL").length,
      cancelledItemsCount: enrichedKots.reduce((sum, k) => sum + (k.cancelledItemCount || 0), 0),
      carryoverCount: enrichedKots.filter((k) => k.isCarryover).length,
      printFailedCount: enrichedKots.filter((k) => k.isPrintFailed).length,
    };

    return res.send({
      ok: true,
      kots: enrichedKots,
      station: resolvedStation,
      summary,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum) || 1,
      },
    });
  } catch (err) {
    console.error("getKots error:", err);
    return res.status(500).send({ message: err?.message || "Failed to fetch KOTs" });
  }
};

const resolveKotTableDetails = async ({ prisma: db, kot, order }) => {
  let tableId = kot?.tableSession?.tableId || kot?.tableSession?.table?.id || order?.tableSession?.tableId || order?.tableSession?.table?.id || null;
  let section = kot?.tableSession?.table?.section || order?.tableSession?.table?.section || null;
  let tableNo = kot?.tableSession?.table?.tableNo || order?.tableSession?.table?.tableNo || kot?.tableNo || order?.tableNo || null;

  if (!tableId && kot?.tableSessionId) {
    const session = await db.tableSession.findUnique({
      where: { id: Number(kot.tableSessionId) },
      select: { tableId: true, table: { select: { id: true, tableNo: true, section: true } } },
    });
    if (session?.table) {
      tableId = session.table.id;
      tableNo = session.table.tableNo;
      section = session.table.section;
    } else if (session?.tableId) {
      tableId = session.tableId;
    }
  }

  if (!tableId && (kot?.orderId || order?.id)) {
    const ordId = Number(kot?.orderId || order?.id);
    const ord = await db.order.findUnique({
      where: { id: ordId },
      select: { tableNo: true, tableSession: { select: { tableId: true, table: { select: { id: true, tableNo: true, section: true } } } } },
    });
    if (ord?.tableSession?.table) {
      tableId = ord.tableSession.table.id;
      tableNo = ord.tableSession.table.tableNo;
      section = ord.tableSession.table.section;
    } else if (ord?.tableSession?.tableId) {
      tableId = ord.tableSession.tableId;
      tableNo = ord.tableNo || tableNo;
    }
  }

  if (tableId && (!section || !tableNo)) {
    const tbl = await db.diningTable.findUnique({
      where: { id: Number(tableId) },
      select: { tableNo: true, section: true },
    });
    if (tbl) {
      tableNo = tbl.tableNo || tableNo;
      section = tbl.section || section;
    }
  }

  return {
    tableId: tableId ? Number(tableId) : null,
    tableNo: tableNo ? String(tableNo) : null,
    section: section ? String(section) : null,
  };
};

const resolveWaiterIdForKot = async ({ prisma: db, kot, order, actor = null }) => {
  if (kot?.waiterId) return Number(kot.waiterId);
  if (kot?.tableSessionId) {
    const session = await db.tableSession.findUnique({
      where: { id: Number(kot.tableSessionId) },
      select: { waiterId: true, tableId: true, table: { select: { assignedWaiterId: true } } },
    });
    if (session?.waiterId) return Number(session.waiterId);
    if (session?.table?.assignedWaiterId) return Number(session.table.assignedWaiterId);
  }
  if (order?.tableSessionId) {
    const session = await db.tableSession.findUnique({
      where: { id: Number(order.tableSessionId) },
      select: { waiterId: true, tableId: true, table: { select: { assignedWaiterId: true } } },
    });
    if (session?.waiterId) return Number(session.waiterId);
    if (session?.table?.assignedWaiterId) return Number(session.table.assignedWaiterId);
  }
  if (order?.waiterId) return Number(order.waiterId);
  if (order?.serverUserId) return Number(order.serverUserId);
  if (order?.tableId) {
    try {
      const dt = await db.diningTable.findUnique({
        where: { id: Number(order.tableId) },
        select: { assignedWaiterId: true },
      });
      if (dt?.assignedWaiterId) return Number(dt.assignedWaiterId);
    } catch (_) {}
  }
  if (order?.createdByUserId) return Number(order.createdByUserId);
  if (actor?.userId) return Number(actor.userId);
  return null;
};

const isPrivilegedKitchenActor = (actor) => {
  if (!actor) return false;
  const role = String(actor.role || "").trim().toUpperCase();
  const designation = String(actor.designation || "").trim().toLowerCase();
  if (["OWNER", "ADMIN", "SUPER_ADMIN", "MANAGER"].includes(role)) return true;
  if (role === "CHEF" && (designation.includes("senior") || designation.includes("head") || designation.includes("executive") || designation.includes("lead"))) {
    return true;
  }
  return false;
};

/**
 * Update KOT Status (PENDING, ACCEPTED, PREPARING, READY, SERVED, CANCELLED)
 */
export const updateStatus = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    const kotId = Number(req.params.kotId || 0);
    const { status, expectedStatus, claimForChefId } = req.body || {};

    if (!restaurantId || !kotId) return res.status(400).send({ message: "Missing required IDs" });

    const actor = req.staffActor || (req.user ? { userId: req.user.id, userName: req.user.name || req.user.email, role: req.user.role, designation: req.user.designation } : null);
    const normalizedStatus = String(status || "").trim().toUpperCase();

    if (["OUT_FOR_SERVICE", "SERVED", "DELIVERED"].includes(normalizedStatus) && String(actor?.role || "").trim().toUpperCase() === "CHEF") {
      return res.status(403).send({
        ok: false,
        message: "Chef roles cannot confirm service delivery. Only an authorized Server or Manager can mark items delivered.",
        code: "FORBIDDEN_CHEF_DELIVERY",
      });
    }

    if (normalizedStatus === "CANCELLED" && actor && !isPrivilegedKitchenActor(actor)) {
      return res.status(403).send({
        ok: false,
        message: "Only Senior Chef, Manager, or Owner can cancel a KOT.",
        code: "FORBIDDEN_KOT_CANCEL",
      });
    }

    const updatedKot = await updateKotStatus({
      prisma: req.prisma || prisma,
      kotId,
      restaurantId,
      nextStatus: status,
      expectedStatus: expectedStatus || null,
      actor,
    });
    const updatedOrder = updatedKot?.order || null;
    const db = req.prisma || prisma;

    const { tableId: kotTableId, tableNo: kotTableNo, section: kotSection } = await resolveKotTableDetails({
      prisma: db,
      kot: updatedKot,
      order: updatedOrder,
    });

    // Realtime notification & broadcast (staff + io)
    const io = req.server?.io || req.server?.realtime?.io || req.app?.get?.("io");
    const staff = req.server?.staff || req.server?.realtime?.staff;
    emitToKitchen({
      io,
      staff,
      restaurantId,
      event: "kot:status_updated",
      payload: updatedKot,
    });

    if (updatedOrder) {
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "order:updated",
        payload: updatedOrder,
      });
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "order:status_updated",
        payload: updatedOrder,
      });
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "order.status.updated",
        payload: { orderId: updatedOrder.id, status: updatedOrder.status, order: updatedOrder },
      });
      if (io && updatedOrder.customerId) {
        io.to(`customer_${updatedOrder.customerId}`).emit("order:status_updated", updatedOrder);
        io.to(`customer:${updatedOrder.customerId}`).emit("order:status_updated", updatedOrder);
      }
    }

    if (String(status).toUpperCase() === "READY") {
      if (Array.isArray(updatedKot?.items)) {
        for (const kotItem of updatedKot.items) {
          if (String(kotItem?.status || "").toUpperCase() !== "READY") continue;
          const enrichedItem = {
            ...kotItem,
            kotItemId: kotItem.id,
            kotId: updatedKot.id,
            kotNo: updatedKot.kotNo || `KOT-${updatedKot.id}`,
            orderId: updatedKot.orderId || updatedOrder?.id || null,
            orderNo: updatedOrder?.orderNo || null,
            tableId: kotTableId,
            tableNo: kotTableNo,
            section: kotSection,
            stationName: updatedKot.stationName || "Kitchen",
            waiterName: updatedKot.waiterName || updatedOrder?.assignedWaiterName || null,
            restaurantId,
          };
          emitToKitchen({
            io,
            staff,
            restaurantId,
            event: "kitchen:item_ready",
            payload: { kotId, itemId: kotItem.id, status: "READY", kot: updatedKot, item: enrichedItem, tableId: kotTableId, tableNo: kotTableNo, orderNo: updatedOrder?.orderNo || null },
          });
          emitToKitchen({
            io,
            staff,
            restaurantId,
            event: "kitchen.item.ready",
            payload: { kotId, itemId: kotItem.id, status: "READY", kot: updatedKot, item: enrichedItem, orderId: updatedKot.orderId },
          });
        }
      }
      try {
        const waiterId = await resolveWaiterIdForKot({ prisma: db, kot: updatedKot, order: updatedOrder, actor });
        const tableLabel = kotSection ? `${kotSection} — Table ${kotTableNo}` : (kotTableNo ? `Table ${kotTableNo}` : "Takeaway");
        const orderLabel = updatedOrder?.orderNo ? `Order #${updatedOrder.orderNo}` : (updatedKot?.orderId ? `Order #${updatedKot.orderId}` : "");
        if (waiterId) {
          await createAndDispatchNotification({
            prisma: db,
            realtime: { io, staff },
            recipientType: RECIPIENT_TYPES.USER,
            recipientId: waiterId,
            orderId: updatedKot?.orderId ? Number(updatedKot.orderId) : null,
            restaurantId,
            notificationType: NOTIFICATION_TYPES.FOOD_READY,
            title: `Food Ready — ${tableLabel}`,
            message: `Food ready for ${tableLabel}${orderLabel ? ` — ${orderLabel}` : ""}.`,
            idempotencyKey: `kot_ready_${restaurantId}_${kotId}_${waiterId}_READY`,
            data: {
              restaurantId,
              orderId: updatedKot?.orderId ? Number(updatedKot.orderId) : null,
              orderNo: updatedOrder?.orderNo || (updatedKot?.orderId ? String(updatedKot.orderId) : null),
              kotId: Number(kotId),
              tableId: kotTableId,
              section: kotSection,
              tableSessionId: updatedKot?.tableSessionId ? Number(updatedKot.tableSessionId) : null,
              tableNo: kotTableNo,
              recipientId: waiterId,
            },
          }).catch((e) => console.warn("[kot.controller] KOT ready notification error:", e?.message));
        } else if (restaurantId) {
          // If no specific server resolved, dispatch role notification to all on-duty servers
          await createAndDispatchNotification({
            prisma: db,
            realtime: { io, staff },
            recipientType: RECIPIENT_TYPES.WAITER,
            recipientId: restaurantId,
            orderId: updatedKot?.orderId ? Number(updatedKot.orderId) : null,
            restaurantId,
            notificationType: NOTIFICATION_TYPES.FOOD_READY,
            title: `Food Ready — ${tableLabel}`,
            message: `Food ready for ${tableLabel}${orderLabel ? ` — ${orderLabel}` : ""}.`,
            idempotencyKey: `kot_ready_waiter_${restaurantId}_${kotId}_READY`,
            data: {
              restaurantId,
              orderId: updatedKot?.orderId ? Number(updatedKot.orderId) : null,
              orderNo: updatedOrder?.orderNo || (updatedKot?.orderId ? String(updatedKot.orderId) : null),
              kotId: Number(kotId),
              tableId: kotTableId,
              section: kotSection,
              tableSessionId: updatedKot?.tableSessionId ? Number(updatedKot.tableSessionId) : null,
              tableNo: kotTableNo,
            },
          }).catch((e) => console.warn("[kot.controller] Role KOT ready notification error:", e?.message));
        }
      } catch (notifErr) {
        console.warn("[kot.controller] Failed to dispatch KOT ready notification:", notifErr?.message);
      }
    } else if (String(status).toUpperCase() === "SERVED" || String(status).toUpperCase() === "DELIVERED") {
      const foodDeliveredPayload = {
        kotId: Number(kotId),
        orderId: updatedKot?.orderId ? Number(updatedKot.orderId) : null,
        tableId: kotTableId,
        tableNo: kotTableNo,
        section: kotSection,
        status: "SERVED",
      };
      if (staff) {
        staff.to(`restaurant_${restaurantId}`).emit("food:delivered", foodDeliveredPayload);
        staff.to(`restaurant:${restaurantId}`).emit("food:delivered", foodDeliveredPayload);
      }
      if (io) {
        io.to(`restaurant_${restaurantId}`).emit("food:delivered", foodDeliveredPayload);
        io.to(`restaurant:${restaurantId}`).emit("food:delivered", foodDeliveredPayload);
      }

      try {
        const assignedWaiterId = await resolveWaiterIdForKot({ prisma: db, kot: updatedKot, order: updatedOrder, actor });
        const actingServerId = Number(actor?.userId || req.staffActor?.userId || req.user?.id || 0);
        const effectiveWaiterId = assignedWaiterId || (actingServerId > 0 ? actingServerId : null);
        const tableLabel = kotSection ? `${kotSection} — Table ${kotTableNo}` : (kotTableNo ? `Table ${kotTableNo}` : "Takeaway");
        const orderLabel = updatedOrder?.orderNo ? `Order #${updatedOrder.orderNo}` : (updatedKot?.orderId ? `Order #${updatedKot.orderId}` : "");

        if (effectiveWaiterId) {
          await createAndDispatchNotification({
            prisma: db,
            realtime: { io, staff },
            recipientType: RECIPIENT_TYPES.USER,
            recipientId: effectiveWaiterId,
            orderId: updatedKot?.orderId ? Number(updatedKot.orderId) : null,
            restaurantId,
            notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
            title: `Food Delivered — ${tableLabel}`,
            message: `KOT #${updatedKot.kotNo || kotId} delivered to ${tableLabel}${orderLabel ? ` (${orderLabel})` : ""}.`,
            idempotencyKey: `kot_served_${restaurantId}_${kotId}_${effectiveWaiterId}_SERVED`,
            data: {
              restaurantId,
              orderId: updatedKot?.orderId ? Number(updatedKot.orderId) : null,
              orderNo: updatedOrder?.orderNo || (updatedKot?.orderId ? String(updatedKot.orderId) : null),
              kotId: Number(kotId),
              tableId: kotTableId,
              section: kotSection,
              tableSessionId: updatedKot?.tableSessionId ? Number(updatedKot.tableSessionId) : null,
              tableNo: kotTableNo,
              recipientId: effectiveWaiterId,
            },
          }).catch((e) => console.warn("[kot.controller] KOT served notification error:", e?.message));

          if (actingServerId && actingServerId !== effectiveWaiterId) {
            await createAndDispatchNotification({
              prisma: db,
              realtime: { io, staff },
              recipientType: RECIPIENT_TYPES.USER,
              recipientId: actingServerId,
              orderId: updatedKot?.orderId ? Number(updatedKot.orderId) : null,
              restaurantId,
              notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
              title: `Food Delivered — ${tableLabel}`,
              message: `KOT #${updatedKot.kotNo || kotId} delivered to ${tableLabel}${orderLabel ? ` (${orderLabel})` : ""}.`,
              idempotencyKey: `kot_served_${restaurantId}_${kotId}_act_${actingServerId}_SERVED`,
              data: {
                restaurantId,
                orderId: updatedKot?.orderId ? Number(updatedKot.orderId) : null,
                orderNo: updatedOrder?.orderNo || (updatedKot?.orderId ? String(updatedKot.orderId) : null),
                kotId: Number(kotId),
                tableId: kotTableId,
                section: kotSection,
                tableSessionId: updatedKot?.tableSessionId ? Number(updatedKot.tableSessionId) : null,
                tableNo: kotTableNo,
                recipientId: actingServerId,
              },
            }).catch((e) => console.warn("[kot.controller] Acting server KOT served notification error:", e?.message));
          }
        } else if (restaurantId) {
          // If no specific server resolved, dispatch role notification to all on-duty servers
          await createAndDispatchNotification({
            prisma: db,
            realtime: { io, staff },
            recipientType: RECIPIENT_TYPES.WAITER,
            recipientId: restaurantId,
            orderId: updatedKot?.orderId ? Number(updatedKot.orderId) : null,
            restaurantId,
            notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
            title: `Food Delivered — ${tableLabel}`,
            message: `KOT #${updatedKot.kotNo || kotId} delivered to ${tableLabel}${orderLabel ? ` (${orderLabel})` : ""}.`,
            idempotencyKey: `kot_served_waiter_${restaurantId}_${kotId}_SERVED`,
            data: {
              restaurantId,
              orderId: updatedKot?.orderId ? Number(updatedKot.orderId) : null,
              orderNo: updatedOrder?.orderNo || (updatedKot?.orderId ? String(updatedKot.orderId) : null),
              kotId: Number(kotId),
              tableId: kotTableId,
              section: kotSection,
              tableSessionId: updatedKot?.tableSessionId ? Number(updatedKot.tableSessionId) : null,
              tableNo: kotTableNo,
            },
          }).catch((e) => console.warn("[kot.controller] Role KOT served notification error:", e?.message));
        }

        // Also dispatch to Restaurant / Owner
        await createAndDispatchNotification({
          prisma: db,
          realtime: { io, staff },
          recipientType: RECIPIENT_TYPES.RESTAURANT,
          recipientId: restaurantId,
          orderId: updatedKot?.orderId ? Number(updatedKot.orderId) : null,
          restaurantId,
          notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
          title: `Food Delivered — ${tableLabel}`,
          message: `KOT #${updatedKot.kotNo || kotId} delivered to ${tableLabel}${orderLabel ? ` (${orderLabel})` : ""}.`,
          idempotencyKey: `kot_served_rest_${restaurantId}_${kotId}_SERVED`,
          data: {
            restaurantId,
            orderId: updatedKot?.orderId ? Number(updatedKot.orderId) : null,
            orderNo: updatedOrder?.orderNo || (updatedKot?.orderId ? String(updatedKot.orderId) : null),
            kotId: Number(kotId),
            tableId: kotTableId,
            section: kotSection,
            tableSessionId: updatedKot?.tableSessionId ? Number(updatedKot.tableSessionId) : null,
            tableNo: kotTableNo,
          },
        }).catch((e) => console.warn("[kot.controller] Restaurant KOT served notification error:", e?.message));
      } catch (notifErr) {
        console.warn("[kot.controller] Failed to dispatch KOT served notification:", notifErr?.message);
      }
    }

    if (updatedOrder) {
      const orderTableId = kotTableId || (updatedOrder.tableSession?.tableId ? Number(updatedOrder.tableSession.tableId) : null);
      const orderTableNo = kotTableNo || updatedOrder.tableNo || null;
      if (staff) {
        staff.to(`restaurant_${restaurantId}`).emit("order:updated", updatedOrder);
        staff.to(`restaurant:${restaurantId}`).emit("order:updated", updatedOrder);
        if (orderTableNo || orderTableId) {
          const tableUpdatePayload = { restaurantId, id: orderTableId, tableId: orderTableId, tableNo: orderTableNo, section: kotSection };
          staff.to(`restaurant_${restaurantId}`).emit("table:updated", tableUpdatePayload);
          staff.to(`restaurant:${restaurantId}`).emit("table:updated", tableUpdatePayload);
        }
      }
      if (io) {
        io.to(`restaurant_${restaurantId}`).emit("order:updated", updatedOrder);
        io.to(`restaurant:${restaurantId}`).emit("order:updated", updatedOrder);
        if (orderTableNo || orderTableId) {
          const tableUpdatePayload = { restaurantId, id: orderTableId, tableId: orderTableId, tableNo: orderTableNo, section: kotSection };
          io.to(`restaurant_${restaurantId}`).emit("table:updated", tableUpdatePayload);
          io.to(`restaurant:${restaurantId}`).emit("table:updated", tableUpdatePayload);
        }
      }
    }

    // Refresh and emit updated workload
    getKitchenWorkload({ prisma: req.prisma || prisma, restaurantId })
      .then((workload) => emitToKitchen({ io, staff, restaurantId, event: "kitchen:workload_updated", payload: workload }))
      .catch(() => {});

    return res.send({ ok: true, kot: updatedKot, order: updatedOrder });
  } catch (err) {
    if (err?.status === 409) {
      return res.status(409).send({ ok: false, message: err.message, code: err.code || "KOT_STATUS_CONFLICT" });
    }
    console.error("updateKotStatus error:", err);
    return res.status(500).send({ message: err?.message || "Failed to update KOT status" });
  }
};

/**
 * Update Item-Level KDS Status (PENDING, PREPARING, READY, CANCELLED)
 */
export const updateItemStatus = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || req.staffActor?.restaurantId || 0);
    let kotId = Number(req.params.kotId || 0);
    const itemId = Number(req.params.itemId || 0);
    const { status, expectedStatus, claimForChefId } = req.body || {};

    if (!restaurantId || !itemId) {
      return res.status(400).send({ message: "Missing required parameters" });
    }

    const db = req.prisma || prisma;
    if (!kotId) {
      const itemRecord = await db.kitchenOrderTicketItem.findUnique({
        where: { id: itemId },
        select: { kotId: true },
      });
      kotId = Number(itemRecord?.kotId || 0);
    }

    if (!kotId) {
      return res.status(404).send({ message: "KOT for item not found" });
    }

    const actor = req.staffActor || (req.user ? { userId: req.user.id, userName: req.user.name || req.user.email, role: req.user.role, designation: req.user.designation } : null);
    const normalizedReqStatus = String(status || "").trim().toUpperCase();

    if (["OUT_FOR_SERVICE", "SERVED", "DELIVERED"].includes(normalizedReqStatus) && String(actor?.role || "").trim().toUpperCase() === "CHEF") {
      return res.status(403).send({
        ok: false,
        message: "Chef roles cannot mark items out for service or delivered. Only an authorized Server or Manager can confirm delivery.",
        code: "FORBIDDEN_CHEF_DELIVERY",
      });
    }

    const { kot, order, alreadyDelivered } = await updateKotItemStatus({
      prisma: db,
      kotId,
      itemId,
      restaurantId,
      nextStatus: status,
      expectedStatus: expectedStatus || null,
      actor,
      claimForChefId: claimForChefId ? Number(claimForChefId) : null,
    });

    if (alreadyDelivered) {
      return res.send({ ok: true, kot, order, item: (kot?.items || []).find((it) => it.id === itemId), alreadyDelivered: true });
    }

    const updatedItem = (kot?.items || []).find((it) => it.id === itemId);

    const { tableId: kotTableId, tableNo: kotTableNo, section: kotSection } = await resolveKotTableDetails({
      prisma: db,
      kot,
      order,
    });

    const enrichedUpdatedItem = updatedItem
      ? {
          ...updatedItem,
          kotItemId: updatedItem.id,
          kotId: Number(kotId),
          kotNo: kot?.kotNo || `KOT-${kotId}`,
          orderId: kot?.orderId || order?.id || null,
          orderNo: order?.orderNo || kot?.order?.orderNo || null,
          tableId: kotTableId,
          tableNo: kotTableNo,
          section: kotSection,
          stationName: kot?.stationName || "Kitchen",
          waiterName: kot?.waiterName || order?.assignedWaiterName || null,
          restaurantId,
        }
      : updatedItem;

    // Realtime notification & broadcast (staff + io)
    const io = req.server?.io || req.server?.realtime?.io || req.app?.get?.("io");
    const staff = req.server?.staff || req.server?.realtime?.staff;

    emitToKitchen({
      io,
      staff,
      restaurantId,
      event: "kot:item_updated",
      payload: {
        kotId,
        itemId,
        status,
        kot,
        item: enrichedUpdatedItem,
        tableId: kotTableId,
        tableNo: kotTableNo,
        orderNo: order?.orderNo || kot?.order?.orderNo || null,
      },
      targetUserIds: updatedItem?.assignedChefId ? [updatedItem.assignedChefId] : [],
    });

    emitToKitchen({
      io,
      staff,
      restaurantId,
      event: "kitchen:item_status_updated",
      payload: {
        kotId,
        itemId,
        status,
        kot,
        item: enrichedUpdatedItem,
        tableId: kotTableId,
        tableNo: kotTableNo,
        orderNo: order?.orderNo || kot?.order?.orderNo || null,
      },
      targetUserIds: updatedItem?.assignedChefId ? [updatedItem.assignedChefId] : [],
    });

    if (kot) {
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "kot:status_updated",
        payload: kot,
      });
    }

    if (order) {
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "order:updated",
        payload: order,
      });
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "order:status_updated",
        payload: order,
      });
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "order.status.updated",
        payload: { orderId: order.id, status: order.status, order },
      });
      if (io && order.customerId) {
        io.to(`customer_${order.customerId}`).emit("order:status_updated", order);
        io.to(`customer:${order.customerId}`).emit("order:status_updated", order);
      }
    }

    if (String(status).toUpperCase() === "PREPARING") {
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "kitchen.item.preparing",
        payload: { kotId, itemId, status: "PREPARING", kot, item: enrichedUpdatedItem, orderId: kot?.orderId },
      });
    } else if (String(status).toUpperCase() === "OUT_FOR_SERVICE") {
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "server.item.picked_up",
        payload: { kotId, itemId, status: "OUT_FOR_SERVICE", kot, item: enrichedUpdatedItem, orderId: kot?.orderId },
      });
    } else if (String(status).toUpperCase() === "READY") {
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "kitchen:item_ready",
        payload: {
          kotId,
          itemId,
          status,
          kot,
          item: enrichedUpdatedItem,
          tableId: kotTableId,
          tableNo: kotTableNo,
          orderNo: order?.orderNo || kot?.order?.orderNo || null,
        },
      });
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "kitchen.item.ready",
        payload: { kotId, itemId, status: "READY", kot, item: enrichedUpdatedItem, orderId: kot?.orderId },
      });

      // Dispatch persistent notification for the assigned Server / Waiter
      try {
        const waiterId = await resolveWaiterIdForKot({ prisma: db, kot, order, actor });
        const tableLabel = kotSection ? `${kotSection} — Table ${kotTableNo}` : (kotTableNo ? `Table ${kotTableNo}` : "Takeaway");
        const orderLabel = order?.orderNo ? `Order #${order.orderNo}` : (kot?.orderId ? `Order #${kot.orderId}` : "");
        const title = `Food Ready — ${tableLabel}`;
        const message = `${updatedItem?.itemName || "Food item"} is ready for ${tableLabel}${orderLabel ? ` (${orderLabel})` : ""}.`;

        if (waiterId) {
          await createAndDispatchNotification({
            prisma: db,
            realtime: { io, staff },
            recipientType: RECIPIENT_TYPES.USER,
            recipientId: waiterId,
            orderId: kot?.orderId ? Number(kot.orderId) : null,
            restaurantId,
            notificationType: NOTIFICATION_TYPES.FOOD_READY,
            title,
            message,
            idempotencyKey: `food_ready_${restaurantId}_${itemId}_${waiterId}_READY`,
            data: {
              restaurantId,
              orderId: kot?.orderId ? Number(kot.orderId) : null,
              orderNo: order?.orderNo || (kot?.orderId ? String(kot.orderId) : null),
              kotId: Number(kotId),
              kotItemId: Number(itemId),
              orderItemId: updatedItem?.orderItemId ? Number(updatedItem.orderItemId) : null,
              tableId: kotTableId,
              section: kotSection,
              tableSessionId: kot?.tableSessionId ? Number(kot.tableSessionId) : null,
              tableNo: kotTableNo,
              recipientId: waiterId,
            },
          }).catch((e) => console.warn("[kot.controller] Item ready notification error:", e?.message));
        } else if (restaurantId) {
          // If no specific server resolved, dispatch role notification to all on-duty servers
          await createAndDispatchNotification({
            prisma: db,
            realtime: { io, staff },
            recipientType: RECIPIENT_TYPES.WAITER,
            recipientId: restaurantId,
            orderId: kot?.orderId ? Number(kot.orderId) : null,
            restaurantId,
            notificationType: NOTIFICATION_TYPES.FOOD_READY,
            title,
            message,
            idempotencyKey: `food_ready_waiter_${restaurantId}_${itemId}_READY`,
            data: {
              restaurantId,
              orderId: kot?.orderId ? Number(kot.orderId) : null,
              orderNo: order?.orderNo || (kot?.orderId ? String(kot.orderId) : null),
              kotId: Number(kotId),
              kotItemId: Number(itemId),
              orderItemId: updatedItem?.orderItemId ? Number(updatedItem.orderItemId) : null,
              tableId: kotTableId,
              section: kotSection,
              tableSessionId: kot?.tableSessionId ? Number(kot.tableSessionId) : null,
              tableNo: kotTableNo,
            },
          }).catch((e) => console.warn("[kot.controller] Role item ready notification error:", e?.message));
        }
      } catch (notifErr) {
        console.warn("[kot.controller] Failed to dispatch item ready notification:", notifErr?.message);
      }
    } else if (String(status).toUpperCase() === "SERVED" || String(status).toUpperCase() === "DELIVERED") {
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "kitchen:item_served",
        payload: { kotId, itemId, status: "SERVED", kot, item: updatedItem },
      });
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "server.item.delivered",
        payload: { kotId, itemId, status: "DELIVERED", kot, item: updatedItem, orderId: kot?.orderId || null },
      });
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "food:delivered",
        payload: { itemId, kotId, tableId: kotTableId, tableNo: kotTableNo, section: kotSection, item: updatedItem, kot, order },
      });
      emitToKitchen({
        io,
        staff,
        restaurantId,
        event: "server.item.delivered",
        payload: { kotId, itemId, status: "DELIVERED", kot, item: updatedItem, orderId: kot?.orderId },
      });

      const foodDeliveredPayload = {
        itemId: Number(itemId),
        kotId: Number(kotId),
        orderId: kot?.orderId ? Number(kot.orderId) : null,
        tableId: kotTableId,
        tableNo: kotTableNo,
        section: kotSection,
        status: "SERVED",
      };
      if (staff) {
        staff.to(`restaurant_${restaurantId}`).emit("food:delivered", foodDeliveredPayload);
        staff.to(`restaurant:${restaurantId}`).emit("food:delivered", foodDeliveredPayload);
      }
      if (io) {
        io.to(`restaurant_${restaurantId}`).emit("food:delivered", foodDeliveredPayload);
        io.to(`restaurant:${restaurantId}`).emit("food:delivered", foodDeliveredPayload);
      }

      // Dispatch persistent notification for server delivery confirmation
      try {
        const assignedWaiterId = await resolveWaiterIdForKot({ prisma: db, kot, order, actor });
        const actingServerId = Number(actor?.userId || req.staffActor?.userId || req.user?.id || 0);
        const effectiveWaiterId = assignedWaiterId || (actingServerId > 0 ? actingServerId : null);
        const tableLabel = kotSection ? `${kotSection} — Table ${kotTableNo}` : (kotTableNo ? `Table ${kotTableNo}` : "Takeaway");
        const orderLabel = order?.orderNo ? `Order #${order.orderNo}` : (kot?.orderId ? `Order #${kot.orderId}` : "");

        if (effectiveWaiterId) {
          await createAndDispatchNotification({
            prisma: db,
            realtime: { io, staff },
            recipientType: RECIPIENT_TYPES.USER,
            recipientId: effectiveWaiterId,
            orderId: kot?.orderId ? Number(kot.orderId) : null,
            restaurantId,
            notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
            title: `Food Delivered — ${tableLabel}`,
            message: `${updatedItem?.itemName || "Food item"} delivered to ${tableLabel}${orderLabel ? ` (${orderLabel})` : ""}.`,
            idempotencyKey: `food_served_${restaurantId}_${itemId}_${effectiveWaiterId}_SERVED`,
            data: {
              restaurantId,
              orderId: kot?.orderId ? Number(kot.orderId) : null,
              orderNo: order?.orderNo || (kot?.orderId ? String(kot.orderId) : null),
              kotId: Number(kotId),
              kotItemId: Number(itemId),
              tableId: kotTableId,
              section: kotSection,
              tableSessionId: kot?.tableSessionId ? Number(kot.tableSessionId) : null,
              tableNo: kotTableNo,
              recipientId: effectiveWaiterId,
            },
          }).catch((e) => console.warn("[kot.controller] Item served notification error:", e?.message));

          if (actingServerId && actingServerId !== effectiveWaiterId) {
            await createAndDispatchNotification({
              prisma: db,
              realtime: { io, staff },
              recipientType: RECIPIENT_TYPES.USER,
              recipientId: actingServerId,
              orderId: kot?.orderId ? Number(kot.orderId) : null,
              restaurantId,
              notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
              title: `Food Delivered — ${tableLabel}`,
              message: `${updatedItem?.itemName || "Food item"} delivered to ${tableLabel}${orderLabel ? ` (${orderLabel})` : ""}.`,
              idempotencyKey: `food_served_${restaurantId}_${itemId}_act_${actingServerId}_SERVED`,
              data: {
                restaurantId,
                orderId: kot?.orderId ? Number(kot.orderId) : null,
                orderNo: order?.orderNo || (kot?.orderId ? String(kot.orderId) : null),
                kotId: Number(kotId),
                kotItemId: Number(itemId),
                tableId: kotTableId,
                section: kotSection,
                tableSessionId: kot?.tableSessionId ? Number(kot.tableSessionId) : null,
                tableNo: kotTableNo,
                recipientId: actingServerId,
              },
            }).catch((e) => console.warn("[kot.controller] Acting server item served notification error:", e?.message));
          }
        } else if (restaurantId) {
          // If no specific server resolved, dispatch role notification to all on-duty servers
          await createAndDispatchNotification({
            prisma: db,
            realtime: { io, staff },
            recipientType: RECIPIENT_TYPES.WAITER,
            recipientId: restaurantId,
            orderId: kot?.orderId ? Number(kot.orderId) : null,
            restaurantId,
            notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
            title: `Food Delivered — ${tableLabel}`,
            message: `${updatedItem?.itemName || "Food item"} delivered to ${tableLabel}${orderLabel ? ` (${orderLabel})` : ""}.`,
            idempotencyKey: `food_served_waiter_${restaurantId}_${itemId}_SERVED`,
            data: {
              restaurantId,
              orderId: kot?.orderId ? Number(kot.orderId) : null,
              orderNo: order?.orderNo || (kot?.orderId ? String(kot.orderId) : null),
              kotId: Number(kotId),
              kotItemId: Number(itemId),
              tableId: kotTableId,
              section: kotSection,
              tableSessionId: kot?.tableSessionId ? Number(kot.tableSessionId) : null,
              tableNo: kotTableNo,
            },
          }).catch((e) => console.warn("[kot.controller] Role item served notification error:", e?.message));
        }

        // Also dispatch to Restaurant / Owner
        await createAndDispatchNotification({
          prisma: db,
          realtime: { io, staff },
          recipientType: RECIPIENT_TYPES.RESTAURANT,
          recipientId: restaurantId,
          orderId: kot?.orderId ? Number(kot.orderId) : null,
          restaurantId,
          notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
          title: `Food Delivered — ${tableLabel}`,
          message: `${updatedItem?.itemName || "Food item"} delivered to ${tableLabel}${orderLabel ? ` (${orderLabel})` : ""}.`,
          idempotencyKey: `food_served_rest_${restaurantId}_${itemId}_SERVED`,
          data: {
            restaurantId,
            orderId: kot?.orderId ? Number(kot.orderId) : null,
            orderNo: order?.orderNo || (kot?.orderId ? String(kot.orderId) : null),
            kotId: Number(kotId),
            kotItemId: Number(itemId),
            tableId: kotTableId,
            section: kotSection,
            tableSessionId: kot?.tableSessionId ? Number(kot.tableSessionId) : null,
            tableNo: kotTableNo,
          },
        }).catch((e) => console.warn("[kot.controller] Restaurant item served notification error:", e?.message));
      } catch (notifErr) {
        console.warn("[kot.controller] Failed to dispatch item served notification:", notifErr?.message);
      }
    }

    emitToKitchen({
      io,
      staff,
      restaurantId,
      event: "kot:status_updated",
      payload: kot,
    });

    if (order) {
      const orderTableId = kotTableId || (order.tableSession?.tableId ? Number(order.tableSession.tableId) : null);
      const orderTableNo = kotTableNo || order.tableNo || null;
      if (staff) {
        staff.to(`restaurant_${restaurantId}`).emit("order:updated", order);
        staff.to(`restaurant:${restaurantId}`).emit("order:updated", order);
        staff.to(`restaurant_${restaurantId}`).emit("order.status.updated", { orderId: order.id, status: order.status, order });
        staff.to(`restaurant:${restaurantId}`).emit("order.status.updated", { orderId: order.id, status: order.status, order });
        if (orderTableNo || orderTableId) {
          const tableUpdatePayload = {
            restaurantId,
            id: orderTableId,
            tableId: orderTableId,
            tableNo: orderTableNo,
            section: kotSection,
            status: order.status === "DELIVERED" ? "DELIVERED" : "OCCUPIED",
            activeOrderStatus: order.status,
            isOccupied: true,
          };
          staff.to(`restaurant_${restaurantId}`).emit("table:updated", tableUpdatePayload);
          staff.to(`restaurant:${restaurantId}`).emit("table:updated", tableUpdatePayload);
          staff.to(`restaurant_${restaurantId}`).emit("table.status.updated", tableUpdatePayload);
          staff.to(`restaurant:${restaurantId}`).emit("table.status.updated", tableUpdatePayload);
        }
      }
      if (io) {
        io.to(`restaurant_${restaurantId}`).emit("order:updated", order);
        io.to(`restaurant:${restaurantId}`).emit("order:updated", order);
        io.to(`restaurant_${restaurantId}`).emit("order.status.updated", { orderId: order.id, status: order.status, order });
        io.to(`restaurant:${restaurantId}`).emit("order.status.updated", { orderId: order.id, status: order.status, order });
        if (orderTableNo || orderTableId) {
          const tableUpdatePayload = {
            restaurantId,
            id: orderTableId,
            tableId: orderTableId,
            tableNo: orderTableNo,
            section: kotSection,
            status: order.status === "DELIVERED" ? "DELIVERED" : "OCCUPIED",
            activeOrderStatus: order.status,
            isOccupied: true,
          };
          io.to(`restaurant_${restaurantId}`).emit("table:updated", tableUpdatePayload);
          io.to(`restaurant:${restaurantId}`).emit("table:updated", tableUpdatePayload);
          io.to(`restaurant_${restaurantId}`).emit("table.status.updated", tableUpdatePayload);
          io.to(`restaurant:${restaurantId}`).emit("table.status.updated", tableUpdatePayload);
        }
      }
    }

    // Refresh and emit updated workload
    getKitchenWorkload({ prisma: db, restaurantId })
      .then((workload) => emitToKitchen({ io, staff, restaurantId, event: "kitchen:workload_updated", payload: workload }))
      .catch(() => {});

    return res.send({ ok: true, kot, order, item: updatedItem });
  } catch (err) {
    if (err?.status === 400) {
      return res.status(400).send({ ok: false, message: err.message, code: err.code || "INVALID_TRANSITION" });
    }
    if (err?.status === 409) {
      return res.status(409).send({ ok: false, message: err.message, code: err.code || "KOT_ITEM_STATUS_CONFLICT" });
    }
    console.error("updateItemStatus error:", err);
    return res.status(500).send({ message: err?.message || "Failed to update item status" });
  }
};

/**
 * Authoritative Controller: GET /owner/:restaurantId/kitchen/service-queue
 * Returns categorized items (Ready to Serve, Out for Service, Recently Delivered, All Kitchen Items)
 */
export const getKitchenServiceQueueController = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || req.staffActor?.restaurantId || req.query?.restaurantId || 0);
    if (!restaurantId) return res.status(400).send({ message: "Restaurant ID required" });

    const db = req.prisma || prisma;
    const { deliveredRange, deliveredDate, deliveredFrom, deliveredTo } = req.query || {};
    const queue = await getKitchenServiceQueue({
      prisma: db,
      restaurantId,
      deliveredRange,
      deliveredDate,
      deliveredFrom,
      deliveredTo,
    });
    return res.send({ ok: true, ...queue });
  } catch (err) {
    console.error("getKitchenServiceQueueController error:", err);
    return res.status(500).send({ message: err?.message || "Failed to fetch kitchen service queue" });
  }
};

/**
 * Authoritative Controller: GET /owner/:restaurantId/kitchen/ready-items
 * Returns all eligible READY items for service distribution queue
 */
export const getReadyItemsController = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || req.staffActor?.restaurantId || req.query?.restaurantId || 0);
    if (!restaurantId) return res.status(400).send({ message: "Restaurant ID required" });

    const db = req.prisma || prisma;
    const items = await getCanonicalReadyItems({ prisma: db, restaurantId });
    return res.send({
      ok: true,
      count: items.length,
      items,
    });
  } catch (err) {
    console.error("getReadyItemsController error:", err);
    return res.status(500).send({ message: err?.message || "Failed to fetch ready items" });
  }
};

/**
 * Update KOT Priority (NORMAL, HIGH, URGENT)
 */
export const updatePriority = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    const kotId = Number(req.params.kotId || 0);
    const { priority } = req.body;

    if (!restaurantId || !kotId || !priority) {
      return res.status(400).send({ message: "Missing required parameters" });
    }

    const updated = await updateKotPriority({
      prisma: req.prisma || prisma,
      kotId,
      restaurantId,
      priority,
    });

    const io = req.server?.io || req.app?.get?.("io");
    if (io) {
      io.to(`restaurant_${restaurantId}`).emit("kot:priority_updated", updated);
      io.to(`restaurant:${restaurantId}`).emit("kot:priority_updated", updated);
      io.to(`restaurant_${restaurantId}`).emit("kot:status_updated", updated);
      io.to(`restaurant:${restaurantId}`).emit("kot:status_updated", updated);
    }

    return res.send({ ok: true, kot: updated });
  } catch (err) {
    console.error("updatePriority error:", err);
    return res.status(500).send({ message: err?.message || "Failed to update priority" });
  }
};

/**
 * Fetch KDS Live Workload Metrics
 */
export const getWorkloadMetrics = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    if (!restaurantId) return res.status(400).send({ message: "Restaurant ID required" });

    const db = req.prisma || prisma;
    const kots = await db.kitchenOrderTicket.findMany({
      where: {
        restaurantId,
        status: { in: ["PENDING", "ACCEPTED", "PRINTED", "PREPARING", "READY"] },
      },
      select: {
        id: true,
        status: true,
        priority: true,
        createdAt: true,
        estimatedPrepTimeMinutes: true,
      },
    });

    const now = Date.now();
    let newCount = 0;
    let preparingCount = 0;
    let readyCount = 0;
    let overdueCount = 0;
    let urgentCount = 0;
    let totalPrepMinutes = 0;
    let completedCount = 0;

    for (const kot of kots) {
      if (kot.status === "PENDING" || kot.status === "ACCEPTED" || kot.status === "PRINTED") {
        newCount++;
      } else if (kot.status === "PREPARING") {
        preparingCount++;
      } else if (kot.status === "READY") {
        readyCount++;
      }

      if (kot.priority === "URGENT" || kot.priority === "HIGH") {
        urgentCount++;
      }

      const elapsedMinutes = Math.floor((now - new Date(kot.createdAt).getTime()) / 60000);
      const estPrep = kot.estimatedPrepTimeMinutes || 15;
      if (kot.status !== "READY" && elapsedMinutes > estPrep) {
        overdueCount++;
      }

      totalPrepMinutes += elapsedMinutes;
      completedCount++;
    }

    const averagePrepMinutes = completedCount > 0 ? Math.round(totalPrepMinutes / completedCount) : 0;

    return res.send({
      ok: true,
      metrics: {
        newCount,
        preparingCount,
        readyCount,
        overdueCount,
        urgentCount,
        averagePrepMinutes,
        totalActiveCount: kots.length,
      },
    });
  } catch (err) {
    console.error("getWorkloadMetrics error:", err);
    return res.status(500).send({ message: err?.message || "Failed to fetch kitchen workload metrics" });
  }
};

/**
 * Reprint KOT
 */
export const triggerReprint = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    const kotId = Number(req.params.kotId || 0);

    if (!restaurantId || !kotId) return res.status(400).send({ message: "Missing required IDs" });

    const db = req.prisma || prisma;
    const actor = req.user || req.staffActor || null;
    const result = await reprintKot({
      prisma: db,
      kotId,
      restaurantId,
      actor,
    });

    if (result?.kot) {
      const io = req.server?.io;
      const staff = req.server?.staff || (typeof io?.of === "function" ? io.of("/staff") : null);
      const eventName = result.ok ? "kot:printed" : "kot:print_failed";
      emitToKitchen({ io, staff, restaurantId, event: eventName, payload: result.kot });
      emitToKitchen({ io, staff, restaurantId, event: "kot:updated", payload: result.kot });
    }

    return res.send({ ok: Boolean(result?.ok), result });
  } catch (err) {
    console.error("triggerReprint error:", err);
    return res.status(500).send({ message: err?.message || "Failed to reprint KOT" });
  }
};

export const getPrintLogs = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    if (!restaurantId) return res.status(400).send({ message: "Restaurant ID required" });

    const limit = Number(req.query?.limit || 50);
    const db = req.prisma || prisma;
    const logs = await getKotPrintLogs({ prisma: db, restaurantId, limit });

    return res.send({ ok: true, logs });
  } catch (err) {
    console.error("getPrintLogs error:", err);
    return res.status(500).send({ message: err?.message || "Failed to fetch print logs" });
  }
};

/**
 * PRINTER MANAGEMENT & TESTING
 */
export const getPrinters = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    if (!restaurantId) return res.status(400).send({ message: "Restaurant ID required" });

    const db = req.prisma || prisma;
    const printers = await db.printer.findMany({
      where: { restaurantId },
      include: { stations: true },
      orderBy: { createdAt: "asc" },
    });

    return res.send({ ok: true, printers });
  } catch (err) {
    return res.status(500).send({ message: err?.message || "Failed to fetch printers" });
  }
};

export const createPrinter = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    if (!restaurantId) return res.status(400).send({ message: "Restaurant ID required" });

    const { name, connectionType, ipAddress, port, paperWidth, isBillingPrinter } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).send({ message: "Printer name is required" });
    }

    const db = req.prisma || prisma;
    const printer = await db.printer.create({
      data: {
        restaurantId,
        name: String(name).trim(),
        connectionType: connectionType || "NETWORK",
        ipAddress: ipAddress ? String(ipAddress).trim() : null,
        port: port ? Number(port) : 9100,
        paperWidth: paperWidth || "80mm",
        isBillingPrinter: Boolean(isBillingPrinter),
        isActive: true,
      },
    });

    return res.send({ ok: true, printer });
  } catch (err) {
    return res.status(500).send({ message: err?.message || "Failed to create printer" });
  }
};

export const updatePrinter = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    const printerId = Number(req.params.printerId || 0);

    const db = req.prisma || prisma;
    const printer = await db.printer.update({
      where: { id: printerId, restaurantId },
      data: {
        ...(req.body.name ? { name: String(req.body.name).trim() } : {}),
        ...(req.body.connectionType ? { connectionType: req.body.connectionType } : {}),
        ...(req.body.ipAddress !== undefined ? { ipAddress: req.body.ipAddress ? String(req.body.ipAddress).trim() : null } : {}),
        ...(req.body.port ? { port: Number(req.body.port) } : {}),
        ...(req.body.paperWidth ? { paperWidth: req.body.paperWidth } : {}),
        ...(req.body.isBillingPrinter !== undefined ? { isBillingPrinter: Boolean(req.body.isBillingPrinter) } : {}),
        ...(req.body.isActive !== undefined ? { isActive: Boolean(req.body.isActive) } : {}),
      },
    });

    return res.send({ ok: true, printer });
  } catch (err) {
    return res.status(500).send({ message: err?.message || "Failed to update printer" });
  }
};

export const deletePrinter = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    const printerId = Number(req.params.printerId || 0);

    const db = req.prisma || prisma;
    await db.printer.delete({
      where: { id: printerId, restaurantId },
    });

    return res.send({ ok: true, message: "Printer deleted" });
  } catch (err) {
    return res.status(500).send({ message: err?.message || "Failed to delete printer" });
  }
};

export const testPrinter = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    const printerId = Number(req.params.printerId || 0);

    const db = req.prisma || prisma;
    const printer = await db.printer.findFirst({
      where: { id: printerId, restaurantId },
    });

    if (!printer) return res.status(404).send({ message: "Printer not found" });

    const result = await testPrinterConnection({
      ipAddress: printer.ipAddress,
      port: printer.port || 9100,
      timeoutMs: 3000,
    });

    return res.send({ ok: true, printer, result });
  } catch (err) {
    return res.status(500).send({ message: err?.message || "Printer test failed" });
  }
};

/**
 * KITCHEN STATION MANAGEMENT
 */
export const getStations = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    if (!restaurantId) return res.status(400).send({ message: "Restaurant ID required" });

    const db = req.prisma || prisma;
    let stations = await db.kitchenStation.findMany({
      where: { restaurantId },
      include: { printer: true, _count: { select: { menuItems: true } } },
      orderBy: { createdAt: "asc" },
    });

    // Auto-create default HOT KITCHEN station if restaurant has no stations yet
    if (stations.length === 0) {
      const defaultStation = await db.kitchenStation.create({
        data: {
          restaurantId,
          name: "HOT KITCHEN",
          code: "HOT",
          description: "Default Main Kitchen Station",
          isDefault: true,
          isActive: true,
        },
        include: { printer: true, _count: { select: { menuItems: true } } },
      });
      stations = [defaultStation];
    }

    return res.send({ ok: true, stations });
  } catch (err) {
    return res.status(500).send({ message: err?.message || "Failed to fetch stations" });
  }
};

export const createStation = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    if (!restaurantId) return res.status(400).send({ message: "Restaurant ID required" });

    const { name, code, description, printerId, isDefault } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).send({ message: "Station name is required" });
    }

    const db = req.prisma || prisma;
    const station = await db.kitchenStation.create({
      data: {
        restaurantId,
        name: String(name).trim().toUpperCase(),
        code: code ? String(code).trim().toUpperCase() : String(name).slice(0, 3).toUpperCase(),
        description: description ? String(description).trim() : null,
        printerId: printerId ? Number(printerId) : null,
        isDefault: Boolean(isDefault),
        isActive: true,
      },
      include: { printer: true },
    });

    return res.send({ ok: true, station });
  } catch (err) {
    return res.status(500).send({ message: err?.message || "Failed to create station" });
  }
};

export const updateStation = async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId || req.user?.restaurantId || 0);
    const stationId = Number(req.params.stationId || 0);

    const db = req.prisma || prisma;
    const station = await db.kitchenStation.update({
      where: { id: stationId, restaurantId },
      data: {
        ...(req.body.name ? { name: String(req.body.name).trim().toUpperCase() } : {}),
        ...(req.body.code !== undefined ? { code: req.body.code ? String(req.body.code).trim().toUpperCase() : null } : {}),
        ...(req.body.description !== undefined ? { description: req.body.description ? String(req.body.description).trim() : null } : {}),
        ...(req.body.printerId !== undefined ? { printerId: req.body.printerId ? Number(req.body.printerId) : null } : {}),
        ...(req.body.isDefault !== undefined ? { isDefault: Boolean(req.body.isDefault) } : {}),
        ...(req.body.isActive !== undefined ? { isActive: Boolean(req.body.isActive) } : {}),
      },
      include: { printer: true },
    });

    return res.send({ ok: true, station });
  } catch (err) {
    return res.status(500).send({ message: err?.message || "Failed to update station" });
  }
};
