import test from "node:test";
import assert from "node:assert/strict";
import { getKitchenConfig, updateKitchenConfig, KitchenAssignmentError } from "../services/kitchenAssignmentService.js";
import { syncParentOrderStatusFromKots } from "../services/kotService.js";

test("Print-Based Order Serving Mode: defaults to false and persists restaurant-level updates", async () => {
  let storedPrintServingMode = false;
  const emitted = [];

  const mockPrisma = {
    restaurant: {
      findUnique: async () => ({
        id: 1,
        kitchenAssignmentMode: "DISPATCHER",
        kitchenSelfPickScope: "ITEMS",
        kitchenHandsFreeMode: false,
        kitchenDefaultPrepMinutes: 15,
        kitchenPrintServingMode: storedPrintServingMode,
      }),
      update: async ({ data }) => {
        if (typeof data.kitchenPrintServingMode === "boolean") {
          storedPrintServingMode = data.kitchenPrintServingMode;
        }
        return {
          id: 1,
          kitchenAssignmentMode: "DISPATCHER",
          kitchenSelfPickScope: "ITEMS",
          kitchenHandsFreeMode: false,
          kitchenDefaultPrepMinutes: 15,
          kitchenPrintServingMode: storedPrintServingMode,
        };
      },
    },
    auditLog: {
      create: async () => ({ id: 1 }),
    },
  };

  const mockRealtime = {
    io: { to: () => ({ emit: (ev, payload) => emitted.push({ ev, payload }) }) },
    staff: { to: () => ({ emit: () => {} }) },
  };

  // Default disabled
  const initial = await getKitchenConfig({ prisma: mockPrisma, restaurantId: 1 });
  assert.equal(initial.printServingMode, false);

  // Validation error for non-boolean
  await assert.rejects(
    () =>
      updateKitchenConfig({
        prisma: mockPrisma,
        restaurantId: 1,
        printServingMode: "yes",
        actor: { id: 1, role: "OWNER" },
      }),
    (err) => err instanceof KitchenAssignmentError && err.code === "INVALID_PRINT_SERVING_MODE"
  );

  // Role protection: regular chef cannot update config
  await assert.rejects(
    () =>
      updateKitchenConfig({
        prisma: mockPrisma,
        restaurantId: 1,
        printServingMode: true,
        actor: { id: 2, role: "CHEF", designation: "Line Chef" },
      }),
    (err) => err instanceof KitchenAssignmentError && err.status === 403
  );

  // Owner enables printServingMode
  const enabled = await updateKitchenConfig({
    prisma: mockPrisma,
    restaurantId: 1,
    printServingMode: true,
    actor: { id: 1, role: "OWNER" },
    realtime: mockRealtime,
  });
  assert.equal(enabled.printServingMode, true);
  assert.ok(emitted.some((e) => e.ev === "kitchen:config_updated" && e.payload.printServingMode === true));

  // Owner disables printServingMode
  const disabled = await updateKitchenConfig({
    prisma: mockPrisma,
    restaurantId: 1,
    printServingMode: false,
    actor: { id: 1, role: "OWNER" },
    realtime: mockRealtime,
  });
  assert.equal(disabled.printServingMode, false);
});

test("Partial delivery: 3 of 5 items served keeps Order PARTIALLY_DELIVERED until all 5 are delivered", async () => {
  let orderStatus = "READY";
  let kotItems = [
    { status: "SERVED" },
    { status: "SERVED" },
    { status: "SERVED" },
    { status: "READY" },
    { status: "READY" },
  ];

  const mockPrisma = {
    kitchenOrderTicket: {
      findMany: async () => [{ status: "READY", items: kotItems }],
    },
    order: {
      findUnique: async () => ({ status: orderStatus }),
      update: async ({ data }) => {
        orderStatus = data.status;
        return { id: 102, status: orderStatus, items: [] };
      },
    },
  };

  const partial = await syncParentOrderStatusFromKots({ prisma: mockPrisma, orderId: 102 });
  assert.equal(partial.status, "PARTIALLY_DELIVERED");

  // Deliver remaining 2 items
  kotItems = kotItems.map(() => ({ status: "SERVED" }));
  const completed = await syncParentOrderStatusFromKots({ prisma: mockPrisma, orderId: 102 });
  assert.equal(completed.status, "DELIVERED");
});

test("Archiving a Done KOT sets KOT status to ARCHIVED without overwriting READY items or marking Order DELIVERED", async () => {
  const { updateKotStatus } = await import("../services/kotService.js");
  let kotUpdatePayload = null;
  let orderStatus = "READY";

  const mockPrisma = {
    kitchenOrderTicket: {
      findFirst: async () => ({
        id: 501,
        orderId: 901,
        restaurantId: 1,
        status: "READY",
        items: [{ id: 1, status: "READY" }],
        station: null,
      }),
      update: async ({ data }) => {
        kotUpdatePayload = data;
        return {
          id: 501,
          orderId: 901,
          status: data.status,
          items: [{ id: 1, status: "READY" }],
          station: null,
        };
      },
      findMany: async () => [{ status: "ARCHIVED", items: [{ status: "READY" }] }],
    },
    order: {
      findUnique: async () => ({ status: orderStatus }),
      update: async ({ data }) => {
        orderStatus = data.status;
        return { id: 901, status: orderStatus, items: [] };
      },
    },
  };

  const updated = await updateKotStatus({
    prisma: mockPrisma,
    kotId: 501,
    restaurantId: 1,
    nextStatus: "ARCHIVED",
  });

  assert.equal(updated.status, "ARCHIVED");
  assert.equal(kotUpdatePayload.items, undefined);
  assert.equal(orderStatus, "READY");
});
