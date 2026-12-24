import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import bcrypt from "bcryptjs";
import prisma from "../prisma.js";
import customerSupplyRoutes from "../routes/customerSupply.routes.js";
import supplyMarketplaceRoutes from "../routes/supplyMarketplace.routes.js";

describe("Cart Account Isolation & Preservation Across Sessions (PostgreSQL)", () => {
  let app;
  let custA;
  let custB;
  let tokenA;
  let tokenB;
  let restaurant;
  let ownerUser;
  let ownerToken;
  let supplier;
  let category;
  let product;

  before(async () => {
    app = Fastify();
    await app.register(jwt, { secret: process.env.JWT_SECRET || "cart-iso-secret" });
    await customerSupplyRoutes(app);
    await supplyMarketplaceRoutes(app);

    const ts = Date.now();
    const passwordHash = await bcrypt.hash("TestPass@123", 10);

    custA = await prisma.customerAccount.create({
      data: { phone: `982200${Math.floor(1000 + Math.random() * 9000)}`, name: "Cust A", email: `ca-${ts}@tiffzy.test` },
    });
    custB = await prisma.customerAccount.create({
      data: { phone: `982211${Math.floor(1000 + Math.random() * 9000)}`, name: "Cust B", email: `cb-${ts}@tiffzy.test` },
    });
    tokenA = app.jwt.sign({ type: "customer", customerAccountId: custA.id, role: "CUSTOMER" });
    tokenB = app.jwt.sign({ type: "customer", customerAccountId: custB.id, role: "CUSTOMER" });

    restaurant = await prisma.restaurant.create({
      data: { name: "Iso Bistro", slug: `iso-bistro-${ts}`, city: "Hyderabad", state: "TS", country: "India" },
    });
    ownerUser = await prisma.user.create({
      data: { restaurantId: restaurant.id, name: "Owner Iso", email: `oi-${ts}@tiffzy.test`, password: passwordHash, role: "OWNER", isActive: true },
    });
    ownerToken = app.jwt.sign({ id: ownerUser.id, restaurantId: restaurant.id, role: "OWNER" });

    category = await prisma.supplyCategory.upsert({
      where: { slug: "oils-spices" },
      update: {},
      create: { name: "Oils & Spices", slug: "oils-spices" },
    });
    supplier = await prisma.supplier.create({
      data: {
        phone: `982222${Math.floor(1000 + Math.random() * 9000)}`,
        email: `sup-iso-${ts}@tiffzy.test`,
        passwordHash,
        status: "ACTIVE",
        isVerified: true,
        profile: { create: { businessName: "Iso Suppliers" } },
      },
    });
    product = await prisma.supplyProduct.create({
      data: {
        supplierId: supplier.id,
        categoryId: category.id,
        name: "Iso Oil 5L",
        slug: `iso-oil-${ts}`,
        unit: "CAN",
        moq: 1,
        availability: true,
        status: "APPROVED",
        prices: { create: { basePrice: 400, taxPercent: 0, isActive: true } },
        inventory: { create: { totalStock: 20, availableStock: 20, reservedStock: 0 } },
      },
    });
  });

  after(async () => {
    for (const c of [custA, custB]) {
      if (c?.id) {
        await prisma.customerSupplyCart.deleteMany({ where: { customerAccountId: c.id } });
        await prisma.customerAccount.delete({ where: { id: c.id } }).catch(() => {});
      }
    }
    if (restaurant?.id) {
      await prisma.supplyCart.deleteMany({ where: { restaurantId: restaurant.id } });
      await prisma.user.deleteMany({ where: { restaurantId: restaurant.id } });
      await prisma.restaurant.delete({ where: { id: restaurant.id } }).catch(() => {});
    }
    if (product?.id) {
      await prisma.supplyInventory.deleteMany({ where: { productId: product.id } });
      await prisma.supplyPrice.deleteMany({ where: { productId: product.id } });
      await prisma.supplyProduct.delete({ where: { id: product.id } }).catch(() => {});
    }
    if (supplier?.id) {
      await prisma.supplierProfile.deleteMany({ where: { supplierId: supplier.id } });
      await prisma.supplier.delete({ where: { id: supplier.id } }).catch(() => {});
    }
    await app.close();
  });

  it("isolates carts between Customer A, Customer B, and Restaurant Owner while preserving saved backend carts", async () => {
    // Customer A adds 3 units
    const addA = await app.inject({
      method: "POST",
      url: "/api/customer/supply-cart/items",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { productId: product.id, quantity: 3 },
    });
    assert.equal(addA.statusCode, 200);

    // Customer B fetches their cart -> empty, never sees A's items
    const getB = await app.inject({
      method: "GET",
      url: "/api/customer/supply-cart",
      headers: { authorization: `Bearer ${tokenB}` },
    });
    assert.equal(getB.statusCode, 200);
    assert.equal(getB.json().items.length, 0);

    // Owner fetches their wholesale cart -> empty, never sees A's items
    const getOwner = await app.inject({
      method: "GET",
      url: "/api/supply-cart",
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(getOwner.statusCode, 200);
    assert.equal(getOwner.json().items.length, 0);

    // Customer A logs back in -> saved cart (3 units) is preserved in PostgreSQL
    const getA = await app.inject({
      method: "GET",
      url: "/api/customer/supply-cart",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    assert.equal(getA.statusCode, 200);
    assert.equal(getA.json().items.length, 1);
    assert.equal(getA.json().items[0].quantity, 3);
  });
});
