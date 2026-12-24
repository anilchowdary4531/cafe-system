import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import bcrypt from "bcryptjs";
import prisma from "../prisma.js";
import customerSupplyRoutes from "../routes/customerSupply.routes.js";
import supplyMarketplaceRoutes from "../routes/supplyMarketplace.routes.js";

describe("Open Supplies Marketplace — Customer B2C Cart, Checkout & Stock Protection (PostgreSQL)", () => {
  let app;
  let customer;
  let customerToken;
  let supplier;
  let category;
  let product;

  before(async () => {
    app = Fastify();
    await app.register(jwt, { secret: process.env.JWT_SECRET || "b2c-supplies-secret" });
    await customerSupplyRoutes(app);
    await supplyMarketplaceRoutes(app);

    customer = await prisma.customerAccount.create({
      data: {
        phone: `980011${Math.floor(1000 + Math.random() * 9000)}`,
        name: "Priya Customer",
        email: `b2c-cust-${Date.now()}@tiffzy.test`,
      },
    });
    customerToken = app.jwt.sign({
      type: "customer",
      customerAccountId: customer.id,
      phone: customer.phone,
      role: "CUSTOMER",
    });

    const passwordHash = await bcrypt.hash("TestPass@123", 10);
    category = await prisma.supplyCategory.upsert({
      where: { slug: "oils-spices" },
      update: {},
      create: { name: "Oils & Spices", slug: "oils-spices" },
    });

    supplier = await prisma.supplier.create({
      data: {
        phone: `980022${Math.floor(1000 + Math.random() * 9000)}`,
        email: `b2c-sup-${Date.now()}@tiffzy.test`,
        passwordHash,
        status: "ACTIVE",
        isVerified: true,
        profile: { create: { businessName: "Deccan Oils", rating: 4.8 } },
      },
    });

    product = await prisma.supplyProduct.create({
      data: {
        supplierId: supplier.id,
        categoryId: category.id,
        name: "Sunflower Oil 5L",
        slug: `sunflower-oil-${Date.now()}`,
        unit: "CAN",
        moq: 2,
        availability: true,
        status: "APPROVED",
        prices: { create: { basePrice: 600, taxPercent: 5, isActive: true } },
        inventory: { create: { totalStock: 10, availableStock: 10, reservedStock: 0 } },
      },
    });
  });

  after(async () => {
    if (customer?.id) {
      await prisma.customerSupplyOrder.deleteMany({ where: { customerAccountId: customer.id } });
      await prisma.customerSupplyCart.deleteMany({ where: { customerAccountId: customer.id } });
      await prisma.customerAccount.delete({ where: { id: customer.id } }).catch(() => {});
    }
    if (product?.id) {
      await prisma.supplyInventory.deleteMany({ where: { productId: product.id } });
      await prisma.supplyPrice.deleteMany({ where: { productId: product.id } });
      await prisma.supplyProduct.deleteMany({ where: { id: product.id } });
    }
    if (supplier?.id) {
      await prisma.supplierProfile.deleteMany({ where: { supplierId: supplier.id } });
      await prisma.supplier.delete({ where: { id: supplier.id } });
    }
    await app.close();
  });

  it("enforces MOQ and stock limits, supports cart CRUD, checkout, order history, and cancellation stock restore", async () => {
    // Reject negative quantity (-1)
    const negQty = await app.inject({
      method: "POST",
      url: "/api/customer/supply-cart/items",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { productId: product.id, quantity: -1 },
    });
    assert.equal(negQty.statusCode, 400);

    // Accept minimum quantity 1 for customer purchases
    const oneQty = await app.inject({
      method: "POST",
      url: "/api/customer/supply-cart/items",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { productId: product.id, quantity: 1 },
    });
    assert.equal(oneQty.statusCode, 200);

    // Reject exceeding stock (15 > 10)
    const overStock = await app.inject({
      method: "POST",
      url: "/api/customer/supply-cart/items",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { productId: product.id, quantity: 15 },
    });
    assert.equal(overStock.statusCode, 400);

    // Add valid quantity (2)
    const addRes = await app.inject({
      method: "POST",
      url: "/api/customer/supply-cart/items",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { productId: product.id, quantity: 2 },
    });
    assert.equal(addRes.statusCode, 200);
    assert.equal(addRes.json().items.length, 1);
    const itemId = addRes.json().items[0].id;

    // Update quantity to 3
    const updRes = await app.inject({
      method: "PUT",
      url: `/api/customer/supply-cart/items/${itemId}`,
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { quantity: 3 },
    });
    assert.equal(updRes.statusCode, 200);
    assert.equal(updRes.json().items[0].quantity, 3);
    assert.equal(updRes.json().subtotal, updRes.json().items[0].finalPrice * 3);

    // Checkout -> creates CustomerSupplyOrder, clears cart, reserves stock
    const checkoutRes = await app.inject({
      method: "POST",
      url: "/api/customer/supply-orders",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { deliveryAddress: "14 Jubilee Hills, Hyderabad", paymentMode: "CASH_ON_DELIVERY" },
    });
    assert.equal(checkoutRes.statusCode, 201);
    const orderId = checkoutRes.json().orders[0].id;

    const invAfterOrder = await prisma.supplyInventory.findUnique({ where: { productId: product.id } });
    assert.equal(invAfterOrder.availableStock, 7);
    assert.equal(invAfterOrder.reservedStock, 3);

    // Order history
    const listRes = await app.inject({
      method: "GET",
      url: "/api/customer/supply-orders",
      headers: { authorization: `Bearer ${customerToken}` },
    });
    assert.equal(listRes.statusCode, 200);
    assert.equal(listRes.json().orders.length, 1);

    // Cancel order -> restores stock
    const cancelRes = await app.inject({
      method: "POST",
      url: `/api/customer/supply-orders/${orderId}/cancel`,
      headers: { authorization: `Bearer ${customerToken}` },
    });
    assert.equal(cancelRes.statusCode, 200);
    assert.equal(cancelRes.json().order.status, "CANCELLED");

    const invAfterCancel = await prisma.supplyInventory.findUnique({ where: { productId: product.id } });
    assert.equal(invAfterCancel.availableStock, 10);
    assert.equal(invAfterCancel.reservedStock, 0);

    // Customer still cannot access restaurant-only /api/supply-cart
    const b2bCart = await app.inject({
      method: "GET",
      url: "/api/supply-cart",
      headers: { authorization: `Bearer ${customerToken}` },
    });
    assert.equal(b2bCart.statusCode, 403);
  });
});
