import test from "node:test";
import assert from "node:assert/strict";
import prisma from "../prisma.js";
import {
  getServerHistory,
  getAvailableKitchenWork,
  getChefAssignedItems,
  assignItemToChef,
  updateKitchenConfig,
} from "../services/kitchenAssignmentService.js";
import {
  updateKotItemStatus,
  getKitchenServiceQueue,
} from "../services/kotService.js";

test("Final Correction Suite: Delivery History, Counts & Print-Based Chef Workflow", async (t) => {
  let restaurant = null;
  let ownerUser = null;
  let waiterUser = null;
  let chef1 = null;
  let chef2 = null;
  let tableA1 = null;
  let menuItem1 = null;
  let menuItem2 = null;
  let menuItem3 = null;
  let seqCounter = 100;
  const createdOrderIds = [];

  t.before(async () => {
    const suffix = Date.now();
    restaurant = await prisma.restaurant.create({
      data: {
        name: `Final Correction Rest ${suffix}`,
        slug: `final-corr-rest-${suffix}`,
        nextKotNumber: 100,
        timezone: "Asia/Kolkata",
        kitchenPrintServingMode: true,
        kitchenAssignmentMode: "DISPATCHER",
      },
    });

    ownerUser = await prisma.user.create({
      data: {
        restaurant: { connect: { id: restaurant.id } },
        email: `owner-${suffix}@tiffzytest.com`,
        name: "Test Owner",
        role: "OWNER",
        password: "hashed_password",
      },
    });

    waiterUser = await prisma.user.create({
      data: {
        restaurant: { connect: { id: restaurant.id } },
        email: `waiter-${suffix}@tiffzytest.com`,
        name: "Test Server",
        role: "WAITER",
        password: "hashed_password",
      },
    });

    chef1 = await prisma.user.create({
      data: {
        restaurant: { connect: { id: restaurant.id } },
        email: `chef1-${suffix}@tiffzytest.com`,
        name: "Chef One",
        role: "CHEF",
        password: "hashed_password",
      },
    });

    chef2 = await prisma.user.create({
      data: {
        restaurant: { connect: { id: restaurant.id } },
        email: `chef2-${suffix}@tiffzytest.com`,
        name: "Chef Two",
        role: "CHEF",
        password: "hashed_password",
      },
    });

    tableA1 = await prisma.diningTable.create({
      data: {
        restaurantId: restaurant.id,
        tableNo: "A1",
        seats: 4,
      },
    });

    menuItem1 = await prisma.menuItem.create({
      data: {
        restaurantId: restaurant.id,
        category: "Beverages",
        name: "Latte",
        price: 150,
      },
    });
    menuItem2 = await prisma.menuItem.create({
      data: {
        restaurantId: restaurant.id,
        category: "Beverages",
        name: "Espresso",
        price: 120,
      },
    });
    menuItem3 = await prisma.menuItem.create({
      data: {
        restaurantId: restaurant.id,
        category: "Desserts",
        name: "Brownie",
        price: 180,
      },
    });
  });

  t.after(async () => {
    if (!restaurant) return;
    await prisma.kitchenOrderTicketItem.deleteMany({ where: { kot: { restaurantId: restaurant.id } } }).catch(() => {});
    await prisma.kitchenOrderTicket.deleteMany({ where: { restaurantId: restaurant.id } }).catch(() => {});
    await prisma.orderStatusEvent.deleteMany({ where: { order: { restaurantId: restaurant.id } } }).catch(() => {});
    await prisma.orderItem.deleteMany({ where: { order: { restaurantId: restaurant.id } } }).catch(() => {});
    await prisma.order.deleteMany({ where: { restaurantId: restaurant.id } }).catch(() => {});
    await prisma.menuItem.deleteMany({ where: { restaurantId: restaurant.id } }).catch(() => {});
    await prisma.diningTable.deleteMany({ where: { restaurantId: restaurant.id } }).catch(() => {});
    await prisma.user.deleteMany({ where: { restaurantId: restaurant.id } }).catch(() => {});
    await prisma.restaurant.delete({ where: { id: restaurant.id } }).catch(() => {});
  });

  const createOrderWithItems = async ({ orderNo, kotNo, tableNo = "A1", itemDefs }) => {
    const order = await prisma.order.create({
      data: {
        restaurantId: restaurant.id,
        orderNo,
        tableNo,
        status: "PLACED",
        total: itemDefs.reduce((s, d) => s + d.price * (d.qty || 1), 0),
        subtotal: itemDefs.reduce((s, d) => s + d.price * (d.qty || 1), 0),
        items: {
          create: itemDefs.map((d) => ({
            menuItemId: d.menuItemId,
            itemName: d.name,
            qty: d.qty || 1,
            price: d.price,
            total: d.price * (d.qty || 1),
          })),
        },
      },
      include: { items: true },
    });
    createdOrderIds.push(order.id);

    const kot = await prisma.kitchenOrderTicket.create({
      data: {
        restaurantId: restaurant.id,
        orderId: order.id,
        kotNo,
        sequenceNumber: ++seqCounter,
        tableNo,
        status: "PENDING",
        items: {
          create: order.items.map((oi, idx) => ({
            orderItemId: oi.id,
            menuItemId: oi.menuItemId,
            itemName: itemDefs[idx].name,
            qty: oi.qty,
            status: "PENDING",
          })),
        },
      },
      include: { items: true },
    });

    return { order, kot };
  };

  await t.test("Test E: Print-Based Chef Workflow (auto queue, Start Preparing, no Claim/Dispatch, concurrency lock, no duplication)", async () => {
    const { kot } = await createOrderWithItems({
      orderNo: `ORD-E-${Date.now()}`,
      kotNo: `KOT-E-${Date.now()}`,
      itemDefs: [
        { menuItemId: menuItem1.id, name: "Latte", price: 150 },
        { menuItemId: menuItem2.id, name: "Espresso", price: 120 },
      ],
    });
    const itemA = kot.items[0];

    // Automatic queue visibility for both chefs without Claim Order or Dispatch
    const avail1 = await getAvailableKitchenWork({ prisma, restaurantId: restaurant.id, chefId: chef1.id });
    assert.equal(avail1.printServingMode, true);
    assert.ok(avail1.availableItems.some((i) => i.id === itemA.id));

    // Chef 1 starts preparing -> atomically claims itemA
    await updateKotItemStatus({
      prisma,
      kotId: kot.id,
      itemId: itemA.id,
      restaurantId: restaurant.id,
      nextStatus: "PREPARING",
      expectedStatus: "PENDING",
      actor: { userId: chef1.id, userName: chef1.name, role: "CHEF" },
    });

    // Chef 2 cannot start the same item simultaneously (409 conflict)
    await assert.rejects(
      () =>
        updateKotItemStatus({
          prisma,
          kotId: kot.id,
          itemId: itemA.id,
          restaurantId: restaurant.id,
          nextStatus: "PREPARING",
          expectedStatus: "PENDING",
          actor: { userId: chef2.id, userName: chef2.name, role: "CHEF" },
        }),
      (err) => err.status === 409 && err.code === "KOT_ITEM_STATUS_CONFLICT"
    );

    // Item A is in Chef 1's assigned list ONLY and NOT in shared availableItems (no duplication)
    const chef1Assigned = await getChefAssignedItems({
      prisma,
      restaurantId: restaurant.id,
      chefId: chef1.id,
      requestingActor: { id: chef1.id, userId: chef1.id, role: "CHEF", restaurantId: restaurant.id },
    });
    assert.ok(chef1Assigned.items.some((i) => i.id === itemA.id && i.status === "PREPARING"));
    const availAfter = await getAvailableKitchenWork({ prisma, restaurantId: restaurant.id, chefId: chef1.id });
    assert.equal(availAfter.availableItems.some((i) => i.id === itemA.id), false);

    // Cleanup this order's items to keep later count tests clean
    await prisma.kitchenOrderTicketItem.updateMany({
      where: { kotId: kot.id },
      data: { status: "CANCELLED" },
    });
    await prisma.kitchenOrderTicket.update({ where: { id: kot.id }, data: { status: "CANCELLED" } });
    await prisma.order.update({ where: { id: kot.orderId }, data: { status: "CANCELLED" } });
  });

  await t.test("Test F: Traditional Workflow preserved when print-serving mode is disabled", async () => {
    await updateKitchenConfig({ prisma, restaurantId: restaurant.id, printServingMode: false });

    const { kot } = await createOrderWithItems({
      orderNo: `ORD-F-${Date.now()}`,
      kotNo: `KOT-F-${Date.now()}`,
      itemDefs: [{ menuItemId: menuItem1.id, name: "Latte", price: 150 }],
    });

    // In DISPATCHER mode with printServingMode=false, availableItems is empty
    const availDisabled = await getAvailableKitchenWork({ prisma, restaurantId: restaurant.id, chefId: chef1.id });
    assert.equal(availDisabled.printServingMode, false);
    assert.equal(availDisabled.availableItems.length, 0);

    // Manual dispatch to Chef 1 works
    const assigned = await assignItemToChef({
      prisma,
      restaurantId: restaurant.id,
      itemId: kot.items[0].id,
      chefId: chef1.id,
      assignedByActor: { userId: ownerUser.id, name: ownerUser.name, role: "OWNER" },
    });
    assert.equal(assigned.item.assignedChefId, chef1.id);

    // Restore print-serving mode and cancel test F order
    await updateKitchenConfig({ prisma, restaurantId: restaurant.id, printServingMode: true });
    await prisma.kitchenOrderTicketItem.updateMany({ where: { kotId: kot.id }, data: { status: "CANCELLED" } });
    await prisma.kitchenOrderTicket.update({ where: { id: kot.id }, data: { status: "CANCELLED" } });
    await prisma.order.update({ where: { id: kot.orderId }, data: { status: "CANCELLED" } });
  });

  await t.test("Test C: Partial delivery (1 of 3 items delivered -> 1 delivered, 2 active, order PARTIALLY_DELIVERED)", async () => {
    const { order, kot } = await createOrderWithItems({
      orderNo: `ORD-C-${Date.now()}`,
      kotNo: `KOT-C-${Date.now()}`,
      itemDefs: [
        { menuItemId: menuItem1.id, name: "Latte", price: 150 },
        { menuItemId: menuItem2.id, name: "Espresso", price: 120 },
        { menuItemId: menuItem3.id, name: "Brownie", price: 180 },
      ],
    });

    // Mark item 1 READY then DELIVERED
    await updateKotItemStatus({
      prisma,
      kotId: kot.id,
      itemId: kot.items[0].id,
      restaurantId: restaurant.id,
      nextStatus: "READY",
      actor: { userId: chef1.id, userName: chef1.name, role: "CHEF" },
    });
    const delRes = await updateKotItemStatus({
      prisma,
      kotId: kot.id,
      itemId: kot.items[0].id,
      restaurantId: restaurant.id,
      nextStatus: "DELIVERED",
      actor: { userId: waiterUser.id, userName: waiterUser.name, role: "WAITER" },
    });
    assert.equal(delRes.order.status, "PARTIALLY_DELIVERED");

    const queue = await getKitchenServiceQueue({ prisma, restaurantId: restaurant.id });
    assert.equal(queue.counts.recentlyDeliveredCount, 1);
    assert.equal(queue.counts.activeItemCount, 2);
    assert.equal(queue.counts.activeOrderCount, 1);

    // Cancel Test C order for clean state
    await prisma.kitchenOrderTicketItem.updateMany({ where: { kotId: kot.id }, data: { status: "CANCELLED" } });
    await prisma.kitchenOrderTicket.update({ where: { id: kot.id }, data: { status: "CANCELLED" } });
    await prisma.order.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
  });

  await t.test("Test A & Test B: Three delivered items + Owner delivery appear in Recently Delivered and Delivery History", async () => {
    const { order, kot } = await createOrderWithItems({
      orderNo: `ORD-AB-${Date.now()}`,
      kotNo: `KOT-AB-${Date.now()}`,
      itemDefs: [
        { menuItemId: menuItem1.id, name: "Latte", price: 150 },
        { menuItemId: menuItem2.id, name: "Espresso", price: 120 },
        { menuItemId: menuItem3.id, name: "Brownie", price: 180 },
      ],
    });

    // Move all 3 to READY
    for (const it of kot.items) {
      await updateKotItemStatus({
        prisma,
        kotId: kot.id,
        itemId: it.id,
        restaurantId: restaurant.id,
        nextStatus: "READY",
        actor: { userId: chef1.id, userName: chef1.name, role: "CHEF" },
      });
    }

    // Deliver 2 by Waiter, 1 by Owner (Test B)
    await updateKotItemStatus({
      prisma,
      kotId: kot.id,
      itemId: kot.items[0].id,
      restaurantId: restaurant.id,
      nextStatus: "DELIVERED",
      actor: { userId: waiterUser.id, userName: waiterUser.name, role: "WAITER" },
    });
    await updateKotItemStatus({
      prisma,
      kotId: kot.id,
      itemId: kot.items[1].id,
      restaurantId: restaurant.id,
      nextStatus: "DELIVERED",
      actor: { userId: waiterUser.id, userName: waiterUser.name, role: "WAITER" },
    });
    await updateKotItemStatus({
      prisma,
      kotId: kot.id,
      itemId: kot.items[2].id,
      restaurantId: restaurant.id,
      nextStatus: "DELIVERED",
      actor: { userId: ownerUser.id, userName: ownerUser.name, role: "OWNER" },
    });

    const queue = await getKitchenServiceQueue({ prisma, restaurantId: restaurant.id });
    assert.equal(queue.counts.recentlyDeliveredCount, 3);
    assert.equal(queue.counts.activeOrderCount, 0);
    assert.equal(queue.counts.activeItemCount, 0);

    // Owner views Delivery History (range=today, no serverId filter)
    const ownerHistory = await getServerHistory({
      prisma,
      restaurantId: restaurant.id,
      serverId: null,
      requestingActor: { id: ownerUser.id, userId: ownerUser.id, role: "OWNER", restaurantId: restaurant.id },
      range: "today",
    });
    assert.equal(ownerHistory.items.length, 3);
    const ownerDeliveredItem = ownerHistory.items.find((i) => i.id === kot.items[2].id);
    assert.ok(ownerDeliveredItem);
    assert.equal(ownerDeliveredItem.deliveredByName, "Test Owner");
    assert.ok(ownerDeliveredItem.deliveredAt);

    // Waiter views Delivery History (no serverId filter -> sees all valid restaurant deliveries including owner-delivered)
    const waiterHistory = await getServerHistory({
      prisma,
      restaurantId: restaurant.id,
      serverId: null,
      requestingActor: { id: waiterUser.id, userId: waiterUser.id, role: "WAITER", restaurantId: restaurant.id },
      range: "today",
    });
    assert.equal(waiterHistory.items.length, 3);

    // Cancel/cleanup for Test D
    await prisma.kitchenOrderTicketItem.updateMany({ where: { kotId: kot.id }, data: { status: "CANCELLED" } });
    await prisma.kitchenOrderTicket.update({ where: { id: kot.id }, data: { status: "CANCELLED" } });
    await prisma.order.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
  });

  await t.test("Test D: Correct counts (3 orders x 1 item = 3 orders, 3 items, 1 table; 1 order x 3 items = 1 order, 3 items, 1 table)", async () => {
    const ts = Date.now();
    // 1) Three separate orders for one table (1 item each)
    const o1 = await createOrderWithItems({
      orderNo: `ORD-D1-${ts}`,
      kotNo: `KOT-D1-${ts}`,
      tableNo: "A1",
      itemDefs: [{ menuItemId: menuItem1.id, name: "Latte", price: 150 }],
    });
    const o2 = await createOrderWithItems({
      orderNo: `ORD-D2-${ts}`,
      kotNo: `KOT-D2-${ts}`,
      tableNo: "A1",
      itemDefs: [{ menuItemId: menuItem2.id, name: "Espresso", price: 120 }],
    });
    const o3 = await createOrderWithItems({
      orderNo: `ORD-D3-${ts}`,
      kotNo: `KOT-D3-${ts}`,
      tableNo: "A1",
      itemDefs: [{ menuItemId: menuItem3.id, name: "Brownie", price: 180 }],
    });

    const queue3Orders = await getKitchenServiceQueue({ prisma, restaurantId: restaurant.id });
    assert.equal(queue3Orders.counts.activeOrderCount, 3);
    assert.equal(queue3Orders.counts.activeItemCount, 3);
    assert.equal(queue3Orders.counts.activeTableCount, 1);

    // Cleanup the 3 orders
    for (const o of [o1, o2, o3]) {
      await prisma.kitchenOrderTicketItem.updateMany({ where: { kotId: o.kot.id }, data: { status: "CANCELLED" } });
      await prisma.kitchenOrderTicket.update({ where: { id: o.kot.id }, data: { status: "CANCELLED" } });
      await prisma.order.update({ where: { id: o.order.id }, data: { status: "CANCELLED" } });
    }

    // 2) One order with 3 items for one table
    const singleOrder = await createOrderWithItems({
      orderNo: `ORD-D4-${ts}`,
      kotNo: `KOT-D4-${ts}`,
      tableNo: "A1",
      itemDefs: [
        { menuItemId: menuItem1.id, name: "Latte", price: 150 },
        { menuItemId: menuItem2.id, name: "Espresso", price: 120 },
        { menuItemId: menuItem3.id, name: "Brownie", price: 180 },
      ],
    });

    const queue1Order = await getKitchenServiceQueue({ prisma, restaurantId: restaurant.id });
    assert.equal(queue1Order.counts.activeOrderCount, 1);
    assert.equal(queue1Order.counts.activeItemCount, 3);
    assert.equal(queue1Order.counts.activeTableCount, 1);

    await prisma.kitchenOrderTicketItem.updateMany({ where: { kotId: singleOrder.kot.id }, data: { status: "CANCELLED" } });
    await prisma.kitchenOrderTicket.update({ where: { id: singleOrder.kot.id }, data: { status: "CANCELLED" } });
    await prisma.order.update({ where: { id: singleOrder.order.id }, data: { status: "CANCELLED" } });
  });
});
