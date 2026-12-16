import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import fastifyJwt from "@fastify/jwt";
import staffTaskRoutes from "../routes/staffTasks.routes.js";

const STAFF_ALLOWED_ROLES = ["OWNER", "MANAGER", "WAITER", "SERVER", "CHEF", "CASHIER", "STEWARD", "CLEANER", "SWIPER", "STAFF"];

function createInMemoryPrisma({ kitchenPrintServingMode = true } = {}) {
  const state = {
    restaurant: { id: 1, name: "Tiffzy Cafe", kitchenPrintServingMode },
    tables: [{ id: 10, restaurantId: 1, tableNo: "A1", section: "Main Hall", assignedWaiterId: 30, updatedAt: new Date() }],
    tableSessions: [{ id: 100, restaurantId: 1, tableId: 10, tableNo: "A1", waiterId: 30, status: "ACTIVE", updatedAt: new Date() }],
    orders: [{ id: 5001, restaurantId: 1, orderNo: "ORD-5001", tableNo: "A1", tableSessionId: 100, status: "PREPARING", customerId: null }],
    kots: [
      {
        id: 119,
        restaurantId: 1,
        orderId: 5001,
        kotNo: "KOT-119",
        tableNo: "A1",
        tableSessionId: 100,
        status: "PREPARING",
        printStatus: "NOT_PRINTED",
      },
    ],
    kotItems: [
      { id: 801, kotId: 119, itemName: "Latte", qty: 1, status: "PREPARING", deliveredAt: null, deliveredByUserId: null, deliveredByName: null },
      { id: 802, kotId: 119, itemName: "Espresso", qty: 1, status: "READY", deliveredAt: null, deliveredByUserId: null, deliveredByName: null },
      { id: 803, kotId: 119, itemName: "Croissant", qty: 1, status: "PREPARING", deliveredAt: null, deliveredByUserId: null, deliveredByName: null },
      { id: 804, kotId: 119, itemName: "Muffin", qty: 1, status: "CANCELLED", deliveredAt: null, deliveredByUserId: null, deliveredByName: null },
    ],
  };

  const attachRelationsToKot = (kot) => {
    if (!kot) return null;
    const order = state.orders.find((o) => o.id === kot.orderId) || null;
    const tableSession = state.tableSessions.find((s) => s.id === kot.tableSessionId) || null;
    const table = tableSession ? state.tables.find((t) => t.id === tableSession.tableId) || null : null;
    const items = state.kotItems.filter((it) => it.kotId === kot.id);
    return {
      ...kot,
      restaurant: state.restaurant,
      tableSession: tableSession ? { ...tableSession, table } : null,
      order: order ? { ...order, tableSession: tableSession ? { ...tableSession, table } : null } : null,
      items,
      station: null,
    };
  };

  const prisma = {
    state,
    user: {
      findUnique: async ({ where }) => {
        if (where?.id === 30) {
          return {
            id: 30,
            isActive: true,
            role: "WAITER",
            designation: "Server",
            name: "Server Priya",
            restaurantId: 1,
            branchId: null,
            sessionVersion: 0,
            mustChangePassword: false,
          };
        }
        if (where?.id === 40) {
          return {
            id: 40,
            isActive: true,
            role: "CHEF",
            designation: "Chef",
            name: "Chef Raj",
            restaurantId: 1,
            branchId: null,
            sessionVersion: 0,
            mustChangePassword: false,
          };
        }
        return null;
      },
    },
    restaurant: {
      findUnique: async ({ where }) => (where?.id === state.restaurant.id ? { ...state.restaurant } : null),
    },
    diningTable: {
      findFirst: async ({ where }) => state.tables.find((t) => t.id === where.id && t.restaurantId === where.restaurantId) || null,
      findUnique: async ({ where }) => state.tables.find((t) => t.id === where.id) || null,
      update: async ({ where, data }) => {
        const t = state.tables.find((x) => x.id === where.id);
        if (t) Object.assign(t, data);
        return t;
      },
    },
    tableSession: {
      findUnique: async ({ where }) => state.tableSessions.find((s) => s.id === where.id) || null,
      update: async ({ where, data }) => {
        const s = state.tableSessions.find((x) => x.id === where.id);
        if (s) Object.assign(s, data);
        return s;
      },
    },
    order: {
      findUnique: async ({ where }) => state.orders.find((o) => o.id === where.id) || null,
      update: async ({ where, data }) => {
        const o = state.orders.find((x) => x.id === where.id);
        if (o) Object.assign(o, data);
        return { ...o, items: [], kots: state.kots.filter((k) => k.orderId === o.id).map(attachRelationsToKot) };
      },
    },
    kitchenOrderTicket: {
      findFirst: async ({ where }) => {
        const kot = state.kots.find((k) => k.id === where.id && (!where.restaurantId || k.restaurantId === where.restaurantId));
        return attachRelationsToKot(kot);
      },
      findUnique: async ({ where }) => attachRelationsToKot(state.kots.find((k) => k.id === where.id)),
      findMany: async ({ where }) =>
        state.kots.filter((k) => !where?.orderId || k.orderId === where.orderId).map(attachRelationsToKot),
      update: async ({ where, data }) => {
        const k = state.kots.find((x) => x.id === where.id);
        if (k) Object.assign(k, data);
        return attachRelationsToKot(k);
      },
    },
    kitchenOrderTicketItem: {
      findFirst: async ({ where }) => {
        const item = state.kotItems.find((it) => it.id === where.id);
        if (!item) return null;
        const kot = state.kots.find((k) => k.id === item.kotId);
        if (where.kot?.restaurantId && kot?.restaurantId !== where.kot.restaurantId) return null;
        return { ...item, kot: attachRelationsToKot(kot) };
      },
      findUnique: async ({ where }) => {
        const item = state.kotItems.find((it) => it.id === where.id);
        if (!item) return null;
        const kot = state.kots.find((k) => k.id === item.kotId);
        return { ...item, kot: attachRelationsToKot(kot) };
      },
      findMany: async ({ where }) => {
        return state.kotItems
          .filter((it) => {
            if (where?.id?.in && !where.id.in.includes(it.id)) return false;
            if (where?.status?.in && !where.status.in.includes(it.status)) return false;
            if (where?.status && typeof where.status === "string" && it.status !== where.status) return false;
            const kot = state.kots.find((k) => k.id === it.kotId);
            if (where?.kot?.restaurantId && kot?.restaurantId !== where.kot.restaurantId) return false;
            if (where?.kot?.status?.notIn && where.kot.status.notIn.includes(kot?.status)) return false;
            return true;
          })
          .map((it) => ({ ...it, kot: attachRelationsToKot(state.kots.find((k) => k.id === it.kotId)) }));
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const it of state.kotItems) {
          const matchesId = where.id?.in ? where.id.in.includes(it.id) : it.id === where.id;
          if (!matchesId) continue;
          if (where.status?.notIn && where.status.notIn.includes(it.status)) continue;
          if (where.status?.in && !where.status.in.includes(it.status)) continue;
          Object.assign(it, data);
          count += 1;
        }
        return { count };
      },
    },
    staffNotification: {
      create: async ({ data }) => ({ id: 1, ...data }),
    },
    auditLog: {
      create: async ({ data }) => ({ id: 1, ...data }),
    },
    $transaction: async (fn) => fn(prisma),
  };

  return prisma;
}

async function buildTestApp({ prisma }) {
  const emitted = [];
  const makeEmitter = (ns) => ({
    to: (room) => ({
      emit: (event, payload) => emitted.push({ ns, room, event, payload }),
    }),
  });
  const realtime = { io: makeEmitter("io"), staff: makeEmitter("staff") };

  const app = Fastify({ logger: false });
  await app.register(fastifyJwt, { secret: "test-secret" });
  await app.register(staffTaskRoutes, { prisma, realtime, STAFF_ALLOWED_ROLES });
  await app.ready();
  return { app, emitted };
}

test("Individual Mark Delivered in Print-Based Order Serving Mode", async (t) => {
  await t.test("delivers PREPARING + NOT_PRINTED item individually, updates PARTIALLY_DELIVERED -> DELIVERED, and broadcasts", async () => {
    const prisma = createInMemoryPrisma({ kitchenPrintServingMode: true });
    const { app, emitted } = await buildTestApp({ prisma });
    const serverToken = app.jwt.sign({ userId: 30, id: 30, restaurantId: 1, role: "WAITER", name: "Server Priya" });

    // 1. Deliver item 801 (status: PREPARING, kot.printStatus: NOT_PRINTED) individually
    const res1 = await app.inject({
      method: "PUT",
      url: "/api/v1/staff/food-runner-items/801/delivered",
      headers: { authorization: `Bearer ${serverToken}` },
    });
    assert.equal(res1.statusCode, 200);
    const body1 = res1.json();
    assert.equal(body1.success, true);
    assert.equal(body1.item.status, "SERVED");

    // Only item 801 is SERVED; 802 (READY) and 803 (PREPARING) remain untouched
    assert.equal(prisma.state.kotItems.find((i) => i.id === 801).status, "SERVED");
    assert.equal(prisma.state.kotItems.find((i) => i.id === 802).status, "READY");
    assert.equal(prisma.state.kotItems.find((i) => i.id === 803).status, "PREPARING");

    // Order status must be PARTIALLY_DELIVERED (not DELIVERED while items remain undelivered)
    assert.equal(prisma.state.orders[0].status, "PARTIALLY_DELIVERED");
    assert.equal(body1.order.status, "PARTIALLY_DELIVERED");

    // Socket broadcasts sent to connected Server, Chef Station, and Senior Chef screens
    assert.ok(emitted.some((e) => e.ns === "staff" && e.event === "food:delivered" && e.payload.itemId === 801));
    assert.ok(emitted.some((e) => e.ns === "staff" && e.event === "kot:item_updated" && e.payload.itemId === 801));
    assert.ok(emitted.some((e) => e.ns === "staff" && e.event === "server.item.delivered" && e.payload.itemId === 801));
    assert.ok(emitted.some((e) => e.ns === "staff" && e.event === "order:updated" && e.payload.status === "PARTIALLY_DELIVERED"));

    // 2. Idempotent repeat click on 801 returns 200 alreadyServed: true
    const res1Dup = await app.inject({
      method: "PUT",
      url: "/api/v1/staff/food-runner-items/801/delivered",
      headers: { authorization: `Bearer ${serverToken}` },
    });
    assert.equal(res1Dup.statusCode, 200);
    assert.equal(res1Dup.json().alreadyServed, true);

    // 3. Deliver remaining items 802 (READY) and 803 (PREPARING) individually
    const res2 = await app.inject({
      method: "PUT",
      url: "/api/v1/staff/food-runner-items/802/delivered",
      headers: { authorization: `Bearer ${serverToken}` },
    });
    assert.equal(res2.statusCode, 200);
    assert.equal(prisma.state.orders[0].status, "PARTIALLY_DELIVERED");

    const res3 = await app.inject({
      method: "PUT",
      url: "/api/v1/staff/food-runner-items/803/delivered",
      headers: { authorization: `Bearer ${serverToken}` },
    });
    assert.equal(res3.statusCode, 200);
    // All non-cancelled items (801, 802, 803) are now SERVED -> Order and KOT become DELIVERED / SERVED
    assert.equal(prisma.state.kots[0].status, "SERVED");
    assert.equal(prisma.state.orders[0].status, "DELIVERED");
    assert.ok(emitted.some((e) => e.ns === "staff" && e.event === "table:updated" && e.payload.activeOrderStatus === "DELIVERED"));

    await app.close();
  });

  await t.test("preserves Mark All Delivered for remaining eligible items after partial individual delivery", async () => {
    const prisma = createInMemoryPrisma({ kitchenPrintServingMode: true });
    const { app } = await buildTestApp({ prisma });
    const serverToken = app.jwt.sign({ userId: 30, id: 30, restaurantId: 1, role: "WAITER", name: "Server Priya" });

    // Deliver item 801 individually first
    const res1 = await app.inject({
      method: "PUT",
      url: "/api/v1/staff/food-runner-items/801/delivered",
      headers: { authorization: `Bearer ${serverToken}` },
    });
    assert.equal(res1.statusCode, 200);
    assert.equal(prisma.state.orders[0].status, "PARTIALLY_DELIVERED");

    // Mark All Delivered delivers remaining eligible items (802, 803), ignores CANCELLED 804
    const bulkRes = await app.inject({
      method: "PUT",
      url: "/api/v1/staff/tables/10/deliver-all",
      headers: { authorization: `Bearer ${serverToken}` },
      payload: { itemIds: [802, 803] },
    });
    assert.equal(bulkRes.statusCode, 200);
    assert.equal(bulkRes.json().deliveredCount, 2);
    assert.equal(prisma.state.kotItems.find((i) => i.id === 802).status, "SERVED");
    assert.equal(prisma.state.kotItems.find((i) => i.id === 803).status, "SERVED");
    assert.equal(prisma.state.kotItems.find((i) => i.id === 804).status, "CANCELLED");
    assert.equal(prisma.state.orders[0].status, "DELIVERED");

    await app.close();
  });

  await t.test("rejects CANCELLED items, CHEF role, and PREPARING items when Print-Based Mode is disabled", async () => {
    const prisma = createInMemoryPrisma({ kitchenPrintServingMode: false });
    const { app } = await buildTestApp({ prisma });
    const serverToken = app.jwt.sign({ userId: 30, id: 30, restaurantId: 1, role: "WAITER", name: "Server Priya" });
    const chefToken = app.jwt.sign({ userId: 40, id: 40, restaurantId: 1, role: "CHEF", name: "Chef Raj" });

    // CHEF role forbidden
    const chefRes = await app.inject({
      method: "PUT",
      url: "/api/v1/staff/food-runner-items/802/delivered",
      headers: { authorization: `Bearer ${chefToken}` },
    });
    assert.equal(chefRes.statusCode, 403);

    // CANCELLED item rejected
    const cancelRes = await app.inject({
      method: "PUT",
      url: "/api/v1/staff/food-runner-items/804/delivered",
      headers: { authorization: `Bearer ${serverToken}` },
    });
    assert.equal(cancelRes.statusCode, 400);
    assert.equal(cancelRes.json().code, "item_cancelled");

    // PREPARING item rejected when Print-Based Mode is OFF
    const prepRes = await app.inject({
      method: "PUT",
      url: "/api/v1/staff/food-runner-items/801/delivered",
      headers: { authorization: `Bearer ${serverToken}` },
    });
    assert.equal(prepRes.statusCode, 400);
    assert.equal(prepRes.json().code, "item_not_ready");

    await app.close();
  });
});
