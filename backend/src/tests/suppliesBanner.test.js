import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import bcrypt from "bcryptjs";
import prisma from "../prisma.js";
import suppliesBannerRoutes from "../routes/suppliesBanner.routes.js";

// Valid 1x1 PNG bytes
const VALID_PNG_BASE64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
  0x54, 0x08, 0xd7, 0x63, 0xf8, 0xff, 0xff, 0x3f,
  0x00, 0x05, 0xfe, 0x02, 0xfe, 0xdc, 0xcc, 0x59,
  0xe7, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]).toString("base64");

describe("Supplies Dynamic Promotional Banners & Super Admin CRUD (PostgreSQL)", () => {
  let app;
  let adminUser;
  let adminToken;
  let ownerToken;
  let customerToken;
  let restaurant;
  let activeSupplier;
  let inactiveSupplier;
  let activeCategory;
  let activeProduct;
  let inactiveProduct;
  const createdBannerIds = [];

  before(async () => {
    app = Fastify();
    await app.register(jwt, { secret: process.env.JWT_SECRET || "supplies-banner-secret" });
    await suppliesBannerRoutes(app);

    const ts = Date.now();
    const passwordHash = await bcrypt.hash("TestPass@123", 10);

    restaurant = await prisma.restaurant.create({
      data: {
        name: "Banner Test Kitchen",
        slug: `banner-kitchen-${ts}`,
        city: "Hyderabad",
        state: "Telangana",
        country: "India",
      },
    });

    adminUser = await prisma.user.create({
      data: {
        restaurantId: restaurant.id,
        name: "Super Admin Banner",
        email: `sb-admin-${ts}@tiffzy.test`,
        password: passwordHash,
        role: "SUPER_ADMIN",
        isActive: true,
      },
    });
    adminToken = app.jwt.sign({ id: adminUser.id, role: "SUPER_ADMIN", restaurantId: restaurant.id });
    ownerToken = app.jwt.sign({ id: adminUser.id + 1, role: "OWNER", restaurantId: restaurant.id });
    customerToken = app.jwt.sign({ type: "customer", customerAccountId: 1, role: "CUSTOMER" });

    activeCategory = await prisma.supplyCategory.upsert({
      where: { slug: "oils-spices" },
      update: {},
      create: { name: "Oils & Spices", slug: "oils-spices", isActive: true },
    });

    activeSupplier = await prisma.supplier.create({
      data: {
        phone: `981100${Math.floor(1000 + Math.random() * 9000)}`,
        email: `sb-sup1-${ts}@tiffzy.test`,
        passwordHash,
        status: "ACTIVE",
        isVerified: true,
        profile: { create: { businessName: "Deccan Bulk Foods" } },
      },
    });

    inactiveSupplier = await prisma.supplier.create({
      data: {
        phone: `981111${Math.floor(1000 + Math.random() * 9000)}`,
        email: `sb-sup2-${ts}@tiffzy.test`,
        passwordHash,
        status: "SUSPENDED",
        isVerified: false,
        profile: { create: { businessName: "Suspended Foods" } },
      },
    });

    activeProduct = await prisma.supplyProduct.create({
      data: {
        supplierId: activeSupplier.id,
        categoryId: activeCategory.id,
        name: "Refined Oil 15L",
        slug: `refined-oil-banner-${ts}`,
        unit: "TIN",
        moq: 1,
        availability: true,
        status: "APPROVED",
      },
    });

    inactiveProduct = await prisma.supplyProduct.create({
      data: {
        supplierId: activeSupplier.id,
        categoryId: activeCategory.id,
        name: "Pending Spice",
        slug: `pending-spice-banner-${ts}`,
        unit: "KG",
        moq: 1,
        availability: true,
        status: "PENDING",
      },
    });
  });

  after(async () => {
    if (createdBannerIds.length > 0) {
      await prisma.suppliesBanner.deleteMany({ where: { id: { in: createdBannerIds } } });
    }
    for (const p of [activeProduct, inactiveProduct]) {
      if (p?.id) await prisma.supplyProduct.delete({ where: { id: p.id } }).catch(() => {});
    }
    for (const s of [activeSupplier, inactiveSupplier]) {
      if (s?.id) {
        await prisma.supplierProfile.deleteMany({ where: { supplierId: s.id } });
        await prisma.supplier.delete({ where: { id: s.id } }).catch(() => {});
      }
    }
    if (adminUser?.id) await prisma.user.delete({ where: { id: adminUser.id } }).catch(() => {});
    if (restaurant?.id) await prisma.restaurant.delete({ where: { id: restaurant.id } }).catch(() => {});
    await app.close();
  });

  it("blocks unauthorized admin access and rejects invalid images/URLs/linked entities", async () => {
    const resUnauth = await app.inject({ method: "GET", url: "/api/super-admin/supplies-banners" });
    assert.equal(resUnauth.statusCode, 401);

    const resOwner = await app.inject({
      method: "GET",
      url: "/api/super-admin/supplies-banners",
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(resOwner.statusCode, 403);

    const resCust = await app.inject({
      method: "POST",
      url: "/api/super-admin/supplies-banners",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { title: "Hack" },
    });
    assert.equal(resCust.statusCode, 403);

    // Reject SVG upload
    const svgBase64 = Buffer.from("<svg><script>alert(1)</script></svg>").toString("base64");
    const resSvg = await app.inject({
      method: "POST",
      url: "/api/super-admin/supplies-banners/upload-image",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { base64Data: svgBase64, variant: "desktop" },
    });
    assert.equal(resSvg.statusCode, 400);

    // Reject invalid external/javascript URL
    const resBadUrl = await app.inject({
      method: "POST",
      url: "/api/super-admin/supplies-banners",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: "Bad URL Banner",
        desktopImageKey: "public/supplies-banners/test.png",
        bannerType: "GENERAL",
        ctaUrl: "https://evil.example.com/phish",
      },
    });
    assert.equal(resBadUrl.statusCode, 400);

    // Reject linking to PENDING product
    const resBadProd = await app.inject({
      method: "POST",
      url: "/api/super-admin/supplies-banners",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: "Pending Product Banner",
        desktopImageKey: "public/supplies-banners/test.png",
        bannerType: "PRODUCT",
        linkedProductId: inactiveProduct.id,
      },
    });
    assert.equal(resBadProd.statusCode, 400);

    // Reject linking to SUSPENDED supplier
    const resBadSup = await app.inject({
      method: "POST",
      url: "/api/super-admin/supplies-banners",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: "Suspended Supplier Banner",
        desktopImageKey: "public/supplies-banners/test.png",
        bannerType: "SUPPLIER",
        linkedSupplierId: inactiveSupplier.id,
      },
    });
    assert.equal(resBadSup.statusCode, 400);
  });

  it("uploads PNG, creates ordered banners, filters active/date-range publicly, and updates/deletes cleanly", async () => {
    const resUpload = await app.inject({
      method: "POST",
      url: "/api/super-admin/supplies-banners/upload-image",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { base64Data: `data:image/png;base64,${VALID_PNG_BASE64}`, variant: "desktop" },
    });
    assert.equal(resUpload.statusCode, 201);
    const { key: desktopKey } = resUpload.json();
    assert.ok(desktopKey.startsWith("public/supplies-banners/desktop-"));

    // 1. Active product banner (order 2)
    const r1 = await app.inject({
      method: "POST",
      url: "/api/super-admin/supplies-banners",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: "Refined Oil Promo",
        subtitle: "HOT DEAL",
        desktopImageKey: desktopKey,
        bannerType: "PRODUCT",
        linkedProductId: activeProduct.id,
        ctaLabel: "Buy Oil",
        displayOrder: 2,
        isActive: true,
      },
    });
    assert.equal(r1.statusCode, 201);
    const b1 = r1.json().banner;
    createdBannerIds.push(b1.id);
    assert.equal(b1.ctaUrl, `/supplies/product/${activeProduct.id}`);

    // 2. Active category banner (order 1)
    const r2 = await app.inject({
      method: "POST",
      url: "/api/super-admin/supplies-banners",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: "Oils & Spices Festival",
        desktopImageKey: desktopKey,
        bannerType: "CATEGORY",
        linkedCategoryId: activeCategory.id,
        displayOrder: 1,
        isActive: true,
      },
    });
    assert.equal(r2.statusCode, 201);
    const b2 = r2.json().banner;
    createdBannerIds.push(b2.id);
    assert.equal(b2.ctaUrl, `/supplies/category/${activeCategory.id}`);

    // 3. Expired banner (excluded from public)
    const r3 = await app.inject({
      method: "POST",
      url: "/api/super-admin/supplies-banners",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: "Expired Campaign",
        desktopImageKey: desktopKey,
        bannerType: "GENERAL",
        ctaUrl: "/supplies",
        endsAt: new Date(Date.now() - 86400_000).toISOString(),
        isActive: true,
      },
    });
    assert.equal(r3.statusCode, 201);
    const b3 = r3.json().banner;
    createdBannerIds.push(b3.id);

    // Public list: should return b2 (order 1) then b1 (order 2), excluding expired b3
    const resPublic = await app.inject({ method: "GET", url: "/api/supplies/banners" });
    assert.equal(resPublic.statusCode, 200);
    const pubBanners = resPublic.json().banners;
    const ids = pubBanners.map((b) => b.id);
    assert.ok(ids.includes(b2.id));
    assert.ok(ids.includes(b1.id));
    assert.ok(!ids.includes(b3.id));
    assert.ok(ids.indexOf(b2.id) < ids.indexOf(b1.id));

    // Deactivate b2 -> excluded from public
    const resPatch = await app.inject({
      method: "PATCH",
      url: `/api/super-admin/supplies-banners/${b2.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isActive: false },
    });
    assert.equal(resPatch.statusCode, 200);

    const resPublic2 = await app.inject({ method: "GET", url: "/api/supplies/banners" });
    assert.ok(!resPublic2.json().banners.some((b) => b.id === b2.id));

    // Delete b1
    const resDel = await app.inject({
      method: "DELETE",
      url: `/api/super-admin/supplies-banners/${b1.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resDel.statusCode, 200);
    assert.equal(resDel.json().deleted, true);
  });
});
