import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  detectUnfinishedKitchenItemsForSessions,
  notifyOwnerOfUnfinishedKitchenItems,
  resolveUnfinishedKitchenItems,
  auditStaleKots,
  reconcileStaleKots,
} from "../services/tableUnfinishedKitchenService.js";

function createInMemoryPrisma() {
  let nextNotifId = 1;
  let nextAuditId = 1;

  const state = {
    tables: [
      { id: 3, restaurantId: 1, tableNo: "A3", assignedWaiterId: 30, assignedWaiterName: "Server Priya", cleaningStatus: "CLEAN" },
      { id: 4, restaurantId: 1, tableNo: "A4", assignedWaiterId: 30, assignedWaiterName: "Server Priya", cleaningStatus: "CLEAN" },
    ],
    sessions: [
      { id: 100, restaurantId: 1, tableId: 3, tableNo: "A3", status: "CLOSED", closedAt: new Date() },
      { id: 101, restaurantId: 1, tableId: 4, tableNo: "A4", status: "OPEN", closedAt: null },
    ],
    orders: [
      { id: 500, restaurantId: 1, tableSessionId: 100, orderNo: "ORD-500", status: "PREPARING", paymentStatus: "PENDING" },
      { id: 501, restaurantId: 1, tableSessionId: 101, orderNo: "ORD-501", status: "PREPARING", paymentStatus: "PENDING" },
    ],
    kots: [
      {
        id: 200,
        restaurantId: 1,
        tableSessionId: 100,
        orderId: 500,
        kotNo: "KOT-200",
        tableNo: "A3",
        status: "PREPARING",
        createdAt: new Date(Date.now() - 12 * 60000),
      },
      {
        id: 201,
        restaurantId: 1,
        tableSessionId: 101,
        orderId: 501,
        kotNo: "KOT-201",
        tableNo: "A4",
        status: "PREPARING",
        createdAt: new Date(Date.now() - 5 * 60000),
      },
    ],
    kotItems: [
      { id: 1001, kotId: 200, itemName: "Latte", qty: 1, status: "PREPARING", createdAt: new Date(Date.now() - 12 * 60000) },
      { id: 1002, kotId: 200, itemName: "Pasta", qty: 2, status: "READY", createdAt: new Date(Date.now() - 10 * 60000) },
      { id: 1003, kotId: 200, itemName: "Water", qty: 1, status: "SERVED", createdAt: new Date(Date.now() - 15 * 60000) },
      { id: 1004, kotId: 201, itemName: "Espresso", qty: 1, status: "PREPARING", createdAt: new Date(Date.now() - 5 * 60000) },
    ],
    notifications: [],
    auditLogs: [],
  };

  const enrichKot = (k) => ({
    ...k,
    items: state.kotItems.filter((it) => it.kotId === k.id),
    order: state.orders.find((o) => o.id === k.orderId) || null,
    tableSession: state.sessions.find((s) => s.id === k.tableSessionId) || null,
  });

  const prisma = {
    $transaction: async (fn) => fn(prisma),
    kitchenOrderTicket: {
      findMany: async ({ where }) => {
        return state.kots
          .filter((k) => {
            if (where.restaurantId && k.restaurantId !== Number(where.restaurantId)) return false;
            if (where.id?.in && !where.id.in.includes(k.id)) return false;
            if (where.status?.in && !where.status.in.includes(k.status)) return false;
            if (where.status?.notIn && where.status.notIn.includes(k.status)) return false;
            if (where.OR) {
              const ord = state.orders.find((o) => o.id === k.orderId);
              const matched = where.OR.some((cond) => {
                if (cond.tableSessionId?.in) return cond.tableSessionId.in.includes(k.tableSessionId);
                if (cond.order?.tableSessionId?.in) return ord && cond.order.tableSessionId.in.includes(ord.tableSessionId);
                return false;
              });
              if (!matched) return false;
            }
            return true;
          })
          .map(enrichKot);
      },
      findUnique: async ({ where }) => {
        const k = state.kots.find((x) => x.id === Number(where.id));
        return k ? enrichKot(k) : null;
      },
      update: async ({ where, data }) => {
        const k = state.kots.find((x) => x.id === Number(where.id));
        if (!k) throw new Error("kot_not_found");
        Object.assign(k, data);
        return enrichKot(k);
      },
    },
    kitchenOrderTicketItem: {
      findMany: async ({ where }) => {
        return state.kotItems.filter((it) => !where.id?.in || where.id.in.includes(it.id));
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const it of state.kotItems) {
          if (where.id?.in && !where.id.in.includes(it.id)) continue;
          if (where.status?.notIn && where.status.notIn.includes(it.status)) continue;
          const k = state.kots.find((x) => x.id === it.kotId);
          if (where.kot?.restaurantId && k?.restaurantId !== Number(where.kot.restaurantId)) continue;
          Object.assign(it, data);
          count++;
        }
        return { count };
      },
    },
    order: {
      findUnique: async ({ where }) => state.orders.find((o) => o.id === Number(where.id)) || null,
      update: async ({ where, data }) => {
        const o = state.orders.find((x) => x.id === Number(where.id));
        if (o) Object.assign(o, data);
        return o;
      },
    },
    notification: {
      findUnique: async ({ where }) => {
        if (where.idempotencyKey) {
          return state.notifications.find((n) => n.idempotencyKey === where.idempotencyKey) || null;
        }
        return state.notifications.find((n) => n.id === Number(where.id)) || null;
      },
      findFirst: async ({ where }) =>
        state.notifications.find((n) => n.id === Number(where.id) && n.restaurantId === Number(where.restaurantId)) || null,
      create: async ({ data }) => {
        const existing = data.idempotencyKey
          ? state.notifications.find((n) => n.idempotencyKey === data.idempotencyKey)
          : null;
        if (existing) {
          const err = new Error("Unique constraint");
          err.code = "P2002";
          throw err;
        }
        const n = { id: nextNotifId++, isRead: false, readAt: null, createdAt: new Date(), ...data };
        state.notifications.push(n);
        return n;
      },
      update: async ({ where, data }) => {
        const n = state.notifications.find((x) => x.id === Number(where.id));
        if (!n) throw new Error("notif_not_found");
        Object.assign(n, data);
        return n;
      },
    },
    notificationPreference: {
      findUnique: async () => null,
    },
    auditLog: {
      create: async ({ data }) => {
        const log = { id: nextAuditId++, ...data, createdAt: new Date() };
        state.auditLogs.push(log);
        return log;
      },
    },
  };

  return { prisma, state };
}

describe("Table Freeing — Unfinished Kitchen Items Detection, Resolution & Stale Audit", () => {
  it("1 & 5: detects only unfinished items (excludes SERVED/DELIVERED), sends deduplicated Owner notification", async () => {
    const { prisma, state } = createInMemoryPrisma();
    const emitted = [];
    const mockRealtime = {
      io: { to: () => ({ emit: (ev, payload) => emitted.push({ ev, payload }) }) },
      staff: { to: () => ({ emit: () => {} }) },
    };

    const unfinished = await detectUnfinishedKitchenItemsForSessions({
      prisma,
      restaurantId: 1,
      sessionIds: [100],
      tableId: 3,
      tableNo: "A3",
    });

    // Only Latte (PREPARING) and Pasta (READY) should be flagged; Water (SERVED) is excluded
    assert.equal(unfinished.length, 2);
    assert.deepEqual(
      unfinished.map((u) => u.itemName),
      ["Latte", "Pasta"]
    );

    const notif1 = await notifyOwnerOfUnfinishedKitchenItems({
      prisma,
      realtime: mockRealtime,
      restaurantId: 1,
      table: state.tables[0],
      sessionIds: [100],
      unfinishedItems: unfinished,
      releasedBy: "Server Priya",
    });
    assert.ok(notif1);
    assert.match(notif1.message, /Table A3 has been marked FREE, but 2 kitchen items are still unfinished/i);
    assert.equal(state.notifications.length, 1);
    assert.ok(emitted.some((e) => e.ev === "kitchen:unfinished_items_alert"));

    // Deduplication: second notification for same session does not duplicate
    const notif2 = await notifyOwnerOfUnfinishedKitchenItems({
      prisma,
      realtime: mockRealtime,
      restaurantId: 1,
      table: state.tables[0],
      sessionIds: [100],
      unfinishedItems: unfinished,
      releasedBy: "Server Priya",
    });
    assert.equal(notif2.id, notif1.id);
    assert.equal(state.notifications.length, 1);
  });

  it("2: freeing a table with no unfinished items creates no notification", async () => {
    const { prisma, state } = createInMemoryPrisma();
    // Mark all items on Table A3 as SERVED
    state.kotItems.filter((it) => it.kotId === 200).forEach((it) => {
      it.status = "SERVED";
    });

    const unfinished = await detectUnfinishedKitchenItemsForSessions({
      prisma,
      restaurantId: 1,
      sessionIds: [100],
      tableId: 3,
      tableNo: "A3",
    });
    assert.equal(unfinished.length, 0);

    const notif = await notifyOwnerOfUnfinishedKitchenItems({
      prisma,
      restaurantId: 1,
      table: state.tables[0],
      sessionIds: [100],
      unfinishedItems: unfinished,
    });
    assert.equal(notif, null);
    assert.equal(state.notifications.length, 0);
  });

  it("3: Option A (Keep in Kitchen) preserves item statuses, does NOT mark DELIVERED/PAID, and resolves notification", async () => {
    const { prisma, state } = createInMemoryPrisma();
    const unfinished = await detectUnfinishedKitchenItemsForSessions({
      prisma,
      restaurantId: 1,
      sessionIds: [100],
      tableId: 3,
      tableNo: "A3",
    });
    const notif = await notifyOwnerOfUnfinishedKitchenItems({
      prisma,
      restaurantId: 1,
      table: state.tables[0],
      sessionIds: [100],
      unfinishedItems: unfinished,
    });

    const res = await resolveUnfinishedKitchenItems({
      prisma,
      restaurantId: 1,
      notificationId: notif.id,
      itemIds: [1001, 1002],
      action: "KEEP_IN_KITCHEN",
      actor: { userId: 1, userName: "Owner", role: "OWNER" },
    });

    assert.equal(res.ok, true);
    assert.equal(state.kotItems.find((i) => i.id === 1001).status, "PREPARING");
    assert.equal(state.kotItems.find((i) => i.id === 1002).status, "READY");
    assert.equal(state.orders[0].paymentStatus, "PENDING");
    assert.equal(state.orders[0].status, "PREPARING");
    assert.equal(state.notifications[0].isRead, true);
    assert.equal(state.notifications[0].data.resolutionStatus, "RESOLVED");
    assert.equal(state.auditLogs[0].action, "UNFINISHED_KITCHEN_ITEMS_KEPT");
  });

  it("4: Option B (Remove from Kitchen) cancels selected items, updates KOT/Order, preserves audit history, and emits Socket.IO", async () => {
    const { prisma, state } = createInMemoryPrisma();
    const emitted = [];
    const mockRealtime = {
      io: { to: () => ({ emit: (ev, payload) => emitted.push({ ev, payload }) }) },
      staff: { to: () => ({ emit: () => {} }) },
    };

    const unfinished = await detectUnfinishedKitchenItemsForSessions({
      prisma,
      restaurantId: 1,
      sessionIds: [100],
      tableId: 3,
      tableNo: "A3",
    });
    const notif = await notifyOwnerOfUnfinishedKitchenItems({
      prisma,
      realtime: mockRealtime,
      restaurantId: 1,
      table: state.tables[0],
      sessionIds: [100],
      unfinishedItems: unfinished,
    });

    const res = await resolveUnfinishedKitchenItems({
      prisma,
      realtime: mockRealtime,
      restaurantId: 1,
      notificationId: notif.id,
      itemIds: [1001, 1002],
      action: "REMOVE_FROM_KITCHEN",
      reason: "Customer left before prep",
      actor: { userId: 1, userName: "Owner", role: "OWNER" },
    });

    assert.equal(res.ok, true);
    assert.deepEqual(res.cancelledItemIds, [1001, 1002]);
    assert.equal(state.kotItems.find((i) => i.id === 1001).status, "CANCELLED");
    assert.equal(state.kotItems.find((i) => i.id === 1002).status, "CANCELLED");
    // Already SERVED item (1003) remains SERVED
    assert.equal(state.kotItems.find((i) => i.id === 1003).status, "SERVED");
    // KOT-200 had 1003 SERVED, so KOT becomes SERVED while historical record is preserved
    assert.equal(state.kots[0].status, "SERVED");
    assert.equal(state.auditLogs.some((l) => l.action === "UNFINISHED_KITCHEN_ITEMS_CANCELLED"), true);
    assert.ok(emitted.some((e) => e.ev === "kot:item_updated" && e.payload.status === "CANCELLED"));
    assert.ok(emitted.some((e) => e.ev === "notification:updated"));
  });

  it("6: Stale KOT Audit classifies closed-session KOTs separately from active KOTs and requires confirmation to reconcile", async () => {
    const { prisma, state } = createInMemoryPrisma();
    const audit = await auditStaleKots({ prisma, restaurantId: 1 });

    assert.equal(audit.summary.closedSessionStaleCount, 1);
    assert.equal(audit.summary.genuinelyActiveCount, 1);
    assert.equal(audit.closedSessionStale[0].kotNo, "KOT-200");
    assert.equal(audit.genuinelyActive[0].kotNo, "KOT-201");

    // Without confirm: true, reconcileStaleKots must reject
    await assert.rejects(
      () => reconcileStaleKots({ prisma, restaurantId: 1, kotIds: [200], confirm: false }),
      (err) => err.code === "CONFIRMATION_REQUIRED"
    );

    // With confirm: true, reconciles only KOT-200 and leaves active KOT-201 untouched
    const recRes = await reconcileStaleKots({
      prisma,
      restaurantId: 1,
      kotIds: [200],
      confirm: true,
      actor: { userId: 1, userName: "Owner", role: "OWNER" },
    });
    assert.equal(recRes.ok, true);
    assert.equal(state.kotItems.find((i) => i.id === 1004).status, "PREPARING");
  });
});
