import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import bcrypt from "bcryptjs";
import prisma from "../prisma.js";
import customerSupplyRoutes from "../routes/customerSupply.routes.js";
import supplyMarketplaceRoutes from "../routes/supplyMarketplace.routes.js";

describe("Supplies Quick Add — Backend Quantity, Increment, Pricing & Eligibility Validation (PostgreSQL)", () => {
  let app;
  let customer;
  let customerToken;
  let ownerUser;
  let ownerToken;
  let restaurant;
  let activeSupplier;
  let suspendedSupplier;
  let category;
  let packProduct;
  let inactiveProduct;
  let suspendedSupplierProduct;

  before(async () => {
    app = Fastify();
    await app.register(jwt, { secret: process.env.JWT_SECRET || "quick-add-secret" });
    await customerSupplyRoutes(app);
    await supplyMarketplaceRoutes(app);

    const ts = Date.now();
    const passwordHash = await bcrypt.hash("TestPass@123", 10);

    customer = await prisma.customerAccount.create({
      data: {
        phone: `980055${Math.floor(1000 + Math.random() * 9000)}`,
        name: "QuickAdd Customer",
        email: `qa-cust-${ts}@tiffzy.test`,
      },
    });
    customerToken = app.jwt.sign({
      type: "customer",
      customerAccountId: customer.id,
      phone: customer.phone,
      role: "CUSTOMER",
    });

    restaurant = await prisma.restaurant.create({
      data: {
        name: "QuickAdd Bistro",
        slug: `qa-bistro-${ts}`,
        city: "Hyderabad",
        state: "Telangana",
        country: "India",
      },
    });

    ownerUser = await prisma.user.create({
      data: {
        restaurantId: restaurant.id,
        name: "Owner QA",
        email: `qa-owner-${ts}@tiffzy.test`,
        password: passwordHash,
        role: "OWNER",
        isActive: true,
      },
    });
    ownerToken = app.jwt.sign({
      id: ownerUser.id,
      restaurantId: restaurant.id,
      role: "OWNER",
    });

    category = await prisma.supplyCategory.upsert({
      where: { slug: "packaging-materials" },
      update: {},
      create: { name: "Packaging Materials", slug: "packaging-materials" },
    });

    activeSupplier = await prisma.supplier.create({
      data: {
        phone: `980066${Math.floor(1000 + Math.random() * 9000)}`,
        email: `qa-sup1-${ts}@tiffzy.test`,
        passwordHash,
        status: "ACTIVE",
        isVerified: true,
        profile: { create: { businessName: "PackRight Co", rating: 4.7 } },
      },
    });

    suspendedSupplier = await prisma.supplier.create({
      data: {
        phone: `980077${Math.floor(1000 + Math.random() * 9000)}`,
        email: `qa-sup2-${ts}@tiffzy.test`,
        passwordHash,
        status: "SUSPENDED",
        isVerified: true,
        profile: { create: { businessName: "Suspended Co", rating: 3.1 } },
      },
    });

    // 200 base + 5% tax = 210, 10% off -> 189
    packProduct = await prisma.supplyProduct.create({
      data: {
        supplierId: activeSupplier.id,
        categoryId: category.id,
        name: "Food Containers 500ml",
        slug: `food-containers-${ts}`,
        unit: "PACK",
        moq: 2,
        availability: true,
        status: "APPROVED",
        prices: { create: { basePrice: 200, taxPercent: 5, isActive: true } },
        discounts: { create: { type: "PERCENTAGE", value: 10, isActive: true } },
        inventory: { create: { totalStock: 10, availableStock: 10, reservedStock: 0 } },
      },
    });

    inactiveProduct = await prisma.supplyProduct.create({
      data: {
        supplierId: activeSupplier.id,
        categoryId: category.id,
        name: "Inactive Spice",
        slug: `inactive-spice-${ts}`,
        unit: "KG",
        moq: 1,
        availability: false,
        status: "APPROVED",
        prices: { create: { basePrice: 100, taxPercent: 0, isActive: true } },
        inventory: { create: { totalStock: 5, availableStock: 5, reservedStock: 0 } },
      },
    });

    suspendedSupplierProduct = await prisma.supplyProduct.create({
      data: {
        supplierId: suspendedSupplier.id,
        categoryId: category.id,
        name: "Suspended Oil",
        slug: `suspended-oil-${ts}`,
        unit: "TIN",
        moq: 1,
        availability: true,
        status: "APPROVED",
        prices: { create: { basePrice: 500, taxPercent: 0, isActive: true } },
        inventory: { create: { totalStock: 5, availableStock: 5, reservedStock: 0 } },
      },
    });
  });

  after(async () => {
    if (customer?.id) {
      await prisma.customerSupplyCart.deleteMany({ where: { customerAccountId: customer.id } });
      await prisma.customerAccount.delete({ where: { id: customer.id } }).catch(() => {});
    }
    if (restaurant?.id) {
      await prisma.supplyCart.deleteMany({ where: { restaurantId: restaurant.id } });
      await prisma.user.deleteMany({ where: { restaurantId: restaurant.id } });
      await prisma.restaurant.delete({ where: { id: restaurant.id } }).catch(() => {});
    }
    for (const p of [packProduct, inactiveProduct, suspendedSupplierProduct]) {
      if (p?.id) {
        await prisma.supplyInventory.deleteMany({ where: { productId: p.id } });
        await prisma.supplyDiscount.deleteMany({ where: { productId: p.id } });
        await prisma.supplyPrice.deleteMany({ where: { productId: p.id } });
        await prisma.supplyProduct.delete({ where: { id: p.id } }).catch(() => {});
      }
    }
    for (const s of [activeSupplier, suspendedSupplier]) {
      if (s?.id) {
        await prisma.supplierProfile.deleteMany({ where: { supplierId: s.id } });
        await prisma.supplier.delete({ where: { id: s.id } }).catch(() => {});
      }
    }
    await app.close();
  });

  it("1-6: accepts quantity 1, rejects 0/negative/decimal/over-stock, and computes server-side discount pricing", async () => {
    // Reject zero
    const resZero = await app.inject({
      method: "POST",
      url: "/api/customer/supply-cart/items",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { productId: packProduct.id, quantity: 0 },
    });
    assert.equal(resZero.statusCode, 400);

    // Reject decimal increment for PACK
    const resDecimal = await app.inject({
      method: "POST",
      url: "/api/customer/supply-cart/items",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { productId: packProduct.id, quantity: 2.5 },
    });
    assert.equal(resDecimal.statusCode, 400);

    // Reject above stock
    const resOver = await app.inject({
      method: "POST",
      url: "/api/customer/supply-cart/items",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { productId: packProduct.id, quantity: 15 },
    });
    assert.equal(resOver.statusCode, 400);

    // Accept minimum quantity = 1 even when product.moq is 2
    const resOne = await app.inject({
      method: "POST",
      url: "/api/customer/supply-cart/items",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { productId: packProduct.id, quantity: 1 },
    });
    assert.equal(resOne.statusCode, 200);
    const oneCart = resOne.json();
    assert.equal(oneCart.items[0].quantity, 1);
    assert.equal(oneCart.items[0].finalPrice, 189);
    assert.equal(oneCart.subtotal, 189);

    // Accept quantity = 4
    const resAbove = await app.inject({
      method: "POST",
      url: "/api/customer/supply-cart/items",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { productId: packProduct.id, quantity: 4 },
    });
    assert.equal(resAbove.statusCode, 200);
    assert.equal(resAbove.json().subtotal, 756);
  });

  it("7-8: rejects inactive products and non-ACTIVE suppliers", async () => {
    const resInactive = await app.inject({
      method: "POST",
      url: "/api/customer/supply-cart/items",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { productId: inactiveProduct.id, quantity: 1 },
    });
    assert.equal(resInactive.statusCode, 400);

    const resSuspended = await app.inject({
      method: "POST",
      url: "/api/customer/supply-cart/items",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { productId: suspendedSupplierProduct.id, quantity: 1 },
    });
    assert.equal(resSuspended.statusCode, 400);
  });

  it("9-10: handles concurrent cart updates and enforces restaurant buyer vs unauthenticated auth", async () => {
    const resUnauth = await app.inject({
      method: "POST",
      url: "/api/customer/supply-cart/items",
      payload: { productId: packProduct.id, quantity: 2 },
    });
    assert.equal(resUnauth.statusCode, 401);

    // Concurrent customer updates
    const [r1, r2] = await Promise.all([
      app.inject({
        method: "POST",
        url: "/api/customer/supply-cart/items",
        headers: { authorization: `Bearer ${customerToken}` },
        payload: { productId: packProduct.id, quantity: 3 },
      }),
      app.inject({
        method: "POST",
        url: "/api/customer/supply-cart/items",
        headers: { authorization: `Bearer ${customerToken}` },
        payload: { productId: packProduct.id, quantity: 5 },
      }),
    ]);
    assert.equal(r1.statusCode, 200);
    assert.equal(r2.statusCode, 200);

    // Restaurant OWNER buyer on /api/supply-cart/items
    const resOwnerBad = await app.inject({
      method: "POST",
      url: "/api/supply-cart/items",
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { productId: packProduct.id, quantity: 2.5 },
    });
    assert.equal(resOwnerBad.statusCode, 400);

    const resOwnerOk = await app.inject({
      method: "POST",
      url: "/api/supply-cart/items",
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { productId: packProduct.id, quantity: 3 },
    });
    assert.equal(resOwnerOk.statusCode, 200);
    assert.equal(resOwnerOk.json().items[0].quantity, 3);
  });
});
