import test from "node:test";
import assert from "node:assert/strict";
import { getKots } from "../controllers/kot.controller.js";

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

test("getKots enriches KOT items with authoritative historical OrderItem prices without falling back to ₹0.00", async () => {
  const mockKots = [
    {
      id: 201,
      kotNo: "KOT-201",
      restaurantId: 1,
      orderId: 501,
      status: "SERVED",
      createdAt: new Date("2026-12-14T10:00:00Z"),
      items: [
        {
          id: 1,
          kotId: 201,
          orderItemId: 901,
          menuItemId: 11,
          itemName: "Latte",
          variantId: null,
          variantName: "Regular",
          variantPrice: null,
          selectedModifiers: null,
          qty: 2,
          status: "SERVED",
        },
        {
          id: 2,
          kotId: 201,
          orderItemId: null, // legacy item without orderItemId -> fallback match
          menuItemId: 12,
          itemName: "Espresso",
          variantId: null,
          variantName: null,
          variantPrice: null,
          selectedModifiers: null,
          qty: 1,
          status: "SERVED",
        },
        {
          id: 3,
          kotId: 201,
          orderItemId: 999, // missing order item -> must stay null, NOT 0
          menuItemId: 99,
          itemName: "Unpriced Legacy Item",
          variantId: null,
          variantName: null,
          variantPrice: null,
          selectedModifiers: null,
          qty: 1,
          status: "SERVED",
        },
      ],
      station: { id: 1, name: "Barista", printer: null },
      tableSession: { id: 10, tableId: 5, table: { id: 5, tableNo: "A1", section: "Main Hall" } },
      order: {
        id: 501,
        orderNo: "ORD-501",
        tableNo: "A1",
        status: "DELIVERED",
        subtotal: 340,
        taxAmount: 17,
        discountAmount: 20,
        total: 337,
        items: [
          {
            id: 901,
            menuItemId: 11,
            itemName: "Latte",
            variantId: null,
            variantName: "Regular",
            variantPrice: 120,
            selectedModifiers: [{ name: "Oat Milk", price: 20 }],
            qty: 2,
            price: 120,
            total: 240,
          },
          {
            id: 902,
            menuItemId: 12,
            itemName: "Espresso",
            variantId: null,
            variantName: null,
            variantPrice: null,
            selectedModifiers: null,
            qty: 1,
            price: 100,
            total: 100,
          },
        ],
      },
    },
  ];

  const mockDb = {
    restaurantProfile: {
      findUnique: async () => ({ timezone: "Asia/Kolkata" }),
    },
    order: {
      findMany: async () => [],
    },
    kitchenOrderTicket: {
      findMany: async () => mockKots,
      count: async () => 1,
    },
  };

  const req = {
    params: { restaurantId: "1" },
    query: { scope: "today" },
    user: { restaurantId: 1 },
    prisma: mockDb,
  };
  const res = createMockRes();

  await getKots(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.kots.length, 1);

  const [kot] = res.body.kots;
  assert.equal(kot.order.totalAmount, 337);

  const latte = kot.items.find((i) => i.itemName === "Latte");
  assert.equal(latte.unitPrice, 120);
  assert.equal(latte.price, 120);
  assert.equal(latte.total, 240);
  assert.equal(latte.totalPrice, 240);
  assert.deepEqual(latte.selectedModifiers, [{ name: "Oat Milk", price: 20 }]);

  const espresso = kot.items.find((i) => i.itemName === "Espresso");
  assert.equal(espresso.unitPrice, 100);
  assert.equal(espresso.price, 100);
  assert.equal(espresso.total, 100);

  const missing = kot.items.find((i) => i.itemName === "Unpriced Legacy Item");
  assert.equal(missing.unitPrice, null);
  assert.equal(missing.price, null);
  assert.equal(missing.total, null);
});
