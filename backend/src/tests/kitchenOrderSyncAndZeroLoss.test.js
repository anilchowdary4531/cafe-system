import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import fastifyJwt from "@fastify/jwt";
import staffRoutes from "../routes/staff.js";
import { getKots } from "../controllers/kot.controller.js";
import { createKotsForOrder, reprintKot } from "../services/kotService.js";

test("GET /orders/live includes unfinished orders older than 24h with isCarryover & enforces restaurant isolation", async () => {
  let capturedWhere = null;
  const twoDaysAgo = new Date(Date.now() - 48 * 3600 * 1000);
  const now = new Date();

  const mockPrisma = {
    user: {
      findUnique: async () => ({
        id: 1,
        name: "Owner",
        role: "OWNER",
        restaurantId: 7,
        isActive: true,
        staffSessionVersion: 1,
      }),
    },
    order: {
      findMany: async ({ where }) => {
        capturedWhere = where;
        return [
          {
            id: 101,
            restaurantId: 7,
            orderNo: "ORD-101",
            status: "PLACED",
            createdAt: twoDaysAgo,
            items: [{ id: 1, itemName: "Idli", qty: 2 }],
            customer: null,
            statusEvents: [],
            kots: [{ id: 11, status: "PENDING", printStatus: "FAILED", printError: "Printer offline", items: [] }],
            tableSession: { id: 5, tableId: 3, tableNo: "T3", status: "OPEN", table: { id: 3, tableNo: "T3", section: "Main" } },
          },
          {
            id: 102,
            restaurantId: 7,
            orderNo: "ORD-102",
            status: "DELIVERED",
            createdAt: now,
            items: [{ id: 2, itemName: "Dosa", qty: 1 }],
            customer: null,
            statusEvents: [],
            kots: [{ id: 12, status: "SERVED", printStatus: "PRINTED", items: [] }],
            tableSession: null,
          },
        ];
      },
    },
  };

  const app = Fastify();
  await app.register(fastifyJwt, { secret: "test-secret" });
  await staffRoutes(app, {
    prisma: mockPrisma,
  });

  const token = app.jwt.sign({
    id: 1,
    userId: 1,
    restaurantId: 7,
    role: "OWNER",
    tokenType: "STAFF_ACCESS",
    sv: 1,
  });

  // 1. Restaurant isolation check
  const forbiddenRes = await app.inject({
    method: "GET",
    url: "/orders/live?restaurantId=999",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(forbiddenRes.statusCode, 403);

  // 2. Live orders includes >24h unfinished carryover order without createdAt cutoff on active statuses
  const okRes = await app.inject({
    method: "GET",
    url: "/orders/live?restaurantId=7",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(okRes.statusCode, 200);
  const body = okRes.json();
  assert.equal(body.orders.length, 1 + 1);

  const carryoverOrder = body.orders.find((o) => o.id === 101);
  assert.equal(carryoverOrder.isCarryover, true);
  assert.equal(carryoverOrder.hasPrintFailure, true);
  assert.equal(carryoverOrder.tableId, 3);
  assert.equal(carryoverOrder.section, "Main");

  const todayOrder = body.orders.find((o) => o.id === 102);
  assert.equal(todayOrder.isCarryover, false);
  assert.equal(todayOrder.hasPrintFailure, false);

  // Verify active OR branch does not impose a 24h createdAt cutoff
  const activeOrBranch = capturedWhere.OR[1];
  assert.equal(activeOrBranch.createdAt, undefined);
  assert.ok(activeOrBranch.status.in.includes("PARTIALLY_DELIVERED"));
  assert.ok(activeOrBranch.status.in.includes("PENDING"));
  assert.ok(activeOrBranch.status.in.includes("PLACED"));

  await app.close();
});

test("getKots scope=today separates todayCount from carryoverCount, avoids limit=20 truncation, and filters PRINT_FAILED", async () => {
  let capturedFindArgs = null;
  const twoDaysAgo = new Date(Date.now() - 48 * 3600 * 1000);
  const now = new Date();

  const kotsList = Array.from({ length: 25 }, (_, i) => ({
    id: i + 1,
    kotNo: `KOT-${String(i + 1).padStart(3, "0")}`,
    restaurantId: 7,
    status: i < 2 ? "PRINT_FAILED" : "PENDING",
    printStatus: i < 2 ? "FAILED" : "NOT_PRINTED",
    printError: i < 2 ? "Timeout" : null,
    createdAt: i < 20 ? twoDaysAgo : now,
    items: [{ id: 100 + i, itemName: "Tea", qty: 1, price: 20, total: 20 }],
    station: null,
    tableSession: null,
    order: { id: 200 + i, orderNo: `ORD-${200 + i}`, items: [] },
  }));

  const mockDb = {
    restaurantProfile: { findUnique: async () => ({ timezone: "Asia/Kolkata" }) },
    order: { findMany: async () => [] },
    kitchenOrderTicket: {
      findMany: async (args) => {
        capturedFindArgs = args;
        return kotsList;
      },
      count: async ({ where }) => {
        if (where?.createdAt?.gte) return 5;
        return kotsList.length;
      },
    },
  };

  let sentPayload = null;
  const res = {
    status: () => res,
    send: (payload) => {
      sentPayload = payload;
      return payload;
    },
  };

  await getKots({ params: { restaurantId: "7" }, query: { scope: "today" }, prisma: mockDb }, res);

  assert.equal(capturedFindArgs.take, 200);
  assert.equal(sentPayload.kots.length, 25);
  assert.equal(sentPayload.summary.todayCount, 5);
  assert.equal(sentPayload.summary.carryoverCount, 20);
  assert.equal(sentPayload.summary.printFailedCount, 2);
  assert.equal(sentPayload.kots[0].isCarryover, true);
  assert.equal(sentPayload.kots[0].isPrintFailed, true);

  // Verify PRINT_FAILED status filter matches both status and printStatus
  await getKots(
    { params: { restaurantId: "7" }, query: { scope: "today", status: "PRINT_FAILED" }, prisma: mockDb },
    res
  );
  assert.ok(
    capturedFindArgs.where.AND.some(
      (clause) => Array.isArray(clause.OR) && clause.OR.some((o) => o.printStatus === "FAILED")
    )
  );
});

test("createKotsForOrder is idempotent without idempotencyKey and reprintKot does not duplicate KOTs", async () => {
  let createCalls = 0;
  let kotUpdateCalls = 0;
  const existingKot = {
    id: 55,
    kotNo: "KOT-055",
    restaurantId: 7,
    orderId: 901,
    type: "NEW",
    status: "PREPARING",
    printed: false,
    printStatus: "FAILED",
    reprintCount: 0,
    items: [],
    station: null,
  };

  const mockPrisma = {
    kitchenOrderTicket: {
      findMany: async () => [existingKot],
      findUnique: async () => existingKot,
      findFirst: async () => existingKot,
      create: async () => {
        createCalls += 1;
        return existingKot;
      },
      update: async ({ data }) => {
        kotUpdateCalls += 1;
        return { ...existingKot, ...data, reprintCount: 1 };
      },
      updateMany: async () => ({ count: 1 }),
    },
    printer: { findFirst: async () => null },
    kotPrintLog: { create: async (args) => ({ id: 1, ...args.data }) },
  };

  const result = await createKotsForOrder({
    prisma: mockPrisma,
    order: { id: 901, restaurantId: 7, status: "PREPARING" },
  });
  assert.equal(createCalls, 0);
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 55);

  const reprintResult = await reprintKot({ prisma: mockPrisma, kotId: 55, restaurantId: 7 });
  assert.equal(createCalls, 0);
  assert.ok(kotUpdateCalls >= 1);
  assert.equal(reprintResult.kot.status, "PREPARING");
});

test("getKots status=CANCELLED includes both full and partial KOT cancellations with accurate counts", async () => {
  let capturedWhere = null;
  const now = new Date();

  const mockKots = [
    {
      id: 201,
      kotNo: "KOT-201",
      restaurantId: 7,
      status: "PREPARING",
      printStatus: "PRINTED",
      createdAt: now,
      items: [
        { id: 1, itemName: "Paneer Tikka", qty: 1, status: "CANCELLED", price: 220, total: 220 },
        { id: 2, itemName: "Butter Naan", qty: 2, status: "PREPARING", price: 50, total: 100 },
      ],
      station: null,
      tableSession: null,
      order: { id: 301, orderNo: "ORD-301", tableNo: "T4", items: [] },
    },
    {
      id: 202,
      kotNo: "KOT-202",
      restaurantId: 7,
      status: "CANCELLED",
      printStatus: "PRINTED",
      cancellationReason: "Customer left",
      cancelledAt: now,
      cancelledByName: "Manager",
      createdAt: now,
      items: [
        { id: 3, itemName: "Masala Chai", qty: 2, status: "CANCELLED", price: 30, total: 60 },
      ],
      station: null,
      tableSession: null,
      order: { id: 302, orderNo: "ORD-302", tableNo: "T5", items: [] },
    },
  ];

  const mockDb = {
    restaurantProfile: { findUnique: async () => ({ timezone: "Asia/Kolkata" }) },
    order: { findMany: async () => [] },
    kitchenOrderTicket: {
      findMany: async ({ where }) => {
        capturedWhere = where;
        return mockKots;
      },
      count: async () => mockKots.length,
    },
  };

  let sentPayload = null;
  const res = {
    status: () => res,
    send: (payload) => {
      sentPayload = payload;
      return payload;
    },
  };

  await getKots({ params: { restaurantId: "7" }, query: { scope: "today", status: "CANCELLED" }, prisma: mockDb }, res);

  assert.ok(
    capturedWhere.AND.some(
      (clause) =>
        Array.isArray(clause.OR) &&
        clause.OR.some((o) => o.status === "CANCELLED") &&
        clause.OR.some((o) => o.items?.some?.status === "CANCELLED")
    )
  );
  assert.equal(sentPayload.kots[0].cancellationType, "PARTIAL");
  assert.equal(sentPayload.kots[0].cancelledItemCount, 1);
  assert.equal(sentPayload.kots[1].cancellationType, "FULL");
  assert.equal(sentPayload.summary.cancelledCount, 2);
  assert.equal(sentPayload.summary.partialCancelledCount, 1);
  assert.equal(sentPayload.summary.fullCancelledCount, 1);
  assert.equal(sentPayload.summary.cancelledItemsCount, 2);
});

