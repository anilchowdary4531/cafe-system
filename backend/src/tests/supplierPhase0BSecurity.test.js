import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import bcrypt from "bcryptjs";
import prisma from "../prisma.js";
import supplierAuthRoutes from "../routes/supplierAuth.routes.js";
import supplierProductRoutes from "../routes/supplierProduct.routes.js";
import supplierProfileRoutes from "../routes/supplierProfile.routes.js";

describe("Phase 0B — Supplier Portal Security & Regression Protection", () => {
  let app;
  let store;
  let originals;

  beforeEach(async () => {
    const pwHash = await bcrypt.hash("Pass@1234", 10);
    const actualOtpHash = await bcrypt.hash("847291", 10);

    store = {
      suppliers: [
        {
          id: 1,
          email: "active@supplier.com",
          phone: "9876543210",
          passwordHash: pwHash,
          status: "ACTIVE",
          isVerified: true,
          sessionVersion: 1,
          profile: { id: 1, supplierId: 1, businessName: "Active Foods" },
          addresses: [],
        },
        {
          id: 2,
          email: "pending@supplier.com",
          phone: "9876543211",
          passwordHash: pwHash,
          status: "PENDING",
          isVerified: false,
          sessionVersion: 1,
          profile: { id: 2, supplierId: 2, businessName: "Pending Foods" },
          addresses: [],
        },
        {
          id: 3,
          email: "suspended@supplier.com",
          phone: "9876543212",
          passwordHash: pwHash,
          status: "SUSPENDED",
          isVerified: true,
          sessionVersion: 1,
          profile: { id: 3, supplierId: 3, businessName: "Suspended Foods" },
          addresses: [],
        },
      ],
      authOtps: [
        {
          id: 1,
          phone: "pending@supplier.com",
          actorType: "SUPPLIER",
          otpHash: actualOtpHash,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000),
          attempts: 0,
          lastSentAt: new Date(),
        },
      ],
      products: [
        {
          id: 101,
          supplierId: 1,
          name: "Basmati Rice",
          slug: "basmati-rice-101",
          unit: "KG",
          moq: 10,
          availability: true,
          status: "APPROVED",
          isDeleted: false,
          prices: [{ basePrice: 120, taxPercent: 5, isActive: true }],
          discounts: [],
          inventory: { id: 501, productId: 101, totalStock: 100, reservedStock: 0, availableStock: 100, lowStockAlert: 10 },
          images: [],
          category: null,
          supplier: { id: 1, profile: { businessName: "Active Foods", rating: 4.8 }, addresses: [] },
        },
        {
          id: 202,
          supplierId: 2,
          name: "Other Supplier Flour",
          slug: "other-flour-202",
          unit: "KG",
          moq: 5,
          availability: true,
          status: "APPROVED",
          isDeleted: false,
          prices: [{ basePrice: 60, taxPercent: 5, isActive: true }],
          discounts: [],
          inventory: { id: 502, productId: 202, totalStock: 50, reservedStock: 0, availableStock: 50, lowStockAlert: 5 },
          images: [],
          category: null,
          supplier: { id: 2, profile: { businessName: "Pending Foods", rating: 4.5 }, addresses: [] },
        },
      ],
    };

    originals = {
      supplierFindUnique: prisma.supplier.findUnique,
      supplierFindFirst: prisma.supplier.findFirst,
      supplierUpdate: prisma.supplier.update,
      authOtpFindFirst: prisma.authOtp.findFirst,
      authOtpUpdate: prisma.authOtp.update,
      authOtpDelete: prisma.authOtp.delete,
      supplyProductFindUnique: prisma.supplyProduct.findUnique,
      supplyProductFindFirst: prisma.supplyProduct.findFirst,
      supplyProductFindMany: prisma.supplyProduct.findMany,
      supplyInventoryFindUnique: prisma.supplyInventory.findUnique,
    };

    prisma.supplier.findUnique = async ({ where }) => {
      return store.suppliers.find((s) => (where.id ? s.id === Number(where.id) : s.email === where.email)) || null;
    };
    prisma.supplier.findFirst = async ({ where }) => {
      if (where?.OR) {
        return store.suppliers.find((s) =>
          where.OR.some((cond) => (cond.email && s.email === cond.email) || (cond.phone && s.phone === cond.phone))
        ) || null;
      }
      return store.suppliers[0] || null;
    };
    prisma.supplier.update = async ({ where, data }) => {
      const s = store.suppliers.find((x) => x.id === Number(where.id));
      if (!s) return null;
      for (const [k, v] of Object.entries(data)) {
        if (v && typeof v === "object" && v.increment !== undefined) {
          s[k] = Number(s[k] || 0) + v.increment;
        } else {
          s[k] = v;
        }
      }
      return s;
    };
    prisma.authOtp.findFirst = async ({ where }) => {
      return store.authOtps.find((o) => o.actorType === where.actorType && where.phone.in.includes(o.phone)) || null;
    };
    prisma.authOtp.update = async ({ where, data }) => {
      const o = store.authOtps.find((x) => x.id === where.id);
      if (o && data.attempts?.increment) o.attempts += data.attempts.increment;
      return o;
    };
    prisma.authOtp.delete = async ({ where }) => {
      store.authOtps = store.authOtps.filter((x) => x.id !== where.id);
    };
    prisma.supplyProduct.findUnique = async ({ where }) => {
      return store.products.find((p) => p.id === Number(where.id)) || null;
    };
    prisma.supplyProduct.findFirst = async ({ where }) => {
      return store.products.find(
        (p) =>
          p.id === Number(where.id) &&
          (where.supplierId === undefined || p.supplierId === Number(where.supplierId)) &&
          !p.isDeleted
      ) || null;
    };
    prisma.supplyProduct.findMany = async ({ where }) => {
      return store.products.filter((p) => p.supplierId === Number(where.supplierId) && !p.isDeleted);
    };
    prisma.supplyInventory.findUnique = async ({ where }) => {
      const p = store.products.find((x) => x.id === Number(where.productId));
      return p ? { ...p.inventory, product: p } : null;
    };

    app = Fastify();
    await app.register(jwt, { secret: "phase0b-test-secret" });
    await supplierAuthRoutes(app);
    await supplierProductRoutes(app);
    await supplierProfileRoutes(app);
  });

  afterEach(async () => {
    Object.assign(prisma.supplier, {
      findUnique: originals.supplierFindUnique,
      findFirst: originals.supplierFindFirst,
      update: originals.supplierUpdate,
    });
    Object.assign(prisma.authOtp, {
      findFirst: originals.authOtpFindFirst,
      update: originals.authOtpUpdate,
      delete: originals.authOtpDelete,
    });
    Object.assign(prisma.supplyProduct, {
      findUnique: originals.supplyProductFindUnique,
      findFirst: originals.supplyProductFindFirst,
      findMany: originals.supplyProductFindMany,
    });
    prisma.supplyInventory.findUnique = originals.supplyInventoryFindUnique;
    await app.close();
  });

  it("1-4: Rejects hardcoded 123456 OTP bypass, invalid OTP, expired OTP, and enforces 5-attempt lockout", async () => {
    // 123456 must fail when real OTP is 847291
    const bypassRes = await app.inject({
      method: "POST",
      url: "/auth/supplier/verify-otp",
      payload: { email: "pending@supplier.com", otp: "123456" },
    });
    assert.equal(bypassRes.statusCode, 400);

    // Invalid OTP increments attempts up to 5, then 429
    for (let i = 0; i < 4; i++) {
      const bad = await app.inject({
        method: "POST",
        url: "/auth/supplier/verify-otp",
        payload: { email: "pending@supplier.com", otp: "999999" },
      });
      assert.equal(bad.statusCode, 400);
    }
    const locked = await app.inject({
      method: "POST",
      url: "/auth/supplier/verify-otp",
      payload: { email: "pending@supplier.com", otp: "847291" },
    });
    assert.equal(locked.statusCode, 429);

    // Expired OTP
    store.authOtps[0].attempts = 0;
    store.authOtps[0].expiresAt = new Date(Date.now() - 1000);
    const expired = await app.inject({
      method: "POST",
      url: "/auth/supplier/verify-otp",
      payload: { email: "pending@supplier.com", otp: "847291" },
    });
    assert.equal(expired.statusCode, 400);
  });

  it("5-7: Enforces PENDING, SUSPENDED, and ACTIVE account lifecycle on login", async () => {
    const pendingRes = await app.inject({
      method: "POST",
      url: "/auth/supplier/login",
      payload: { email: "pending@supplier.com", password: "Pass@1234" },
    });
    assert.equal(pendingRes.statusCode, 403);

    const suspendedRes = await app.inject({
      method: "POST",
      url: "/auth/supplier/login",
      payload: { email: "suspended@supplier.com", password: "Pass@1234" },
    });
    assert.equal(suspendedRes.statusCode, 403);

    const activeRes = await app.inject({
      method: "POST",
      url: "/auth/supplier/login",
      payload: { email: "active@supplier.com", password: "Pass@1234" },
    });
    assert.equal(activeRes.statusCode, 200);
    assert.ok(activeRes.json().token);
    assert.ok(activeRes.json().refreshToken);
  });

  it("8-11: Validates refresh tokens, requires auth on logout, and invalidates sessionVersion", async () => {
    const loginRes = await app.inject({
      method: "POST",
      url: "/auth/supplier/login",
      payload: { email: "active@supplier.com", password: "Pass@1234" },
    });
    const { token, refreshToken } = loginRes.json();

    // Refresh token cannot be used as access token
    const refreshAsAccess = await app.inject({
      method: "GET",
      url: "/supplier/products",
      headers: { authorization: `Bearer ${refreshToken}` },
    });
    assert.equal(refreshAsAccess.statusCode, 401);

    // Unauthenticated logout rejected
    const unauthLogout = await app.inject({
      method: "POST",
      url: "/auth/supplier/logout",
      payload: { supplierId: 1 },
    });
    assert.equal(unauthLogout.statusCode, 401);

    // Authenticated logout increments sessionVersion
    const authLogout = await app.inject({
      method: "POST",
      url: "/auth/supplier/logout",
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(authLogout.statusCode, 200);

    // Old access token and old refresh token are now rejected
    const staleAccess = await app.inject({
      method: "GET",
      url: "/supplier/products",
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(staleAccess.statusCode, 401);

    const staleRefresh = await app.inject({
      method: "POST",
      url: "/auth/supplier/refresh",
      payload: { refreshToken },
    });
    assert.equal(staleRefresh.statusCode, 401);
  });

  it("12-16: Enforces cross-supplier ownership and rejects STAFF, OWNER, CUSTOMER; allows SUPER_ADMIN", async () => {
    const supplier1Token = app.jwt.sign({ supplierId: 1, role: "SUPPLIER", sessionVersion: 1 });
    const ownerToken = app.jwt.sign({ id: 10, role: "OWNER", restaurantId: 1 });
    const staffToken = app.jwt.sign({ id: 11, role: "STAFF", restaurantId: 1 });
    const customerToken = app.jwt.sign({ id: 50, role: "CUSTOMER", type: "customer" });
    const superAdminToken = app.jwt.sign({ id: 99, role: "SUPER_ADMIN" });

    // Cross-supplier read/update/stock blocked
    const crossRead = await app.inject({
      method: "GET",
      url: "/supplier/products/202",
      headers: { authorization: `Bearer ${supplier1Token}` },
    });
    assert.equal(crossRead.statusCode, 404);

    const crossUpdate = await app.inject({
      method: "PUT",
      url: "/supplier/products/202",
      headers: { authorization: `Bearer ${supplier1Token}` },
      payload: { name: "Tampered" },
    });
    assert.equal(crossUpdate.statusCode, 404);

    const crossStock = await app.inject({
      method: "POST",
      url: "/supplier/products/202/stock",
      headers: { authorization: `Bearer ${supplier1Token}` },
      payload: { quantity: 10 },
    });
    assert.equal(crossStock.statusCode, 404);

    // Non-supplier roles rejected
    for (const badToken of [ownerToken, staffToken, customerToken]) {
      const prodRes = await app.inject({
        method: "GET",
        url: "/supplier/products",
        headers: { authorization: `Bearer ${badToken}` },
      });
      assert.equal(prodRes.statusCode, 403);

      const profRes = await app.inject({
        method: "GET",
        url: "/suppliers/me",
        headers: { authorization: `Bearer ${badToken}` },
      });
      assert.equal(profRes.statusCode, 403);
    }

    // Super Admin allowed with explicit supplierId
    const adminRes = await app.inject({
      method: "GET",
      url: "/supplier/products?supplierId=1",
      headers: { authorization: `Bearer ${superAdminToken}` },
    });
    assert.equal(adminRes.statusCode, 200);
    assert.equal(adminRes.json().products.length, 1);
  });
});
