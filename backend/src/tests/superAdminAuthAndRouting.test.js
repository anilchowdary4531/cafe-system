import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import Fastify from "fastify";
import fastifyJwt from "@fastify/jwt";
import publicRoutes from "../routes/public.js";
import {
  resolveStaffRedirectPath,
  getEffectiveStaffRole,
  buildStaffLoginPayload,
} from "../services/staffSessionService.js";

test("resolveStaffRedirectPath and getEffectiveStaffRole identify SUPER_ADMIN and route to /super-admin", () => {
  assert.equal(resolveStaffRedirectPath("SUPER_ADMIN"), "/super-admin");
  assert.equal(getEffectiveStaffRole({ role: "SUPER_ADMIN", designation: null }), "SUPER_ADMIN");
  const { userPayload, effectiveRole } = buildStaffLoginPayload({
    user: { id: 1, email: "super@tiffzy.com", role: "SUPER_ADMIN", restaurantId: null },
  });
  assert.equal(effectiveRole, "SUPER_ADMIN");
  assert.equal(userPayload.role, "SUPER_ADMIN");
});

test("POST /login for SUPER_ADMIN returns SUPER_ADMIN role and /super-admin redirectPath", async () => {
  const passwordHash = await bcrypt.hash("secret123", 4);
  const superUser = {
    id: 99,
    name: "Platform Super Admin",
    email: "super@tiffzy.com",
    role: "SUPER_ADMIN",
    designation: null,
    restaurantId: null,
    branchId: null,
    password: passwordHash,
    isActive: true,
    mustChangePassword: false,
    staffSessionVersion: 1,
    restaurant: null,
    staffAccess: null,
  };
  const mockPrisma = {
    user: {
      findFirst: async () => superUser,
      findUnique: async () => superUser,
      update: async () => ({}),
    },
    auditLog: { create: async () => ({}) },
  };

  const app = Fastify();
  await app.register(fastifyJwt, { secret: "test-secret" });
  await publicRoutes(app, { prisma: mockPrisma });

  const res = await app.inject({
    method: "POST",
    url: "/login",
    payload: { email: "super@tiffzy.com", password: "secret123" },
  });

  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.user.role, "SUPER_ADMIN");
  assert.equal(body.redirectPath, "/super-admin");

  const decoded = app.jwt.decode(body.token);
  assert.equal(decoded.role, "SUPER_ADMIN");

  await app.close();
});
