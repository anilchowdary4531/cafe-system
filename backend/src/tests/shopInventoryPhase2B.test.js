import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import bcrypt from "bcryptjs";
import prisma from "../prisma.js";
import shopInventoryRoutes from "../routes/shopInventory.routes.js";

describe("Phase 2B — Retail Shop Inventory & Concurrency Control (PostgreSQL)", () => {
  let app;
  let merchantA;
  let merchantAToken;
  let merchantB;
  let merchantBToken;
  let supplier;
  let supplierToken;
  let shopA;
  let shopAPending;
  let shopS;
  let productA;
  let productAInactive;
  let productS;

  before(async () => {
    app = Fastify();
    await app.register(jwt, { secret: process.env.JWT_SECRET || "phase2b-test-secret" });
    await shopInventoryRoutes(app);

    const passwordHash = await bcrypt.hash("TestPass@123", 10);
    merchantA = await prisma.user.create({
      data: {
        name: "Phase2B Merchant A",
        email: `phase2b-a-${Date.now()}@tiffzy.test`,
        password: passwordHash,
        role: "MERCHANT",
        isActive: true,
        sessionVersion: 1,
      },
    });
    merchantAToken = app.jwt.sign({ id: merchantA.id, role: "MERCHANT", sessionVersion: 1 });

    merchantB = await prisma.user.create({
      data: {
        name: "Phase2B Merchant B",
        email: `phase2b-b-${Date.now()}@tiffzy.test`,
        password: passwordHash,
        role: "MERCHANT",
        isActive: true,
        sessionVersion: 1,
      },
    });
    merchantBToken = app.jwt.sign({ id: merchantB.id, role: "MERCHANT", sessionVersion: 1 });

    supplier = await prisma.supplier.create({
      data: {
        phone: `991122${Math.floor(1000 + Math.random() * 9000)}`,
        email: `phase2b-sup-${Date.now()}@tiffzy.test`,
        passwordHash,
        status: "ACTIVE",
        isVerified: true,
        sessionVersion: 1,
      },
    });
    supplierToken = app.jwt.sign({ supplierId: supplier.id, role: "SUPPLIER", sessionVersion: 1 });

    const shopCat = await prisma.shopCategory.upsert({
      where: { slug: "general-store" },
      update: {},
      create: { name: "General Store", slug: "general-store", requiredDocuments: ["OWNER_ID"], sortOrder: 1 },
    });

    shopA = await prisma.merchantShop.create({
      data: {
        ownerUserId: merchantA.id,
        ownerName: merchantA.name,
        shopName: "Phase2B Approved Shop",
        slug: `p2b-a-${Date.now()}`,
        categoryId: shopCat.id,
        contactPhone: "9876511111",
        contactEmail: merchantA.email,
        approvalStatus: "APPROVED",
        isActive: true,
      },
    });

    shopAPending = await prisma.merchantShop.create({
      data: {
        ownerUserId: merchantA.id,
        ownerName: merchantA.name,
        shopName: "Phase2B Pending Shop",
        slug: `p2b-ap-${Date.now()}`,
        categoryId: shopCat.id,
        contactPhone: "9876511112",
        contactEmail: merchantA.email,
        approvalStatus: "PENDING_APPROVAL",
        isActive: false,
      },
    });

    shopS = await prisma.merchantShop.create({
      data: {
        ownerSupplierId: supplier.id,
        ownerName: "Supplier Owner",
        shopName: "Phase2B Supplier Retail Shop",
        slug: `p2b-s-${Date.now()}`,
        categoryId: shopCat.id,
        contactPhone: supplier.phone,
        contactEmail: supplier.email,
        approvalStatus: "APPROVED",
        isActive: true,
      },
    });

    productA = await prisma.shopProduct.create({
      data: {
        shopId: shopA.id,
        productName: "Basmati Rice 5kg",
        slug: `rice-${Date.now()}`,
        sku: "RICE-5KG",
        unit: "PACK",
        sellingPrice: 450,
        isActive: true,
      },
    });

    productAInactive = await prisma.shopProduct.create({
      data: {
        shopId: shopA.id,
        productName: "Inactive Item",
        slug: `inact-${Date.now()}`,
        sku: "INACT-1",
        unit: "PIECE",
        sellingPrice: 50,
        isActive: false,
      },
    });

    productS = await prisma.shopProduct.create({
      data: {
        shopId: shopS.id,
        productName: "Supplier Retail Item",
        slug: `sup-item-${Date.now()}`,
        sku: "SUP-ITEM-1",
        unit: "KG",
        sellingPrice: 90,
        isActive: true,
      },
    });
  });

  after(async () => {
    const shopIds = [shopA?.id, shopAPending?.id, shopS?.id].filter(Boolean);
    await prisma.shopInventoryTransaction.deleteMany({ where: { shopId: { in: shopIds } } });
    await prisma.shopInventory.deleteMany({ where: { shopId: { in: shopIds } } });
    await prisma.shopProduct.deleteMany({ where: { shopId: { in: shopIds } } });
    await prisma.merchantShop.deleteMany({ where: { id: { in: shopIds } } });
    await prisma.user.deleteMany({ where: { email: { contains: "phase2b-" } } });
    if (supplier?.id) {
      await prisma.supplier.delete({ where: { id: supplier.id } }).catch(() => {});
    }
    await app.close();
  });

  it("records opening stock idempotently and supports all stock adjustment types", async () => {
    const reqId = `open-${Date.now()}`;
    const openRes = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA.id}/inventory/${productA.id}/opening-stock`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { quantity: 50, lowStockThreshold: 10, reason: "Initial count", clientRequestId: reqId },
    });
    assert.equal(openRes.statusCode, 201);
    assert.equal(openRes.json().inventory.quantityOnHand, 50);
    assert.equal(openRes.json().inventory.stockStatus, "IN_STOCK");

    // Duplicate opening-stock with same clientRequestId is idempotent
    const openDup = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA.id}/inventory/${productA.id}/opening-stock`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { quantity: 50, lowStockThreshold: 10, reason: "Initial count", clientRequestId: reqId },
    });
    assert.equal(openDup.statusCode, 200);
    assert.equal(openDup.json().deduplicated, true);

    // STOCK_ADDED
    const addRes = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA.id}/inventory/${productA.id}/adjust`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { transactionType: "STOCK_ADDED", quantity: 10, reason: "Restock", clientRequestId: `add-${Date.now()}` },
    });
    assert.equal(addRes.statusCode, 200);
    assert.equal(addRes.json().inventory.quantityOnHand, 60);

    // STOCK_REMOVED, DAMAGED, EXPIRED
    await app.inject({
      method: "POST",
      url: `/api/shop/${shopA.id}/inventory/${productA.id}/adjust`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { transactionType: "STOCK_REMOVED", quantity: 5, reason: "Counter sale" },
    });
    await app.inject({
      method: "POST",
      url: `/api/shop/${shopA.id}/inventory/${productA.id}/adjust`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { transactionType: "DAMAGED", quantity: 3, reason: "Torn bag" },
    });
    const expRes = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA.id}/inventory/${productA.id}/adjust`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { transactionType: "EXPIRED", quantity: 2, reason: "Past date" },
    });
    assert.equal(expRes.statusCode, 200);
    assert.equal(expRes.json().inventory.quantityOnHand, 50);

    // MANUAL_CORRECTION -> triggers LOW_STOCK when <= 10
    const corrRes = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA.id}/inventory/${productA.id}/adjust`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { transactionType: "MANUAL_CORRECTION", newQuantity: 8, reason: "Physical audit" },
    });
    assert.equal(corrRes.statusCode, 200);
    assert.equal(corrRes.json().inventory.quantityOnHand, 8);
    assert.equal(corrRes.json().inventory.stockStatus, "LOW_STOCK");

    // Summary shows lowStockCount >= 1
    const sumRes = await app.inject({
      method: "GET",
      url: `/api/shop/${shopA.id}/inventory/summary`,
      headers: { authorization: `Bearer ${merchantAToken}` },
    });
    assert.equal(sumRes.statusCode, 200);
    assert.equal(sumRes.json().summary.lowStockCount, 1);
  });

  it("prevents negative stock, reserved stock violations, and handles concurrent adjustments atomically", async () => {
    // Reject negative stock
    const negRes = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA.id}/inventory/${productA.id}/adjust`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { transactionType: "STOCK_REMOVED", quantity: 999, reason: "Too much" },
    });
    assert.equal(negRes.statusCode, 400);

    // Simulate reservedQuantity = 5 in DB and verify cannot reduce below 5
    await prisma.shopInventory.update({
      where: { productId: productA.id },
      data: { reservedQuantity: 5 },
    });
    const resvRes = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA.id}/inventory/${productA.id}/adjust`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { transactionType: "STOCK_REMOVED", quantity: 4, reason: "Would violate reserved" },
    });
    assert.equal(resvRes.statusCode, 400);

    await prisma.shopInventory.update({
      where: { productId: productA.id },
      data: { reservedQuantity: 0 },
    });

    // Concurrent STOCK_ADDED adjustments (5 parallel +2 = +10)
    const beforeItem = await app.inject({
      method: "GET",
      url: `/api/shop/${shopA.id}/inventory/${productA.id}`,
      headers: { authorization: `Bearer ${merchantAToken}` },
    });
    const startQty = beforeItem.json().item.quantityOnHand;

    const concurrentResults = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        app.inject({
          method: "POST",
          url: `/api/shop/${shopA.id}/inventory/${productA.id}/adjust`,
          headers: { authorization: `Bearer ${merchantAToken}` },
          payload: {
            transactionType: "STOCK_ADDED",
            quantity: 2,
            reason: `Concurrent batch ${idx}`,
            clientRequestId: `conc-${Date.now()}-${idx}`,
          },
        })
      )
    );
    for (const r of concurrentResults) {
      assert.equal(r.statusCode, 200);
    }

    const afterItem = await app.inject({
      method: "GET",
      url: `/api/shop/${shopA.id}/inventory/${productA.id}`,
      headers: { authorization: `Bearer ${merchantAToken}` },
    });
    assert.equal(afterItem.json().item.quantityOnHand, startQty + 10);
  });

  it("enforces cross-owner, cross-shop, inactive product, and supplier actorType=SUPPLIER rules", async () => {
    // Merchant B rejected with 403
    const crossOwner = await app.inject({
      method: "GET",
      url: `/api/shop/${shopA.id}/inventory`,
      headers: { authorization: `Bearer ${merchantBToken}` },
    });
    assert.equal(crossOwner.statusCode, 403);

    // Pending shop rejected with 403
    const pendingShop = await app.inject({
      method: "GET",
      url: `/api/shop/${shopAPending.id}/inventory`,
      headers: { authorization: `Bearer ${merchantAToken}` },
    });
    assert.equal(pendingShop.statusCode, 403);

    // Inactive product adjustment rejected with 400
    const inactiveProd = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA.id}/inventory/${productAInactive.id}/opening-stock`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { quantity: 10, reason: "Test inactive" },
    });
    assert.equal(inactiveProd.statusCode, 400);

    // Supplier owning a retail shop records performedByUserId = null, actorType = SUPPLIER
    const supOpen = await app.inject({
      method: "POST",
      url: `/api/shop/${shopS.id}/inventory/${productS.id}/opening-stock`,
      headers: { authorization: `Bearer ${supplierToken}` },
      payload: { quantity: 12.5, lowStockThreshold: 3, reason: "Supplier shop opening" },
    });
    assert.equal(supOpen.statusCode, 201);
    assert.equal(supOpen.json().transaction.actorType, "SUPPLIER");
    assert.equal(supOpen.json().transaction.performedByUserId, null);

    // Transaction history check
    const txList = await app.inject({
      method: "GET",
      url: `/api/shop/${shopA.id}/inventory/${productA.id}/transactions`,
      headers: { authorization: `Bearer ${merchantAToken}` },
    });
    assert.equal(txList.statusCode, 200);
    assert.ok(txList.json().transactions.length >= 10);
  });
});
