import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import customerRoutes from "../routes/customer.js";
import ownerRoutes from "../routes/owner.js";

const JWT_SECRET = "test-jwt-secret-cash-on-table";

const buildTestServer = () => {
  const createdOrders = [];
  const createdPayments = [];
  const createdKots = [];
  const auditLogs = [];
  const emittedEvents = [];

  const beanhouseRestaurant = {
    id: 1,
    slug: "beanhouse",
    name: "Bean House",
    currency: "INR",
    invoicePrefix: "BH",
    nextInvoiceNumber: 101,
    taxEnabled: true,
    taxType: "INCLUSIVE",
    defaultTaxPercent: 5,
    serviceChargeEnabled: false,
    serviceChargePercent: 0,
    billingConfig: {
      taxes: [
        { name: "GST", rate: 5, type: "PERCENTAGE", isInclusive: true, isEnabled: true, appliesTo: ["ALL"] },
      ],
      charges: [
        { name: "Packaging Charge", amount: 10, type: "FIXED", isEnabled: true, appliesTo: ["ALL"] },
      ],
    },
    kitchenDefaultPrepMinutes: 15,
    kitchenHandsFreeMode: false,
  };

  const mockPrisma = {
    restaurant: {
      findUnique: async ({ where }) => {
        if (where?.slug === "beanhouse" || where?.id === 1) return beanhouseRestaurant;
        if (where?.id === 2) return { id: 2, slug: "othercafe", name: "Other Cafe" };
        return null;
      },
      update: async () => beanhouseRestaurant,
    },
    menuItem: {
      findMany: async ({ where }) => {
        if (where?.restaurantId !== 1) return [];
        return [
          { id: 10, restaurantId: 1, name: "Latte", price: 180, isAvailable: true, prepTimeMinutes: 8 },
          { id: 11, restaurantId: 1, name: "Espresso", price: 120, isAvailable: true, prepTimeMinutes: 5 },
        ];
      },
    },
    customerAccount: {
      findUnique: async () => null,
      upsert: async () => ({ id: 1 }),
    },
    customer: {
      upsert: async ({ create }) => ({ id: 55, ...create }),
      findFirst: async () => null,
    },
    diningTable: {
      findFirst: async ({ where }) => {
        if (where?.restaurantId === 1) return { id: 3, restaurantId: 1, tableNo: "A3", section: "Main" };
        return null;
      },
      findUnique: async () => ({ id: 3, restaurantId: 1, tableNo: "A3", section: "Main" }),
      findMany: async ({ where }) => {
        if (where?.restaurantId === 1) return [{ id: 3, restaurantId: 1, tableNo: "A3", section: "Main" }];
        return [];
      },
      update: async () => ({}),
    },
    tableSession: {
      findFirst: async () => ({ id: 90, restaurantId: 1, tableId: 3, tableNo: "A3", status: "OPEN", guestCount: 1 }),
      findUnique: async () => ({ id: 90, restaurantId: 1, tableId: 3, tableNo: "A3", status: "OPEN", guestCount: 1, restaurant: beanhouseRestaurant, orders: [] }),
      update: async () => ({}),
    },
    order: {
      findFirst: async ({ where }) => {
        if (where?.clientOperationId) {
          return createdOrders.find(
            (o) =>
              o.clientOperationId === where.clientOperationId &&
              (!where.restaurantId || o.restaurantId === where.restaurantId)
          ) || null;
        }
        if (where?.id) {
          return createdOrders.find(
            (o) =>
              o.id === where.id &&
              (!where.restaurantId || o.restaurantId === where.restaurantId)
          ) || null;
        }
        return null;
      },
      findUnique: async ({ where }) => createdOrders.find((o) => o.id === where?.id) || null,
      findMany: async () => createdOrders,
      create: async ({ data }) => {
        const order = {
          id: createdOrders.length + 1,
          createdAt: new Date(),
          ...data,
          items: (data.items?.create || []).map((it, idx) => ({ id: idx + 1, ...it })),
          statusEvents: data.statusEvents?.create ? [data.statusEvents.create] : [],
          kots: [],
        };
        createdOrders.push(order);
        return order;
      },
      update: async ({ where, data }) => {
        const target = createdOrders.find((o) => o.id === where?.id);
        if (!target) return null;
        Object.assign(target, data);
        return target;
      },
    },
    payment: {
      findFirst: async ({ where }) => {
        return createdPayments.find((p) => p.orderId === where?.orderId) || null;
      },
      create: async ({ data }) => {
        const pay = { id: createdPayments.length + 1, createdAt: new Date(), ...data };
        createdPayments.push(pay);
        return pay;
      },
      update: async ({ where, data }) => {
        const target = createdPayments.find((p) => p.id === where?.id);
        if (!target) return null;
        Object.assign(target, data);
        return target;
      },
    },
    kitchenOrderTicket: {
      findMany: async ({ where } = {}) => {
        if (where?.orderId) return createdKots.filter((k) => k.orderId === where.orderId);
        return createdKots;
      },
      create: async ({ data }) => {
        const kot = { id: createdKots.length + 1, kotNo: `KOT-${createdKots.length + 1}`, ...data, items: data.items?.create || [] };
        createdKots.push(kot);
        return kot;
      },
    },
    orderItem: {
      findMany: async ({ where } = {}) => {
        const ord = createdOrders.find((o) => o.id === where?.orderId);
        return ord ? ord.items : [];
      },
    },
    kitchenStation: {
      findMany: async () => [],
    },
    auditLog: {
      create: async ({ data }) => {
        auditLogs.push(data);
        return { id: auditLogs.length, ...data };
      },
    },
    user: {
      findUnique: async ({ where }) => {
        if (where?.id === 100) return { id: 100, restaurantId: 1, role: "OWNER", name: "Anil Owner", isActive: true };
        if (where?.id === 101) return { id: 101, restaurantId: 1, role: "CHEF", name: "Chef Ram", isActive: true };
        if (where?.id === 200) return { id: 200, restaurantId: 2, role: "OWNER", name: "Other Owner", isActive: true };
        return null;
      },
    },
    $transaction: async (fn) => fn(mockPrisma),
  };

  const mockIo = {
    to: (room) => ({
      emit: (event, payload) => {
        emittedEvents.push({ ns: "io", room, event, payload });
      },
    }),
    of: (ns) => ({
      to: (room) => ({
        emit: (event, payload) => {
          emittedEvents.push({ ns, room, event, payload });
        },
      }),
    }),
  };

  const app = Fastify();
  app.register(jwt, { secret: JWT_SECRET });
  app.decorate("io", mockIo);
  app.addHook("onRequest", async (req) => {
    req.server.io = mockIo;
  });

  const STAFF_ALLOWED_ROLES = ["OWNER", "MANAGER", "CHEF", "WAITER", "CASHIER", "SERVER", "SUPER_ADMIN"];
  app.register(customerRoutes, { prisma: mockPrisma });
  app.register(ownerRoutes, { prisma: mockPrisma, STAFF_ALLOWED_ROLES });

  return { app, createdOrders, createdPayments, createdKots, auditLogs, emittedEvents };
};

test("Cash on Table End-to-End: guest checkout, server billing, idempotency, kitchen/payment separation, and authorized cash confirmation", async () => {
  const { app, createdOrders, createdPayments, createdKots, auditLogs, emittedEvents } = buildTestServer();
  await app.ready();

  const ownerToken = app.jwt.sign({ userId: 100, id: 100, restaurantId: 1, role: "OWNER", name: "Anil Owner" });
  const chefToken = app.jwt.sign({ userId: 101, id: 101, restaurantId: 1, role: "CHEF", name: "Chef Ram" });
  const otherOwnerToken = app.jwt.sign({ userId: 200, id: 200, restaurantId: 2, role: "OWNER", name: "Other Owner" });
  const customerToken = app.jwt.sign({ type: "customer", phone: "9876543210" });

  // 1. Guest places Cash on Table order at Table A3 (with tampered client total & paymentStatus)
  const opId1 = "cust_ord_a3_1";
  const res1 = await app.inject({
    method: "POST",
    url: "/r/beanhouse/order",
    payload: {
      tableNumber: "A3",
      fulfillment: "dinein",
      paymentMethod: "CASH",
      clientOperationId: opId1,
      total: 1, // tampered amount must be ignored
      paymentStatus: "PAID", // tampered status must be ignored
      items: [
        { id: 10, name: "Latte", price: 1, qty: 1 },
        { id: 11, name: "Espresso", price: 1, qty: 1 },
      ],
    },
  });

  assert.equal(res1.statusCode, 200);
  const body1 = res1.json();
  assert.ok(body1.order?.id);
  assert.equal(body1.order.tableNo, "A3");
  assert.equal(body1.order.paymentMode, "CASH");
  assert.equal(body1.order.paymentStatus, "PENDING");
  assert.equal(body1.order.status, "PLACED");
  assert.equal(body1.order.subtotal, 300);
  assert.equal(Number(body1.order.taxAmount.toFixed(2)), 14.29);
  assert.equal(body1.order.total, 310);
  assert.equal(createdOrders.length, 1);
  assert.equal(createdPayments.length, 1);
  assert.equal(createdPayments[0].status, "PENDING");
  assert.equal(createdPayments[0].paymentMethod, "CASH");
  assert.equal(createdKots.length, 1);

  // 2. Duplicate retry with same clientOperationId returns existing order without duplicating order or KOT
  const retryRes = await app.inject({
    method: "POST",
    url: "/r/beanhouse/order",
    payload: {
      tableNumber: "A3",
      fulfillment: "dinein",
      paymentMethod: "CASH",
      clientOperationId: opId1,
      items: [
        { id: 10, name: "Latte", qty: 1 },
        { id: 11, name: "Espresso", qty: 1 },
      ],
    },
  });
  assert.equal(retryRes.statusCode, 200);
  assert.equal(retryRes.json().deduplicated, true);
  assert.equal(retryRes.json().order.id, body1.order.id);
  assert.equal(createdOrders.length, 1);
  assert.equal(createdKots.length, 1);

  // 3. Second distinct order on Table A3 creates a separate order (₹310 each = ₹620 combined, 4 items)
  const res2 = await app.inject({
    method: "POST",
    url: "/r/beanhouse/order",
    payload: {
      tableNumber: "A3",
      fulfillment: "dinein",
      paymentMethod: "CASH",
      clientOperationId: "cust_ord_a3_2",
      items: [
        { id: 10, name: "Latte", qty: 1 },
        { id: 11, name: "Espresso", qty: 1 },
      ],
    },
  });
  assert.equal(res2.statusCode, 200);
  assert.equal(createdOrders.length, 2);
  assert.equal(createdKots.length, 2);
  const combinedTotal = createdOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);
  assert.equal(combinedTotal, 620);

  // 4. Simulate kitchen moving order to PREPARING -> paymentStatus remains PENDING
  createdOrders[0].status = "PREPARING";
  assert.equal(createdOrders[0].paymentStatus, "PENDING");

  // 5. Security: Customer cannot confirm cash collection
  const custConfirm = await app.inject({
    method: "POST",
    url: `/owner/1/orders/${body1.order.id}/confirm-cash`,
    headers: { Authorization: `Bearer ${customerToken}` },
    payload: { confirmed: true },
  });
  assert.ok([401, 403].includes(custConfirm.statusCode));
  assert.equal(createdOrders[0].paymentStatus, "PENDING");

  // 6. Security: Chef cannot confirm cash collection
  const chefConfirm = await app.inject({
    method: "POST",
    url: `/owner/1/orders/${body1.order.id}/confirm-cash`,
    headers: { Authorization: `Bearer ${chefToken}` },
    payload: { confirmed: true },
  });
  assert.equal(chefConfirm.statusCode, 403);
  assert.equal(createdOrders[0].paymentStatus, "PENDING");

  // 7. Security: Cross-restaurant owner cannot confirm cash collection
  const crossTenantConfirm = await app.inject({
    method: "POST",
    url: `/owner/1/orders/${body1.order.id}/confirm-cash`,
    headers: { Authorization: `Bearer ${otherOwnerToken}` },
    payload: { confirmed: true },
  });
  assert.equal(crossTenantConfirm.statusCode, 403);

  // 8. Confirmation flag is required
  const unconfirmed = await app.inject({
    method: "POST",
    url: `/owner/1/orders/${body1.order.id}/confirm-cash`,
    headers: { Authorization: `Bearer ${ownerToken}` },
    payload: { confirmed: false },
  });
  assert.equal(unconfirmed.statusCode, 400);

  // 9. Authorized Owner confirms cash collection -> paymentStatus becomes PAID, order status stays PREPARING
  const ownerConfirm = await app.inject({
    method: "POST",
    url: `/owner/1/orders/${body1.order.id}/confirm-cash`,
    headers: { Authorization: `Bearer ${ownerToken}` },
    payload: { confirmed: true, collectedByName: "Anil Owner" },
  });
  assert.equal(ownerConfirm.statusCode, 200);
  const confirmBody = ownerConfirm.json();
  assert.equal(confirmBody.order.paymentStatus, "PAID");
  assert.equal(confirmBody.order.paymentMode, "CASH");
  assert.equal(confirmBody.order.status, "PREPARING");
  assert.equal(confirmBody.collectedBy, "Anil Owner");
  assert.ok(confirmBody.collectedAt);
  assert.equal(createdPayments[0].status, "PAID");
  assert.equal(createdPayments[0].amountReceived, 310);
  assert.equal(createdPayments[0].performedByName, "Anil Owner");
  assert.ok(auditLogs.some((a) => a.action === "CASH_PAYMENT_CONFIRMED" && String(a.entityId) === String(body1.order.id)));
  assert.ok(emittedEvents.some((e) => e.event === "order:updated" && e.payload?.id === body1.order.id));
  // Second order on Table A3 remains PENDING
  assert.equal(createdOrders[1].paymentStatus, "PENDING");
});
