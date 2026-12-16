import test from "node:test";
import assert from "node:assert/strict";
import { cancelOrder, updateOrderStatus } from "../services/orderService.js";
import { updateKotStatus, syncParentOrderStatusFromKots } from "../services/kotService.js";

function createMockPrisma(initial = {}) {
  const state = {
    orders: (initial.orders || []).map((o) => ({ ...o })),
    orderItems: (initial.orderItems || []).map((i) => ({ ...i })),
    kots: (initial.kots || []).map((k) => ({ ...k })),
    kotItems: (initial.kotItems || []).map((ki) => ({ ...ki })),
    kotPrintLogs: (initial.kotPrintLogs || []).map((l) => ({ ...l })),
    tableSessions: (initial.tableSessions || []).map((s) => ({ ...s })),
    diningTables: (initial.diningTables || []).map((t) => ({ ...t })),
    statusEvents: (initial.statusEvents || []).map((e) => ({ ...e })),
    auditLogs: (initial.auditLogs || []).map((a) => ({ ...a })),
    notifications: (initial.notifications || []).map((n) => ({ ...n })),
  };

  let nextEventId = 1000;
  let nextAuditId = 2000;
  let nextNotifId = 3000;

  const hydrateOrder = (ord) => {
    if (!ord) return null;
    const items = state.orderItems.filter((i) => i.orderId === ord.id);
    const kots = state.kots
      .filter((k) => k.orderId === ord.id)
      .map((k) => ({
        ...k,
        items: state.kotItems.filter((ki) => ki.kotId === k.id),
      }));
    const tableSession = state.tableSessions.find((s) => s.id === ord.tableSessionId) || null;
    const statusEvents = state.statusEvents.filter((e) => e.orderId === ord.id);
    return {
      ...ord,
      items,
      kots,
      tableSession,
      statusEvents,
      customer: null,
    };
  };

  const prisma = {
    state,
    $transaction: async (fn) => fn(prisma),
    order: {
      findUnique: async ({ where }) => {
        const ord = state.orders.find((o) => o.id === Number(where.id));
        return hydrateOrder(ord);
      },
      findFirst: async ({ where }) => {
        const ord = state.orders.find((o) => (where?.id ? o.id === Number(where.id) : true));
        return hydrateOrder(ord);
      },
      findMany: async ({ where }) => {
        return state.orders.filter((o) => {
          if (where?.tableSessionId !== undefined && o.tableSessionId !== where.tableSessionId) return false;
          if (where?.status?.not && o.status === where.status.not) return false;
          return true;
        });
      },
      update: async ({ where, data }) => {
        const idx = state.orders.findIndex((o) => o.id === Number(where.id));
        if (idx === -1) throw new Error("order_not_found");
        const { statusEvents, ...scalarData } = data;
        state.orders[idx] = { ...state.orders[idx], ...scalarData, updatedAt: new Date() };
        if (statusEvents?.create) {
          state.statusEvents.push({
            id: nextEventId++,
            orderId: state.orders[idx].id,
            ...statusEvents.create,
            createdAt: new Date(),
          });
        }
        return hydrateOrder(state.orders[idx]);
      },
    },
    kitchenOrderTicket: {
      findFirst: async ({ where }) => {
        const kot = state.kots.find((k) => k.id === Number(where.id) && k.restaurantId === Number(where.restaurantId));
        if (!kot) return null;
        return {
          ...kot,
          items: state.kotItems.filter((ki) => ki.kotId === kot.id),
          station: null,
        };
      },
      findMany: async ({ where }) => {
        return state.kots
          .filter((k) => (where?.orderId ? k.orderId === Number(where.orderId) : true))
          .map((k) => ({ ...k, items: state.kotItems.filter((ki) => ki.kotId === k.id) }));
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (let i = 0; i < state.kots.length; i++) {
          const k = state.kots[i];
          if (where?.orderId !== undefined && k.orderId !== Number(where.orderId)) continue;
          if (where?.status?.notIn && where.status.notIn.includes(k.status)) continue;
          state.kots[i] = { ...k, ...data, updatedAt: new Date() };
          count++;
        }
        return { count };
      },
    },
    kitchenOrderTicketItem: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        const matchingKotIds = where?.kot?.orderId
          ? new Set(state.kots.filter((k) => k.orderId === Number(where.kot.orderId)).map((k) => k.id))
          : null;
        for (let i = 0; i < state.kotItems.length; i++) {
          const ki = state.kotItems[i];
          if (matchingKotIds && !matchingKotIds.has(ki.kotId)) continue;
          if (where?.status?.notIn && where.status.notIn.includes(ki.status)) continue;
          state.kotItems[i] = { ...ki, ...data };
          count++;
        }
        return { count };
      },
    },
    tableSession: {
      update: async ({ where, data }) => {
        const idx = state.tableSessions.findIndex((s) => s.id === Number(where.id));
        if (idx === -1) return null;
        state.tableSessions[idx] = { ...state.tableSessions[idx], ...data };
        return state.tableSessions[idx];
      },
    },
    diningTable: {
      update: async ({ where, data }) => {
        const idx = state.diningTables.findIndex((t) => t.id === Number(where.id));
        if (idx !== -1) state.diningTables[idx] = { ...state.diningTables[idx], ...data };
        return state.diningTables[idx] || null;
      },
    },
    auditLog: {
      create: async ({ data }) => {
        const row = { id: nextAuditId++, ...data, createdAt: new Date() };
        state.auditLogs.push(row);
        return row;
      },
    },
    notification: {
      findUnique: async () => null,
      create: async ({ data }) => {
        const row = { id: nextNotifId++, ...data, createdAt: new Date() };
        state.notifications.push(row);
        return row;
      },
    },
    inventoryItem: { findMany: async () => [] },
    inventoryLedger: { findMany: async () => [] },
    stockMovement: { findMany: async () => [] },
    loyaltyTransaction: { findMany: async () => [] },
  };

  return prisma;
}

function createMockRealtime() {
  const emitted = [];
  const makeRoom = (room) => ({
    emit: (event, payload) => emitted.push({ room, event, payload }),
  });
  return {
    emitted,
    io: { to: makeRoom },
    staff: { to: makeRoom },
    emitOrderUpdated: (order) => emitted.push({ room: `restaurant:${order.restaurantId}`, event: "order:updated", payload: order }),
    emitOrderCancelled: (payload) => emitted.push({ room: `kitchen:${payload.restaurantId}`, event: "order:cancelled", payload }),
    emitTableSessionUpdated: (session) => emitted.push({ room: `restaurant:${session.restaurantId}`, event: "table:session_updated", payload: session }),
  };
}

test("Order Cancellation Workflow — Complete End-to-End Service Verification", async (t) => {
  await t.test("1 & 2 & 3. Cancels single mistakenly placed order without cancelling table session or sibling orders", async () => {
    const prisma = createMockPrisma({
      diningTables: [{ id: 10, restaurantId: 1, tableNo: "T4" }],
      tableSessions: [{ id: 50, restaurantId: 1, tableId: 10, tableNo: "T4", status: "OPEN", subtotal: 500, total: 500 }],
      orders: [
        { id: 101, restaurantId: 1, orderNo: "ORD-101", tableNo: "T4", tableSessionId: 50, status: "PLACED", paymentStatus: "PENDING", subtotal: 200, taxAmount: 0, serviceChargeAmount: 0, discountAmount: 0, total: 200 },
        { id: 102, restaurantId: 1, orderNo: "ORD-102", tableNo: "T4", tableSessionId: 50, status: "PREPARING", paymentStatus: "PENDING", subtotal: 300, taxAmount: 0, serviceChargeAmount: 0, discountAmount: 0, total: 300 },
      ],
      orderItems: [
        { id: 1, orderId: 101, menuItemId: null, itemName: "Cappuccino", qty: 1, price: 200, total: 200 },
        { id: 2, orderId: 102, menuItemId: null, itemName: "Pasta", qty: 1, price: 300, total: 300 },
      ],
      kots: [
        { id: 201, restaurantId: 1, orderId: 101, kotNo: "KOT-201", status: "PENDING", printed: true, printStatus: "PRINTED" },
        { id: 202, restaurantId: 1, orderId: 102, kotNo: "KOT-202", status: "PREPARING", printed: true, printStatus: "PRINTED" },
      ],
      kotItems: [
        { id: 301, kotId: 201, itemName: "Cappuccino", qty: 1, status: "PENDING" },
        { id: 302, kotId: 202, itemName: "Pasta", qty: 1, status: "PREPARING" },
      ],
    });
    const realtime = createMockRealtime();
    const actor = { userId: 7, userName: "Anita Server", role: "WAITER", restaurantId: 1 };

    const cancelled = await cancelOrder({
      prisma,
      actor,
      orderId: 101,
      reason: "Mistakenly placed",
      realtime,
    });

    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.cancellationReason, "Mistakenly placed");
    assert.equal(cancelled.cancelledByUserId, 7);
    assert.equal(cancelled.cancelledByRole, "WAITER");
    assert.equal(cancelled.previousStatus, "PLACED");
    assert.ok(cancelled.cancelledAt instanceof Date);

    // Sibling order 102 and its KOT 202 remain untouched
    assert.equal(prisma.state.orders.find((o) => o.id === 102).status, "PREPARING");
    assert.equal(prisma.state.kots.find((k) => k.id === 202).status, "PREPARING");

    // Cancelled order's KOT 201 is CANCELLED but printed history preserved
    const kot201 = prisma.state.kots.find((k) => k.id === 201);
    assert.equal(kot201.status, "CANCELLED");
    assert.equal(kot201.printed, true);
    assert.equal(kot201.printStatus, "PRINTED");
    assert.equal(prisma.state.kotItems.find((ki) => ki.id === 301).status, "CANCELLED");

    // Table session remains OPEN and recalculated to exclude cancelled order (300 instead of 500)
    const session = prisma.state.tableSessions.find((s) => s.id === 50);
    assert.equal(session.status, "OPEN");
    assert.equal(session.total, 300);

    // Original order amount preserved for auditing
    assert.equal(prisma.state.orders.find((o) => o.id === 101).total, 200);

    // Audit log persisted
    assert.equal(prisma.state.auditLogs.length, 1);
    assert.equal(prisma.state.auditLogs[0].action, "ORDER_CANCELLED");
    assert.equal(prisma.state.auditLogs[0].details.cancellationReason, "Mistakenly placed");
    assert.equal(prisma.state.auditLogs[0].details.prepStarted, false);

    // Real-time events emitted
    assert.ok(realtime.emitted.some((e) => e.event === "order:updated"));
    assert.ok(realtime.emitted.some((e) => e.event === "order:cancelled"));
    assert.ok(realtime.emitted.some((e) => e.event === "kot:cancelled"));
    assert.ok(realtime.emitted.some((e) => e.event === "table:session_updated"));
  });

  await t.test("Cancelling the only order at a table does NOT cancel the TableSession", async () => {
    const prisma = createMockPrisma({
      tableSessions: [{ id: 60, restaurantId: 1, tableId: 11, tableNo: "T5", status: "OPEN", subtotal: 150, total: 150 }],
      orders: [
        { id: 103, restaurantId: 1, orderNo: "ORD-103", tableNo: "T5", tableSessionId: 60, status: "PLACED", paymentStatus: "PENDING", subtotal: 150, taxAmount: 0, serviceChargeAmount: 0, discountAmount: 0, total: 150 },
      ],
    });
    const realtime = createMockRealtime();
    const actor = { userId: 7, userName: "Anita Server", role: "SERVER", restaurantId: 1 };

    await cancelOrder({ prisma, actor, orderId: 103, reason: "Duplicate order", realtime });
    const session = prisma.state.tableSessions.find((s) => s.id === 60);
    assert.equal(session.status, "OPEN");
    assert.equal(session.total, 0);
  });

  await t.test("Idempotency: repeated cancellation requests do not create duplicate events or audit logs", async () => {
    const prisma = createMockPrisma({
      orders: [
        { id: 104, restaurantId: 1, orderNo: "ORD-104", status: "PLACED", paymentStatus: "PENDING", subtotal: 100, taxAmount: 0, serviceChargeAmount: 0, discountAmount: 0, total: 100 },
      ],
    });
    const realtime = createMockRealtime();
    const actor = { userId: 7, userName: "Anita Server", role: "WAITER", restaurantId: 1 };

    const first = await cancelOrder({ prisma, actor, orderId: 104, reason: "Mistakenly placed", realtime });
    assert.equal(Boolean(first.alreadyCancelled), false);
    const eventsAfterFirst = prisma.state.statusEvents.length;
    const auditsAfterFirst = prisma.state.auditLogs.length;

    const second = await cancelOrder({ prisma, actor, orderId: 104, reason: "Mistakenly placed", realtime });
    assert.equal(second.status, "CANCELLED");
    assert.equal(second.alreadyCancelled, true);
    assert.equal(prisma.state.statusEvents.length, eventsAfterFirst);
    assert.equal(prisma.state.auditLogs.length, auditsAfterFirst);
  });

  await t.test("Prep-started warning & payment preservation & prevents returning to active state", async () => {
    const prisma = createMockPrisma({
      orders: [
        { id: 105, restaurantId: 1, orderNo: "ORD-105", status: "PREPARING", paymentStatus: "PAID", subtotal: 450, taxAmount: 0, serviceChargeAmount: 0, discountAmount: 0, total: 450 },
      ],
      kots: [
        { id: 205, restaurantId: 1, orderId: 105, kotNo: "KOT-205", status: "PREPARING", printed: true },
      ],
      kotItems: [
        { id: 305, kotId: 205, itemName: "Biryani", qty: 1, status: "PREPARING" },
      ],
    });
    const realtime = createMockRealtime();
    const actor = { userId: 1, userName: "Owner", role: "OWNER", restaurantId: 1 };

    const cancelled = await cancelOrder({ prisma, actor, orderId: 105, reason: "Customer changed order", realtime });
    assert.equal(cancelled.status, "CANCELLED");
    // Payment status is preserved (not automatically refunded)
    assert.equal(cancelled.paymentStatus, "PAID");
    // Prep started flag recorded in audit and realtime
    assert.equal(prisma.state.auditLogs[0].details.prepStarted, true);
    const cancelEvent = realtime.emitted.find((e) => e.event === "order:cancelled");
    assert.equal(cancelEvent.payload.prepStarted, true);

    // Cannot return cancelled order to active state
    await assert.rejects(
      () => updateOrderStatus({ prisma, actor, orderId: 105, nextStatus: "PREPARING" }),
      (err) => err.code === "order_cancelled"
    );

    // Cannot return cancelled KOT to active state
    await assert.rejects(
      () => updateKotStatus({ prisma, kotId: 205, restaurantId: 1, nextStatus: "PREPARING" }),
      (err) => err.code === "KOT_CANCELLED"
    );

    // syncParentOrderStatusFromKots never overwrites a cancelled order
    const synced = await syncParentOrderStatusFromKots({ prisma, orderId: 105 });
    assert.equal(synced.status, "CANCELLED");
  });

  await t.test("Authorization: CHEF role cannot cancel orders", async () => {
    const prisma = createMockPrisma({
      orders: [
        { id: 106, restaurantId: 1, orderNo: "ORD-106", status: "PLACED", paymentStatus: "PENDING", subtotal: 100, taxAmount: 0, serviceChargeAmount: 0, discountAmount: 0, total: 100 },
      ],
    });
    const actor = { userId: 9, userName: "Chef", role: "CHEF", restaurantId: 1 };
    await assert.rejects(
      () => cancelOrder({ prisma, actor, orderId: 106, reason: "Mistakenly placed" }),
      (err) => err.code === "status_not_allowed"
    );
  });
});
