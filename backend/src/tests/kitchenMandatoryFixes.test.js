import test from "node:test";
import assert from "node:assert/strict";
import { updateKitchenConfig, getKitchenWorkload, unassignItem } from "../services/kitchenAssignmentService.js";
import { updateKotStatus, updateKotItemStatus } from "../services/kotService.js";
import { updateStatus as updateKotStatusController } from "../controllers/kot.controller.js";

test("Step 1 Mandatory Fixes (M1 & M4)", async (t) => {
  await t.test("M1: updateKitchenConfig blocks non-privileged staff with 403 and allows Senior Chef / Owner", async () => {
    const mockPrisma = {
      restaurant: {
        findUnique: async () => ({
          id: 1,
          kitchenAssignmentMode: "DISPATCHER",
          kitchenSelfPickScope: "ITEMS",
          kitchenHandsFreeMode: false,
          kitchenDefaultPrepMinutes: 15,
        }),
        update: async () => ({
          id: 1,
          kitchenAssignmentMode: "SELF_PICK",
          kitchenSelfPickScope: "ITEMS",
          kitchenHandsFreeMode: false,
          kitchenDefaultPrepMinutes: 15,
        }),
      },
      auditLog: { create: async () => ({ id: 1 }) },
    };

    await assert.rejects(
      () =>
        updateKitchenConfig({
          prisma: mockPrisma,
          restaurantId: 1,
          mode: "SELF_PICK",
          actor: { userId: 21, role: "CHEF", designation: "Line Chef" },
        }),
      (err) => err.status === 403 && err.code === "FORBIDDEN_KITCHEN_CONFIG"
    );

    await assert.rejects(
      () =>
        updateKitchenConfig({
          prisma: mockPrisma,
          restaurantId: 1,
          mode: "SELF_PICK",
          actor: { userId: 30, role: "CASHIER", designation: "Cashier" },
        }),
      (err) => err.status === 403 && err.code === "FORBIDDEN_KITCHEN_CONFIG"
    );

    const allowedResult = await updateKitchenConfig({
      prisma: mockPrisma,
      restaurantId: 1,
      mode: "SELF_PICK",
      actor: { userId: 10, role: "CHEF", designation: "Senior Chef" },
    });
    assert.equal(allowedResult.ok, true);
    assert.equal(allowedResult.mode, "SELF_PICK");
  });

  await t.test("M1: updateStatus controller blocks KOT cancellation for Line Chef with 403", async () => {
    let statusCode = 200;
    let body = null;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      send(payload) {
        body = payload;
        return this;
      },
    };

    await updateKotStatusController(
      {
        params: { restaurantId: "1", kotId: "428" },
        body: { status: "CANCELLED" },
        staffActor: { userId: 21, role: "CHEF", designation: "Line Chef" },
        prisma: {},
      },
      res
    );

    assert.equal(statusCode, 403);
    assert.equal(body.code, "FORBIDDEN_KOT_CANCEL");
  });

  await t.test("M4: updateKotStatus enforces optimistic concurrency when expectedStatus is stale", async () => {
    const mockPrisma = {
      kitchenOrderTicket: {
        findFirst: async () => ({
          id: 428,
          restaurantId: 1,
          status: "PREPARING",
          estimatedPrepTimeMinutes: 15,
          items: [],
        }),
        updateMany: async () => ({ count: 0 }),
        update: async () => ({ id: 428, status: "READY", items: [] }),
      },
    };

    await assert.rejects(
      () =>
        updateKotStatus({
          prisma: mockPrisma,
          kotId: 428,
          restaurantId: 1,
          nextStatus: "PREPARING",
          expectedStatus: "PENDING",
        }),
      (err) => err.status === 409 && err.code === "KOT_STATUS_CONFLICT"
    );
  });

  await t.test("M4: updateKotItemStatus enforces optimistic concurrency when expectedStatus is stale", async () => {
    const mockPrisma = {
      kitchenOrderTicket: {
        findFirst: async () => ({
          id: 428,
          restaurantId: 1,
          status: "PREPARING",
          items: [{ id: 1, status: "READY" }],
        }),
      },
      kitchenOrderTicketItem: {
        updateMany: async () => ({ count: 0 }),
      },
    };

    await assert.rejects(
      () =>
        updateKotItemStatus({
          prisma: mockPrisma,
          kotId: 428,
          itemId: 1,
          restaurantId: 1,
          nextStatus: "READY",
          expectedStatus: "PREPARING",
        }),
      (err) => err.status === 409 && err.code === "KOT_ITEM_STATUS_CONFLICT"
    );
  });

  await t.test("E2: unassignItem clears assignedChefId for Senior Chef and blocks Line Chef", async () => {
    const mockPrisma = {
      kitchenOrderTicketItem: {
        findFirst: async () => ({
          id: 55,
          kotId: 428,
          status: "PENDING",
          assignedChefId: 21,
          kot: { id: 428, restaurantId: 1 },
        }),
        update: async () => ({
          id: 55,
          kotId: 428,
          status: "PENDING",
          assignedChefId: null,
          assignedChefName: null,
        }),
        findMany: async () => [],
      },
      user: { findMany: async () => [] },
      auditLog: { create: async () => ({ id: 1 }) },
    };

    await assert.rejects(
      () =>
        unassignItem({
          prisma: mockPrisma,
          restaurantId: 1,
          itemId: 55,
          actor: { userId: 21, role: "CHEF", designation: "Line Chef" },
        }),
      (err) => err.status === 403 && err.code === "FORBIDDEN_UNASSIGN"
    );

    const res = await unassignItem({
      prisma: mockPrisma,
      restaurantId: 1,
      itemId: 55,
      actor: { userId: 10, role: "CHEF", designation: "Senior Chef" },
    });
    assert.equal(res.ok, true);
    assert.equal(res.item.assignedChefId, null);
  });

  await t.test("E3: getKitchenWorkload uses configurable maxActiveItems per chef", async () => {
    const mockPrisma = {
      user: {
        findMany: async () => [
          { id: 21, name: "Chef Ravi", email: "ravi@test.com", role: "CHEF", designation: "Line Chef", isActive: true, maxActiveItems: 16 },
          { id: 22, name: "Chef Priya", email: "priya@test.com", role: "CHEF", designation: "Line Chef", isActive: true, maxActiveItems: null },
        ],
      },
      kitchenOrderTicketItem: { findMany: async () => [] },
    };

    const workload = await getKitchenWorkload({ prisma: mockPrisma, restaurantId: 1 });
    assert.equal(workload.chefs[0].capacity, 16);
    assert.equal(workload.chefs[1].capacity, 10);
  });
});
