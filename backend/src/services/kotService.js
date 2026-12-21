import { generateKotEscposBuffer, printToNetworkPrinter } from "./escposService.js";
import { createAndDispatchNotification } from "./notificationService.js";
import { NOTIFICATION_TYPES, RECIPIENT_TYPES } from "../constants/notificationTypes.js";
import { logAuditEvent } from "./auditLogService.js";
import { triggerOrderDeliveredReviewRequest } from "./reviewNotificationService.js";

const calculateKotEstimatedPrepMinutes = ({ items = [], prepTimeMap = null, defaultPrepMinutes = 15 } = {}) => {
    const fallback = Number(defaultPrepMinutes) > 0 ? Number(defaultPrepMinutes) : 15;
    let maxMins = 0;
    for (const it of items) {
        const mapped = prepTimeMap && it?.menuItemId ? Number(prepTimeMap.get(it.menuItemId) || 0) : 0;
        const itemMins = Number(it?.prepTimeMinutes || mapped || 0);
        if (itemMins > maxMins) maxMins = itemMins;
    }
    return maxMins > 0 ? maxMins : fallback;
};

const computeEstimatedReadyAt = ({ startedAt = new Date(), estimatedPrepTimeMinutes = 15 } = {}) => {
    const startMs = new Date(startedAt).getTime();
    const mins = Math.max(1, Number(estimatedPrepTimeMinutes || 15));
    return new Date(startMs + mins * 60000);
};

/**
 * Generate sequential, concurrency-safe KOT number for a restaurant
 */
export const getNextKotNumber = async (tx, restaurantId) => {
    const restaurant = await tx.restaurant.update({
        where: { id: restaurantId },
        data: { nextKotNumber: { increment: 1 } },
        select: { nextKotNumber: true },
    });
    const seq = restaurant.nextKotNumber - 1;
    return {
        seq,
        kotNo: `KOT-${String(seq).padStart(3, "0")}`,
    };
};

/**
 * Create Station-routed KOT tickets for an order
 */
export const createKotsForOrder = async ({ prisma, tx = prisma, order, actor, idempotencyKey = null } = {}) => {
    const restaurantId = Number(order.restaurantId);
    if (!restaurantId) throw new Error("restaurant_id_required");

    // 1. Idempotency Check: Avoid duplicate KOTs for double clicks or retries
    if (idempotencyKey) {
        if (order?.id) {
            const existingForOrder = await tx.kitchenOrderTicket.findMany({
                where: { restaurantId, orderId: Number(order.id) },
                include: { items: true, station: true },
            });
            const matched = existingForOrder.filter(
                (k) => k.idempotencyKey === idempotencyKey || String(k.idempotencyKey || "").startsWith(`${idempotencyKey}_st_`)
            );
            if (matched.length > 0) {
                return matched;
            }
        } else {
            const existing = await tx.kitchenOrderTicket.findMany({
                where: { restaurantId, idempotencyKey },
                include: { items: true, station: true },
            });
            if (existing.length > 0) {
                return existing;
            }
        }
    } else if (order?.id && typeof tx.kitchenOrderTicket?.findMany === "function") {
        const existingNewKots = await tx.kitchenOrderTicket.findMany({
            where: { restaurantId, orderId: Number(order.id), type: "NEW" },
            include: { items: true, station: true },
        });
        if (existingNewKots.length > 0) {
            return existingNewKots;
        }
    }

    // 2. Fetch Order Items with Menu Item Station & Prep Time Mappings
    const orderItems = await tx.orderItem.findMany({
        where: { orderId: order.id },
    });
    if (!orderItems.length) return [];

    const menuItemIds = [...new Set(orderItems.map((i) => i.menuItemId).filter(Boolean))];
    const menuItems = menuItemIds.length > 0
        ? await tx.menuItem.findMany({
              where: { id: { in: menuItemIds } },
              select: { id: true, kitchenStationId: true, prepTimeMinutes: true, dietaryType: true },
          })
        : [];
    const stationMap = new Map(menuItems.map((m) => [m.id, m.kitchenStationId]));
    const prepTimeMap = new Map(menuItems.map((m) => [m.id, m.prepTimeMinutes || null]));
    const dietaryTypeMap = new Map(menuItems.map((m) => [m.id, String(m.dietaryType || "VEG").toUpperCase()]));

    // Fetch restaurant Print-Based Serving config & default prep time fallback
    const restaurantCfg = typeof tx.restaurant?.findUnique === "function"
        ? await tx.restaurant.findUnique({
              where: { id: restaurantId },
              select: { kitchenDefaultPrepMinutes: true, kitchenPrintServingMode: true },
          }).catch(() => null)
        : null;
    const isPrintServingMode = Boolean(restaurantCfg?.kitchenPrintServingMode);
    const defaultPrepMinutes = Number(restaurantCfg?.kitchenDefaultPrepMinutes || 15);

    // Optional automatic station-to-chef lookup when Print-Based Serving Mode is enabled
    // Rule: Only auto-assign if a single unambiguous active chef is dedicated to that KitchenStation.
    // Otherwise leave unassigned so it sits in the shared eligible chef queue for that station.
    const autoStationChefMap = new Map();
    if (isPrintServingMode && typeof tx.user?.findMany === "function") {
        const stationChefs = await tx.user.findMany({
            where: {
                restaurantId,
                isActive: true,
                role: "CHEF",
                assignedStationId: { not: null },
            },
            select: { id: true, name: true, assignedStationId: true },
        }).catch(() => []);
        const byStation = new Map();
        for (const ch of stationChefs) {
            const sid = Number(ch.assignedStationId);
            if (!byStation.has(sid)) byStation.set(sid, []);
            byStation.get(sid).push(ch);
        }
        for (const [sid, list] of byStation.entries()) {
            if (list.length === 1) {
                autoStationChefMap.set(sid, list[0]);
            }
        }
    }

    // 3. Fetch Restaurant Kitchen Stations
    const stations = await tx.kitchenStation.findMany({
        where: { restaurantId, isActive: true },
        include: { printer: true },
    });

    let defaultStation = stations.find((s) => s.isDefault) || stations[0] || null;

    // Group order items by target kitchen station ID
    const itemsByStation = new Map();
    for (const item of orderItems) {
        let stationId = item.menuItemId ? stationMap.get(item.menuItemId) : null;
        if (!stationId && defaultStation) {
            stationId = defaultStation.id;
        }

        const key = stationId || "UNASSIGNED";
        if (!itemsByStation.has(key)) {
            itemsByStation.set(key, []);
        }
        itemsByStation.get(key).push(item);
    }

    const createdKots = [];
    const priority = order.priority ? String(order.priority).toUpperCase() : "NORMAL";

    let effectiveWaiterId = actor?.userId || null;
    let effectiveWaiterName = actor?.userName || null;

    if (order.tableSessionId) {
        const session = await tx.tableSession.findUnique({
            where: { id: order.tableSessionId },
            select: { waiterId: true, waiterName: true, tableId: true },
        });
        if (session?.waiterId) {
            effectiveWaiterId = session.waiterId;
            effectiveWaiterName = session.waiterName || effectiveWaiterName;
        } else if (session?.tableId && typeof tx.diningTable?.findUnique === "function") {
            const dTable = await tx.diningTable.findUnique({
                where: { id: session.tableId },
                select: { assignedWaiterId: true, assignedWaiterName: true },
            }).catch(() => null);
            if (dTable?.assignedWaiterId) {
                effectiveWaiterId = dTable.assignedWaiterId;
                effectiveWaiterName = dTable.assignedWaiterName || effectiveWaiterName;
            }
        }
    }
    if (!effectiveWaiterId && order.tableNo && typeof tx.diningTable?.findMany === "function") {
        const matching = await tx.diningTable.findMany({
            where: { restaurantId, tableNo: String(order.tableNo).trim() },
            select: { assignedWaiterId: true, assignedWaiterName: true, section: true },
        });
        let dTable = null;
        if (matching.length === 1) {
            dTable = matching[0];
        } else if (matching.length > 1 && order.section) {
            dTable = matching.find(
                (m) => String(m.section || "").trim().toLowerCase() === String(order.section).trim().toLowerCase()
            );
        }
        if (dTable?.assignedWaiterId) {
            effectiveWaiterId = dTable.assignedWaiterId;
            effectiveWaiterName = dTable.assignedWaiterName || effectiveWaiterName;
        }
    }

    // 4. Create separate KOT for each station group inside transaction
    for (const [stKey, items] of itemsByStation.entries()) {
        const stationObj = typeof stKey === "number" ? stations.find((s) => s.id === stKey) : null;
        const stationName = stationObj?.name || (defaultStation ? defaultStation.name : "MAIN KITCHEN");

        // Calculate max estimated prep time for items in this station ticket
        const maxPrepTime = calculateKotEstimatedPrepMinutes({
            items,
            prepTimeMap,
            defaultPrepMinutes,
        });

        const { seq, kotNo } = await getNextKotNumber(tx, restaurantId);

        const rawOrderStatus = String(order.status || "").toUpperCase();
        const isTerminalOrLater = ["PREPARING", "READY", "READY_ESTIMATED", "SERVED", "DELIVERED", "CANCELLED"].includes(rawOrderStatus);
        const isAutoRoutedToStation = isPrintServingMode && Boolean(stationObj?.id);
        const initialStatus = isTerminalOrLater
            ? rawOrderStatus
            : isAutoRoutedToStation
              ? "PREPARING"
              : "PENDING";

        const autoStartTime = initialStatus === "PREPARING" ? new Date() : null;
        const estimatedReadyAt =
            initialStatus === "PREPARING"
                ? computeEstimatedReadyAt({ startedAt: autoStartTime, estimatedPrepTimeMinutes: maxPrepTime })
                : null;

        const autoAssignedChef =
            isPrintServingMode && !isTerminalOrLater && stationObj?.id
                ? autoStationChefMap.get(Number(stationObj.id)) || null
                : null;
        const autoAssignedAt = autoAssignedChef ? new Date() : null;

        const kot = await tx.kitchenOrderTicket.create({
            data: {
                kotNo,
                sequenceNumber: seq,
                restaurantId,
                tableSessionId: order.tableSessionId || null,
                orderId: order.id,
                stationId: stationObj?.id || null,
                stationName,
                tableNo: order.tableNo || null,
                waiterId: effectiveWaiterId,
                waiterName: effectiveWaiterName || actor?.userName || order.customerName || "Staff",
                type: "NEW",
                status: initialStatus,
                priority: ["NORMAL", "HIGH", "URGENT"].includes(priority) ? priority : "NORMAL",
                estimatedPrepTimeMinutes: maxPrepTime,
                ...(autoStartTime ? { startedAt: autoStartTime, estimatedReadyAt } : {}),
                printed: false,
                printStatus: "NOT_PRINTED",
                notes: order.notes || null,
                createdAt: order.createdAt || new Date(),
                idempotencyKey: idempotencyKey ? `${idempotencyKey}_st_${stKey}` : null,
                items: {
                    create: items.map((it) => ({
                        orderItemId: it.id,
                        menuItemId: it.menuItemId,
                        itemName: it.itemName,
                        dietaryType: String(it.dietaryType || (it.menuItemId ? dietaryTypeMap.get(it.menuItemId) : null) || "VEG").toUpperCase(),
                        variantId: it.variantId || null,
                        variantName: it.variantName || null,
                        variantPrice: it.variantPrice || null,
                        selectedModifiers: it.selectedModifiers || null,
                        notes: it.notes || null,
                        qty: it.qty,
                        status: String(it.status || "").toUpperCase() === "CANCELLED" ? "CANCELLED" : initialStatus,
                        ...(autoStartTime ? { startedAt: autoStartTime } : {}),
                        ...(autoAssignedChef
                            ? {
                                  assignedChefId: autoAssignedChef.id,
                                  assignedChefName: autoAssignedChef.name,
                                  assignmentSource: "AUTO_PRINT_STATION",
                                  assignedAt: autoAssignedAt,
                              }
                            : {}),
                    })),
                },
            },
            include: {
                items: true,
                station: { include: { printer: true } },
            },
        });

        createdKots.push(kot);
    }

    if (createdKots.some((k) => String(k.status || "").toUpperCase() === "PREPARING")) {
        const syncedOrder = await syncParentOrderStatusFromKots({ prisma: tx, orderId: order.id }).catch(() => null);
        if (syncedOrder?.status) {
            order.status = syncedOrder.status;
        }
    }

    return createdKots;
};

/**
 * Record a KOT Print Log entry safely (never throws if table is unavailable in unit-test mocks)
 */
const recordKotPrintLog = async ({
    prisma,
    restaurantId,
    kotId,
    printerId = null,
    printerName = null,
    eventType = "AUTO_PRINT",
    status = "SUCCESS",
    errorMessage = null,
    attemptNumber = 1,
    actor = null,
} = {}) => {
    if (typeof prisma?.kotPrintLog?.create !== "function") return null;
    try {
        return await prisma.kotPrintLog.create({
            data: {
                restaurantId: Number(restaurantId),
                kotId: Number(kotId),
                printerId: printerId ? Number(printerId) : null,
                printerName: printerName || null,
                eventType,
                status,
                errorMessage: errorMessage ? String(errorMessage).slice(0, 500) : null,
                attemptNumber: Number(attemptNumber || 1),
                triggeredByUserId: actor?.userId || actor?.id || null,
                triggeredByName: actor?.userName || actor?.name || null,
            },
        });
    } catch {
        return null;
    }
};

/**
 * Dispatch ESC/POS Print job to Network Printer
 * - Idempotent for automatic prints: never creates duplicate print jobs if already printed or printing.
 * - Never changes preparation or delivery status (kot.status remains untouched).
 * - Accurately records print success/failure in KitchenOrderTicket & KotPrintLog.
 */
export const dispatchKotPrint = async ({
    prisma,
    kotId,
    isReprint = false,
    actor = null,
    networkPrintFn = printToNetworkPrinter,
} = {}) => {
    const kId = Number(kotId);
    const kot = await prisma.kitchenOrderTicket.findUnique({
        where: { id: kId },
        include: {
            items: true,
            station: { include: { printer: true } },
            order: { select: { id: true, orderNo: true } },
            restaurant: { select: { id: true, name: true } },
        },
    });

    if (!kot) throw new Error("kot_not_found");

    // Duplicate-print guard for automatic initial prints
    if (!isReprint && (kot.printed || kot.printStatus === "PRINTED" || kot.printStatus === "PRINTING")) {
        return { ok: true, alreadyPrinted: true, kot };
    }

    // Atomic claim for initial auto-print to prevent concurrent duplicate jobs
    if (!isReprint && typeof prisma.kitchenOrderTicket?.updateMany === "function") {
        const claimed = await prisma.kitchenOrderTicket.updateMany({
            where: {
                id: kId,
                printed: false,
                printStatus: { notIn: ["PRINTED", "PRINTING"] },
            },
            data: { printStatus: "PRINTING" },
        });
        if (claimed && typeof claimed.count === "number" && claimed.count === 0) {
            const existing = await prisma.kitchenOrderTicket.findUnique({
                where: { id: kId },
                include: { items: true, station: { include: { printer: true } } },
            });
            return { ok: Boolean(existing?.printed), alreadyPrinted: true, kot: existing || kot };
        }
    }

    let printer = kot.station?.printer;
    if ((!printer || !printer.isActive || !printer.ipAddress) && typeof prisma.printer?.findFirst === "function") {
        printer = await prisma.printer.findFirst({
            where: {
                restaurantId: kot.restaurantId,
                isActive: true,
                isBillingPrinter: false,
                ipAddress: { not: null },
            },
            orderBy: [{ isDefault: "desc" }, { id: "asc" }],
        }).catch(() => null);
    }

    const eventType = isReprint ? "REPRINT" : "AUTO_PRINT";
    const attemptNumber = (kot.reprintCount || 0) + 1;

    if (!printer || !printer.isActive || !printer.ipAddress) {
        const errorMsg = "No active IP printer configured for station";
        const updated = await prisma.kitchenOrderTicket.update({
            where: { id: kot.id },
            data: {
                printed: false,
                printStatus: "FAILED",
                printError: errorMsg,
            },
            include: { items: true, station: { include: { printer: true } } },
        });
        const printLog = await recordKotPrintLog({
            prisma,
            restaurantId: kot.restaurantId,
            kotId: kot.id,
            printerId: printer?.id || null,
            printerName: printer?.name || null,
            eventType,
            status: "FAILED",
            errorMessage: errorMsg,
            attemptNumber,
            actor,
        });
        return { ok: false, message: "No printer mapped", kot: updated, printLog };
    }

    try {
        const enrichedKot = {
            ...kot,
            restaurantName: kot.restaurant?.name || "TIFFZY",
            orderNo: kot.order?.orderNo || (kot.orderId ? `ORD-${kot.orderId}` : ""),
        };
        const buffer = generateKotEscposBuffer({ kot: enrichedKot, paperWidth: printer.paperWidth });
        await networkPrintFn({
            ipAddress: printer.ipAddress,
            port: printer.port || 9100,
            buffer,
        });

        const updated = await prisma.kitchenOrderTicket.update({
            where: { id: kot.id },
            data: {
                printed: true,
                printStatus: "PRINTED",
                printedAt: new Date(),
                printError: null,
            },
            include: { items: true, station: { include: { printer: true } } },
        });

        const printLog = await recordKotPrintLog({
            prisma,
            restaurantId: kot.restaurantId,
            kotId: kot.id,
            printerId: printer.id,
            printerName: printer.name,
            eventType,
            status: "SUCCESS",
            attemptNumber,
            actor,
        });

        return { ok: true, kot: updated, printLog };
    } catch (err) {
        const errorMsg = String(err?.message || "Print failed");
        const updated = await prisma.kitchenOrderTicket.update({
            where: { id: kot.id },
            data: {
                printed: false,
                printStatus: "FAILED",
                printError: errorMsg,
            },
            include: { items: true, station: { include: { printer: true } } },
        });

        const printLog = await recordKotPrintLog({
            prisma,
            restaurantId: kot.restaurantId,
            kotId: kot.id,
            printerId: printer.id,
            printerName: printer.name,
            eventType,
            status: "FAILED",
            errorMessage: errorMsg,
            attemptNumber,
            actor,
        });

        return { ok: false, message: errorMsg, kot: updated, printLog };
    }
};

/**
 * Idempotently ensure all active kitchen-routed KOTs and their active items
 * are in PREPARING status when Print-Based Order Serving Mode is enabled.
 * Independent of printer status (PRINT_FAILED / NOT_PRINTED / PRINTED).
 */
export const ensurePrintModeRoutedKotsPreparing = async ({
    prisma,
    restaurantId,
    kotIds = null,
    realtime = null,
} = {}) => {
    const rid = Number(restaurantId);
    if (!rid || typeof prisma?.kitchenOrderTicket?.findMany !== "function") {
        return { skipped: true, transitionedKotIds: [], kots: [] };
    }

    const restaurant = typeof prisma.restaurant?.findUnique === "function"
        ? await prisma.restaurant.findUnique({
              where: { id: rid },
              select: { id: true, kitchenPrintServingMode: true },
          }).catch(() => null)
        : null;

    if (!restaurant?.kitchenPrintServingMode) {
        return { skipped: true, reason: "print_serving_mode_disabled", transitionedKotIds: [], kots: [] };
    }

    const idFilter = Array.isArray(kotIds) && kotIds.length > 0
        ? { id: { in: kotIds.map((id) => Number(id)).filter(Boolean) } }
        : {};

    const candidates = await prisma.kitchenOrderTicket.findMany({
        where: {
            restaurantId: rid,
            ...idFilter,
            status: { in: ["PENDING", "ACCEPTED", "PRINTED", "PRINT_FAILED", "PREPARING"] },
        },
        include: {
            items: true,
            station: { include: { printer: true } },
        },
    }).catch(() => []);

    const prePrepStatuses = new Set(["PENDING", "ACCEPTED", "PRINTED", "PRINT_FAILED"]);
    const prePrepItemStatuses = new Set(["PENDING", "ACCEPTED"]);
    const transitionedKots = [];
    const now = new Date();
    const io = realtime?.io || null;
    const staff = realtime?.staff || null;

    for (const kot of candidates || []) {
        if (!kot?.id) continue;
        const items = Array.isArray(kot.items) ? kot.items : [];
        const hasStationRoute = Boolean(kot.stationId || kot.station?.id);
        const hasChefAssignment = items.some((it) => Boolean(it.assignedChefId));
        if (!hasStationRoute && !hasChefAssignment) continue;

        const kotUpper = String(kot.status || "").toUpperCase();
        const needsKotTransition = prePrepStatuses.has(kotUpper);
        const pendingItemIds = items
            .filter((it) => prePrepItemStatuses.has(String(it?.status || "").toUpperCase()))
            .map((it) => it.id)
            .filter(Boolean);

        if (!needsKotTransition && pendingItemIds.length === 0) continue;

        let changed = false;

        if (pendingItemIds.length > 0 && typeof prisma.kitchenOrderTicketItem?.updateMany === "function") {
            const itemRes = await prisma.kitchenOrderTicketItem.updateMany({
                where: {
                    kotId: kot.id,
                    status: { in: ["PENDING", "ACCEPTED"] },
                },
                data: {
                    status: "PREPARING",
                    startedAt: now,
                },
            }).catch(() => ({ count: 0 }));
            if (itemRes?.count > 0) changed = true;
        } else if (pendingItemIds.length > 0 && typeof prisma.kitchenOrderTicketItem?.update === "function") {
            for (const itemId of pendingItemIds) {
                await prisma.kitchenOrderTicketItem.update({
                    where: { id: itemId },
                    data: { status: "PREPARING", startedAt: now },
                }).catch(() => null);
                changed = true;
            }
        }

        const estimatedReadyAt =
            kot.estimatedReadyAt ||
            computeEstimatedReadyAt({
                startedAt: kot.startedAt || now,
                estimatedPrepTimeMinutes: kot.estimatedPrepTimeMinutes || 15,
            });

        if (needsKotTransition && typeof prisma.kitchenOrderTicket?.updateMany === "function") {
            const kotRes = await prisma.kitchenOrderTicket.updateMany({
                where: {
                    id: kot.id,
                    status: { in: ["PENDING", "ACCEPTED", "PRINTED", "PRINT_FAILED"] },
                },
                data: {
                    status: "PREPARING",
                    ...(kot.startedAt ? {} : { startedAt: now }),
                    estimatedReadyAt,
                },
            }).catch(() => ({ count: 0 }));
            if (kotRes?.count > 0) changed = true;
        } else if (needsKotTransition && typeof prisma.kitchenOrderTicket?.update === "function") {
            await prisma.kitchenOrderTicket.update({
                where: { id: kot.id },
                data: {
                    status: "PREPARING",
                    ...(kot.startedAt ? {} : { startedAt: now }),
                    estimatedReadyAt,
                },
            }).catch(() => null);
            changed = true;
        }

        if (!changed) continue;

        if (kot.orderId) {
            await syncParentOrderStatusFromKots({ prisma, orderId: kot.orderId }).catch(() => null);
        }

        const updatedKot = await prisma.kitchenOrderTicket.findUnique({
            where: { id: kot.id },
            include: { items: true, station: { include: { printer: true } } },
        }).catch(() => null);

        if (updatedKot) {
            transitionedKots.push(updatedKot);
            if (staff) {
                staff.to(`restaurant_${rid}`).emit("kot:updated", updatedKot);
                staff.to(`restaurant:${rid}`).emit("kot:updated", updatedKot);
                staff.to(`restaurant_${rid}`).emit("kot:status_updated", updatedKot);
                staff.to(`restaurant:${rid}`).emit("kot:status_updated", updatedKot);
            }
            if (io) {
                io.to(`restaurant_${rid}`).emit("kot:updated", updatedKot);
                io.to(`restaurant:${rid}`).emit("kot:updated", updatedKot);
                io.to(`restaurant_${rid}`).emit("kot:status_updated", updatedKot);
                io.to(`restaurant:${rid}`).emit("kot:status_updated", updatedKot);
            }
        }
    }

    return {
        skipped: false,
        transitionedKotIds: transitionedKots.map((k) => k.id),
        kots: transitionedKots,
    };
};

/**
 * Automatically print newly created KOTs when Print-Based Order Serving Mode is enabled.
 */
export const autoPrintKotsIfEnabled = async ({
    prisma,
    restaurantId,
    kots = [],
    realtime = null,
    networkPrintFn = printToNetworkPrinter,
} = {}) => {
    const rid = Number(restaurantId);
    if (!rid || !Array.isArray(kots) || kots.length === 0) {
        return { skipped: true, results: [] };
    }

    const restaurant = typeof prisma.restaurant?.findUnique === "function"
        ? await prisma.restaurant.findUnique({
              where: { id: rid },
              select: { id: true, kitchenPrintServingMode: true },
          }).catch(() => null)
        : null;

    if (!restaurant?.kitchenPrintServingMode) {
        return { skipped: true, reason: "print_serving_mode_disabled", results: [] };
    }

    await ensurePrintModeRoutedKotsPreparing({
        prisma,
        restaurantId: rid,
        kotIds: kots.map((k) => k?.id).filter(Boolean),
        realtime,
    }).catch(() => null);

    const io = realtime?.io || null;
    const staff = realtime?.staff || null;
    const results = [];

    for (const kot of kots) {
        if (!kot?.id) continue;
        try {
            const res = await dispatchKotPrint({
                prisma,
                kotId: kot.id,
                isReprint: false,
                networkPrintFn,
            });
            results.push(res);

            if (res?.kot && !res?.alreadyPrinted) {
                const eventName = res.ok ? "kot:printed" : "kot:print_failed";
                if (staff) {
                    staff.to(`restaurant_${rid}`).emit(eventName, res.kot);
                    staff.to(`restaurant:${rid}`).emit(eventName, res.kot);
                    staff.to(`restaurant_${rid}`).emit("kot:updated", res.kot);
                    staff.to(`restaurant:${rid}`).emit("kot:updated", res.kot);
                }
                if (io) {
                    io.to(`restaurant_${rid}`).emit(eventName, res.kot);
                    io.to(`restaurant:${rid}`).emit(eventName, res.kot);
                    io.to(`restaurant_${rid}`).emit("kot:updated", res.kot);
                    io.to(`restaurant:${rid}`).emit("kot:updated", res.kot);
                }
            }
        } catch (err) {
            results.push({ ok: false, kotId: kot.id, message: err?.message || "Auto-print failed" });
        }
    }

    return { skipped: false, results };
};

/**
 * Fetch real Thermal Print Job History logs for Hardware & Print Logs UI
 */
export const getKotPrintLogs = async ({ prisma, restaurantId, limit = 50 } = {}) => {
    const rid = Number(restaurantId);
    if (!rid) return [];
    if (typeof prisma?.kotPrintLog?.findMany !== "function") return [];

    return prisma.kotPrintLog.findMany({
        where: { restaurantId: rid },
        include: {
            kot: {
                select: {
                    id: true,
                    kotNo: true,
                    orderId: true,
                    tableNo: true,
                    stationName: true,
                    printStatus: true,
                    printed: true,
                    order: { select: { orderNo: true } },
                },
            },
            printer: {
                select: {
                    id: true,
                    name: true,
                    ipAddress: true,
                    port: true,
                },
            },
        },
        orderBy: { createdAt: "desc" },
        take: Math.min(200, Math.max(1, Number(limit || 50))),
    });
};

/**
 * Helper to evaluate and sync parent Order status when all KOTs reach READY or DELIVERED
 */
export const syncParentOrderStatusFromKots = async ({ prisma, orderId }) => {
    if (!orderId) return null;

    const existingOrder = await prisma.order.findUnique({
        where: { id: Number(orderId) },
        select: { id: true, status: true },
    });
    if (existingOrder && String(existingOrder.status || "").toUpperCase() === "CANCELLED") {
        return existingOrder;
    }

    const allKots = await prisma.kitchenOrderTicket.findMany({
        where: { orderId: Number(orderId) },
        select: {
            status: true,
            items: { select: { status: true } },
        },
    });

    if (!allKots.length) return null;

    const activeKots = allKots.filter((k) => k.status !== "CANCELLED");
    if (!activeKots.length) {
        const updatedOrder = await prisma.order.update({
            where: { id: Number(orderId) },
            data: { status: "CANCELLED" },
            include: { items: true },
        });
        return updatedOrder;
    }

    const activeItems = activeKots.flatMap((k) =>
        Array.isArray(k.items) && k.items.length > 0
            ? k.items.filter((it) => String(it.status || "").toUpperCase() !== "CANCELLED")
            : [{ status: k.status }]
    );

    const isItemDelivered = (st) => {
        const s = String(st || "").toUpperCase();
        return s === "SERVED" || s === "DELIVERED";
    };
    const isItemReadyOrLater = (st) => {
        const s = String(st || "").toUpperCase();
        return s === "READY" || s === "OUT_FOR_SERVICE" || isItemDelivered(s);
    };
    const isItemPreparingOrLater = (st) => {
        const s = String(st || "").toUpperCase();
        return s === "PREPARING" || s === "READY_ESTIMATED" || isItemReadyOrLater(s);
    };

    const allServed = activeItems.length > 0 && activeItems.every((it) => isItemDelivered(it.status));
    const anyServed = activeItems.some((it) => isItemDelivered(it.status));
    const allReadyOrServed = activeItems.length > 0 && activeItems.every((it) => isItemReadyOrLater(it.status));
    const anyPreparing = activeItems.some((it) => isItemPreparingOrLater(it.status));

    let nextOrderStatus = null;
    if (allServed) {
        nextOrderStatus = "DELIVERED";
    } else if (anyServed) {
        nextOrderStatus = "PARTIALLY_DELIVERED";
    } else if (allReadyOrServed) {
        nextOrderStatus = "READY";
    } else if (anyPreparing) {
        nextOrderStatus = "PREPARING";
    }

    if (nextOrderStatus) {
        const currentOrder = await prisma.order.findUnique({
            where: { id: Number(orderId) },
            select: { status: true },
        });
        if (currentOrder && currentOrder.status !== nextOrderStatus && currentOrder.status !== "DELIVERED") {
            const updatedOrder = await prisma.order.update({
                where: { id: Number(orderId) },
                data: { status: nextOrderStatus },
                include: {
                    items: true,
                    customer: true,
                    kots: { include: { items: true } },
                    tableSession: true,
                },
            });
            if (nextOrderStatus === "DELIVERED") {
                triggerOrderDeliveredReviewRequest({ prisma, order: updatedOrder }).catch(() => {});
            }
            return updatedOrder;
        }
    }
    return null;
};

/**
 * Mark KOT status transition (PENDING -> ACCEPTED -> PREPARING -> READY -> SERVED / CANCELLED)
 */
export const updateKotStatus = async ({ prisma, kotId, restaurantId, nextStatus, expectedStatus = null, actor = null } = {}) => {
    const id = Number(kotId);
    const validStatuses = ["PENDING", "ACCEPTED", "PRINTED", "PRINT_FAILED", "PREPARING", "READY_ESTIMATED", "READY", "ARCHIVED", "SERVED", "CANCELLED"];
    const status = String(nextStatus || "").trim().toUpperCase();
    const expected = expectedStatus ? String(expectedStatus).trim().toUpperCase() : null;

    if (!validStatuses.includes(status)) {
        throw new Error(`Invalid KOT status '${nextStatus}'`);
    }

    const existing = await prisma.kitchenOrderTicket.findFirst({
        where: { id, restaurantId: Number(restaurantId) },
        include: { items: true, station: true },
    });

    if (!existing) throw new Error("kot_not_found");
    if (String(existing.status || "").toUpperCase() === "CANCELLED" && status !== "CANCELLED") {
        const conflictErr = new Error("Cancelled KOT cannot be moved back to an active state.");
        conflictErr.status = 409;
        conflictErr.code = "KOT_CANCELLED";
        throw conflictErr;
    }
    if (expected && String(existing.status || "").toUpperCase() !== expected) {
        const conflictErr = new Error(`KOT status changed from ${expected} to ${existing.status}. Please refresh.`);
        conflictErr.status = 409;
        conflictErr.code = "KOT_STATUS_CONFLICT";
        throw conflictErr;
    }

    const now = new Date();
    const updateData = {
        status,
        ...(status === "PREPARING" && !existing.startedAt
            ? {
                  startedAt: now,
                  estimatedReadyAt: computeEstimatedReadyAt({
                      startedAt: now,
                      estimatedPrepTimeMinutes: existing.estimatedPrepTimeMinutes || 15,
                  }),
              }
            : {}),
        ...(status === "READY" ? { readinessSource: "CONFIRMED" } : {}),
        ...(status === "READY_ESTIMATED" ? { readinessSource: "ESTIMATED", estimatedReadyAtReachedAt: now } : {}),
    };

    if (expected) {
        const guard = await prisma.kitchenOrderTicket.updateMany({
            where: { id, restaurantId: Number(restaurantId), status: expected },
            data: updateData,
        });
        if (!guard?.count) {
            const conflictErr = new Error("KOT was updated concurrently. Please refresh.");
            conflictErr.status = 409;
            conflictErr.code = "KOT_STATUS_CONFLICT";
            throw conflictErr;
        }
    }

    const itemStatusUpdate = {
        status: status === "DELIVERED" ? "SERVED" : status,
        ...(status === "PREPARING" ? { startedAt: now } : {}),
        ...(status === "READY" ? { readyAt: now } : {}),
        ...(status === "READY" && actor ? { preparedByUserId: actor.userId || null, preparedByName: actor.userName || actor.name || null } : {}),
        ...(status === "SERVED" || status === "DELIVERED"
            ? {
                  deliveredAt: now,
                  deliveredByUserId: actor?.userId || null,
                  deliveredByName: actor?.userName || actor?.name || null,
              }
            : {}),
    };

    const updated = await prisma.kitchenOrderTicket.update({
        where: { id },
        data: {
            ...(expected ? {} : updateData),
            ...(status !== "ARCHIVED"
                ? {
                      items: {
                          updateMany: {
                              where: { kotId: id, status: { not: "CANCELLED" } },
                              data: itemStatusUpdate,
                          },
                      },
                  }
                : {}),
        },
        include: { items: true, station: { include: { printer: true } } },
    });

    // Automatically check parent order status
    const updatedOrder = await syncParentOrderStatusFromKots({ prisma, orderId: existing.orderId });
    updated.order = updatedOrder;

    return updated;
};

/**
 * Update Item-Level KDS Status
 */
export const updateKotItemStatus = async ({ prisma, kotId, itemId, restaurantId, nextStatus, expectedStatus = null, actor = null, claimForChefId = null } = {}) => {
    const kId = Number(kotId);
    const iId = Number(itemId);
    const validStatuses = ["PENDING", "ACCEPTED", "PREPARING", "READY", "OUT_FOR_SERVICE", "SERVED", "DELIVERED", "CANCELLED"];
    const rawStatus = String(nextStatus || "").trim().toUpperCase();
    const expected = expectedStatus ? String(expectedStatus).trim().toUpperCase() : null;

    if (!validStatuses.includes(rawStatus)) {
        throw new Error(`Invalid item status '${nextStatus}'`);
    }

    // Canonical DB status for delivered items is SERVED (compatible with all existing queries & tests)
    const status = rawStatus === "DELIVERED" ? "SERVED" : rawStatus;

    const kot = await prisma.kitchenOrderTicket.findFirst({
        where: { id: kId, restaurantId: Number(restaurantId) },
        include: { items: true },
    });
    if (!kot) throw new Error("kot_not_found");

    const itemExists = kot.items.find((it) => it.id === iId);
    if (!itemExists) throw new Error("kot_item_not_found");

    const currentItemStatus = String(itemExists.status || "").toUpperCase();
    if ((String(kot.status || "").toUpperCase() === "CANCELLED" || currentItemStatus === "CANCELLED") && status !== "CANCELLED") {
        const conflictErr = new Error("Cancelled item cannot be moved back to an active state.");
        conflictErr.status = 409;
        conflictErr.code = "KOT_ITEM_CANCELLED";
        throw conflictErr;
    }
    if (expected && currentItemStatus !== expected && !(expected === "DELIVERED" && currentItemStatus === "SERVED")) {
        const conflictErr = new Error(`Item status changed from ${expected} to ${itemExists.status}. Please refresh.`);
        conflictErr.status = 409;
        conflictErr.code = "KOT_ITEM_STATUS_CONFLICT";
        throw conflictErr;
    }

    // Validate transition rules for OUT_FOR_SERVICE, SERVED/DELIVERED, and prevent delivered regression
    if ((currentItemStatus === "SERVED" || currentItemStatus === "DELIVERED") && status !== "SERVED" && status !== "CANCELLED") {
        const err = new Error(`Item is already delivered (${currentItemStatus}) and cannot transition back to '${status}'.`);
        err.status = 409;
        err.code = "KOT_ITEM_ALREADY_DELIVERED";
        throw err;
    }
    if (status === "OUT_FOR_SERVICE") {
        if (currentItemStatus !== "READY") {
            const err = new Error(`Cannot mark item OUT_FOR_SERVICE from '${currentItemStatus}'. Item must be READY.`);
            err.status = 400;
            err.code = "ITEM_NOT_READY_FOR_PICKUP";
            throw err;
        }
    } else if (status === "SERVED") {
        if (currentItemStatus === "SERVED" || currentItemStatus === "DELIVERED") {
            const reloadedKot = await prisma.kitchenOrderTicket.findUnique({
                where: { id: kId },
                include: { items: true, station: { include: { printer: true } } },
            });
            const updatedOrder = await syncParentOrderStatusFromKots({ prisma, orderId: kot.orderId });
            return { kot: reloadedKot, order: updatedOrder, alreadyDelivered: true };
        }
        if (currentItemStatus !== "READY" && currentItemStatus !== "OUT_FOR_SERVICE") {
            const err = new Error(`Cannot mark item DELIVERED from '${currentItemStatus}'. Item must be READY or OUT_FOR_SERVICE.`);
            err.status = 400;
            err.code = "ITEM_NOT_READY_FOR_DELIVERY";
            throw err;
        }
    }

    const now = new Date();
    const actorRoleUpper = String(actor?.role || "").toUpperCase();
    const isPrivilegedActor = ["OWNER", "MANAGER", "SUPER_ADMIN"].includes(actorRoleUpper);
    const resolvedClaimChefId =
        actorRoleUpper === "CHEF" && actor?.userId
            ? Number(actor.userId)
            : isPrivilegedActor && claimForChefId
              ? Number(claimForChefId)
              : null;
    const shouldClaimUnassigned =
        (status === "PREPARING" || status === "READY") &&
        !itemExists.assignedChefId &&
        Boolean(resolvedClaimChefId);
    const itemUpdateData = {
        status,
        ...(status === "PREPARING" && !itemExists.startedAt ? { startedAt: now } : {}),
        ...(shouldClaimUnassigned
            ? {
                  assignedChefId: resolvedClaimChefId,
                  assignedChefName:
                      resolvedClaimChefId === Number(actor?.userId)
                          ? actor?.userName || actor?.name || "Chef"
                          : undefined,
                  assignmentSource: "SHARED_QUEUE_CLAIM",
                  assignedAt: now,
              }
            : {}),
        ...(status === "READY" ? { readyAt: now } : {}),
        ...(status === "READY" && actor ? { preparedByUserId: actor.userId || null, preparedByName: actor.userName || actor.name || null } : {}),
        ...(status === "OUT_FOR_SERVICE" ? {
            pickedUpAt: now,
            pickedUpByUserId: actor?.userId || null,
            pickedUpByName: actor?.userName || actor?.name || null,
        } : {}),
        ...(status === "SERVED" ? {
            deliveredAt: now,
            deliveredByUserId: actor?.userId || null,
            deliveredByName: actor?.userName || actor?.name || null,
        } : {}),
    };

    if (expected) {
        const guard = await prisma.kitchenOrderTicketItem.updateMany({
            where: {
                id: iId,
                status: expected,
                ...(shouldClaimUnassigned ? { assignedChefId: null } : {}),
            },
            data: itemUpdateData,
        });
        if (!guard?.count) {
            const conflictErr = new Error(
                shouldClaimUnassigned
                    ? "This item is already being prepared by another chef."
                    : "Item was updated concurrently. Please refresh."
            );
            conflictErr.status = 409;
            conflictErr.code = "KOT_ITEM_STATUS_CONFLICT";
            throw conflictErr;
        }
    } else if (shouldClaimUnassigned && typeof prisma.kitchenOrderTicketItem?.updateMany === "function") {
        const guard = await prisma.kitchenOrderTicketItem.updateMany({
            where: {
                id: iId,
                assignedChefId: null,
                status: { in: status === "READY" ? ["PENDING", "ACCEPTED", "PREPARING"] : ["PENDING", "ACCEPTED"] },
            },
            data: itemUpdateData,
        });
        if (!guard?.count) {
            const conflictErr = new Error("This item is already being prepared by another chef.");
            conflictErr.status = 409;
            conflictErr.code = "KOT_ITEM_STATUS_CONFLICT";
            throw conflictErr;
        }
    } else {
        await prisma.kitchenOrderTicketItem.update({
            where: { id: iId },
            data: itemUpdateData,
        });
    }

    // Also sync preparedByName to the parent order item if linked
    if (itemExists.orderItemId && (status === "READY" || status === "PREPARING") && actor?.userName) {
        await prisma.orderItem.update({
            where: { id: itemExists.orderItemId },
            data: { preparedByName: actor.userName },
        }).catch(() => {});
    }

    const reloadedKot = await prisma.kitchenOrderTicket.findUnique({
        where: { id: kId },
        include: { items: true, station: { include: { printer: true } } },
    });

    // Check if all non-cancelled items in KOT are now SERVED or READY
    const activeItems = reloadedKot.items.filter((it) => it.status !== "CANCELLED");
    let autoKotStatus = reloadedKot.status;

    if (activeItems.length === 0 && reloadedKot.items.length > 0) {
        autoKotStatus = "CANCELLED";
    } else if (activeItems.length > 0 && activeItems.every((it) => it.status === "SERVED" || it.status === "DELIVERED")) {
        autoKotStatus = "SERVED";
    } else if (activeItems.length > 0 && activeItems.every((it) => it.status === "READY" || it.status === "OUT_FOR_SERVICE" || it.status === "SERVED" || it.status === "DELIVERED")) {
        autoKotStatus = "READY";
    } else if (activeItems.some((it) => it.status === "PREPARING" || it.status === "READY" || it.status === "OUT_FOR_SERVICE" || it.status === "SERVED")) {
        if (reloadedKot.status === "PENDING" || reloadedKot.status === "ACCEPTED" || reloadedKot.status === "PRINTED") {
            autoKotStatus = "PREPARING";
        }
    }

    let finalKot = reloadedKot;
    if (autoKotStatus !== reloadedKot.status) {
        finalKot = await prisma.kitchenOrderTicket.update({
            where: { id: kId },
            data: {
                status: autoKotStatus,
                ...(autoKotStatus === "CANCELLED" && !reloadedKot.cancelledAt ? { cancelledAt: new Date() } : {}),
            },
            include: { items: true, station: { include: { printer: true } } },
        });
    }

    const updatedOrder = await syncParentOrderStatusFromKots({ prisma, orderId: kot.orderId });

    return { kot: finalKot, order: updatedOrder };
};

/**
 * Update KOT & Order Priority (NORMAL, HIGH, URGENT)
 */
export const updateKotPriority = async ({ prisma, kotId, restaurantId, priority } = {}) => {
    const kId = Number(kotId);
    const validPriorities = ["NORMAL", "HIGH", "URGENT"];
    const prio = String(priority || "").trim().toUpperCase();

    if (!validPriorities.includes(prio)) {
        throw new Error(`Invalid priority '${priority}'`);
    }

    const kot = await prisma.kitchenOrderTicket.findFirst({
        where: { id: kId, restaurantId: Number(restaurantId) },
    });
    if (!kot) throw new Error("kot_not_found");

    const updatedKot = await prisma.kitchenOrderTicket.update({
        where: { id: kId },
        data: { priority: prio },
        include: { items: true, station: { include: { printer: true } } },
    });

    // Sync priority on order as well
    if (kot.orderId) {
        await prisma.order.update({
            where: { id: kot.orderId },
            data: { priority: prio },
        });
    }

    return updatedKot;
};

/**
 * Cancel an Item in KOT
 */
export const cancelKotItem = async ({ prisma, kotId, itemId, restaurantId, reason = null } = {}) => {
    return updateKotItemStatus({
        prisma,
        kotId,
        itemId,
        restaurantId,
        nextStatus: "CANCELLED",
    });
};

/**
 * Trigger KOT Reprint
 */
export const reprintKot = async ({ prisma, kotId, restaurantId, actor = null, networkPrintFn } = {}) => {
    const id = Number(kotId);
    const kot = await prisma.kitchenOrderTicket.findFirst({
        where: { id, restaurantId: Number(restaurantId) },
        include: { items: true, station: { include: { printer: true } } },
    });
    if (!kot) throw new Error("kot_not_found");

    await prisma.kitchenOrderTicket.update({
        where: { id },
        data: {
            reprintCount: { increment: 1 },
        },
    });

    return dispatchKotPrint({ prisma, kotId: id, isReprint: true, actor, networkPrintFn });
};

const formatCanonicalServiceItem = (it, rid) => {
    const resolvedTable =
        it.kot?.tableSession?.table ||
        it.kot?.order?.tableSession?.table ||
        null;
    const resolvedTableId =
        it.kot?.tableSession?.tableId ||
        it.kot?.order?.tableSession?.tableId ||
        resolvedTable?.id ||
        null;
    const resolvedSection =
        resolvedTable?.section ||
        null;
    const rawStatus = String(it.status || "PENDING").toUpperCase();
    const deliveryStatus =
        rawStatus === "SERVED" || rawStatus === "DELIVERED"
            ? "DELIVERED"
            : rawStatus === "OUT_FOR_SERVICE"
                ? "OUT_FOR_SERVICE"
                : rawStatus === "READY"
                    ? "READY_TO_SERVE"
                    : "IN_KITCHEN";

    const kotWaiterName = it.kot?.waiterId
        ? (it.kot?.waiterName || null)
        : (it.kot?.waiterName && it.kot?.waiterName !== it.kot?.order?.customerName && it.kot?.waiterName !== "Staff"
            ? it.kot.waiterName
            : null);
    const resolvedWaiterId = it.kot?.waiterId || resolvedTable?.assignedWaiterId || null;
    const resolvedWaiterName = kotWaiterName || resolvedTable?.assignedWaiterName || null;

    return {
        ...it,
        id: it.id,
        kotItemId: it.id,
        orderItemId: it.orderItemId,
        kotId: it.kotId,
        kotNo: it.kot?.kotNo || `KOT-${it.kotId}`,
        orderId: it.kot?.orderId,
        orderNo: it.kot?.order?.orderNo,
        tableId: resolvedTableId,
        section: resolvedSection,
        tableNo: String(it.kot?.tableNo || it.kot?.order?.tableNo || "N/A").trim(),
        waiterId: resolvedWaiterId,
        waiterName: resolvedWaiterName,
        printed: Boolean(it.kot?.printed),
        printStatus: it.kot?.printStatus || (it.kot?.printed ? "PRINTED" : "NOT_PRINTED"),
        printedAt: it.kot?.printedAt || null,
        stationName: it.kot?.stationName || "Kitchen",
        itemName: it.itemName,
        name: it.itemName,
        qty: it.qty,
        quantity: it.qty,
        variantId: it.variantId,
        variantName: it.variantName,
        selectedModifiers: it.selectedModifiers,
        notes: it.notes,
        status: rawStatus,
        kitchenStatus: rawStatus,
        deliveryStatus,
        preparedByName: it.preparedByName,
        assignedChefId: it.assignedChefId,
        assignedChefName: it.assignedChefName,
        startedAt: it.startedAt || null,
        readyAt: it.readyAt || null,
        pickedUpAt: it.pickedUpAt || null,
        pickedUpByUserId: it.pickedUpByUserId || null,
        pickedUpByName: it.pickedUpByName || null,
        deliveredAt: it.deliveredAt ? new Date(it.deliveredAt).toISOString() : null,
        deliveredByUserId: it.deliveredByUserId || null,
        deliveredByName: it.deliveredByName || null,
        createdAt: it.createdAt,
        restaurantId: rid,
        kot: {
            id: it.kot?.id,
            kotNo: it.kot?.kotNo,
            orderId: it.kot?.orderId,
            tableId: resolvedTableId,
            section: resolvedSection,
            tableNo: it.kot?.tableNo || it.kot?.order?.tableNo,
            waiterId: it.kot?.waiterId,
            waiterName: it.kot?.waiterName,
            stationId: it.kot?.stationId,
            stationName: it.kot?.stationName,
            status: it.kot?.status,
            priority: it.kot?.priority,
            createdAt: it.kot?.createdAt,
            order: it.kot?.order,
        },
    };
};

const SERVICE_ITEM_INCLUDE = {
    kot: {
        select: {
            id: true,
            kotNo: true,
            tableNo: true,
            tableSessionId: true,
            tableSession: {
                select: {
                    id: true,
                    tableId: true,
                    tableNo: true,
                    table: {
                        select: {
                            id: true,
                            tableNo: true,
                            section: true,
                            assignedWaiterId: true,
                            assignedWaiterName: true,
                        },
                    },
                },
            },
            orderId: true,
            waiterId: true,
            waiterName: true,
            stationId: true,
            stationName: true,
            status: true,
            priority: true,
            printed: true,
            printStatus: true,
            printedAt: true,
            createdAt: true,
            order: {
                select: {
                    id: true,
                    orderNo: true,
                    tableNo: true,
                    tableSessionId: true,
                    tableSession: {
                        select: {
                            id: true,
                            tableId: true,
                            tableNo: true,
                            table: {
                                select: {
                                    id: true,
                                    tableNo: true,
                                    section: true,
                                    assignedWaiterId: true,
                                    assignedWaiterName: true,
                                },
                            },
                        },
                    },
                    customerName: true,
                    status: true,
                },
            },
        },
    },
};

/**
 * Canonical Query: Authoritative Ready-to-Distribute Kitchen Items
 * Used across Server Station, Steward Station, and Owner KDS
 */
export const getCanonicalReadyItems = async ({ prisma, restaurantId }) => {
    const rid = Number(restaurantId);
    if (!rid) return [];

    const items = await prisma.kitchenOrderTicketItem.findMany({
        where: {
            status: "READY",
            kot: {
                restaurantId: rid,
                status: { notIn: ["CANCELLED", "SERVED", "DELIVERED"] },
                order: {
                    status: { notIn: ["CANCELLED", "DELIVERED", "COMPLETED"] },
                },
            },
        },
        include: SERVICE_ITEM_INCLUDE,
        orderBy: [
            { readyAt: "desc" },
            { createdAt: "asc" },
        ],
    });

    return items.map((it) => formatCanonicalServiceItem(it, rid));
};

/**
 * Full Kitchen Service Queue for Server Panel
 * Returns Ready to Serve, Out for Service, Recently Delivered, and All Kitchen Items.
 */
const getTimezoneOffsetMs = (timeZone, dateInput = new Date()) => {
    try {
        const d = typeof dateInput === "string" && !dateInput.endsWith("Z") ? new Date(dateInput + "Z") : new Date(dateInput);
        const utcDate = new Date(d.toLocaleString("en-US", { timeZone: "UTC" }));
        const tzDate = new Date(d.toLocaleString("en-US", { timeZone }));
        return tzDate.getTime() - utcDate.getTime();
    } catch {
        return 0;
    }
};

const getDateKeyInTimezone = (date = new Date(), timeZone = "Asia/Kolkata") => {
    return new Intl.DateTimeFormat("en-CA", { timeZone }).format(date);
};

const shiftDateKey = (dateKey, deltaDays) => {
    const [y, m, d] = String(dateKey).split("-").map(Number);
    const shifted = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return shifted.toISOString().slice(0, 10);
};

const getDayBoundsInTimezone = (dateKey, timeZone = "Asia/Kolkata") => {
    const startStr = `${dateKey}T00:00:00.000Z`;
    const endStr = `${dateKey}T23:59:59.999Z`;
    const offset = getTimezoneOffsetMs(timeZone, startStr);
    return {
        start: new Date(Date.parse(startStr) - offset),
        end: new Date(Date.parse(endStr) - offset),
    };
};

export const resolveDeliveryDateBounds = ({
    range = "today",
    date = null,
    from = null,
    to = null,
    timezone = "Asia/Kolkata",
    now = new Date(),
} = {}) => {
    const tz = timezone || "Asia/Kolkata";
    const normalizedRange = String(range || "today").toLowerCase().trim();
    const todayKey = getDateKeyInTimezone(now, tz);

    if (normalizedRange === "all") return null;

    if ((normalizedRange === "specific" || normalizedRange === "date" || (!range && date)) && date && /^\d{4}-\d{2}-\d{2}$/.test(String(date).trim())) {
        return getDayBoundsInTimezone(String(date).trim(), tz);
    }

    if ((normalizedRange === "custom" || from || to) && (from || to)) {
        const cleanFrom = from && /^\d{4}-\d{2}-\d{2}$/.test(String(from).trim()) ? String(from).trim() : null;
        const cleanTo = to && /^\d{4}-\d{2}-\d{2}$/.test(String(to).trim()) ? String(to).trim() : null;
        if (cleanFrom && cleanTo && cleanFrom > cleanTo) {
            return {
                start: getDayBoundsInTimezone(cleanTo, tz).start,
                end: getDayBoundsInTimezone(cleanFrom, tz).end,
            };
        }
        return {
            start: cleanFrom ? getDayBoundsInTimezone(cleanFrom, tz).start : null,
            end: cleanTo ? getDayBoundsInTimezone(cleanTo, tz).end : null,
        };
    }

    if (normalizedRange === "yesterday") {
        return getDayBoundsInTimezone(shiftDateKey(todayKey, -1), tz);
    }

    if (normalizedRange === "7d") {
        return {
            start: getDayBoundsInTimezone(shiftDateKey(todayKey, -7), tz).start,
            end: getDayBoundsInTimezone(todayKey, tz).end,
        };
    }

    if (normalizedRange === "30d") {
        return {
            start: getDayBoundsInTimezone(shiftDateKey(todayKey, -30), tz).start,
            end: getDayBoundsInTimezone(todayKey, tz).end,
        };
    }

    return getDayBoundsInTimezone(todayKey, tz);
};

/**
 * Authoritative Kitchen Ready / Service Queue payload for Server Panel.
 */
export const getKitchenServiceQueue = async ({
    prisma,
    restaurantId,
    deliveredRange = "today",
    deliveredDate = null,
    deliveredFrom = null,
    deliveredTo = null,
}) => {
    const rid = Number(restaurantId);
    if (!rid) {
        return {
            timezone: "Asia/Kolkata",
            readyItems: [],
            outForServiceItems: [],
            recentlyDeliveredItems: [],
            allItems: [],
            counts: {
                activeOrderCount: 0,
                activeItemCount: 0,
                activeTableCount: 0,
                readyCount: 0,
                outForServiceCount: 0,
                recentlyDeliveredCount: 0,
                allItemsCount: 0,
            },
        };
    }

    let timezone = "Asia/Kolkata";
    try {
        const rest = await prisma.restaurant?.findUnique?.({
            where: { id: rid },
            select: { timezone: true },
        });
        if (rest?.timezone) timezone = rest.timezone;
    } catch (_) {
        // Fallback to Asia/Kolkata when restaurant lookup is unavailable
    }

    const dateBounds = resolveDeliveryDateBounds({
        range: deliveredRange,
        date: deliveredDate,
        from: deliveredFrom,
        to: deliveredTo,
        timezone,
    });

    const deliveredAtFilter = dateBounds
        ? {
              ...(dateBounds.start ? { gte: dateBounds.start } : {}),
              ...(dateBounds.end ? { lte: dateBounds.end } : {}),
          }
        : { not: null };

    const items = await prisma.kitchenOrderTicketItem.findMany({
        where: {
            status: { not: "CANCELLED" },
            kot: {
                restaurantId: rid,
                status: { not: "CANCELLED" },
                order: {
                    status: { not: "CANCELLED" },
                },
            },
            OR: [
                {
                    status: { in: ["PENDING", "ACCEPTED", "PREPARING", "READY", "OUT_FOR_SERVICE"] },
                    kot: {
                        order: {
                            status: { notIn: ["DELIVERED", "COMPLETED", "CANCELLED"] },
                        },
                    },
                },
                {
                    status: { in: ["SERVED", "DELIVERED"] },
                    deliveredAt: deliveredAtFilter,
                },
            ],
        },
        include: SERVICE_ITEM_INCLUDE,
        orderBy: [
            { deliveredAt: "desc" },
            { createdAt: "desc" },
        ],
        take: 250,
    });

    const formatted = items.map((it) => formatCanonicalServiceItem(it, rid));
    const readyItems = formatted.filter((it) => it.status === "READY");
    const outForServiceItems = formatted.filter((it) => it.status === "OUT_FOR_SERVICE");
    const recentlyDeliveredItems = formatted.filter((it) => it.status === "SERVED" || it.status === "DELIVERED");
    const activeItems = formatted.filter(
        (it) =>
            !["SERVED", "DELIVERED", "CANCELLED"].includes(it.status) &&
            !["DELIVERED", "COMPLETED", "CANCELLED"].includes(String(it.kot?.order?.status || "").toUpperCase())
    );
    const activeOrderKeys = new Set(activeItems.map((it) => it.orderId || it.orderNo || it.kotId).filter(Boolean));
    const activeTables = new Set(
        activeItems
            .map((it) => it.tableId || (it.tableNo && it.tableNo !== "N/A" ? it.tableNo : null))
            .filter(Boolean)
    );

    return {
        timezone,
        readyItems,
        outForServiceItems,
        recentlyDeliveredItems,
        allItems: formatted,
        counts: {
            activeOrderCount: activeOrderKeys.size,
            activeItemCount: activeItems.length,
            activeTableCount: activeTables.size,
            readyCount: readyItems.length,
            outForServiceCount: outForServiceItems.length,
            recentlyDeliveredCount: recentlyDeliveredItems.length,
            allItemsCount: formatted.length,
        },
    };
};

/**
 * Atomically and idempotently deliver all active (non-cancelled, non-delivered) items
 * for a specific table in a restaurant upon explicit server delivery confirmation.
 * Never affects items belonging to other tables.
 */
export const deliverReadyItemsForTable = async ({
    prisma,
    restaurantId,
    tableId,
    itemIds = null,
    actor = null,
    realtime = null,
} = {}) => {
    const rid = Number(restaurantId);
    const tid = Number(tableId);
    if (!rid || !tid) {
        const err = new Error("Restaurant ID and Table ID are required");
        err.status = 400;
        err.code = "INVALID_TABLE_DELIVERY_PARAMS";
        throw err;
    }

    const actorRole = String(actor?.role || "").trim().toUpperCase();
    if (actorRole === "CHEF") {
        const err = new Error("Chef roles cannot confirm delivery. Only an authorized Server or Manager can mark items delivered.");
        err.status = 403;
        err.code = "FORBIDDEN_CHEF_DELIVERY";
        throw err;
    }

    const table = await prisma.diningTable.findFirst({
        where: { id: tid, restaurantId: rid },
        select: { id: true, restaurantId: true, tableNo: true, section: true, assignedWaiterId: true },
    });
    if (!table) {
        const err = new Error("Table not found in this restaurant");
        err.status = 404;
        err.code = "TABLE_NOT_FOUND";
        throw err;
    }

    const nowDate = new Date();
    const nowTimestamp = nowDate.getTime();
    const nowIso = nowDate.toISOString();
    const deliveredByUserId = Number(actor?.userId || actor?.id || 0) || null;
    const deliveredByName = actor?.userName || actor?.name || "Server";
    const requestedIds = Array.isArray(itemIds) && itemIds.length > 0
        ? new Set(itemIds.map((id) => Number(id)).filter(Boolean))
        : null;

    const runTx = async (tx) => {
        const eligibleStatuses = ["PENDING", "ACCEPTED", "PREPARING", "READY", "OUT_FOR_SERVICE"];
        const candidateItems = await tx.kitchenOrderTicketItem.findMany({
            where: {
                status: { in: eligibleStatuses },
                ...(requestedIds ? { id: { in: Array.from(requestedIds) } } : {}),
                kot: {
                    restaurantId: rid,
                    status: { notIn: ["CANCELLED", "SERVED", "DELIVERED"] },
                    order: {
                        status: { notIn: ["CANCELLED", "DELIVERED", "COMPLETED"] },
                    },
                },
            },
            include: {
                kot: {
                    select: {
                        id: true,
                        kotNo: true,
                        orderId: true,
                        tableNo: true,
                        tableSessionId: true,
                        tableSession: { select: { id: true, tableId: true, tableNo: true } },
                        order: {
                            select: {
                                id: true,
                                orderNo: true,
                                tableNo: true,
                                tableSessionId: true,
                                tableSession: { select: { id: true, tableId: true, tableNo: true } },
                            },
                        },
                    },
                },
            },
        });

        const tableNoLower = String(table.tableNo || "").trim().toLowerCase();
        const eligibleItems = (candidateItems || []).filter((it) => {
            const resolvedTid =
                it.kot?.tableSession?.tableId ||
                it.kot?.order?.tableSession?.tableId ||
                null;
            if (resolvedTid) {
                return Number(resolvedTid) === tid;
            }
            const resolvedTno = String(it.kot?.tableNo || it.kot?.order?.tableNo || "").trim().toLowerCase();
            return Boolean(tableNoLower && resolvedTno === tableNoLower);
        });

        if (eligibleItems.length === 0) {
            return {
                alreadyDelivered: true,
                deliveredItems: [],
                updatedKots: [],
                updatedOrders: [],
            };
        }

        const eligibleIds = eligibleItems.map((it) => it.id);
        const claim = await tx.kitchenOrderTicketItem.updateMany({
            where: {
                id: { in: eligibleIds },
                status: { in: eligibleStatuses },
            },
            data: {
                status: "SERVED",
                deliveredAt: nowDate,
                deliveredByUserId,
                deliveredByName,
            },
        });

        if (!claim?.count) {
            return {
                alreadyDelivered: true,
                deliveredItems: [],
                updatedKots: [],
                updatedOrders: [],
            };
        }

        const deliveredItems = await tx.kitchenOrderTicketItem.findMany({
            where: { id: { in: eligibleIds }, status: "SERVED" },
            include: { kot: true },
        });

        const affectedKotIds = [...new Set(eligibleItems.map((it) => Number(it.kotId)).filter(Boolean))];
        const updatedKots = [];
        for (const kId of affectedKotIds) {
            const reloadedKot = await tx.kitchenOrderTicket.findUnique({
                where: { id: kId },
                include: { items: true, station: { include: { printer: true } } },
            });
            if (!reloadedKot) continue;

            const activeItems = (reloadedKot.items || []).filter((it) => it.status !== "CANCELLED");
            let nextKotStatus = reloadedKot.status;
            if (activeItems.length > 0 && activeItems.every((it) => it.status === "SERVED" || it.status === "DELIVERED")) {
                nextKotStatus = "SERVED";
            } else if (activeItems.length > 0 && activeItems.every((it) => it.status === "READY" || it.status === "SERVED" || it.status === "DELIVERED")) {
                nextKotStatus = "READY";
            }

            if (nextKotStatus !== reloadedKot.status) {
                const savedKot = await tx.kitchenOrderTicket.update({
                    where: { id: kId },
                    data: { status: nextKotStatus },
                    include: { items: true, station: { include: { printer: true } } },
                });
                updatedKots.push(savedKot);
            } else {
                updatedKots.push(reloadedKot);
            }
        }

        const affectedOrderIds = [...new Set(eligibleItems.map((it) => Number(it.kot?.orderId)).filter(Boolean))];
        const updatedOrders = [];
        for (const ordId of affectedOrderIds) {
            const synced = await syncParentOrderStatusFromKots({ prisma: tx, orderId: ordId });
            if (synced) updatedOrders.push(synced);
        }

        if (typeof tx.diningTable?.update === "function") {
            await tx.diningTable.update({
                where: { id: tid },
                data: { updatedAt: nowDate },
            }).catch(() => {});
        }
        const sessionIds = [...new Set(eligibleItems.map((it) => Number(it.kot?.tableSessionId || it.kot?.order?.tableSessionId)).filter(Boolean))];
        if (typeof tx.tableSession?.update === "function") {
            for (const sid of sessionIds) {
                await tx.tableSession.update({
                    where: { id: sid },
                    data: { updatedAt: nowDate },
                }).catch(() => {});
            }
        }

        return {
            alreadyDelivered: false,
            deliveredItems,
            updatedKots,
            updatedOrders,
        };
    };

    const txResult = typeof prisma.$transaction === "function"
        ? await prisma.$transaction(runTx)
        : await runTx(prisma);

    const staff = realtime?.staff || null;
    const io = realtime?.io || null;

    if (!txResult.alreadyDelivered && txResult.deliveredItems.length > 0 && (staff || io)) {
        const deliveredItemIds = txResult.deliveredItems.map((it) => it.id);
        const allOrdersDelivered =
            txResult.updatedOrders.length > 0 &&
            txResult.updatedOrders.every((o) => String(o.status || "").toUpperCase() === "DELIVERED");
        const bulkPayload = {
            restaurantId: rid,
            tableId: tid,
            id: tid,
            tableNo: table.tableNo,
            section: table.section || null,
            deliveredBy: deliveredByName,
            deliveredItemIds,
            deliveredCount: deliveredItemIds.length,
            version: nowTimestamp,
            updatedAt: nowIso,
        };
        const tableUpdatePayload = {
            restaurantId: rid,
            tableId: tid,
            id: tid,
            tableNo: table.tableNo,
            section: table.section || null,
            status: allOrdersDelivered ? "DELIVERED" : "OCCUPIED",
            activeOrderStatus: allOrdersDelivered ? "DELIVERED" : undefined,
            isOccupied: true,
            version: nowTimestamp,
            updatedAt: nowIso,
        };

        const emitTargets = [staff, io].filter(Boolean);
        for (const target of emitTargets) {
            target.to(`restaurant_${rid}`).emit("food:delivered", bulkPayload);
            target.to(`restaurant:${rid}`).emit("food:delivered", bulkPayload);
            for (const item of txResult.deliveredItems) {
                const kot = txResult.updatedKots.find((k) => Number(k.id) === Number(item.kotId)) || item.kot || null;
                const itemEvt = { kotId: item.kotId, itemId: item.id, status: "SERVED", kot, item };
                target.to(`restaurant_${rid}`).emit("kot:item_updated", itemEvt);
                target.to(`restaurant:${rid}`).emit("kot:item_updated", itemEvt);
                target.to(`restaurant_${rid}`).emit("kitchen:item_status_updated", itemEvt);
                target.to(`restaurant:${rid}`).emit("kitchen:item_status_updated", itemEvt);
                target.to(`restaurant_${rid}`).emit("kitchen:item_served", itemEvt);
                target.to(`restaurant:${rid}`).emit("kitchen:item_served", itemEvt);
                target.to(`restaurant_${rid}`).emit("server.item.delivered", {
                    ...itemEvt,
                    status: "DELIVERED",
                    orderId: kot?.orderId || null,
                });
                target.to(`restaurant:${rid}`).emit("server.item.delivered", {
                    ...itemEvt,
                    status: "DELIVERED",
                    orderId: kot?.orderId || null,
                });
            }
            for (const kot of txResult.updatedKots) {
                target.to(`restaurant_${rid}`).emit("kot:status_updated", kot);
                target.to(`restaurant:${rid}`).emit("kot:status_updated", kot);
                target.to(`restaurant_${rid}`).emit("kot:updated", kot);
                target.to(`restaurant:${rid}`).emit("kot:updated", kot);
            }
            for (const order of txResult.updatedOrders) {
                target.to(`restaurant_${rid}`).emit("order:updated", order);
                target.to(`restaurant:${rid}`).emit("order:updated", order);
                target.to(`restaurant_${rid}`).emit("order.status.updated", { orderId: order.id, status: order.status, order });
                target.to(`restaurant:${rid}`).emit("order.status.updated", { orderId: order.id, status: order.status, order });
            }
            target.to(`restaurant_${rid}`).emit("table:updated", tableUpdatePayload);
            target.to(`restaurant:${rid}`).emit("table:updated", tableUpdatePayload);
            target.to(`restaurant_${rid}`).emit("table.status.updated", tableUpdatePayload);
            target.to(`restaurant:${rid}`).emit("table.status.updated", tableUpdatePayload);
        }

        if (io) {
            for (const order of txResult.updatedOrders) {
                if (order.customerId) {
                    io.to(`customer_${order.customerId}`).emit("order:updated", order);
                    io.to(`customer:${order.customerId}`).emit("order:updated", order);
                    io.to(`customer_${order.customerId}`).emit("order.status.updated", { orderId: order.id, status: order.status, order });
                    io.to(`customer:${order.customerId}`).emit("order.status.updated", { orderId: order.id, status: order.status, order });
                }
            }
        }
    }

    return {
        ok: true,
        success: true,
        alreadyDelivered: txResult.alreadyDelivered,
        deliveredCount: txResult.deliveredItems.length,
        deliveredItemIds: txResult.deliveredItems.map((it) => it.id),
        items: txResult.deliveredItems,
        kots: txResult.updatedKots,
        orders: txResult.updatedOrders,
        tableId: tid,
        tableNo: table.tableNo,
    };
};
