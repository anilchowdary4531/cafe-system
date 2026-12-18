import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createKotsForOrder,
  dispatchKotPrint,
  autoPrintKotsIfEnabled,
  ensurePrintModeRoutedKotsPreparing,
  deliverReadyItemsForTable,
  reprintKot,
  updateKotItemStatus,
  getKitchenServiceQueue,
  getKotPrintLogs,
} from "../services/kotService.js";
import {
  getAvailableKitchenWork,
  updateKitchenConfig,
} from "../services/kitchenAssignmentService.js";
import { generateKotEscposBuffer } from "../services/escposService.js";

function createInMemoryWorkflowPrisma() {
  let nextKotId = 101;
  let nextKotItemId = 501;
  let nextPrintLogId = 1;

  const state = {
    restaurants: [
      {
        id: 1,
        name: "Tiffzy Bistro",
        nextKotNumber: 106,
        kitchenAssignmentMode: "DISPATCHER",
        kitchenSelfPickScope: "ITEMS",
        kitchenHandsFreeMode: false,
        kitchenDefaultPrepMinutes: 15,
        kitchenPrintServingMode: false,
      },
    ],
    printers: [
      {
        id: 11,
        restaurantId: 1,
        name: "Hot Kitchen Thermal",
        ipAddress: "192.168.1.100",
        port: 9100,
        paperWidth: "80mm",
        isBillingPrinter: false,
        isDefault: true,
        isActive: true,
      },
    ],
    stations: [
      { id: 1, restaurantId: 1, name: "Hot Kitchen", code: "HOT", isDefault: true, isActive: true, printerId: 11 },
      { id: 2, restaurantId: 1, name: "Beverage Bar", code: "BAR", isDefault: false, isActive: true, printerId: 11 },
    ],
    users: [
      { id: 21, restaurantId: 1, name: "Chef Arjun", role: "CHEF", designation: "Line Chef", isActive: true, assignedStationId: 1 },
      { id: 22, restaurantId: 1, name: "Chef Meera", role: "CHEF", designation: "Line Chef", isActive: true, assignedStationId: 1 },
      { id: 23, restaurantId: 1, name: "Chef Kabir", role: "CHEF", designation: "Barista", isActive: true, assignedStationId: 2 },
    ],
    menuItems: [
      { id: 10, kitchenStationId: 1, prepTimeMinutes: 12, dietaryType: "VEG" },
      { id: 11, kitchenStationId: 2, prepTimeMinutes: 5, dietaryType: "VEG" },
    ],
    orders: [],
    orderItems: [],
    kots: [],
    kotItems: [],
    printLogs: [],
    auditLogs: [],
  };

  const enrichKot = (kot) => {
    const station = state.stations.find((s) => s.id === kot.stationId) || null;
    const printer = station ? state.printers.find((p) => p.id === station.printerId) || null : null;
    const order = state.orders.find((o) => o.id === kot.orderId) || null;
    const restaurant = state.restaurants.find((r) => r.id === kot.restaurantId) || null;
    const items = state.kotItems.filter((it) => it.kotId === kot.id);
    return {
      ...kot,
      items,
      station: station ? { ...station, printer } : null,
      order: order ? { ...order } : null,
      restaurant: restaurant ? { ...restaurant } : null,
    };
  };

  const prisma = {
    restaurant: {
      findUnique: async ({ where }) => state.restaurants.find((r) => r.id === Number(where.id)) || null,
      update: async ({ where, data }) => {
        const r = state.restaurants.find((x) => x.id === Number(where.id));
        if (!r) throw new Error("Not found");
        if (data.nextKotNumber?.increment) {
          r.nextKotNumber += data.nextKotNumber.increment;
        }
        Object.keys(data).forEach((k) => {
          if (k !== "nextKotNumber") r[k] = data[k];
        });
        return { ...r };
      },
    },
    printer: {
      findFirst: async ({ where }) =>
        state.printers.find(
          (p) =>
            p.restaurantId === Number(where.restaurantId) &&
            (where.isActive === undefined || p.isActive === where.isActive) &&
            (where.isBillingPrinter === undefined || p.isBillingPrinter === where.isBillingPrinter)
        ) || null,
    },
    kitchenStation: {
      findMany: async ({ where }) =>
        state.stations
          .filter((s) => s.restaurantId === Number(where.restaurantId) && (where.isActive === undefined || s.isActive === where.isActive))
          .map((s) => ({ ...s, printer: state.printers.find((p) => p.id === s.printerId) || null })),
    },
    user: {
      findMany: async ({ where }) =>
        state.users.filter(
          (u) =>
            u.restaurantId === Number(where.restaurantId) &&
            (where.isActive === undefined || u.isActive === where.isActive) &&
            (where.role === undefined || u.role === where.role) &&
            (!where.assignedStationId?.not || u.assignedStationId !== null)
        ),
      findFirst: async ({ where }) => {
        const u = state.users.find((x) => x.id === Number(where.id) && x.restaurantId === Number(where.restaurantId));
        if (!u) return null;
        return {
          ...u,
          assignedStation: state.stations.find((s) => s.id === u.assignedStationId) || null,
        };
      },
    },
    menuItem: {
      findMany: async ({ where }) => state.menuItems.filter((m) => where.id.in.includes(m.id)),
    },
    order: {
      findUnique: async ({ where }) => state.orders.find((o) => o.id === Number(where.id)) || null,
      update: async ({ where, data }) => {
        const o = state.orders.find((x) => x.id === Number(where.id));
        if (!o) throw new Error("Order not found");
        Object.assign(o, data);
        return { ...o, items: state.orderItems.filter((i) => i.orderId === o.id) };
      },
      updateMany: async () => ({ count: 0 }),
    },
    orderItem: {
      findMany: async ({ where }) => state.orderItems.filter((i) => i.orderId === Number(where.orderId)),
      update: async () => ({}),
    },
    diningTable: {
      findMany: async () => [],
    },
    kitchenOrderTicket: {
      findMany: async ({ where }) => {
        return state.kots
          .filter((k) => {
            if (where.restaurantId && k.restaurantId !== Number(where.restaurantId)) return false;
            if (where.orderId && k.orderId !== Number(where.orderId)) return false;
            if (where.idempotencyKey && k.idempotencyKey !== where.idempotencyKey) return false;
            if (where.status?.notIn && where.status.notIn.includes(k.status)) return false;
            if (where.stationId && k.stationId !== Number(where.stationId)) return false;
            if (where.OR) {
              const okOr = where.OR.some((cond) => cond.stationId === k.stationId);
              if (!okOr) return false;
            }
            if (where.items?.some) {
              const kotIts = state.kotItems.filter((it) => it.kotId === k.id);
              const matched = kotIts.some(
                (it) =>
                  (where.items.some.assignedChefId === undefined || it.assignedChefId === where.items.some.assignedChefId) &&
                  (!where.items.some.status?.in || where.items.some.status.in.includes(it.status))
              );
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
      findFirst: async ({ where }) => {
        const k = state.kots.find((x) => x.id === Number(where.id) && x.restaurantId === Number(where.restaurantId));
        return k ? enrichKot(k) : null;
      },
      create: async ({ data }) => {
        const kot = {
          id: nextKotId++,
          kotNo: data.kotNo,
          sequenceNumber: data.sequenceNumber,
          restaurantId: data.restaurantId,
          tableSessionId: data.tableSessionId || null,
          orderId: data.orderId,
          stationId: data.stationId || null,
          stationName: data.stationName || null,
          tableNo: data.tableNo || null,
          waiterId: data.waiterId || null,
          waiterName: data.waiterName || null,
          type: data.type || "NEW",
          status: data.status || "PENDING",
          priority: data.priority || "NORMAL",
          estimatedPrepTimeMinutes: data.estimatedPrepTimeMinutes || 15,
          printed: Boolean(data.printed),
          printStatus: data.printStatus || "NOT_PRINTED",
          printedAt: null,
          printError: null,
          reprintCount: 0,
          notes: data.notes || null,
          idempotencyKey: data.idempotencyKey || null,
          createdAt: data.createdAt || new Date(),
        };
        state.kots.push(kot);
        for (const it of data.items?.create || []) {
          state.kotItems.push({
            id: nextKotItemId++,
            kotId: kot.id,
            assignedChefId: null,
            assignedChefName: null,
            ...it,
            createdAt: new Date(),
          });
        }
        return enrichKot(kot);
      },
      update: async ({ where, data }) => {
        const k = state.kots.find((x) => x.id === Number(where.id));
        if (!k) throw new Error("kot_not_found");
        Object.keys(data).forEach((key) => {
          if (key === "reprintCount" && data[key]?.increment) {
            k.reprintCount += data[key].increment;
          } else if (key !== "items") {
            k[key] = data[key];
          }
        });
        return enrichKot(k);
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const k of state.kots) {
          if (where.id && k.id !== Number(where.id)) continue;
          if (where.printed !== undefined && k.printed !== where.printed) continue;
          if (where.printStatus?.notIn && where.printStatus.notIn.includes(k.printStatus)) continue;
          Object.assign(k, data);
          count++;
        }
        return { count };
      },
    },
    kitchenOrderTicketItem: {
      findMany: async ({ where }) => {
        return state.kotItems
          .filter((it) => {
            const k = state.kots.find((x) => x.id === it.kotId);
            if (!k) return false;
            if (where.assignedChefId !== undefined && it.assignedChefId !== where.assignedChefId) return false;
            if (where.status?.in && !where.status.in.includes(it.status)) return false;
            if (where.status?.not && it.status === where.status.not) return false;
            if (where.kot?.restaurantId && k.restaurantId !== Number(where.kot.restaurantId)) return false;
            if (where.kot?.status?.notIn && where.kot.status.notIn.includes(k.status)) return false;
            if (where.kot?.stationId && k.stationId !== Number(where.kot.stationId)) return false;
            if (where.kot?.OR && !where.kot.OR.some((c) => c.stationId === k.stationId)) return false;
            return true;
          })
          .map((it) => ({ ...it, kot: enrichKot(state.kots.find((x) => x.id === it.kotId)) }));
      },
      update: async ({ where, data }) => {
        const it = state.kotItems.find((x) => x.id === Number(where.id));
        if (!it) throw new Error("kot_item_not_found");
        Object.assign(it, data);
        return { ...it };
      },
    },
    kotPrintLog: {
      create: async ({ data }) => {
        const log = { id: nextPrintLogId++, ...data, createdAt: new Date() };
        state.printLogs.push(log);
        return log;
      },
      findMany: async ({ where }) =>
        state.printLogs
          .filter((l) => l.restaurantId === Number(where.restaurantId))
          .map((l) => ({
            ...l,
            kot: enrichKot(state.kots.find((k) => k.id === l.kotId)),
            printer: state.printers.find((p) => p.id === l.printerId) || null,
          })),
    },
    auditLog: {
      create: async ({ data }) => {
        state.auditLogs.push(data);
        return data;
      },
    },
  };

  return { prisma, state };
}

describe("Print-Based Order Serving Mode — Full Workflow & Edge Cases", () => {
  it("runs complete automatic print -> shared/station chef queue -> ready -> server token -> partial & full delivery", async () => {
    const { prisma, state } = createInMemoryWorkflowPrisma();

    // TEST 1: Enable Print-Based Order Serving Mode
    const cfg = await updateKitchenConfig({
      prisma,
      restaurantId: 1,
      printServingMode: true,
      actor: { userId: 1, role: "OWNER", userName: "Owner" },
    });
    assert.equal(cfg.printServingMode, true);

    // TEST 2: Place a Dine-In order for Table A2 with items for 2 stations
    const order = {
      id: 9001,
      orderNo: "ORD-9001",
      restaurantId: 1,
      tableNo: "A2",
      customerName: "Walk-in Guest",
      status: "PLACED",
      createdAt: new Date("2026-12-11T10:30:00Z"),
      notes: "Serve hot",
    };
    state.orders.push(order);
    state.orderItems.push(
      { id: 701, orderId: 9001, menuItemId: 10, itemName: "Paneer Sandwich", qty: 1, notes: "Extra spicy" },
      { id: 702, orderId: 9001, menuItemId: 11, itemName: "Iced Latte", qty: 2, notes: "Less sugar" }
    );

    const kots = await createKotsForOrder({ prisma, order });
    assert.equal(kots.length, 2, "Creates 1 KOT per station");

    // TEST 3 & 4: Auto-print once and verify ESC/POS ticket content & no duplicate print jobs
    let printedBuffers = [];
    const mockNetworkPrint = async ({ buffer }) => {
      printedBuffers.push(buffer.toString("utf8"));
      return { ok: true };
    };

    const printRes = await autoPrintKotsIfEnabled({
      prisma,
      restaurantId: 1,
      kots,
      networkPrintFn: mockNetworkPrint,
    });
    assert.equal(printRes.skipped, false);
    assert.equal(printedBuffers.length, 2);

    // Duplicate retry must NOT print again
    const retryRes = await autoPrintKotsIfEnabled({
      prisma,
      restaurantId: 1,
      kots,
      networkPrintFn: mockNetworkPrint,
    });
    assert.equal(printedBuffers.length, 2, "Duplicate auto-print call must not create duplicate print jobs");
    assert.ok(retryRes.results.every((r) => r.alreadyPrinted === true));

    // Verify ESC/POS token fields
    const hotTicketText = printedBuffers[0];
    assert.ok(hotTicketText.includes("TIFFZY BISTRO"));
    assert.ok(hotTicketText.includes("ORD-9001"));
    assert.ok(hotTicketText.includes("KOT-106"));
    assert.ok(hotTicketText.includes("TABLE: A2"));
    assert.ok(hotTicketText.includes("Paneer Sandwich"));
    assert.ok(hotTicketText.includes("Extra spicy"));

    // Verify preparation status automatically transitioned to PREPARING on routing, independently of printing
    assert.equal(state.kots[0].status, "PREPARING");
    assert.equal(state.kots[1].status, "PREPARING");
    assert.ok(state.kotItems.every((it) => it.status === "PREPARING"));
    assert.equal(state.orders[0].status, "PREPARING");
    assert.equal(state.kots[0].printed, true);
    assert.equal(state.kots[0].printStatus, "PRINTED");

    const logs = await getKotPrintLogs({ prisma, restaurantId: 1 });
    assert.equal(logs.length, 2);
    assert.ok(logs.every((l) => l.status === "SUCCESS" && l.eventType === "AUTO_PRINT"));

    // TEST 5: Automatic Chef Queue Routing
    // Station 1 has 2 chefs (Arjun & Meera) -> items stay in shared eligible queue for Station 1
    const hotKotItem = state.kotItems.find((i) => i.itemName === "Paneer Sandwich");
    assert.equal(hotKotItem.assignedChefId, null, "Multi-chef station uses shared eligible queue");

    // Station 2 has 1 dedicated chef (Kabir) -> auto-assigned to Chef Kabir
    const barKotItem = state.kotItems.find((i) => i.itemName === "Iced Latte");
    assert.equal(barKotItem.assignedChefId, 23, "Single-chef station auto-assigns to dedicated station chef");

    // Chef Arjun (Station 1) sees Paneer Sandwich in shared queue, NOT Iced Latte (Station 2)
    const arjunQueue = await getAvailableKitchenWork({ prisma, restaurantId: 1, chefId: 21 });
    assert.equal(arjunQueue.printServingMode, true);
    assert.equal(arjunQueue.availableItems.length, 1);
    assert.equal(arjunQueue.availableItems[0].itemName, "Paneer Sandwich");

    // TEST 6: Chef Arjun marks Ready directly from shared PREPARING queue (no Start Preparing needed)
    await updateKotItemStatus({
      prisma,
      kotId: hotKotItem.kotId,
      itemId: hotKotItem.id,
      restaurantId: 1,
      nextStatus: "READY",
      actor: { userId: 21, userName: "Chef Arjun", role: "CHEF" },
    });
    assert.equal(hotKotItem.assignedChefId, 21, "Marking Ready from shared queue records chef");
    assert.equal(hotKotItem.status, "READY");

    await updateKotItemStatus({
      prisma,
      kotId: barKotItem.kotId,
      itemId: barKotItem.id,
      restaurantId: 1,
      nextStatus: "READY",
      actor: { userId: 23, userName: "Chef Kabir", role: "CHEF" },
    });

    // TEST 7: Ready items appear in Server Panel Kitchen Service Queue with original printed token & Unassigned server
    const serviceQueue = await getKitchenServiceQueue({ prisma, restaurantId: 1 });
    assert.equal(serviceQueue.readyItems.length, 2);
    const readyHot = serviceQueue.readyItems.find((i) => i.itemName === "Paneer Sandwich");
    assert.equal(readyHot.kotNo, "KOT-106");
    assert.equal(readyHot.orderNo, "ORD-9001");
    assert.equal(readyHot.tableNo, "A2");
    assert.equal(readyHot.waiterName, null, "Unassigned server must not invent a waiterName");

    // TEST 8 & 10: Partial delivery -> Full delivery
    const partialRes = await updateKotItemStatus({
      prisma,
      kotId: hotKotItem.kotId,
      itemId: hotKotItem.id,
      restaurantId: 1,
      nextStatus: "DELIVERED",
      actor: { userId: 30, userName: "Server Priya", role: "WAITER" },
    });
    assert.equal(partialRes.order.status, "PARTIALLY_DELIVERED");

    const fullRes = await updateKotItemStatus({
      prisma,
      kotId: barKotItem.kotId,
      itemId: barKotItem.id,
      restaurantId: 1,
      nextStatus: "DELIVERED",
      actor: { userId: 30, userName: "Server Priya", role: "WAITER" },
    });
    assert.equal(fullRes.order.status, "DELIVERED");
  });

  it("handles printer timeout/failure without losing KOT, and supports controlled reprint", async () => {
    const { prisma, state } = createInMemoryWorkflowPrisma();
    await updateKitchenConfig({ prisma, restaurantId: 1, printServingMode: true });

    const order = { id: 9002, orderNo: "ORD-9002", restaurantId: 1, tableNo: "B1", status: "PLACED", createdAt: new Date() };
    state.orders.push(order);
    state.orderItems.push({ id: 703, orderId: 9002, menuItemId: 10, itemName: "Masala Chai", qty: 1 });

    const kots = await createKotsForOrder({ prisma, order });
    const failingPrint = async () => {
      const err = new Error("Connection to printer 192.168.1.100:9100 timed out");
      err.code = "PRINTER_TIMEOUT";
      throw err;
    };

    const failRes = await autoPrintKotsIfEnabled({
      prisma,
      restaurantId: 1,
      kots,
      networkPrintFn: failingPrint,
    });
    assert.equal(failRes.results[0].ok, false);
    assert.equal(state.kots[0].printed, false);
    assert.equal(state.kots[0].printStatus, "FAILED");
    assert.match(state.kots[0].printError, /timed out/i);
    assert.equal(state.kots[0].status, "PREPARING", "KOT must remain PREPARING in kitchen queue when print fails");
    assert.ok(state.kotItems.every((it) => it.status === "PREPARING"), "Items must remain PREPARING when print fails");

    // Controlled manual reprint succeeds
    const reprintRes = await reprintKot({
      prisma,
      kotId: kots[0].id,
      restaurantId: 1,
      actor: { userId: 1, userName: "Owner" },
      networkPrintFn: async () => ({ ok: true }),
    });
    assert.equal(reprintRes.ok, true);
    assert.equal(state.kots[0].printed, true);
    assert.equal(state.kots[0].printStatus, "PRINTED");
    assert.equal(state.kots[0].reprintCount, 1);

    const logs = await getKotPrintLogs({ prisma, restaurantId: 1 });
    assert.equal(logs.length, 2);
    assert.equal(logs[0].status, "FAILED");
    assert.equal(logs[1].status, "SUCCESS");
    assert.equal(logs[1].eventType, "REPRINT");
  });

  it("TEST 11: preserves traditional DISPATCHER workflow when Print-Based Serving Mode is disabled", async () => {
    const { prisma, state } = createInMemoryWorkflowPrisma();
    // printServingMode is false by default
    const order = { id: 9003, orderNo: "ORD-9003", restaurantId: 1, tableNo: "C3", status: "PLACED", createdAt: new Date() };
    state.orders.push(order);
    state.orderItems.push({ id: 704, orderId: 9003, menuItemId: 11, itemName: "Espresso", qty: 1 });

    const kots = await createKotsForOrder({ prisma, order });
    const printRes = await autoPrintKotsIfEnabled({ prisma, restaurantId: 1, kots });
    assert.equal(printRes.skipped, true);
    assert.equal(state.kotItems[0].assignedChefId, null, "Must not auto-assign in traditional DISPATCHER mode");

    const avail = await getAvailableKitchenWork({ prisma, restaurantId: 1, chefId: 23 });
    assert.equal(avail.availableItems.length, 0, "DISPATCHER mode keeps shared queue empty");
    assert.equal(state.kots[0].status, "PENDING", "Manual mode keeps new KOT in PENDING");
    assert.equal(state.kotItems[0].status, "PENDING", "Manual mode keeps new items in PENDING");
  });

  it("ACCEPTANCE: 2 Latte + 1 Espresso auto-transitions to PREPARING, survives printer failure, updates on READY, and is idempotent", async () => {
    const { prisma, state } = createInMemoryWorkflowPrisma();
    await updateKitchenConfig({ prisma, restaurantId: 1, printServingMode: true });

    const order = { id: 9004, orderNo: "ORD-9004", restaurantId: 1, tableNo: "A5", status: "PLACED", createdAt: new Date() };
    state.orders.push(order);
    state.orderItems.push(
      { id: 705, orderId: 9004, menuItemId: 11, itemName: "Latte", qty: 2 },
      { id: 706, orderId: 9004, menuItemId: 11, itemName: "Espresso", qty: 1 }
    );

    const kotsFirst = await createKotsForOrder({ prisma, order, idempotencyKey: "idem-9004" });
    const kotsSecond = await createKotsForOrder({ prisma, order, idempotencyKey: "idem-9004" });
    assert.equal(kotsFirst.length, 1);
    assert.equal(kotsSecond.length, 1);
    assert.equal(state.kots.length, 1, "Idempotent KOT creation must not duplicate KOTs");

    const kot = state.kots[0];
    assert.ok(kot.stationId, "KOT is automatically routed to Beverage Bar station");
    assert.equal(kot.status, "PREPARING");

    const items = state.kotItems.filter((it) => it.kotId === kot.id);
    const preparingQty = items.filter((it) => it.status === "PREPARING").reduce((s, it) => s + it.qty, 0);
    assert.equal(preparingQty, 3, "Preparing qty must be 3 (2 Latte + 1 Espresso)");

    // Simulate printer failure: items must remain PREPARING
    await autoPrintKotsIfEnabled({
      prisma,
      restaurantId: 1,
      kots: kotsFirst,
      networkPrintFn: async () => {
        throw new Error("Printer offline");
      },
    });
    assert.equal(kot.printStatus, "FAILED");
    assert.equal(kot.status, "PREPARING");
    assert.ok(items.every((it) => it.status === "PREPARING"));

    // Mark Espresso (qty 1) READY: Preparing decreases by 1 (to 2), Ready increases by 1
    const espresso = items.find((it) => it.itemName === "Espresso");
    await updateKotItemStatus({
      prisma,
      kotId: kot.id,
      itemId: espresso.id,
      restaurantId: 1,
      nextStatus: "READY",
      actor: { userId: 23, userName: "Chef Kabir", role: "CHEF" },
    });

    const nextPreparingQty = items.filter((it) => it.status === "PREPARING").reduce((s, it) => s + it.qty, 0);
    const nextReadyQty = items.filter((it) => it.status === "READY").reduce((s, it) => s + it.qty, 0);
    assert.equal(nextPreparingQty, 2);
    assert.equal(nextReadyQty, 1);

    // PREPARING item (Latte) cannot be delivered
    const latte = items.find((it) => it.itemName === "Latte");
    await assert.rejects(
      () =>
        updateKotItemStatus({
          prisma,
          kotId: kot.id,
          itemId: latte.id,
          restaurantId: 1,
          nextStatus: "DELIVERED",
          actor: { userId: 30, userName: "Server Priya", role: "WAITER" },
        }),
      (err) => err.code === "ITEM_NOT_READY_FOR_DELIVERY"
    );

    // Deliver READY item (Espresso) -> only Espresso changes; order becomes PARTIALLY_DELIVERED
    const delEspresso = await updateKotItemStatus({
      prisma,
      kotId: kot.id,
      itemId: espresso.id,
      restaurantId: 1,
      nextStatus: "DELIVERED",
      actor: { userId: 30, userName: "Server Priya", role: "WAITER" },
    });
    assert.equal(espresso.status, "SERVED");
    assert.equal(latte.status, "PREPARING", "Other items in same order must NOT be marked delivered");
    assert.equal(delEspresso.order.status, "PARTIALLY_DELIVERED");

    // Duplicate delivery call on Espresso is idempotent
    const dupDel = await updateKotItemStatus({
      prisma,
      kotId: kot.id,
      itemId: espresso.id,
      restaurantId: 1,
      nextStatus: "DELIVERED",
      actor: { userId: 30, userName: "Server Priya", role: "WAITER" },
    });
    assert.equal(dupDel.alreadyDelivered, true);

    // Three additional routed items (e.g. Table A1: 2, Table A2: 1) increase Preparing to 5 (+1 Ready = 6 In Kitchen)
    const order2 = { id: 9005, orderNo: "ORD-9005", restaurantId: 1, tableNo: "A1", status: "PLACED", createdAt: new Date() };
    state.orders.push(order2);
    state.orderItems.push(
      { id: 707, orderId: 9005, menuItemId: 10, itemName: "Sandwich", qty: 2 },
      { id: 708, orderId: 9005, menuItemId: 11, itemName: "Tea", qty: 1 }
    );
    const kots2 = await createKotsForOrder({ prisma, order: order2, idempotencyKey: "idem-9005" });
    assert.equal(kots2.length, 2);
    assert.ok(kots2.every((k) => k.status === "PREPARING"));
    const totalPreparingQty = state.kotItems
      .filter((it) => it.status === "PREPARING")
      .reduce((s, it) => s + it.qty, 0);
    assert.equal(totalPreparingQty, 5);
  });

  it("transitions existing pre-Print-Mode routed PENDING KOTs (Table A1: 2 items, Table A2: 3 items) when Print-Based Mode is enabled", async () => {
    const { prisma, state } = createInMemoryWorkflowPrisma();

    // Add updateMany on kitchenOrderTicketItem mock to support ensurePrintModeRoutedKotsPreparing
    prisma.kitchenOrderTicketItem.updateMany = async ({ where, data }) => {
      let count = 0;
      for (const it of state.kotItems) {
        if (where.kotId && it.kotId !== Number(where.kotId)) continue;
        if (where.status?.in && !where.status.in.includes(it.status)) continue;
        Object.assign(it, data);
        count++;
      }
      return { count };
    };

    // Create two orders BEFORE Print-Based Mode is enabled (status stays PENDING)
    const orderA1 = { id: 9010, orderNo: "ORD-9010", restaurantId: 1, tableNo: "A1", status: "PLACED", createdAt: new Date() };
    const orderA2 = { id: 9011, orderNo: "ORD-9011", restaurantId: 1, tableNo: "A2", status: "PLACED", createdAt: new Date() };
    state.orders.push(orderA1, orderA2);
    state.orderItems.push(
      { id: 710, orderId: 9010, menuItemId: 10, itemName: "Pasta", qty: 2 },
      { id: 711, orderId: 9011, menuItemId: 11, itemName: "Latte", qty: 3 }
    );
    await createKotsForOrder({ prisma, order: orderA1 });
    await createKotsForOrder({ prisma, order: orderA2 });
    assert.ok(state.kots.every((k) => k.status === "PENDING"));
    assert.ok(state.kotItems.every((it) => it.status === "PENDING"));

    const emittedEvents = [];
    const mockRealtime = {
      io: { to: () => ({ emit: (ev, payload) => emittedEvents.push({ ev, id: payload?.id }) }) },
      staff: { to: () => ({ emit: () => {} }) },
    };

    // Enable Print-Based Mode -> existing routed PENDING KOTs transition to PREPARING and emit Socket.IO updates
    await updateKitchenConfig({ prisma, restaurantId: 1, printServingMode: true, realtime: mockRealtime });

    assert.ok(state.kots.every((k) => k.status === "PREPARING"));
    assert.ok(state.kotItems.every((it) => it.status === "PREPARING"));
    const preparingQty = state.kotItems.filter((it) => it.status === "PREPARING").reduce((s, it) => s + it.qty, 0);
    assert.equal(preparingQty, 5);
    assert.ok(emittedEvents.some((e) => e.ev === "kot:updated"));

    // Idempotent second call must not emit duplicate transitions
    emittedEvents.length = 0;
    const secondRun = await ensurePrintModeRoutedKotsPreparing({ prisma, restaurantId: 1, realtime: mockRealtime });
    assert.equal(secondRun.transitionedKotIds.length, 0);
    assert.equal(emittedEvents.length, 0);
  });

  it("BULK DELIVERY: delivers all active items for target table (READY and PREPARING), leaves other tables untouched, and is idempotent", async () => {
    const { prisma, state } = createInMemoryWorkflowPrisma();
    await updateKitchenConfig({ prisma, restaurantId: 1, printServingMode: true });

    state.tables = [
      { id: 10, restaurantId: 1, tableNo: "A1", section: "Indoor", assignedWaiterId: 30, updatedAt: new Date() },
      { id: 20, restaurantId: 1, tableNo: "A2", section: "Indoor", assignedWaiterId: 30, updatedAt: new Date() },
    ];
    prisma.diningTable = {
      findFirst: async ({ where }) =>
        state.tables.find((t) => t.id === Number(where.id) && t.restaurantId === Number(where.restaurantId)) || null,
      findMany: async () => state.tables,
      update: async ({ where, data }) => {
        const t = state.tables.find((x) => x.id === Number(where.id));
        if (t) Object.assign(t, data);
        return t;
      },
    };
    prisma.kitchenOrderTicketItem.findMany = async ({ where }) => {
      return state.kotItems
        .filter((it) => {
          const k = state.kots.find((x) => x.id === it.kotId);
          if (!k) return false;
          if (where.id?.in && !where.id.in.includes(it.id)) return false;
          if (where.status?.in && !where.status.in.includes(it.status)) return false;
          if (where.status && typeof where.status === "string" && it.status !== where.status) return false;
          if (where.kot?.restaurantId && k.restaurantId !== Number(where.kot.restaurantId)) return false;
          return true;
        })
        .map((it) => {
          const k = state.kots.find((x) => x.id === it.kotId);
          const ord = state.orders.find((o) => o.id === k.orderId) || null;
          return { ...it, kot: { ...k, order: ord } };
        });
    };
    prisma.kitchenOrderTicketItem.updateMany = async ({ where, data }) => {
      let count = 0;
      for (const it of state.kotItems) {
        if (where.id?.in && !where.id.in.includes(it.id)) continue;
        if (where.status?.in && !where.status.in.includes(it.status)) continue;
        Object.assign(it, data);
        count++;
      }
      return { count };
    };

    const orderA1 = { id: 9020, orderNo: "ORD-9020", restaurantId: 1, tableNo: "A1", status: "PLACED", createdAt: new Date() };
    const orderA2 = { id: 9021, orderNo: "ORD-9021", restaurantId: 1, tableNo: "A2", status: "PLACED", createdAt: new Date() };
    state.orders.push(orderA1, orderA2);
    state.orderItems.push(
      { id: 720, orderId: 9020, menuItemId: 11, itemName: "Latte", qty: 1 },
      { id: 721, orderId: 9020, menuItemId: 11, itemName: "Espresso", qty: 1 },
      { id: 722, orderId: 9020, menuItemId: 10, itemName: "Sandwich", qty: 1 },
      { id: 723, orderId: 9021, menuItemId: 11, itemName: "Mocha", qty: 1 }
    );

    await createKotsForOrder({ prisma, order: orderA1 });
    await createKotsForOrder({ prisma, order: orderA2 });

    const a1Latte = state.kotItems.find((it) => it.itemName === "Latte");
    const a1Espresso = state.kotItems.find((it) => it.itemName === "Espresso");
    const a1Sandwich = state.kotItems.find((it) => it.itemName === "Sandwich");
    const a2Mocha = state.kotItems.find((it) => it.itemName === "Mocha");

    // Mark Latte READY; keep Espresso & Sandwich PREPARING; mark Table A2 Mocha READY
    await updateKotItemStatus({ prisma, kotId: a1Latte.kotId, itemId: a1Latte.id, restaurantId: 1, nextStatus: "READY" });
    await updateKotItemStatus({ prisma, kotId: a2Mocha.kotId, itemId: a2Mocha.id, restaurantId: 1, nextStatus: "READY" });

    const emitted = [];
    const mockRealtime = {
      io: { to: () => ({ emit: (ev, payload) => emitted.push({ ev, payload }) }) },
      staff: { to: () => ({ emit: () => {} }) },
    };

    // Bulk deliver Table A1 -> delivers all 3 active items on Table A1 (Latte, Espresso, Sandwich), leaves Table A2 Mocha READY
    const bulkRes1 = await deliverReadyItemsForTable({
      prisma,
      restaurantId: 1,
      tableId: 10,
      actor: { userId: 30, userName: "Server Priya", role: "WAITER" },
      realtime: mockRealtime,
    });
    assert.equal(bulkRes1.deliveredCount, 3);
    assert.equal(a1Latte.status, "SERVED");
    assert.equal(a1Espresso.status, "SERVED");
    assert.equal(a1Sandwich.status, "SERVED");
    assert.equal(a2Mocha.status, "READY", "Other table items must remain untouched");
    assert.equal(orderA1.status, "DELIVERED");
    assert.ok(emitted.some((e) => e.ev === "food:delivered"));
    assert.ok(emitted.some((e) => e.ev === "order:updated"));

    // Repeated click is idempotent
    const dupBulk = await deliverReadyItemsForTable({
      prisma,
      restaurantId: 1,
      tableId: 10,
      actor: { userId: 30, userName: "Server Priya", role: "WAITER" },
      realtime: mockRealtime,
    });
    assert.equal(dupBulk.deliveredCount, 0);
    assert.equal(dupBulk.alreadyDelivered, true);
  });

  it("rejects backwards status transition from SERVED to READY or PREPARING with 409 KOT_ITEM_ALREADY_DELIVERED", async () => {
    const kotItem = {
      id: 901,
      kotId: 90,
      orderItemId: 9001,
      itemName: "Cappuccino",
      qty: 1,
      status: "SERVED",
      deliveredAt: new Date(),
    };
    const kot = {
      id: 90,
      restaurantId: 1,
      orderId: 900,
      status: "SERVED",
      items: [kotItem],
    };
    const prisma = {
      kitchenOrderTicket: {
        findFirst: async () => kot,
      },
    };

    await assert.rejects(
      () =>
        updateKotItemStatus({
          prisma,
          kotId: 90,
          itemId: 901,
          restaurantId: 1,
          nextStatus: "READY",
          actor: { userId: 10, userName: "Chef", role: "CHEF" },
        }),
      (err) => err?.code === "KOT_ITEM_ALREADY_DELIVERED" && err?.status === 409
    );
  });
});
