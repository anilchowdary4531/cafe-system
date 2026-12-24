import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import bcrypt from "bcryptjs";
import prisma from "../prisma.js";
import shopProductRoutes from "../routes/shopProduct.routes.js";

const VALID_PNG_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
]);

function buildMultipartPayload(fieldName, filename, mimeType, buffer) {
  const boundary = "----TiffzyPhase2ABoundary";
  const header = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { boundary, payload: Buffer.concat([header, buffer, footer]) };
}

describe("Phase 2A — Retail Shop Context Selector & Product Catalogue (PostgreSQL)", () => {
  let app;
  let merchantA;
  let merchantAToken;
  let merchantB;
  let merchantBToken;
  let shopCategoryId;
  let productCategoryId;
  let shopA1;
  let shopA2;
  let shopAPending;
  let shopB1;
  let productA1Id;

  before(async () => {
    app = Fastify();
    await app.register(jwt, { secret: process.env.JWT_SECRET || "phase2a-test-secret" });
    await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });
    await shopProductRoutes(app);

    const passwordHash = await bcrypt.hash("TestPass@123", 10);
    merchantA = await prisma.user.create({
      data: {
        name: "Phase2A Merchant A",
        email: `phase2a-a-${Date.now()}@tiffzy.test`,
        password: passwordHash,
        role: "MERCHANT",
        isActive: true,
        sessionVersion: 1,
      },
    });
    merchantAToken = app.jwt.sign({ id: merchantA.id, role: "MERCHANT", sessionVersion: 1 });

    merchantB = await prisma.user.create({
      data: {
        name: "Phase2A Merchant B",
        email: `phase2a-b-${Date.now()}@tiffzy.test`,
        password: passwordHash,
        role: "MERCHANT",
        isActive: true,
        sessionVersion: 1,
      },
    });
    merchantBToken = app.jwt.sign({ id: merchantB.id, role: "MERCHANT", sessionVersion: 1 });

    const shopCat = await prisma.shopCategory.upsert({
      where: { slug: "general-store" },
      update: {},
      create: { name: "General Store", slug: "general-store", requiredDocuments: ["OWNER_ID"], sortOrder: 1 },
    });
    shopCategoryId = shopCat.id;

    shopA1 = await prisma.merchantShop.create({
      data: {
        ownerUserId: merchantA.id,
        ownerName: merchantA.name,
        shopName: "Merchant A Mart 1",
        slug: `p2a-a1-${Date.now()}`,
        categoryId: shopCategoryId,
        contactPhone: "9876500001",
        contactEmail: merchantA.email,
        approvalStatus: "APPROVED",
        isActive: true,
      },
    });

    shopA2 = await prisma.merchantShop.create({
      data: {
        ownerUserId: merchantA.id,
        ownerName: merchantA.name,
        shopName: "Merchant A Mart 2",
        slug: `p2a-a2-${Date.now()}`,
        categoryId: shopCategoryId,
        contactPhone: "9876500002",
        contactEmail: merchantA.email,
        approvalStatus: "APPROVED",
        isActive: true,
      },
    });

    shopAPending = await prisma.merchantShop.create({
      data: {
        ownerUserId: merchantA.id,
        ownerName: merchantA.name,
        shopName: "Merchant A Pending",
        slug: `p2a-ap-${Date.now()}`,
        categoryId: shopCategoryId,
        contactPhone: "9876500003",
        contactEmail: merchantA.email,
        approvalStatus: "PENDING_APPROVAL",
        isActive: false,
      },
    });

    shopB1 = await prisma.merchantShop.create({
      data: {
        ownerUserId: merchantB.id,
        ownerName: merchantB.name,
        shopName: "Merchant B Mart",
        slug: `p2a-b1-${Date.now()}`,
        categoryId: shopCategoryId,
        contactPhone: "9876500004",
        contactEmail: merchantB.email,
        approvalStatus: "APPROVED",
        isActive: true,
      },
    });
  });

  after(async () => {
    const shopIds = [shopA1?.id, shopA2?.id, shopAPending?.id, shopB1?.id].filter(Boolean);
    await prisma.shopProduct.deleteMany({ where: { shopId: { in: shopIds } } });
    await prisma.merchantShop.deleteMany({ where: { id: { in: shopIds } } });
    await prisma.user.deleteMany({ where: { email: { contains: "phase2a-" } } });
    await app.close();
  });

  it("lists product categories and only APPROVED active owned shops for context selector", async () => {
    const catRes = await app.inject({ method: "GET", url: "/api/shop/product-categories" });
    assert.equal(catRes.statusCode, 200);
    const cats = catRes.json().categories;
    assert.ok(cats.length >= 5);
    productCategoryId = cats[0].id;

    const ctxRes = await app.inject({
      method: "GET",
      url: "/api/shop/context/shops",
      headers: { authorization: `Bearer ${merchantAToken}` },
    });
    assert.equal(ctxRes.statusCode, 200);
    const ownedIds = ctxRes.json().shops.map((s) => s.id);
    assert.ok(ownedIds.includes(shopA1.id));
    assert.ok(ownedIds.includes(shopA2.id));
    assert.ok(!ownedIds.includes(shopAPending.id));
    assert.ok(!ownedIds.includes(shopB1.id));
  });

  it("supports product CRUD, duplicate SKU rejection, pagination, and image upload/removal", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA1.id}/products`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: {
        productName: "Organic Toor Dal 1kg",
        sku: "TOOR-1KG",
        categoryId: productCategoryId,
        brand: "Tata Sampann",
        unit: "KG",
        sellingPrice: 145,
        mrp: 170,
        taxRate: 5,
      },
    });
    assert.equal(createRes.statusCode, 201);
    productA1Id = createRes.json().product.id;

    // Duplicate SKU in same shop rejected with 409
    const dupSku = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA1.id}/products`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: {
        productName: "Duplicate Dal",
        sku: "TOOR-1KG",
        unit: "KG",
        sellingPrice: 150,
      },
    });
    assert.equal(dupSku.statusCode, 409);

    // Same SKU in shopA2 IS allowed
    const otherShopSku = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA2.id}/products`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: {
        productName: "Toor Dal Shop 2",
        sku: "TOOR-1KG",
        unit: "KG",
        sellingPrice: 148,
      },
    });
    assert.equal(otherShopSku.statusCode, 201);

    // Invalid price/MRP rejected
    const badMrp = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA1.id}/products`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { productName: "Bad MRP", sku: "BAD-1", unit: "PIECE", sellingPrice: 100, mrp: 80 },
    });
    assert.equal(badMrp.statusCode, 400);

    // Reject SVG image upload
    const badImg = buildMultipartPayload("file", "bad.png", "image/png", Buffer.from("<svg></svg>"));
    const badImgRes = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA1.id}/products/${productA1Id}/images`,
      headers: {
        authorization: `Bearer ${merchantAToken}`,
        "content-type": `multipart/form-data; boundary=${badImg.boundary}`,
      },
      payload: badImg.payload,
    });
    assert.equal(badImgRes.statusCode, 400);

    // Upload valid PNG image
    const okImg = buildMultipartPayload("file", "dal.png", "image/png", VALID_PNG_BUFFER);
    const okImgRes = await app.inject({
      method: "POST",
      url: `/api/shop/${shopA1.id}/products/${productA1Id}/images`,
      headers: {
        authorization: `Bearer ${merchantAToken}`,
        "content-type": `multipart/form-data; boundary=${okImg.boundary}`,
      },
      payload: okImg.payload,
    });
    assert.equal(okImgRes.statusCode, 201);
    const imageId = okImgRes.json().image.id;

    // List & filter
    const listRes = await app.inject({
      method: "GET",
      url: `/api/shop/${shopA1.id}/products?search=Toor&page=1&limit=10`,
      headers: { authorization: `Bearer ${merchantAToken}` },
    });
    assert.equal(listRes.statusCode, 200);
    assert.equal(listRes.json().products.length, 1);

    // Update & toggle status
    const updRes = await app.inject({
      method: "PUT",
      url: `/api/shop/${shopA1.id}/products/${productA1Id}`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { sellingPrice: 139 },
    });
    assert.equal(updRes.statusCode, 200);
    assert.equal(updRes.json().product.sellingPrice, 139);

    const statusRes = await app.inject({
      method: "PATCH",
      url: `/api/shop/${shopA1.id}/products/${productA1Id}/status`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { isActive: false },
    });
    assert.equal(statusRes.statusCode, 200);
    assert.equal(statusRes.json().product.isActive, false);

    // Remove image
    const delImgRes = await app.inject({
      method: "DELETE",
      url: `/api/shop/${shopA1.id}/products/${productA1Id}/images/${imageId}`,
      headers: { authorization: `Bearer ${merchantAToken}` },
    });
    assert.equal(delImgRes.statusCode, 200);
  });

  it("enforces cross-owner, cross-shop, and unapproved shop restrictions", async () => {
    // Merchant B cannot access Merchant A's shop
    const crossList = await app.inject({
      method: "GET",
      url: `/api/shop/${shopA1.id}/products`,
      headers: { authorization: `Bearer ${merchantBToken}` },
    });
    assert.equal(crossList.statusCode, 403);

    // Cross-shop product lookup via shopA2 for product belonging to shopA1 returns 404
    const crossShop = await app.inject({
      method: "GET",
      url: `/api/shop/${shopA2.id}/products/${productA1Id}`,
      headers: { authorization: `Bearer ${merchantAToken}` },
    });
    assert.equal(crossShop.statusCode, 404);

    // Pending shop cannot create or list products
    const pendingRes = await app.inject({
      method: "POST",
      url: `/api/shop/${shopAPending.id}/products`,
      headers: { authorization: `Bearer ${merchantAToken}` },
      payload: { productName: "Blocked", sku: "BLK-1", unit: "PIECE", sellingPrice: 50 },
    });
    assert.equal(pendingRes.statusCode, 403);

    // Soft delete product
    const delRes = await app.inject({
      method: "DELETE",
      url: `/api/shop/${shopA1.id}/products/${productA1Id}`,
      headers: { authorization: `Bearer ${merchantAToken}` },
    });
    assert.equal(delRes.statusCode, 200);
  });
});
