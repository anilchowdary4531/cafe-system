import { computeBill, calculateBill, toPriceSubunitItems } from "./billingService.js";
import { reserveStockForOrder, restoreStockForOrder, deductStockForOrder, reverseStockForOrder } from "./inventoryService.js";
import { normalizePhone } from "./phoneService.js";
import { createAndDispatchNotification } from "./notificationService.js";
import { triggerOrderDeliveredReviewRequest } from "./reviewNotificationService.js";
import { NOTIFICATION_TYPES, RECIPIENT_TYPES } from "../constants/notificationTypes.js";
import { createKotsForOrder, dispatchKotPrint } from "./kotService.js";
import { validateAndCalculateDiscount, applyAutomaticOffers, incrementPromotionUsageTx } from "./promotionService.js";
import { validateAndCalculateLoyaltyRedemption, redeemPointsForOrder, earnPointsForOrder, reversePointsForRefund } from "./loyaltyService.js";
import { logAuditEvent } from "./auditLogService.js";

const SAFE_STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "READY", "DELIVERED", "CANCELLED"];

export const normalizeOrderStatus = (value) => {
  const status = String(value || "").trim().toUpperCase();
  const mapped = status === "SERVED" ? "DELIVERED" : status;
  if (SAFE_STATUSES.includes(mapped)) return mapped;
  return "PLACED";
};

const createdByRoleFromStaffRole = (role) => {
  const r = String(role || "").toUpperCase();
  if (r === "WAITER") return "WAITER";
  if (r === "OWNER" || r === "MANAGER") return "ADMIN";
  return "STAFF";
};

const canSetStatus = (role, status) => {
  const r = String(role || "").toUpperCase();
  const s = normalizeOrderStatus(status);
  if (r === "SUPER_ADMIN") return true;
  if (r === "OWNER" || r === "MANAGER") return true;
  if (s === "PREPARING" || s === "READY") return r === "CHEF";
  if (s === "DELIVERED") return r === "WAITER" || r === "SERVER" || r === "CASHIER";
  if (s === "CANCELLED") return r === "CASHIER" || r === "WAITER" || r === "SERVER" || r === "STAFF";
  // Allow "ACCEPTED" by waiter/cashier/chef for simple ops
  if (s === "ACCEPTED") return r === "WAITER" || r === "SERVER" || r === "CASHIER" || r === "CHEF";
  return false;
};

const pad = (value, size = 2) => String(value).padStart(size, "0");

const compactToken = (value, fallback = "NA", maxLen = 12) => {
  const token = String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, maxLen);
  return token || fallback;
};

const formatOrderDateTimeToken = (value) => {
  const date = value instanceof Date ? value : new Date(value || Date.now());
  if (Number.isNaN(date.getTime())) return "000000000000";
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(
    date.getHours()
  )}${pad(date.getMinutes())}`;
};

export const buildReadableOrderNo = ({
  restaurantName,
  restaurantSlug,
  restaurantCode,
  tableNo,
  date = new Date(),
  sequence,
  prefix = "",
} = {}) => {
  const shortRestaurantToken = compactToken(restaurantCode, "", 6);
  const restaurantToken =
    shortRestaurantToken || compactToken(restaurantSlug || restaurantName, "REST", 14);
  const tableToken = compactToken(tableNo, "NA", 10);
  const dateToken = formatOrderDateTimeToken(date);
  const prefixToken = compactToken(prefix, "", 8);
  const seqToken =
    sequence === undefined || sequence === null || Number.isNaN(Number(sequence))
      ? ""
      : `-${String(Math.max(0, Number(sequence))).padStart(4, "0")}`;
  const coreToken = `${restaurantToken}-${dateToken}-${tableToken}${seqToken}`;
  return prefixToken ? `${prefixToken}-${coreToken}` : coreToken;
};

export const createOrderByStaff = async ({ prisma, actor, input } = {}) => {
  const restaurantId = Number(actor?.restaurantId || 0);
  if (!restaurantId) {
    const err = new Error("restaurant_required");
    err.code = "restaurant_required";
    throw err;
  }

  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    select: {
      id: true,
      name: true,
      slug: true,
      invoicePrefix: true,
      nextInvoiceNumber: true,
      taxEnabled: true,
      taxType: true,
      defaultTaxPercent: true,
      serviceChargeEnabled: true,
      serviceChargePercent: true,
      billingConfig: true,
    },
  });
  if (!restaurant) {
    const err = new Error("restaurant_not_found");
    err.code = "restaurant_not_found";
    throw err;
  }

  const body = input || {};
  const clientOperationId = body.clientOperationId
    ? String(body.clientOperationId).trim()
    : body.idempotencyKey
      ? String(body.idempotencyKey).trim()
      : null;

  if (clientOperationId) {
    const existingOrder = await prisma.order.findFirst({
      where: {
        restaurantId,
        clientOperationId,
      },
      include: {
        items: true,
        customer: true,
        tableSession: true,
        kots: {
          include: {
            items: true,
          },
        },
        statusEvents: { orderBy: { createdAt: "asc" } },
      },
    });

    if (existingOrder) {
      existingOrder.tableId = existingOrder.tableSession?.tableId ? Number(existingOrder.tableSession.tableId) : null;
      return existingOrder;
    }
  }

  const tableNo = body.tableNo ? String(body.tableNo).trim() : body.tableNumber ? String(body.tableNumber).trim() : null;
  const notes = body.notes ? String(body.notes).trim() : null;
  const customerName = body.customerName ? String(body.customerName).trim() : null;
  const phone = body.phone ? normalizePhone(body.phone) : null;
  const email = body.email ? String(body.email).trim().toLowerCase() : null;
  const customerType = body.customerType ? String(body.customerType).trim().toUpperCase() : phone ? "REGISTERED" : "WALK_IN";

  let customerId = body.customerId ? Number(body.customerId) : null;
  if (!customerId && phone) {
    try {
      const custRecord = await prisma.customer.upsert({
        where: {
          restaurantId_phone: {
            restaurantId,
            phone,
          },
        },
        update: {
          name: customerName || undefined,
          email: email || undefined,
        },
        create: {
          restaurantId,
          name: customerName || null,
          phone,
          email: email || null,
        },
      });
      customerId = custRecord.id;
    } catch (_) {}
  }

  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) {
    const err = new Error("items_required");
    err.code = "items_required";
    throw err;
  }

  const ids = [...new Set(items.map((i) => Number(i?.menuItemId || i?.id || 0)).filter((id) => id > 0))];
  const itemNames = items.map((i) => String(i?.itemName || i?.name || "").trim().toLowerCase()).filter(Boolean);

  let menuItems = await prisma.menuItem.findMany({
    where: {
      restaurantId,
      isAvailable: true,
      OR: [
        ...(ids.length > 0 ? [{ id: { in: ids } }] : []),
        ...(itemNames.length > 0 ? [{ name: { in: itemNames } }] : []),
      ],
    },
    include: {
      variants: true,
      modifierGroups: {
        include: { modifiers: true },
      },
    },
  });

  if (!menuItems.length) {
    menuItems = await prisma.menuItem.findMany({
      where: { restaurantId, isAvailable: true },
      include: {
        variants: true,
        modifierGroups: {
          include: { modifiers: true },
        },
      },
    });
  }

  const normalizedItems = toPriceSubunitItems({ menuItems, items });
  const subtotalSubunit = normalizedItems.reduce((sum, item) => sum + item.priceSubunit * item.qty, 0);
  const subtotalFloat = subtotalSubunit / 100;

  let appliedPromotionId = body.promotionId ? Number(body.promotionId) : null;
  let appliedCouponCode = body.couponCode ? String(body.couponCode).trim().toUpperCase() : null;
  let appliedDiscountType = body.discountType ? String(body.discountType).trim().toUpperCase() : null;
  let appliedDiscountReason = body.discountReason ? String(body.discountReason).trim() : null;
  let calculatedDiscountSubunit = 0;

  if (appliedCouponCode || appliedPromotionId) {
    const promoRes = await validateAndCalculateDiscount({
      prisma,
      restaurantId,
      branchId: actor?.branchId ? Number(actor.branchId) : null,
      couponCode: appliedCouponCode,
      promotionId: appliedPromotionId,
      items: normalizedItems,
      orderType: String(body.orderType || body.fulfillment || "POS").toUpperCase(),
      customerId,
      subtotal: subtotalFloat,
    });

    if (promoRes.ok) {
      calculatedDiscountSubunit = promoRes.discountSubunit;
      appliedPromotionId = promoRes.promotion?.id || appliedPromotionId;
      appliedCouponCode = promoRes.promotion?.code || appliedCouponCode;
      appliedDiscountType = promoRes.promotion?.type || appliedDiscountType;
      appliedDiscountReason = promoRes.promotion?.name || appliedDiscountReason;
    }
  } else if (subtotalFloat > 0) {
    // Try applying automatic offer if no coupon explicitly entered
    const autoRes = await applyAutomaticOffers({
      prisma,
      restaurantId,
      branchId: actor?.branchId ? Number(actor.branchId) : null,
      items: normalizedItems,
      orderType: String(body.orderType || body.fulfillment || "POS").toUpperCase(),
      customerId,
      subtotal: subtotalFloat,
    });
    if (autoRes && autoRes.ok) {
      calculatedDiscountSubunit = autoRes.discountSubunit;
      appliedPromotionId = autoRes.promotion?.id;
      appliedCouponCode = autoRes.promotion?.code;
      appliedDiscountType = autoRes.promotion?.type;
      appliedDiscountReason = autoRes.promotion?.name;
    }
  }

  // Fallback to manual discount if supplied and no promotion applied
  if (calculatedDiscountSubunit === 0) {
    calculatedDiscountSubunit =
      body.discountSubunit !== undefined
        ? Number(body.discountSubunit || 0)
        : body.discountAmount !== undefined
          ? Math.round(Number(body.discountAmount || 0) * 100)
          : 0;
    if (calculatedDiscountSubunit > 0 && !appliedDiscountType) {
      appliedDiscountType = "MANUAL";
      appliedDiscountReason = appliedDiscountReason || "Manual Discount";
    }
  }

  // Loyalty Points Redemption Validation
  let loyaltyPointsToRedeem = Math.max(0, Math.floor(Number(body.loyaltyPointsToRedeem || body.loyaltyPointsRedeemed || 0)));
  let loyaltyDiscountSubunit = 0;
  let loyaltyDiscountAmount = 0;

  if (loyaltyPointsToRedeem > 0 && customerId) {
    const loyaltyVal = await validateAndCalculateLoyaltyRedemption({
      db: prisma,
      restaurantId,
      customerId,
      pointsToRedeem: loyaltyPointsToRedeem,
      subtotal: subtotalFloat,
      hasCoupon: Boolean(appliedCouponCode || appliedPromotionId),
    });

    if (loyaltyVal.valid) {
      loyaltyDiscountSubunit = loyaltyVal.discountSubunit;
      loyaltyDiscountAmount = loyaltyVal.discountAmount;
      loyaltyPointsToRedeem = loyaltyVal.pointsToRedeem;
    } else {
      loyaltyPointsToRedeem = 0;
    }
  }

  const resolvedOrderType = body.fulfillment ? String(body.fulfillment).trim().toUpperCase() : (body.orderType ? String(body.orderType).trim().toUpperCase() : (tableNo ? "DINE_IN" : "POS"));
  const bill = calculateBill({
    items: normalizedItems,
    orderType: resolvedOrderType,
    billingConfig: restaurant.billingConfig,
    taxEnabled: Boolean(restaurant.taxEnabled),
    taxType: restaurant.taxType,
    taxPercent: restaurant.defaultTaxPercent,
    serviceChargeEnabled: Boolean(restaurant.serviceChargeEnabled),
    serviceChargePercent: restaurant.serviceChargePercent,
    discountSubunit: calculatedDiscountSubunit,
    loyaltyDiscountSubunit,
    tip: body.tip,
  });

  const invoiceNumber = Number(restaurant.nextInvoiceNumber || 1001);
  const orderNo = buildReadableOrderNo({
    restaurantName: restaurant.name,
    restaurantSlug: restaurant.slug,
    restaurantCode: restaurant.invoicePrefix,
    tableNo,
    date: new Date(),
    sequence: invoiceNumber,
  });
  const invoiceNo = `${String(restaurant.invoicePrefix || "INV").toUpperCase()}-${Number(restaurant.nextInvoiceNumber || 1001)}`;

  const branchId = actor?.branchId ? Number(actor.branchId) : null;

  try {
    return await prisma.$transaction(async (tx) => {
      if (clientOperationId) {
        const existingOrder = await tx.order.findFirst({
          where: { restaurantId, clientOperationId },
          include: {
            items: true,
            customer: true,
            tableSession: true,
            kots: {
              include: {
                items: true,
              },
            },
            statusEvents: { orderBy: { createdAt: "asc" } },
          },
        });
        if (existingOrder) {
          return existingOrder;
        }
      }

      await reserveStockForOrder({ tx, restaurantId, items: normalizedItems });

    let dTable = null;
    let inputTableSessionId = body.tableSessionId ? Number(body.tableSessionId) : null;
    if (inputTableSessionId) {
      const existingSession = await tx.tableSession.findUnique({
        where: { id: inputTableSessionId },
        select: { id: true, tableId: true, tableNo: true },
      });
      if (existingSession?.tableId) {
        dTable = { id: existingSession.tableId, tableNo: existingSession.tableNo };
        await tx.diningTable.update({
          where: { id: existingSession.tableId },
          data: { updatedAt: new Date() },
        }).catch(() => {});
      }
    } else if (body.tableId || tableNo) {
      if (body.tableId) {
        dTable = await tx.diningTable.findFirst({
          where: { id: Number(body.tableId), restaurantId },
          select: { id: true, tableNo: true, section: true, assignedWaiterId: true, assignedWaiterName: true },
        });
      } else {
        const matchingTables = await tx.diningTable.findMany({
          where: { restaurantId, tableNo: String(tableNo).trim() },
          select: { id: true, tableNo: true, section: true, assignedWaiterId: true, assignedWaiterName: true },
        });
        if (matchingTables.length === 1) {
          dTable = matchingTables[0];
        } else if (matchingTables.length > 1 && (body.section || req?.body?.section)) {
          const sec = String(body.section || req?.body?.section).trim().toLowerCase();
          dTable = matchingTables.find(
            (t) => String(t.section || "").trim().toLowerCase() === sec
          ) || null;
        }
        if (matchingTables.length > 1 && !dTable) {
          const err = new Error(`Ambiguous table number '${tableNo}': multiple physical tables match. Specific tableId is required.`);
          err.code = "ambiguous_table_identity";
          throw err;
        }
      }
      if (dTable) {
        let activeSession = await tx.tableSession.findFirst({
          where: {
            tableId: dTable.id,
            restaurantId,
            status: { in: ["OPEN", "BILLING", "PAID"] },
          },
        });
        const resolvedWaiterId = body.waiterId ? Number(body.waiterId) : (dTable.assignedWaiterId || actor?.userId || null);
        const resolvedWaiterName = body.waiterName || dTable.assignedWaiterName || actor?.userName || null;

        if (!activeSession) {
          activeSession = await tx.tableSession.create({
            data: {
              restaurantId,
              tableId: dTable.id,
              tableNo: dTable.tableNo,
              waiterId: resolvedWaiterId,
              waiterName: resolvedWaiterName,
              guestCount: Math.max(1, Number(body.guestCount || 1)),
              status: "OPEN",
              openedAt: new Date(),
            },
          });
        } else if (!activeSession.waiterId && resolvedWaiterId) {
          activeSession = await tx.tableSession.update({
            where: { id: activeSession.id },
            data: {
              waiterId: resolvedWaiterId,
              waiterName: resolvedWaiterName,
            },
          });
        }
        inputTableSessionId = activeSession.id;

        // Authoritative version bump on order creation
        await tx.diningTable.update({
          where: { id: dTable.id },
          data: { updatedAt: new Date() },
        }).catch(() => {});
      }
    }

    const order = await tx.order.create({
      data: {
        restaurantId,
        branchId,
        tableSessionId: inputTableSessionId,
        orderNo,
        invoiceNo,
        orderSource: body.orderSource ? String(body.orderSource).trim().toUpperCase() : "POS",
        fulfillment: body.fulfillment ? String(body.fulfillment).trim().toUpperCase() : (body.orderType ? String(body.orderType).trim().toUpperCase() : (tableNo ? "DINE_IN" : "POS")),
        createdByRole: createdByRoleFromStaffRole(actor?.role),
        createdByUserId: actor?.userId || null,
        customerId,
        customerType,
        customerName,
        phone,
        email,
        tableNo: dTable?.tableNo || tableNo || null,
        notes,
        subtotal: bill.subtotal,
        taxAmount: bill.taxAmount,
        serviceChargeAmount: bill.serviceChargeAmount,
        discountAmount: bill.discountAmount,
        total: bill.total,
        billingSnapshot: bill.snapshot,
        promotionId: appliedPromotionId,
        couponCode: appliedCouponCode,
        discountType: appliedDiscountType,
        discountReason: appliedDiscountReason,
        loyaltyPointsRedeemed: loyaltyPointsToRedeem,
        loyaltyDiscountAmount,
        loyaltyPointsEarned: 0,
        status: "PLACED",
        paymentStatus: "PENDING",
        clientOperationId: clientOperationId ? String(clientOperationId) : null,
        items: {
          create: normalizedItems.map((item) => ({
            menuItemId: item.menuItemId,
            itemName: item.itemName,
            preparedByName: item.preparedByName || null,
            variantId: item.variantId || null,
            variantName: item.variantName || null,
            variantPrice: item.variantPrice || null,
            selectedModifiers: item.selectedModifiers || null,
            notes: item.notes || null,
            qty: item.qty,
            price: item.priceSubunit / 100,
            total: (item.priceSubunit * item.qty) / 100,
          })),
        },
        statusEvents: {
          create: {
            status: "PLACED",
            source: "POS",
            changedByUserId: actor?.userId || null,
            changedByName: body.changedByName ? String(body.changedByName).trim() : null,
          },
        },
      },
      include: {
        items: true,
        customer: true,
        statusEvents: { orderBy: { createdAt: "asc" } },
      },
    });

    order.tableId = order.tableSession?.tableId ? Number(order.tableSession.tableId) : (dTable ? dTable.id : null);

    // Execute loyalty redemption ledger transaction
    if (loyaltyPointsToRedeem > 0 && customerId) {
      await redeemPointsForOrder({
        db: tx,
        restaurantId,
        orderId: order.id,
        customerId,
        pointsToRedeem: loyaltyPointsToRedeem,
        actor,
      });
    }

    // Automatic recipe raw material stock deduction
    await deductStockForOrder({
      tx,
      restaurantId,
      orderId: order.id,
      orderItems: order.items,
      actor,
    });

    // Increment promotion usage count atomically
    if (appliedPromotionId) {
      await incrementPromotionUsageTx({ tx, promotionId: appliedPromotionId });
    }

    await tx.restaurant.update({
      where: { id: restaurantId },
      data: { nextInvoiceNumber: { increment: 1 } },
    });

    if (inputTableSessionId) {
      const sessionOrders = await tx.order.findMany({
        where: { tableSessionId: inputTableSessionId, status: { not: "CANCELLED" } },
        select: { subtotal: true, taxAmount: true, serviceChargeAmount: true, discountAmount: true, total: true },
      });

      const sessionSubtotal = sessionOrders.reduce((sum, o) => sum + Number(o.subtotal || 0), 0);
      const sessionTax = sessionOrders.reduce((sum, o) => sum + Number(o.taxAmount || 0), 0);
      const sessionService = sessionOrders.reduce((sum, o) => sum + Number(o.serviceChargeAmount || 0), 0);
      const sessionDiscount = sessionOrders.reduce((sum, o) => sum + Number(o.discountAmount || 0), 0);
      const sessionTotal = sessionOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);

      await tx.tableSession.update({
        where: { id: inputTableSessionId },
        data: {
          subtotal: sessionSubtotal,
          taxAmount: sessionTax,
          serviceChargeAmount: sessionService,
          discountAmount: sessionDiscount,
          total: sessionTotal,
        },
      });
    }

    const kots = await createKotsForOrder({
      prisma,
      tx,
      order,
      actor,
      idempotencyKey: clientOperationId || body.idempotencyKey || null,
    });
    order.kots = kots;
    order.tableId = dTable ? dTable.id : (body.tableId ? Number(body.tableId) : null);

    return order;
  });
  } catch (err) {
    if (
      clientOperationId &&
      (err?.code === "P2002" ||
        String(err?.message || "").includes("client_operation_id") ||
        String(err?.message || "").includes("clientOperationId"))
    ) {
      const existing = await prisma.order.findFirst({
        where: { restaurantId, clientOperationId: String(clientOperationId) },
        include: {
          items: true,
          customer: true,
          tableSession: true,
          kots: {
            include: {
              items: true,
            },
          },
          statusEvents: { orderBy: { createdAt: "asc" } },
        },
      });
      if (existing) {
        if (existing.tableSession?.tableId) {
          existing.tableId = existing.tableSession.tableId;
        }
        return existing;
      }
    }
    throw err;
  }
};

export const updateOrderStatus = async ({ prisma, actor, orderId, nextStatus, notes, changedByName, realtime, req } = {}) => {
  const id = Number(orderId || 0);
  if (!id) {
    const err = new Error("invalid_order_id");
    err.code = "invalid_order_id";
    throw err;
  }

  const targetStatus = normalizeOrderStatus(nextStatus);
  const role = String(actor?.role || "").toUpperCase();

  if (!canSetStatus(role, targetStatus)) {
    const err = new Error("status_not_allowed");
    err.code = "status_not_allowed";
    throw err;
  }

  const txResult = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id },
      include: {
        items: true,
        customer: true,
        tableSession: true,
        kots: { include: { items: true } },
        statusEvents: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!order) {
      const err = new Error("order_not_found");
      err.code = "order_not_found";
      throw err;
    }

    if (actor?.restaurantId && Number(order.restaurantId) !== Number(actor.restaurantId) && role !== "SUPER_ADMIN") {
      const err = new Error("restaurant_access_denied");
      err.code = "restaurant_access_denied";
      throw err;
    }

    const currentStatus = normalizeOrderStatus(order.status);
    if (currentStatus === "CANCELLED") {
      if (targetStatus === "CANCELLED") {
        order.tableId = order.tableSession?.tableId ? Number(order.tableSession.tableId) : null;
        order.alreadyCancelled = true;
        return { updated: order, alreadyCancelled: true, prepStarted: false, printedKotCount: 0, updatedTableSession: order.tableSession || null };
      }
      const err = new Error("order_cancelled");
      err.code = "order_cancelled";
      throw err;
    }

    const now = new Date();
    const cancellationReason = targetStatus === "CANCELLED"
      ? (String(notes || "").trim() || "Cancelled by staff")
      : null;
    const cancelledByUserId = actor?.userId || actor?.id ? Number(actor.userId || actor.id) : null;
    const resolvedActorName = changedByName
      ? String(changedByName).trim()
      : (actor?.userName || actor?.name || actor?.email || null);
    const cancelledByRole = role || null;

    const existingKots = Array.isArray(order.kots) ? order.kots : [];
    const prepStarted = targetStatus === "CANCELLED" && (
      ["PREPARING", "READY", "PARTIALLY_DELIVERED", "DELIVERED"].includes(currentStatus) ||
      existingKots.some((k) => ["PREPARING", "READY_ESTIMATED", "READY"].includes(String(k.status || "").toUpperCase())) ||
      existingKots.some((k) => (k.items || []).some((it) => ["PREPARING", "READY", "OUT_FOR_SERVICE"].includes(String(it.status || "").toUpperCase())))
    );
    const printedKotCount = existingKots.filter((k) => Boolean(k.printed)).length;

    if (targetStatus === "CANCELLED" && currentStatus !== "CANCELLED") {
      await restoreStockForOrder({
        tx,
        restaurantId: order.restaurantId,
        items: (order.items || []).map((i) => ({ menuItemId: i.menuItemId, qty: i.qty })),
      });
      await reverseStockForOrder({
        tx,
        restaurantId: order.restaurantId,
        orderId: order.id,
        actor,
      });
      await reversePointsForRefund({
        db: tx,
        restaurantId: order.restaurantId,
        orderId: order.id,
        refundRatio: 1.0,
        actor,
      });
    }

    if (targetStatus === "DELIVERED") {
      await earnPointsForOrder({
        db: tx,
        restaurantId: order.restaurantId,
        orderId: order.id,
        actor,
      });

      // Synchronize associated active KOTs and KOT items to SERVED when order is DELIVERED
      const deliveredNow = new Date();
      await tx.kitchenOrderTicket.updateMany({
        where: { orderId: id, status: { notIn: ["CANCELLED", "SERVED", "DELIVERED"] } },
        data: { status: "SERVED" },
      });
      await tx.kitchenOrderTicketItem.updateMany({
        where: { kot: { orderId: id }, status: { notIn: ["CANCELLED", "SERVED", "DELIVERED"] } },
        data: {
          status: "SERVED",
          deliveredAt: deliveredNow,
          deliveredByUserId: actor?.userId || null,
          deliveredByName: changedByName ? String(changedByName).trim() : null,
        },
      });
    }

    if (targetStatus === "READY") {
      // Synchronize associated active KOTs and KOT items to READY when order is READY
      await tx.kitchenOrderTicket.updateMany({
        where: { orderId: id, status: { notIn: ["CANCELLED", "SERVED", "DELIVERED"] } },
        data: { status: "READY" },
      });
      await tx.kitchenOrderTicketItem.updateMany({
        where: { kot: { orderId: id }, status: { notIn: ["CANCELLED", "SERVED", "DELIVERED"] } },
        data: {
          status: "READY",
          readyAt: new Date(),
          ...(actor ? { preparedByUserId: actor.userId || null, preparedByName: actor.userName || null } : {}),
        },
      });
    }

    if (targetStatus === "PREPARING") {
      // Advance PENDING KOTs and items to PREPARING when order starts preparing
      await tx.kitchenOrderTicket.updateMany({
        where: { orderId: id, status: { in: ["PENDING", "ACCEPTED", "PRINTED"] } },
        data: { status: "PREPARING" },
      });
      await tx.kitchenOrderTicketItem.updateMany({
        where: { kot: { orderId: id }, status: { in: ["PENDING", "ACCEPTED"] } },
        data: {
          status: "PREPARING",
          startedAt: new Date(),
        },
      });
    }

    if (targetStatus === "CANCELLED") {
      // Cancel unserved KOTs and items when order is cancelled; preserve printed KOT & printLog history
      await tx.kitchenOrderTicket.updateMany({
        where: { orderId: id, status: { notIn: ["SERVED", "DELIVERED", "CANCELLED"] } },
        data: {
          status: "CANCELLED",
          cancelledAt: now,
          cancelledByUserId,
          cancelledByName: resolvedActorName,
          cancelledByRole,
          cancellationReason,
        },
      });
      await tx.kitchenOrderTicketItem.updateMany({
        where: { kot: { orderId: id }, status: { notIn: ["SERVED", "DELIVERED", "CANCELLED"] } },
        data: { status: "CANCELLED" },
      });
    }

    const updated = await tx.order.update({
      where: { id },
      data: {
        status: targetStatus,
        ...(targetStatus === "CANCELLED"
          ? {
              cancellationReason,
              cancelledAt: now,
              cancelledByUserId,
              cancelledByName: resolvedActorName,
              cancelledByRole,
              previousStatus: currentStatus,
            }
          : {}),
        statusEvents: {
          create: {
            status: targetStatus,
            source: "STAFF",
            changedByUserId: cancelledByUserId,
            changedByName: resolvedActorName,
            notes: targetStatus === "CANCELLED" ? cancellationReason : (notes ? String(notes).trim() : null),
          },
        },
      },
      include: {
        items: true,
        customer: true,
        kots: {
          include: {
            items: true,
          },
        },
        tableSession: true,
        statusEvents: { orderBy: { createdAt: "asc" } },
      },
    });

    updated.tableId = updated.tableSession?.tableId ? Number(updated.tableSession.tableId) : null;

    // Recalculate TableSession totals on cancellation without cancelling/closing the TableSession
    let updatedTableSession = updated.tableSession || null;
    if (updated.tableSessionId) {
      try {
        const sessionOrders = await tx.order.findMany({
          where: { tableSessionId: updated.tableSessionId, status: { not: "CANCELLED" } },
          select: { id: true, subtotal: true, taxAmount: true, serviceChargeAmount: true, discountAmount: true, total: true },
        });

        const sessionSubtotal = sessionOrders.reduce((sum, o) => sum + Number(o.subtotal || 0), 0);
        const sessionTax = sessionOrders.reduce((sum, o) => sum + Number(o.taxAmount || 0), 0);
        const sessionService = sessionOrders.reduce((sum, o) => sum + Number(o.serviceChargeAmount || 0), 0);
        const sessionDiscount = sessionOrders.reduce((sum, o) => sum + Number(o.discountAmount || 0), 0);
        const sessionTotal = sessionOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);

        const sessionUpdateData = {
          subtotal: sessionSubtotal,
          taxAmount: sessionTax,
          serviceChargeAmount: sessionService,
          discountAmount: sessionDiscount,
          total: sessionTotal,
        };

        updatedTableSession = await tx.tableSession.update({
          where: { id: updated.tableSessionId },
          data: sessionUpdateData,
        });

        // Authoritative version bump on order status change
        if (updated.tableSession?.tableId) {
          await tx.diningTable.update({
            where: { id: updated.tableSession.tableId },
            data: { updatedAt: new Date() },
          }).catch(() => {});
        }
      } catch (sessErr) {
        console.warn("[updateOrderStatus] TableSession sync warning:", sessErr?.message);
      }
    } else if (updated.tableId) {
      await tx.diningTable.update({
        where: { id: Number(updated.tableId) },
        data: { updatedAt: new Date() },
      }).catch(() => {});
    }

    if (targetStatus === "CANCELLED" && tx.auditLog) {
      await logAuditEvent({
        prisma: tx,
        restaurantId: updated.restaurantId,
        branchId: updated.branchId || null,
        actor: {
          userId: cancelledByUserId,
          userName: resolvedActorName,
          role: cancelledByRole,
        },
        action: "ORDER_CANCELLED",
        entity: "Order",
        entityId: updated.id,
        severity: prepStarted ? "WARN" : "INFO",
        req,
        details: {
          orderId: updated.id,
          orderNo: updated.orderNo,
          restaurantId: updated.restaurantId,
          tableId: updated.tableId,
          tableNo: updated.tableNo || null,
          tableSessionId: updated.tableSessionId || null,
          previousStatus: currentStatus,
          cancellationReason,
          cancelledByUserId,
          cancelledByName: resolvedActorName,
          cancelledByRole,
          cancelledAt: now.toISOString(),
          prepStarted,
          printedKotCount,
          originalTotal: Number(order.total || 0),
          paymentStatus: order.paymentStatus,
          kotReferences: existingKots.map((k) => ({
            id: k.id,
            kotNo: k.kotNo,
            stationId: k.stationId || null,
            stationName: k.stationName || null,
            printed: Boolean(k.printed),
            previousKotStatus: k.status,
          })),
        },
      });
    }

    // Trigger Notification for Customer on Order Status Change
    if (updated?.customer?.id) {
      const statusTypeMap = {
        ACCEPTED: "ORDER_ACCEPTED",
        PREPARING: "FOOD_PREPARING",
        READY: "FOOD_READY",
        DELIVERED: "ORDER_DELIVERED",
        CANCELLED: "ORDER_CANCELLED",
      };

      const notificationType = statusTypeMap[targetStatus];
      if (notificationType) {
        const titles = {
          ACCEPTED: "Order Accepted",
          PREPARING: "Food Is Being Prepared",
          READY: "Order Ready!",
          DELIVERED: "Order Delivered",
          CANCELLED: "Order Cancelled",
        };
        const messages = {
          ACCEPTED: `Your order #${updated.orderNo || id} has been accepted by the restaurant.`,
          PREPARING: `The kitchen has started preparing your food for order #${updated.orderNo || id}.`,
          READY: `Your food for order #${updated.orderNo || id} is ready!`,
          DELIVERED: `Your order #${updated.orderNo || id} has been delivered. Enjoy your meal!`,
          CANCELLED: `Your order #${updated.orderNo || id} was cancelled.`,
        };

        await createAndDispatchNotification({
          prisma,
          realtime,
          recipientType: "CUSTOMER",
          recipientId: updated.customer.id,
          orderId: id,
          restaurantId: updated.restaurantId,
          notificationType,
          title: titles[targetStatus] || `Order ${targetStatus}`,
          message: messages[targetStatus] || `Order #${updated.orderNo || id} status updated to ${targetStatus}.`,
          data: { orderId: id, orderNo: updated.orderNo, status: targetStatus, screen: "ORDER_TRACKING" },
          idempotencyKey: `ORDER_${id}_${targetStatus}`,
        }).catch(() => {});
      }
    }

    // Trigger Restaurant Notifications on Order ACCEPTED or CANCELLED
    if (targetStatus === "ACCEPTED" && updated?.restaurantId) {
      try {
        await createAndDispatchNotification({
          prisma,
          realtime,
          recipientType: RECIPIENT_TYPES.RESTAURANT,
          recipientId: updated.restaurantId,
          orderId: id,
          restaurantId: updated.restaurantId,
          notificationType: NOTIFICATION_TYPES.ORDER_ACCEPTED,
          title: "Order Accepted",
          message: `Order #${updated.orderNo || id} has been accepted.`,
          data: { orderId: id, orderNo: updated.orderNo, status: "ACCEPTED" },
          idempotencyKey: `order_accepted_rest_${updated.restaurantId}_${id}`,
        }).catch(() => {});
      } catch (_) {}
    }

    if (targetStatus === "CANCELLED" && updated?.restaurantId) {
      try {
        const reasonSuffix = cancellationReason ? ` Reason: ${cancellationReason}` : "";
        const bySuffix = resolvedActorName ? ` by ${resolvedActorName}` : "";
        await createAndDispatchNotification({
          prisma,
          realtime,
          recipientType: RECIPIENT_TYPES.RESTAURANT,
          recipientId: updated.restaurantId,
          orderId: id,
          restaurantId: updated.restaurantId,
          notificationType: NOTIFICATION_TYPES.ORDER_CANCELLED,
          title: prepStarted ? `⚠️ Order Cancelled (Prep Started)` : "Order Cancelled",
          message: `Order #${updated.orderNo || id}${updated.tableNo ? ` (Table ${updated.tableNo})` : ""} was cancelled${bySuffix}.${reasonSuffix}`,
          data: {
            orderId: id,
            orderNo: updated.orderNo,
            status: "CANCELLED",
            previousStatus: currentStatus,
            cancellationReason,
            cancelledByUserId,
            cancelledByName: resolvedActorName,
            cancelledByRole,
            cancelledAt: now.toISOString(),
            tableId: updated.tableId,
            tableNo: updated.tableNo || null,
            prepStarted,
          },
          idempotencyKey: `order_cancelled_rest_${updated.restaurantId}_${id}`,
        }).catch(() => {});
      } catch (_) {}
    }

    // Trigger Server and Restaurant Notifications on Order READY
    if (targetStatus === "READY") {
      try {
        const tableLabel = updated.tableNo ? `Table ${updated.tableNo}` : "Takeaway";
        const orderNum = updated.orderNo || id;

        let responsibleServerId =
          updated.waiterId ||
          updated.kots?.[0]?.waiterId ||
          updated.tableSession?.waiterId ||
          updated.createdByUserId ||
          null;

        if (!responsibleServerId && (updated.tableSession?.tableId || updated.tableNo) && updated.restaurantId) {
          let dTable = null;
          if (updated.tableSession?.tableId) {
            dTable = await tx.diningTable.findUnique({
              where: { id: Number(updated.tableSession.tableId) },
              select: { assignedWaiterId: true },
            });
          } else if (updated.tableNo) {
            const matching = await tx.diningTable.findMany({
              where: { restaurantId: updated.restaurantId, tableNo: String(updated.tableNo).trim() },
              select: { assignedWaiterId: true, section: true },
            });
            if (matching.length === 1) {
              dTable = matching[0];
            } else if (matching.length > 1 && updated.section) {
              dTable = matching.find(
                (m) => String(m.section || "").trim().toLowerCase() === String(updated.section).trim().toLowerCase()
              );
            }
          }
          if (dTable?.assignedWaiterId) responsibleServerId = dTable.assignedWaiterId;
        }

        if (responsibleServerId) {
          await createAndDispatchNotification({
            prisma,
            realtime,
            recipientType: RECIPIENT_TYPES.USER,
            recipientId: Number(responsibleServerId),
            orderId: id,
            restaurantId: updated.restaurantId,
            notificationType: NOTIFICATION_TYPES.FOOD_READY,
            title: `Food Ready — ${tableLabel}`,
            message: `Food ready for ${tableLabel} — Order #${orderNum}.`,
            idempotencyKey: `order_ready_srv_${updated.restaurantId}_${id}_${responsibleServerId}`,
            data: {
              restaurantId: updated.restaurantId,
              orderId: id,
              orderNo: updated.orderNo,
              tableId: updated.tableId ? Number(updated.tableId) : null,
              tableSessionId: updated.tableSessionId ? Number(updated.tableSessionId) : null,
              tableNo: updated.tableNo || null,
              recipientId: Number(responsibleServerId),
            },
          }).catch((e) => console.warn("[updateOrderStatus] Server ready notification error:", e?.message));
        } else if (updated.restaurantId) {
          await createAndDispatchNotification({
            prisma,
            realtime,
            recipientType: RECIPIENT_TYPES.WAITER,
            recipientId: updated.restaurantId,
            orderId: id,
            restaurantId: updated.restaurantId,
            notificationType: NOTIFICATION_TYPES.FOOD_READY,
            title: `Food Ready — ${tableLabel}`,
            message: `Food ready for ${tableLabel} — Order #${orderNum}.`,
            idempotencyKey: `order_ready_waiter_${updated.restaurantId}_${id}`,
            data: {
              restaurantId: updated.restaurantId,
              orderId: id,
              orderNo: updated.orderNo,
              tableId: updated.tableId ? Number(updated.tableId) : null,
              tableSessionId: updated.tableSessionId ? Number(updated.tableSessionId) : null,
              tableNo: updated.tableNo || null,
            },
          }).catch((e) => console.warn("[updateOrderStatus] Waiter ready notification error:", e?.message));
        }

        if (updated.restaurantId) {
          await createAndDispatchNotification({
            prisma,
            realtime,
            recipientType: RECIPIENT_TYPES.RESTAURANT,
            recipientId: updated.restaurantId,
            orderId: id,
            restaurantId: updated.restaurantId,
            notificationType: NOTIFICATION_TYPES.FOOD_READY,
            title: `Food Ready — ${tableLabel}`,
            message: `Food ready for ${tableLabel} — Order #${orderNum}.`,
            idempotencyKey: `order_ready_rest_${updated.restaurantId}_${id}`,
            data: {
              restaurantId: updated.restaurantId,
              orderId: id,
              orderNo: updated.orderNo,
              tableId: updated.tableId ? Number(updated.tableId) : null,
              tableSessionId: updated.tableSessionId ? Number(updated.tableSessionId) : null,
              tableNo: updated.tableNo || null,
            },
          }).catch((e) => console.warn("[updateOrderStatus] Restaurant ready notification error:", e?.message));
        }
      } catch (err) {
        console.warn("[updateOrderStatus] Ready notification dispatch warning:", err?.message);
      }
    }

    // Trigger Server and Restaurant Notifications on Order DELIVERED
    if (targetStatus === "DELIVERED") {
      try {
        const tableLabel = updated.tableNo ? `Table ${updated.tableNo}` : "Takeaway";
        const orderNum = updated.orderNo || id;

        // 1. Resolve responsible server ID
        let responsibleServerId =
          updated.waiterId ||
          updated.kots?.[0]?.waiterId ||
          updated.tableSession?.waiterId ||
          updated.createdByUserId ||
          null;

        if (!responsibleServerId && (updated.tableSession?.tableId || updated.tableNo) && updated.restaurantId) {
          let dTable = null;
          if (updated.tableSession?.tableId) {
            dTable = await tx.diningTable.findUnique({
              where: { id: Number(updated.tableSession.tableId) },
              select: { assignedWaiterId: true },
            });
          } else if (updated.tableNo) {
            const matching = await tx.diningTable.findMany({
              where: { restaurantId: updated.restaurantId, tableNo: String(updated.tableNo).trim() },
              select: { assignedWaiterId: true, section: true },
            });
            if (matching.length === 1) {
              dTable = matching[0];
            } else if (matching.length > 1 && updated.section) {
              dTable = matching.find(
                (m) => String(m.section || "").trim().toLowerCase() === String(updated.section).trim().toLowerCase()
              );
            }
          }
          if (dTable?.assignedWaiterId) responsibleServerId = dTable.assignedWaiterId;
        }

        // If still unassigned and the delivering actor is a staff/waiter/server, assign actor as responsible server
        if (!responsibleServerId && actor?.userId) {
          const actorRole = String(actor.role || "").toUpperCase();
          const isActorServer =
            actorRole === "WAITER" ||
            actorRole === "SERVER" ||
            (actor.designation && String(actor.designation).toUpperCase().includes("SERVER"));
          if (isActorServer) {
            responsibleServerId = actor.userId;
          }
        }

        if (responsibleServerId) {
          await createAndDispatchNotification({
            prisma,
            realtime,
            recipientType: RECIPIENT_TYPES.USER,
            recipientId: Number(responsibleServerId),
            orderId: id,
            restaurantId: updated.restaurantId,
            notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
            title: `Food Delivered — ${tableLabel}`,
            message: `Order #${orderNum} delivered to ${tableLabel}.`,
            idempotencyKey: `order_delivered_srv_${updated.restaurantId}_${id}_${responsibleServerId}`,
            data: {
              restaurantId: updated.restaurantId,
              orderId: id,
              orderNo: updated.orderNo,
              tableId: updated.tableId ? Number(updated.tableId) : null,
              tableSessionId: updated.tableSessionId ? Number(updated.tableSessionId) : null,
              tableNo: updated.tableNo || null,
              recipientId: Number(responsibleServerId),
            },
          }).catch((e) => console.warn("[updateOrderStatus] Server delivery notification error:", e?.message));

          const actorUserId = Number(actor?.userId || 0);
          if (actorUserId && actorUserId !== Number(responsibleServerId) && updated.restaurantId) {
            await createAndDispatchNotification({
              prisma,
              realtime,
              recipientType: RECIPIENT_TYPES.USER,
              recipientId: actorUserId,
              orderId: id,
              restaurantId: updated.restaurantId,
              notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
              title: `Food Delivered — ${tableLabel}`,
              message: `Order #${orderNum} delivered to ${tableLabel}.`,
              idempotencyKey: `order_delivered_srv_${updated.restaurantId}_${id}_act_${actorUserId}`,
              data: {
                restaurantId: updated.restaurantId,
                orderId: id,
                orderNo: updated.orderNo,
                tableId: updated.tableId ? Number(updated.tableId) : null,
                tableSessionId: updated.tableSessionId ? Number(updated.tableSessionId) : null,
                tableNo: updated.tableNo || null,
                recipientId: actorUserId,
              },
            }).catch((e) => console.warn("[updateOrderStatus] Acting server delivery notification error:", e?.message));
          }
        } else if (updated.restaurantId) {
          // If no specific server is assigned, dispatch role-targeted notification to all on-duty waiters
          await createAndDispatchNotification({
            prisma,
            realtime,
            recipientType: RECIPIENT_TYPES.WAITER,
            recipientId: updated.restaurantId,
            orderId: id,
            restaurantId: updated.restaurantId,
            notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
            title: `Food Delivered — ${tableLabel}`,
            message: `Order #${orderNum} delivered to ${tableLabel}.`,
            idempotencyKey: `order_delivered_waiter_${updated.restaurantId}_${id}`,
            data: {
              restaurantId: updated.restaurantId,
              orderId: id,
              orderNo: updated.orderNo,
              tableId: updated.tableId ? Number(updated.tableId) : null,
              tableSessionId: updated.tableSessionId ? Number(updated.tableSessionId) : null,
              tableNo: updated.tableNo || null,
            },
          }).catch((e) => console.warn("[updateOrderStatus] Waiter delivery notification error:", e?.message));
        }

        // 2. Dispatch persistent delivery notification for Restaurant / Owner
        await createAndDispatchNotification({
          prisma,
          realtime,
          recipientType: RECIPIENT_TYPES.RESTAURANT,
          recipientId: updated.restaurantId,
          orderId: id,
          restaurantId: updated.restaurantId,
          notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
          title: `Food Delivered — ${tableLabel}`,
          message: `Order #${orderNum} delivered to ${tableLabel}.`,
          idempotencyKey: `order_delivered_rest_${updated.restaurantId}_${id}`,
          data: {
            restaurantId: updated.restaurantId,
            orderId: id,
            orderNo: updated.orderNo,
            tableId: updated.tableId ? Number(updated.tableId) : null,
            tableSessionId: updated.tableSessionId ? Number(updated.tableSessionId) : null,
            tableNo: updated.tableNo || null,
          },
        }).catch((e) => console.warn("[updateOrderStatus] Restaurant delivery notification error:", e?.message));
      } catch (err) {
        console.warn("[updateOrderStatus] Delivery notification dispatch warning:", err?.message);
      }
    }

    return { updated, alreadyCancelled: false, prepStarted, printedKotCount, updatedTableSession };
  });

  const { updated, alreadyCancelled, prepStarted, printedKotCount, updatedTableSession } = txResult;

  if (!alreadyCancelled && String(updated?.status || "").toUpperCase() === "DELIVERED") {
    triggerOrderDeliveredReviewRequest({ prisma, order: updated, realtime }).catch(() => {});
  }

  if (!alreadyCancelled && normalizeOrderStatus(updated?.status) === "CANCELLED" && realtime) {
    const rid = Number(updated.restaurantId || 0);
    const staffNs = realtime?.staff;
    const ioNs = realtime?.io;
    const cancelPayload = {
      orderId: updated.id,
      orderNo: updated.orderNo,
      restaurantId: rid,
      tableId: updated.tableId || null,
      tableNo: updated.tableNo || null,
      tableSessionId: updated.tableSessionId || null,
      status: "CANCELLED",
      previousStatus: updated.previousStatus || null,
      cancellationReason: updated.cancellationReason || null,
      cancelledByUserId: updated.cancelledByUserId || null,
      cancelledByName: updated.cancelledByName || null,
      cancelledByRole: updated.cancelledByRole || null,
      cancelledAt: updated.cancelledAt || new Date().toISOString(),
      prepStarted,
      printedKotCount,
      kotIds: (updated.kots || []).map((k) => k.id),
      kotNumbers: (updated.kots || []).map((k) => k.kotNo),
    };

    try {
      if (typeof realtime.emitOrderUpdated === "function") {
        realtime.emitOrderUpdated(updated);
      } else if (rid) {
        staffNs?.to?.(`restaurant:${rid}`)?.emit?.("order:updated", updated);
        staffNs?.to?.(`restaurant_${rid}`)?.emit?.("order:updated", updated);
        ioNs?.to?.(`restaurant_${rid}`)?.emit?.("order:updated", updated);
        ioNs?.to?.(`restaurant:${rid}`)?.emit?.("order:updated", updated);
        if (updated.tableSessionId) {
          ioNs?.to?.(`session_${updated.tableSessionId}`)?.emit?.("order:status_updated", updated);
        }
      }

      if (typeof realtime.emitOrderCancelled === "function") {
        realtime.emitOrderCancelled(cancelPayload);
      } else if (rid) {
        staffNs?.to?.(`restaurant:${rid}`)?.emit?.("order:cancelled", cancelPayload);
        staffNs?.to?.(`restaurant_${rid}`)?.emit?.("order:cancelled", cancelPayload);
        staffNs?.to?.(`kitchen:${rid}`)?.emit?.("order:cancelled", cancelPayload);
        ioNs?.to?.(`restaurant_${rid}`)?.emit?.("order:cancelled", cancelPayload);
        ioNs?.to?.(`restaurant:${rid}`)?.emit?.("order:cancelled", cancelPayload);
        if (updated.tableSessionId) {
          ioNs?.to?.(`session_${updated.tableSessionId}`)?.emit?.("order:cancelled", cancelPayload);
        }
      }

      if (updatedTableSession && typeof realtime.emitTableSessionUpdated === "function") {
        realtime.emitTableSessionUpdated(updatedTableSession);
      } else if (updatedTableSession && rid) {
        staffNs?.to?.(`restaurant:${rid}`)?.emit?.("table:session_updated", updatedTableSession);
        ioNs?.to?.(`restaurant_${rid}`)?.emit?.("table:session_updated", updatedTableSession);
      }

      if (rid && Array.isArray(updated.kots)) {
        for (const kot of updated.kots) {
          staffNs?.to?.(`restaurant:${rid}`)?.emit?.("kot:status_updated", kot);
          staffNs?.to?.(`restaurant_${rid}`)?.emit?.("kot:status_updated", kot);
          staffNs?.to?.(`kitchen:${rid}`)?.emit?.("kot:status_updated", kot);
          staffNs?.to?.(`restaurant:${rid}`)?.emit?.("kot:updated", kot);
          staffNs?.to?.(`kitchen:${rid}`)?.emit?.("kot:updated", kot);
          staffNs?.to?.(`kitchen:${rid}`)?.emit?.("kot:cancelled", { ...kot, prepStarted, cancellationReason: updated.cancellationReason });
          ioNs?.to?.(`restaurant_${rid}`)?.emit?.("kot:status_updated", kot);
          ioNs?.to?.(`restaurant_${rid}`)?.emit?.("kot:updated", kot);
        }
        staffNs?.to?.(`kitchen:${rid}`)?.emit?.("kitchen:workload_updated", { restaurantId: rid, orderId: updated.id, status: "CANCELLED" });
      }
    } catch (rtErr) {
      console.warn("[updateOrderStatus] Cancellation realtime emit warning:", rtErr?.message);
    }
  }

  return updated;
};

export const cancelOrder = async ({ prisma, actor, orderId, reason, changedByName, realtime, req } = {}) => {
  const cleanReason = String(reason || "").trim();
  if (!cleanReason) {
    const err = new Error("cancellation_reason_required");
    err.code = "cancellation_reason_required";
    throw err;
  }
  const order = await updateOrderStatus({
    prisma,
    actor,
    orderId,
    nextStatus: "CANCELLED",
    notes: cleanReason,
    changedByName,
    realtime,
    req,
  });
  return order;
};
