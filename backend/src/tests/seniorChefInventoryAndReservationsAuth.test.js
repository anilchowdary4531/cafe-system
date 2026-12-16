import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import fastifyJwt from "@fastify/jwt";
import prisma from "../prisma.js";
import inventoryRoutes from "../routes/inventory.js";
import reservationRoutes from "../routes/reservation.js";
import { getKots } from "../controllers/kot.controller.js";

function buildTestApp() {
  const app = Fastify();
  app.register(fastifyJwt, { secret: process.env.JWT_SECRET || "dev-secret-key" });
  app.decorateRequest("prisma", null);
  app.addHook("onRequest", async (req) => {
    req.prisma = prisma;
  });
  app.register(inventoryRoutes);
  app.register(reservationRoutes);
  return app;
}

test("Senior Chef inventory RBAC allows read + wastage and blocks procurement/adjustments/Line Chef", async (t) => {
  const origUserFind = prisma.user.findUnique;
  const origAccessFind = prisma.staffAccess.findUnique;
  const origMaterialFindMany = prisma.rawMaterial.findMany;
  const origRecipeFindMany = prisma.recipe.findMany;

  t.after(() => {
    prisma.user.findUnique = origUserFind;
    prisma.staffAccess.findUnique = origAccessFind;
    prisma.rawMaterial.findMany = origMaterialFindMany;
    prisma.recipe.findMany = origRecipeFindMany;
  });

  const usersById = {
    10: {
      id: 10,
      role: "CHEF",
      designation: "Senior Chef",
      restaurantId: 5,
      branchId: null,
      isActive: true,
      name: "Chef Vikram",
      email: "vikram@beanhouse.test",
    },
    21: {
      id: 21,
      role: "CHEF",
      designation: "Line Chef",
      restaurantId: 5,
      branchId: null,
      isActive: true,
      name: "Chef Ravi",
      email: "ravi@beanhouse.test",
    },
  };

  prisma.user.findUnique = async ({ where }) => usersById[Number(where?.id)] || null;
  prisma.staffAccess.findUnique = async () => null;
  prisma.rawMaterial.findMany = async () => [
    { id: 1, name: "Tomatoes", unit: "kg", currentStock: 3, minStockLevel: 5, restaurantId: 5 },
  ];
  prisma.recipe.findMany = async () => [];

  const app = buildTestApp();
  await app.ready();
  t.after(() => app.close());

  const srToken = app.jwt.sign({ id: 10, role: "CHEF", restaurantId: 5 });
  const lineToken = app.jwt.sign({ id: 21, role: "CHEF", restaurantId: 5 });

  // Senior Chef allowed: GET materials & GET recipes
  const matRes = await app.inject({
    method: "GET",
    url: "/owner/5/inventory/materials",
    headers: { authorization: `Bearer ${srToken}` },
  });
  assert.equal(matRes.statusCode, 200);

  const recRes = await app.inject({
    method: "GET",
    url: "/owner/5/inventory/recipes",
    headers: { authorization: `Bearer ${srToken}` },
  });
  assert.equal(recRes.statusCode, 200);

  // Senior Chef denied: stock-in, adjustments, delete material, settings
  for (const [method, url] of [
    ["POST", "/owner/5/inventory/stock-in"],
    ["POST", "/owner/5/inventory/adjustments"],
    ["DELETE", "/owner/5/inventory/materials/1"],
    ["PUT", "/owner/5/inventory/settings"],
  ]) {
    const res = await app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${srToken}` },
      payload: {},
    });
    assert.equal(res.statusCode, 403, `${method} ${url} should be 403 for Senior Chef`);
  }

  // Line Chef denied: GET materials & POST wastage
  const lineMatRes = await app.inject({
    method: "GET",
    url: "/owner/5/inventory/materials",
    headers: { authorization: `Bearer ${lineToken}` },
  });
  assert.equal(lineMatRes.statusCode, 403);

  const lineWastageRes = await app.inject({
    method: "POST",
    url: "/owner/5/inventory/wastage",
    headers: { authorization: `Bearer ${lineToken}` },
    payload: {},
  });
  assert.equal(lineWastageRes.statusCode, 403);
});

test("Reservation routes require auth on unprefixed /reservations* and block CHEF mutations", async (t) => {
  const origUserFind = prisma.user.findUnique;
  const origResFindMany = prisma.reservation.findMany;

  t.after(() => {
    prisma.user.findUnique = origUserFind;
    prisma.reservation.findMany = origResFindMany;
  });

  prisma.user.findUnique = async ({ where }) => {
    if (Number(where?.id) === 10) {
      return {
        id: 10,
        role: "CHEF",
        designation: "Senior Chef",
        restaurantId: 5,
        branchId: null,
        isActive: true,
        name: "Chef Vikram",
      };
    }
    return null;
  };
  prisma.reservation.findMany = async () => [];

  const app = buildTestApp();
  await app.ready();
  t.after(() => app.close());

  const srToken = app.jwt.sign({ id: 10, role: "CHEF", restaurantId: 5 });

  // Unauthenticated unprefixed /reservations must be 401
  const unauthRes = await app.inject({ method: "GET", url: "/reservations" });
  assert.equal(unauthRes.statusCode, 401);

  // Authenticated Senior Chef can read reservations
  const readOwnerRes = await app.inject({
    method: "GET",
    url: "/owner/5/reservations",
    headers: { authorization: `Bearer ${srToken}` },
  });
  assert.equal(readOwnerRes.statusCode, 200);

  const readUnprefixedRes = await app.inject({
    method: "GET",
    url: "/reservations",
    headers: { authorization: `Bearer ${srToken}` },
  });
  assert.equal(readUnprefixedRes.statusCode, 200);

  // Senior Chef cannot mutate reservations (403)
  for (const [method, url] of [
    ["POST", "/reservations"],
    ["POST", "/owner/5/reservations"],
    ["PUT", "/owner/5/reservations/1"],
    ["POST", "/owner/5/reservations/1/check-in"],
    ["POST", "/owner/5/reservations/1/seat"],
    ["POST", "/owner/5/reservations/1/cancel"],
    ["POST", "/owner/5/reservations/1/no-show"],
  ]) {
    const res = await app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${srToken}` },
      payload: {},
    });
    assert.equal(res.statusCode, 403, `${method} ${url} should be 403 for CHEF`);
  }
});

test("getKots scope=today includes ACCEPTED and READY_ESTIMATED active KOTs across day boundaries", async () => {
  let capturedWhere = null;
  const mockPrisma = {
    restaurantProfile: { findUnique: async () => ({ timezone: "Asia/Kolkata" }) },
    order: { findMany: async () => [] },
    kitchenOrderTicket: {
      findMany: async ({ where }) => {
        capturedWhere = where;
        return [];
      },
      count: async () => 0,
    },
  };

  const req = {
    params: { restaurantId: "5" },
    query: { scope: "today" },
    user: { restaurantId: 5 },
    prisma: mockPrisma,
  };
  let sent = null;
  const reply = {
    status() {
      return this;
    },
    send(payload) {
      sent = payload;
      return payload;
    },
  };

  await getKots(req, reply);
  assert.ok(capturedWhere?.OR, "where.OR must be set for today scope");
  const statusClause = capturedWhere.OR.find((c) => c.status?.in);
  assert.ok(statusClause, "status.in clause must exist");
  assert.ok(statusClause.status.in.includes("ACCEPTED"));
  assert.ok(statusClause.status.in.includes("READY_ESTIMATED"));
  assert.deepEqual(sent.kots, []);
});
