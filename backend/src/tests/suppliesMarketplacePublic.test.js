import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import bcrypt from "bcryptjs";
import prisma from "../prisma.js";
import supplyMarketplaceRoutes from "../routes/supplyMarketplace.routes.js";

describe("B2B Supplies Marketplace — Public Discovery & Protected Purchasing (PostgreSQL)", () => {
  let app;
  let supplier;
  let category;
  let product;

  before(async () => {
    app = Fastify();
    await app.register(jwt, { secret: process.env.JWT_SECRET || "supplies-test-secret" });
    await supplyMarketplaceRoutes(app);

    const passwordHash = await bcrypt.hash("TestPass@123", 10);
    category = await prisma.supplyCategory.upsert({
      where: { slug: "rice-grains" },
      update: {},
      create: { name: "Rice & Grains", slug: "rice-grains" },
    });

    supplier = await prisma.supplier.create({
      data: {
        phone: `990011${Math.floor(1000 + Math.random() * 9000)}`,
        email: `supplies-pub-${Date.now()}@tiffzy.test`,
        passwordHash,
        status: "ACTIVE",
        isVerified: true,
        profile: {
          create: {
            businessName: "Deccan Agro Wholesale",
            rating: 4.9,
          },
        },
        addresses: {
          create: {
            line1: "Plot 12, Begum Bazar",
            city: "Hyderabad",
            state: "Telangana",
            pincode: "500012",
          },
        },
      },
    });

    product = await prisma.supplyProduct.create({
      data: {
        supplierId: supplier.id,
        categoryId: category.id,
        name: "Sona Masoori Rice 25kg",
        slug: `sona-rice-${Date.now()}`,
        unit: "BAG",
        moq: 2,
        availability: true,
        status: "APPROVED",
        prices: {
          create: { basePrice: 1250, taxPercent: 5, isActive: true },
        },
        inventory: {
          create: { totalStock: 50, availableStock: 50 },
        },
      },
    });
  });

  after(async () => {
    if (product?.id) {
      await prisma.supplyInventory.deleteMany({ where: { productId: product.id } });
      await prisma.supplyPrice.deleteMany({ where: { productId: product.id } });
      await prisma.supplyProduct.deleteMany({ where: { id: product.id } });
    }
    if (supplier?.id) {
      await prisma.supplierAddress.deleteMany({ where: { supplierId: supplier.id } });
      await prisma.supplierProfile.deleteMany({ where: { supplierId: supplier.id } });
      await prisma.supplier.delete({ where: { id: supplier.id } });
    }
    await app.close();
  });

  it("allows logged-out visitors to browse wholesale categories, products, and verified suppliers", async () => {
    const catRes = await app.inject({ method: "GET", url: "/api/supplies/categories" });
    assert.equal(catRes.statusCode, 200);
    assert.ok(catRes.json().categories.length > 0);

    const prodRes = await app.inject({ method: "GET", url: "/api/supplies/products?sortBy=price_asc" });
    assert.equal(prodRes.statusCode, 200);
    const prods = prodRes.json().products;
    assert.ok(prods.some((p) => p.id === product.id));

    const detailRes = await app.inject({ method: "GET", url: `/api/supplies/products/${product.id}` });
    assert.equal(detailRes.statusCode, 200);
    assert.equal(detailRes.json().product.name, "Sona Masoori Rice 25kg");

    const supRes = await app.inject({ method: "GET", url: "/api/supplies/suppliers?city=Hyderabad" });
    assert.equal(supRes.statusCode, 200);
    assert.ok(supRes.json().suppliers.some((s) => s.id === supplier.id));

    const supDetail = await app.inject({ method: "GET", url: `/api/supplies/suppliers/${supplier.id}` });
    assert.equal(supDetail.statusCode, 200);
    assert.equal(supDetail.json().supplier.businessName, "Deccan Agro Wholesale");
  });

  it("keeps protected wholesale cart and order endpoints locked down for unauthenticated and customer tokens", async () => {
    const unauthCart = await app.inject({
      method: "POST",
      url: "/api/supply-cart/items",
      payload: { productId: product.id, quantity: 2 },
    });
    assert.equal(unauthCart.statusCode, 401);

    const customerToken = app.jwt.sign({ customerId: 101, type: "customer", role: "CUSTOMER" });
    const custCart = await app.inject({
      method: "POST",
      url: "/api/supply-cart/items",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { productId: product.id, quantity: 2 },
    });
    assert.equal(custCart.statusCode, 403);
  });

  it("resolves buyer-capabilities accurately for visitors, customers, and verified restaurant owners", async () => {
    const anonCap = await app.inject({ method: "GET", url: "/api/supplies/buyer-capabilities" });
    assert.equal(anonCap.statusCode, 200);
    assert.equal(anonCap.json().authenticated, false);
    assert.equal(anonCap.json().canPurchaseWholesale, false);

    const customerToken = app.jwt.sign({ customerId: 101, type: "customer", role: "CUSTOMER" });
    const custCap = await app.inject({
      method: "GET",
      url: "/api/supplies/buyer-capabilities",
      headers: { authorization: `Bearer ${customerToken}` },
    });
    assert.equal(custCap.statusCode, 200);
    assert.equal(custCap.json().authenticated, true);
    assert.equal(custCap.json().actorType, "CUSTOMER");
    assert.equal(custCap.json().canPurchaseWholesale, false);

    const restaurant = await prisma.restaurant.create({
      data: {
        name: "Test Buyer Restaurant",
        slug: `test-buyer-rest-${Date.now()}`,
        isActive: true,
      },
    });
    const ownerUser = await prisma.user.create({
      data: {
        name: "Test Supplies Owner",
        email: `sup-owner-${Date.now()}@tiffzy.test`,
        password: "hash",
        role: "OWNER",
        restaurantId: restaurant.id,
        isActive: true,
        sessionVersion: 2,
      },
    });
    try {
      const ownerToken = app.jwt.sign({
        id: ownerUser.id,
        role: "OWNER",
        restaurantId: restaurant.id,
        sessionVersion: 2,
      });
      const ownerCap = await app.inject({
        method: "GET",
        url: "/api/supplies/buyer-capabilities",
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      assert.equal(ownerCap.statusCode, 200);
      assert.equal(ownerCap.json().authenticated, true);
      assert.equal(ownerCap.json().role, "OWNER");
      assert.equal(ownerCap.json().canPurchaseWholesale, true);

      const staleToken = app.jwt.sign({
        id: ownerUser.id,
        role: "OWNER",
        restaurantId: restaurant.id,
        sessionVersion: 1,
      });
      const staleCap = await app.inject({
        method: "GET",
        url: "/api/supplies/buyer-capabilities",
        headers: { authorization: `Bearer ${staleToken}` },
      });
      assert.equal(staleCap.json().authenticated, false);
      assert.equal(staleCap.json().canPurchaseWholesale, false);
    } finally {
      await prisma.user.delete({ where: { id: ownerUser.id } }).catch(() => {});
      await prisma.restaurant.delete({ where: { id: restaurant.id } }).catch(() => {});
    }
  });
});
