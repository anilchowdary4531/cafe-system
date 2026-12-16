import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import customerRoutes from "../routes/customer.js";

const buildTestApp = () => {
  const createdOrders = [];
  const upsertedCustomers = [];

  const mockPrisma = {
    restaurant: {
      findUnique: async ({ where }) => {
        if (where?.slug === "beanhouse") {
          return {
            id: 1,
            slug: "beanhouse",
            name: "Bean House",
            invoicePrefix: "BH",
            nextInvoiceNumber: 101,
            taxEnabled: false,
            defaultTaxPercent: 0,
            serviceChargeEnabled: false,
            serviceChargePercent: 0,
            billingConfig: null,
            kitchenDefaultPrepMinutes: 15,
            kitchenHandsFreeMode: false,
          };
        }
        return null;
      },
      update: async () => ({}),
    },
    menuItem: {
      findMany: async () => [
        { id: 10, name: "Masala Dosa", price: 120, isAvailable: true, prepTimeMinutes: 10 },
      ],
    },
    customerAccount: {
      findUnique: async () => null,
      upsert: async () => ({ id: 1 }),
    },
    customer: {
      upsert: async ({ create }) => {
        upsertedCustomers.push(create);
        return { id: 55, ...create };
      },
    },
    diningTable: {
      findFirst: async () => null,
      findUnique: async () => ({ id: 2, restaurantId: 1, tableNo: "A2", section: "Main" }),
      findMany: async () => [{ id: 2, restaurantId: 1, tableNo: "A2", section: "Main" }],
    },
    tableSession: {
      findFirst: async () => ({ id: 90, restaurantId: 1, tableId: 2, status: "OPEN", guestCount: 1 }),
      update: async () => ({}),
    },
    order: {
      create: async ({ data }) => {
        const order = { id: createdOrders.length + 1, ...data, items: data.items?.create || [] };
        createdOrders.push(order);
        return order;
      },
      findUnique: async ({ where }) => createdOrders.find((o) => o.id === where.id) || null,
      findMany: async () => [],
      update: async () => ({}),
    },
    kitchenOrderTicket: {
      create: async ({ data }) => ({ id: 1, kotNo: "KOT-1", ...data, items: data.items?.create || [] }),
      findMany: async () => [],
    },
    $transaction: async (fn) => fn(mockPrisma),
  };

  const app = Fastify();
  app.register(customerRoutes, { prisma: mockPrisma });
  return { app, createdOrders, upsertedCustomers };
};

test("POST /r/:slug/order — Dine-In phone is optional, Takeaway/Delivery remain mandatory, invalid phone rejected", async () => {
  const { app, createdOrders, upsertedCustomers } = buildTestApp();

  // 1. Dine-In without phone number -> succeeds
  const dineInNoPhone = await app.inject({
    method: "POST",
    url: "/r/beanhouse/order",
    payload: {
      tableNumber: "A2",
      fulfillment: "dinein",
      items: [{ id: 10, name: "Masala Dosa", price: 120, qty: 1 }],
    },
  });
  assert.equal(dineInNoPhone.statusCode, 200);
  const body1 = JSON.parse(dineInNoPhone.payload);
  assert.equal(body1.order.tableNo, "A2");
  assert.equal(body1.order.phone, null);

  // 2. Dine-In with valid phone number -> succeeds and saves phone
  const dineInWithPhone = await app.inject({
    method: "POST",
    url: "/r/beanhouse/order",
    payload: {
      tableNumber: "A2",
      fulfillment: "dinein",
      phone: "9876543210",
      customerName: "Anil",
      items: [{ id: 10, name: "Masala Dosa", price: 120, qty: 1 }],
    },
  });
  assert.equal(dineInWithPhone.statusCode, 200);
  assert.equal(createdOrders[1].phone, "919876543210");
  assert.equal(upsertedCustomers[0].phone, "919876543210");

  // 3. Takeaway without phone number -> 400 Phone number is required to continue
  const takeawayNoPhone = await app.inject({
    method: "POST",
    url: "/r/beanhouse/order",
    payload: {
      fulfillment: "pickup",
      items: [{ id: 10, name: "Masala Dosa", price: 120, qty: 1 }],
    },
  });
  assert.equal(takeawayNoPhone.statusCode, 400);
  assert.equal(JSON.parse(takeawayNoPhone.payload).message, "Phone number is required to continue");

  // 4. Delivery without phone number -> 400 Phone number is required to continue
  const deliveryNoPhone = await app.inject({
    method: "POST",
    url: "/r/beanhouse/order",
    payload: {
      fulfillment: "delivery",
      deliveryAddress: "123 MG Road",
      items: [{ id: 10, name: "Masala Dosa", price: 120, qty: 1 }],
    },
  });
  assert.equal(deliveryNoPhone.statusCode, 400);
  assert.equal(JSON.parse(deliveryNoPhone.payload).message, "Phone number is required to continue");

  // 5. Invalid phone number when provided on Dine-In -> 400
  const dineInInvalidPhone = await app.inject({
    method: "POST",
    url: "/r/beanhouse/order",
    payload: {
      tableNumber: "A2",
      fulfillment: "dinein",
      phone: "123",
      items: [{ id: 10, name: "Masala Dosa", price: 120, qty: 1 }],
    },
  });
  assert.equal(dineInInvalidPhone.statusCode, 400);
  assert.equal(JSON.parse(dineInInvalidPhone.payload).message, "Please enter a valid mobile number");

  await app.close();
});
