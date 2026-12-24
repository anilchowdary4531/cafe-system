import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import prisma from "../prisma.js";
import partnerRoutes, { BUSINESS_MODES } from "../routes/partner.routes.js";

describe("Phase 1A — Partner Portal Capabilities & Access Control", () => {
  let app;
  let originals;

  beforeEach(async () => {
    originals = {
      supplierFindUnique: prisma.supplier.findUnique,
      userFindUnique: prisma.user.findUnique,
    };

    prisma.supplier.findUnique = async ({ where }) => {
      if (Number(where.id) === 1) {
        return { id: 1, status: "ACTIVE", isVerified: true, sessionVersion: 2 };
      }
      if (Number(where.id) === 2) {
        return { id: 2, status: "PENDING", isVerified: false, sessionVersion: 1 };
      }
      return null;
    };

    prisma.user.findUnique = async ({ where }) => {
      if (Number(where.id) === 99) {
        return { id: 99, role: "SUPER_ADMIN", isActive: true, sessionVersion: 1 };
      }
      return null;
    };

    app = Fastify();
    await app.register(jwt, { secret: "phase1a-test-secret" });
    await partnerRoutes(app);
  });

  afterEach(async () => {
    prisma.supplier.findUnique = originals.supplierFindUnique;
    prisma.user.findUnique = originals.userFindUnique;
    await app.close();
  });

  it("rejects missing, invalid, and refresh tokens with 401", async () => {
    const noAuth = await app.inject({ method: "GET", url: "/partner/capabilities" });
    assert.equal(noAuth.statusCode, 401);

    const refreshToken = app.jwt.sign({ supplierId: 1, role: "SUPPLIER", isRefresh: true });
    const refreshRes = await app.inject({
      method: "GET",
      url: "/partner/capabilities",
      headers: { authorization: `Bearer ${refreshToken}` },
    });
    assert.equal(refreshRes.statusCode, 401);
  });

  it("grants only WHOLESALE_SUPPLIER (never RETAIL_SHOP) to active SUPPLIER accounts", async () => {
    const token = app.jwt.sign({ supplierId: 1, role: "SUPPLIER", sessionVersion: 2 });
    const res = await app.inject({
      method: "GET",
      url: "/partner/capabilities",
      headers: { authorization: `Bearer ${token}` },
    });

    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.identityType, "SUPPLIER");
    assert.equal(body.supplierId, 1);
    assert.deepEqual(body.authorizedModes, [BUSINESS_MODES.WHOLESALE_SUPPLIER]);
    assert.equal(body.defaultMode, BUSINESS_MODES.WHOLESALE_SUPPLIER);
  });

  it("rejects stale sessionVersion, pending suppliers, customers, and restaurant staff", async () => {
    const staleToken = app.jwt.sign({ supplierId: 1, role: "SUPPLIER", sessionVersion: 1 });
    assert.equal(
      (await app.inject({ method: "GET", url: "/partner/capabilities", headers: { authorization: `Bearer ${staleToken}` } })).statusCode,
      401
    );

    const pendingToken = app.jwt.sign({ supplierId: 2, role: "SUPPLIER", sessionVersion: 1 });
    assert.equal(
      (await app.inject({ method: "GET", url: "/partner/capabilities", headers: { authorization: `Bearer ${pendingToken}` } })).statusCode,
      403
    );

    const customerToken = app.jwt.sign({ type: "customer", customerAccountId: 5, phone: "9876543210" });
    assert.equal(
      (await app.inject({ method: "GET", url: "/partner/capabilities", headers: { authorization: `Bearer ${customerToken}` } })).statusCode,
      403
    );

    const ownerToken = app.jwt.sign({ id: 10, role: "OWNER", restaurantId: 1 });
    assert.equal(
      (await app.inject({ method: "GET", url: "/partner/capabilities", headers: { authorization: `Bearer ${ownerToken}` } })).statusCode,
      403
    );
  });

  it("allows SUPER_ADMIN to resolve partner capabilities", async () => {
    const adminToken = app.jwt.sign({ id: 99, role: "SUPER_ADMIN" });
    const res = await app.inject({
      method: "GET",
      url: "/api/partner/capabilities",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().identityType, "SUPER_ADMIN");
  });
});
