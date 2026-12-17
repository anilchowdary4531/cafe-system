import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createKotsForOrder, updateKotItemStatus, getKitchenServiceQueue } from "../services/kotService.js";
import { updateItemStatus } from "../controllers/kot.controller.js";

function createMockPrisma() {
  let nextKotId = 100;
  let nextItemId = 1000;
  const restaurant = { id: 1, nextKotNumber: 1, kitchenPrintServingMode: true, kitchenDefaultPrepMinutes: 15 };
  const order = { id: 50, restaurantId: 1, orderNo: "ORD-050", tableNo: "A1", status: "PLACED", priority: "NORMAL", createdAt: new Date() };
  const orderItems = [
    { id: 1, orderId: 50, menuItemId: 10, itemName: "Masala Dosa", qty: 1 },
    { id: 2, orderId: 50, menuItemId: 11, itemName: "Filter Coffee", qty: 2 },
    { id: 3, orderId: 50, menuItemId: 12, itemName: "Idli Vada", qty: 1 },
  ];
  const kots = [];
  const kotItems = [];

  const db = {
    restaurant: {
      findUnique: async () => ({ ...restaurant }),
      update: async ({ data }) => {
        if (data?.nextKotNumber?.increment) restaurant.nextKotNumber += data.nextKotNumber.increment;
        return { ...restaurant };
      },
    },
    orderItem: {
      findMany: async ({ where }) => orderItems.filter((i) => i.orderId === where.orderId),
      update: async () => ({}),
    },
    menuItem: {
      findMany: async () => [
        { id: 10, kitchenStationId: 1, prepTimeMinutes: 10, dietaryType: "VEG" },
        { id: 11, kitchenStationId: 1, prepTimeMinutes: 5, dietaryType: "VEG" },
        { id: 12, kitchenStationId: 1, prepTimeMinutes: 8, dietaryType: "VEG" },
      ],
    },
    kitchenStation: {
      findMany: async () => [{ id: 1, name: "Main Kitchen", isActive: true, isDefault: true, printer: null }],
    },
    diningTable: {
      findMany: async () => [{ id: 5, tableNo: "A1", section: "Main Hall", assignedWaiterId: 77, assignedWaiterName: "Server Sam" }],
    },
    order: {
      findUnique: async ({ where }) => (where.id === order.id ? { ...order } : null),
      updateMany: async ({ where, data }) => {
        if (where.id === order.id && (!where.status?.in || where.status.in.includes(order.status))) {
          order.status = data.status;
          return { count: 1 };
        }
        return { count: 0 };
      },
      update: async ({ where, data }) => {
        if (where.id === order.id) order.status = data.status;
        return { ...order, items: orderItems, kots };
      },
    },
    kitchenOrderTicket: {
      create: async ({ data }) => {
        const kotId = nextKotId++;
        const createdItems = (data.items?.create || []).map((it) => {
          const row = { id: nextItemId++, kotId, ...it, createdAt: new Date() };
          kotItems.push(row);
          return row;
        });
        const kot = { id: kotId, ...data, items: createdItems, station: { id: 1, name: "Main Kitchen", printer: null } };
        kots.push(kot);
        return kot;
      },
      findFirst: async ({ where }) => {
        const found = kots.find((k) => k.id === where.id && k.restaurantId === where.restaurantId);
        if (!found) return null;
        return { ...found, items: kotItems.filter((it) => it.kotId === found.id) };
      },
      findUnique: async ({ where }) => {
        const found = kots.find((k) => k.id === where.id);
        if (!found) return null;
        return { ...found, items: kotItems.filter((it) => it.kotId === found.id) };
      },
      findMany: async ({ where }) => {
        return kots
          .filter((k) => !where?.orderId || k.orderId === where.orderId)
          .map((k) => ({ ...k, items: kotItems.filter((it) => it.kotId === k.id) }));
      },
      update: async ({ where, data }) => {
        const found = kots.find((k) => k.id === where.id);
        if (found) Object.assign(found, data);
        return { ...found, items: kotItems.filter((it) => it.kotId === found.id) };
      },
    },
    kitchenOrderTicketItem: {
      findUnique: async ({ where }) => kotItems.find((it) => it.id === where.id) || null,
      findMany: async () =>
        kotItems.map((it) => {
          const k = kots.find((x) => x.id === it.kotId);
          return { ...it, kot: { ...k, order: { ...order } } };
        }),
      update: async ({ where, data }) => {
        const found = kotItems.find((it) => it.id === where.id);
        if (found) Object.assign(found, data);
        return found;
      },
      updateMany: async ({ where, data }) => {
        const matchesStatus = (it) => {
          if (!where.status) return true;
          if (typeof where.status === "string") return it.status === where.status;
          if (Array.isArray(where.status?.in)) return where.status.in.includes(it.status);
          return true;
        };
        const found = kotItems.find((it) => it.id === where.id && matchesStatus(it));
        if (!found) return { count: 0 };
        Object.assign(found, data);
        return { count: 1 };
      },
    },
    auditLog: { create: async () => ({}) },
    notification: { create: async () => ({}) },
  };

  return { db, order, kots, kotItems };
}

describe("End-to-End Kitchen, Chef, Server & Partial Delivery Lifecycle", () => {
  it("enforces PLACED -> PREPARING (Hands-Free) -> READY (Chef) -> OUT_FOR_SERVICE / DELIVERED (Server) with partial delivery & role checks", async () => {
    const { db, order, kotItems } = createMockPrisma();

    // 1 & 2 & 3. Customer places 3-item order -> Hands-Free auto-starts PREPARING
    const createdKots = await createKotsForOrder({
      prisma: db,
      order,
      actor: { userId: 99, userName: "Customer" },
    });
    assert.equal(createdKots.length, 1);
    assert.equal(kotItems.length, 3);
    assert.ok(kotItems.every((it) => it.status === "PREPARING"));
    assert.equal(order.status, "PREPARING");

    const [item1, item2, item3] = kotItems;
    const kotId = createdKots[0].id;

    // 4. Chef marks item 1 READY
    await updateKotItemStatus({
      prisma: db,
      kotId,
      itemId: item1.id,
      restaurantId: 1,
      nextStatus: "READY",
      actor: { userId: 21, userName: "Chef Ravi", role: "CHEF" },
    });
    assert.equal(item1.status, "READY");
    assert.ok(item1.readyAt instanceof Date);

    // 5. Server immediately sees item 1 in Service Queue
    const queue1 = await getKitchenServiceQueue({ prisma: db, restaurantId: 1 });
    assert.equal(queue1.readyItems.length, 1);
    assert.equal(queue1.readyItems[0].id, item1.id);

    // Unauthorized: Chef attempts to mark item 1 DELIVERED -> 403
    let chefStatusCode = 200;
    let chefPayload = null;
    await updateItemStatus(
      {
        params: { restaurantId: "1", kotId: String(kotId), itemId: String(item1.id) },
        body: { status: "DELIVERED" },
        staffActor: { userId: 21, userName: "Chef Ravi", role: "CHEF" },
        prisma: db,
      },
      {
        status: (code) => {
          chefStatusCode = code;
          return { send: (p) => { chefPayload = p; } };
        },
        send: (p) => { chefPayload = p; },
      }
    );
    assert.equal(chefStatusCode, 403);
    assert.equal(chefPayload.code, "FORBIDDEN_CHEF_DELIVERY");

    // Unauthorized transition: Server cannot mark item 2 (still PREPARING) as DELIVERED
    await assert.rejects(
      () => updateKotItemStatus({ prisma: db, kotId, itemId: item2.id, restaurantId: 1, nextStatus: "DELIVERED" }),
      (err) => err.status === 400 && err.code === "ITEM_NOT_READY_FOR_DELIVERY"
    );

    // 6. Server picks up item 1 (OUT_FOR_SERVICE) and then confirms delivery (DELIVERED/SERVED)
    await updateKotItemStatus({
      prisma: db,
      kotId,
      itemId: item1.id,
      restaurantId: 1,
      nextStatus: "OUT_FOR_SERVICE",
      actor: { userId: 77, userName: "Server Sam", role: "WAITER" },
    });
    assert.equal(item1.status, "OUT_FOR_SERVICE");
    assert.equal(item1.pickedUpByName, "Server Sam");

    await updateKotItemStatus({
      prisma: db,
      kotId,
      itemId: item1.id,
      restaurantId: 1,
      nextStatus: "DELIVERED",
      actor: { userId: 77, userName: "Server Sam", role: "WAITER" },
    });
    assert.equal(item1.status, "SERVED");
    assert.equal(item1.deliveredByName, "Server Sam");
    assert.ok(item1.deliveredAt instanceof Date);

    // 7 & 8. Partial delivery: item 1 is SERVED, items 2 & 3 remain PREPARING -> Order is PARTIALLY_DELIVERED
    assert.equal(item2.status, "PREPARING");
    assert.equal(item3.status, "PREPARING");
    assert.equal(order.status, "PARTIALLY_DELIVERED");

    // Duplicate delivery request is idempotent
    const dupRes = await updateKotItemStatus({
      prisma: db,
      kotId,
      itemId: item1.id,
      restaurantId: 1,
      nextStatus: "DELIVERED",
      actor: { userId: 77, userName: "Server Sam", role: "WAITER" },
    });
    assert.equal(dupRes.alreadyDelivered, true);

    // Stale expectedStatus throws 409 conflict
    await assert.rejects(
      () => updateKotItemStatus({ prisma: db, kotId, itemId: item2.id, restaurantId: 1, nextStatus: "READY", expectedStatus: "PENDING" }),
      (err) => err.status === 409 && err.code === "KOT_ITEM_STATUS_CONFLICT"
    );

    // 9-13. Chef marks item 2 & 3 READY, Server delivers both -> Order transitions to DELIVERED
    await updateKotItemStatus({ prisma: db, kotId, itemId: item2.id, restaurantId: 1, nextStatus: "READY" });
    await updateKotItemStatus({ prisma: db, kotId, itemId: item2.id, restaurantId: 1, nextStatus: "DELIVERED", actor: { userId: 77, userName: "Server Sam" } });
    assert.equal(order.status, "PARTIALLY_DELIVERED");

    await updateKotItemStatus({ prisma: db, kotId, itemId: item3.id, restaurantId: 1, nextStatus: "READY" });
    await updateKotItemStatus({ prisma: db, kotId, itemId: item3.id, restaurantId: 1, nextStatus: "DELIVERED", actor: { userId: 77, userName: "Server Sam" } });
    assert.equal(order.status, "DELIVERED");
  });
});
