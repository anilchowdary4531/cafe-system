import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import bcrypt from "bcryptjs";
import prisma from "../prisma.js";
import shopRoutes from "../routes/shop.routes.js";
import superAdminShopRoutes from "../routes/superAdminShop.routes.js";
import partnerRoutes from "../routes/partner.routes.js";

const VALID_PNG_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
]);

function buildMultipartPayload(fieldName, filename, mimeType, buffer) {
  const boundary = "----TiffzyPhase1BBoundary";
  const header = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    boundary,
    payload: Buffer.concat([header, buffer, footer]),
  };
}

describe("Phase 1B — Retail Shop Registration, KYC & Super Admin Approval (PostgreSQL)", () => {
  let app;
  let adminUser;
  let adminToken;
  let otherUser;
  let otherUserToken;
  let supplier;
  let supplierToken;
  let groceryCategoryId;
  let createdShopId;
  let secondShopId;
  let uploadedDocId;
  let merchantToken;

  before(async () => {
    app = Fastify();
    await app.register(jwt, { secret: process.env.JWT_SECRET || "phase1b-test-secret" });
    await app.register(multipart, { limits: { fileSize: 12 * 1024 * 1024 } });
    await shopRoutes(app);
    await superAdminShopRoutes(app);
    await partnerRoutes(app);

    const passwordHash = await bcrypt.hash("TestPass@123", 10);
    adminUser = await prisma.user.create({
      data: {
        name: "Phase1B Super Admin",
        email: `phase1b-admin-${Date.now()}@tiffzy.test`,
        password: passwordHash,
        role: "SUPER_ADMIN",
        isActive: true,
        sessionVersion: 1,
      },
    });
    adminToken = app.jwt.sign({
      id: adminUser.id,
      role: "SUPER_ADMIN",
      sessionVersion: adminUser.sessionVersion,
    });

    otherUser = await prisma.user.create({
      data: {
        name: "Other Merchant",
        email: `phase1b-other-${Date.now()}@tiffzy.test`,
        password: passwordHash,
        role: "MERCHANT",
        isActive: true,
        sessionVersion: 1,
      },
    });
    otherUserToken = app.jwt.sign({
      id: otherUser.id,
      role: "MERCHANT",
      sessionVersion: otherUser.sessionVersion,
    });

    supplier = await prisma.supplier.create({
      data: {
        phone: `998877${Math.floor(1000 + Math.random() * 9000)}`,
        email: `phase1b-supplier-${Date.now()}@tiffzy.test`,
        passwordHash,
        status: "ACTIVE",
        isVerified: true,
        sessionVersion: 1,
      },
    });
    supplierToken = app.jwt.sign({
      supplierId: supplier.id,
      role: "SUPPLIER",
      sessionVersion: supplier.sessionVersion,
    });
  });

  after(async () => {
    await prisma.shopApprovalLog.deleteMany({
      where: { shopId: { in: [createdShopId, secondShopId].filter(Boolean) } },
    });
    await prisma.shopDocument.deleteMany({
      where: { shopId: { in: [createdShopId, secondShopId].filter(Boolean) } },
    });
    await prisma.shopAddress.deleteMany({
      where: { shopId: { in: [createdShopId, secondShopId].filter(Boolean) } },
    });
    await prisma.merchantShop.deleteMany({
      where: { id: { in: [createdShopId, secondShopId].filter(Boolean) } },
    });
    await prisma.user.deleteMany({
      where: {
        email: { contains: "phase1b-" },
      },
    });
    if (supplier?.id) {
      await prisma.supplier.delete({ where: { id: supplier.id } }).catch(() => {});
    }
    await app.close();
  });

  it("lists seeded shop categories", async () => {
    const res = await app.inject({ method: "GET", url: "/api/shop/categories" });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.ok(Array.isArray(body.categories));
    assert.ok(body.categories.length >= 5);
    const generalStore = body.categories.find((c) => c.slug === "general-store");
    assert.ok(generalStore);
    groceryCategoryId = generalStore.id;
  });

  it("validates OTP, rejects bad document magic bytes, and uploads valid PNG KYC document", async () => {
    const phone = `98765${Math.floor(10000 + Math.random() * 89999)}`;
    const email = `phase1b-merchant-${Date.now()}@tiffzy.test`;

    const sendRes = await app.inject({
      method: "POST",
      url: "/api/shop/auth/send-otp",
      payload: { phone, email },
    });
    assert.equal(sendRes.statusCode, 200);
    const otpCode = sendRes.json().otpDebug;
    assert.ok(otpCode);

    const badVerify = await app.inject({
      method: "POST",
      url: "/api/shop/auth/verify-otp",
      payload: { phone, email, otp: "000000" },
    });
    assert.equal(badVerify.statusCode, 401);

    const verifyRes = await app.inject({
      method: "POST",
      url: "/api/shop/auth/verify-otp",
      payload: { phone, email, otp: otpCode },
    });
    assert.equal(verifyRes.statusCode, 200);
    const { registrationToken } = verifyRes.json();
    assert.ok(registrationToken);

    // Reject SVG / spoofed content
    const badFile = buildMultipartPayload("file", "evil.png", "image/png", Buffer.from("<svg><script>alert(1)</script></svg>"));
    const badUpload = await app.inject({
      method: "POST",
      url: "/api/shop/documents/upload?docType=OWNER_ID",
      headers: {
        authorization: `Bearer ${registrationToken}`,
        "content-type": `multipart/form-data; boundary=${badFile.boundary}`,
      },
      payload: badFile.payload,
    });
    assert.equal(badUpload.statusCode, 400);

    // Upload valid PNG
    const validFile = buildMultipartPayload("file", "owner-id.png", "image/png", VALID_PNG_BUFFER);
    const okUpload = await app.inject({
      method: "POST",
      url: "/api/shop/documents/upload?docType=OWNER_ID",
      headers: {
        authorization: `Bearer ${registrationToken}`,
        "content-type": `multipart/form-data; boundary=${validFile.boundary}`,
      },
      payload: validFile.payload,
    });
    assert.equal(okUpload.statusCode, 201);
    const docMeta = okUpload.json().document;
    assert.equal(docMeta.docType, "OWNER_ID");

    // Reject invalid coordinates
    const badCoordRes = await app.inject({
      method: "POST",
      url: "/api/shop/register",
      headers: { authorization: `Bearer ${registrationToken}` },
      payload: {
        ownerName: "Ramesh Shopkeeper",
        password: "Password@123",
        shopName: "Ramesh Kirana",
        categoryId: groceryCategoryId,
        contactPhone: phone,
        contactEmail: email,
        address: {
          addressLine1: "12 MG Road",
          city: "Hyderabad",
          state: "Telangana",
          pincode: "500001",
          latitude: 200,
          longitude: 78.48,
        },
        documents: [docMeta],
        clientRequestId: `req-bad-${Date.now()}`,
      },
    });
    assert.equal(badCoordRes.statusCode, 400);

    // Successful idempotent registration
    const clientRequestId = `req-ok-${Date.now()}`;
    const regPayload = {
      ownerName: "Ramesh Shopkeeper",
      password: "Password@123",
      shopName: "Ramesh Kirana Store",
      categoryId: groceryCategoryId,
      contactPhone: phone,
      contactEmail: email,
      address: {
        addressLine1: "12 MG Road",
        city: "Hyderabad",
        state: "Telangana",
        pincode: "500001",
        latitude: 17.385,
        longitude: 78.4867,
      },
      documents: [docMeta],
      clientRequestId,
    };

    const regRes = await app.inject({
      method: "POST",
      url: "/api/shop/register",
      headers: { authorization: `Bearer ${registrationToken}` },
      payload: regPayload,
    });
    assert.equal(regRes.statusCode, 201);
    const regBody = regRes.json();
    assert.equal(regBody.shop.approvalStatus, "PENDING_APPROVAL");
    assert.ok(regBody.session?.token);
    createdShopId = regBody.shop.id;
    uploadedDocId = regBody.shop.documents[0].id;
    merchantToken = regBody.session.token;

    // Duplicate idempotent retry returns existing shop without creating a second record
    const dupRes = await app.inject({
      method: "POST",
      url: "/api/shop/register",
      headers: { authorization: `Bearer ${registrationToken}` },
      payload: regPayload,
    });
    assert.equal(dupRes.statusCode, 200);
    assert.equal(dupRes.json().deduplicated, true);
    assert.equal(dupRes.json().shop.id, createdShopId);
  });

  it("enforces ownership, private document access, and Super Admin approval lifecycle with partner capabilities", async () => {
    // Pending merchant does NOT have RETAIL_SHOP capability yet
    const capPending = await app.inject({
      method: "GET",
      url: "/partner/capabilities",
      headers: { authorization: `Bearer ${merchantToken}` },
    });
    assert.equal(capPending.statusCode, 200);
    assert.deepEqual(capPending.json().authorizedModes, []);

    // Cross-owner access rejected
    const crossShop = await app.inject({
      method: "GET",
      url: `/api/shop/${createdShopId}`,
      headers: { authorization: `Bearer ${otherUserToken}` },
    });
    assert.equal(crossShop.statusCode, 403);

    const crossDoc = await app.inject({
      method: "GET",
      url: `/api/shop/documents/${uploadedDocId}`,
      headers: { authorization: `Bearer ${otherUserToken}` },
    });
    assert.equal(crossDoc.statusCode, 403);

    // Ordinary merchant or supplier cannot call Super Admin review
    const unauthAdmin = await app.inject({
      method: "POST",
      url: `/super-admin/shops/${createdShopId}/review`,
      headers: { authorization: `Bearer ${supplierToken}` },
      payload: { action: "APPROVE" },
    });
    assert.equal(unauthAdmin.statusCode, 403);

    // Super Admin can view private KYC document
    const adminDoc = await app.inject({
      method: "GET",
      url: `/api/shop/documents/${uploadedDocId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminDoc.statusCode, 200);

    // Reject without reason fails
    const badReject = await app.inject({
      method: "POST",
      url: `/super-admin/shops/${createdShopId}/review`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { action: "REJECT" },
    });
    assert.equal(badReject.statusCode, 400);

    // Super Admin approves shop
    const approveRes = await app.inject({
      method: "POST",
      url: `/super-admin/shops/${createdShopId}/review`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { action: "APPROVE", reason: "Verified KYC" },
    });
    assert.equal(approveRes.statusCode, 200);
    assert.equal(approveRes.json().shop.approvalStatus, "APPROVED");

    // Merchant now has RETAIL_SHOP capability
    const capApproved = await app.inject({
      method: "GET",
      url: "/partner/capabilities",
      headers: { authorization: `Bearer ${merchantToken}` },
    });
    assert.equal(capApproved.statusCode, 200);
    assert.deepEqual(capApproved.json().authorizedModes, ["RETAIL_SHOP"]);

    // Suspend revokes RETAIL_SHOP capability
    const suspendRes = await app.inject({
      method: "POST",
      url: `/super-admin/shops/${createdShopId}/review`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { action: "SUSPEND", reason: "Policy check" },
    });
    assert.equal(suspendRes.statusCode, 200);
    const capSuspended = await app.inject({
      method: "GET",
      url: "/partner/capabilities",
      headers: { authorization: `Bearer ${merchantToken}` },
    });
    assert.deepEqual(capSuspended.json().authorizedModes, []);

    // Existing supplier can register a retail shop and get both modes once approved
    const supReg = await app.inject({
      method: "POST",
      url: "/api/shop/register",
      headers: { authorization: `Bearer ${supplierToken}` },
      payload: {
        ownerName: "Phase1B Wholesale Supplier",
        shopName: "Supplier Retail Outlet",
        categoryId: groceryCategoryId,
        contactPhone: supplier.phone,
        contactEmail: supplier.email,
        address: {
          addressLine1: "99 Market St",
          city: "Hyderabad",
          state: "Telangana",
          pincode: "500002",
          latitude: 17.4,
          longitude: 78.49,
        },
        documents: [
          {
            docType: "OWNER_ID",
            fileName: "id.png",
            storageKey: "shop-kyc-private/test/id.png",
            mimeType: "image/png",
            fileSize: 100,
          },
        ],
        clientRequestId: `sup-shop-${Date.now()}`,
      },
    });
    assert.equal(supReg.statusCode, 201);
    secondShopId = supReg.json().shop.id;

    // Before approval: supplier still only has WHOLESALE_SUPPLIER
    const supCapBefore = await app.inject({
      method: "GET",
      url: "/partner/capabilities",
      headers: { authorization: `Bearer ${supplierToken}` },
    });
    assert.deepEqual(supCapBefore.json().authorizedModes, ["WHOLESALE_SUPPLIER"]);

    await app.inject({
      method: "POST",
      url: `/super-admin/shops/${secondShopId}/review`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { action: "APPROVE" },
    });

    const supCapAfter = await app.inject({
      method: "GET",
      url: "/partner/capabilities",
      headers: { authorization: `Bearer ${supplierToken}` },
    });
    assert.deepEqual(supCapAfter.json().authorizedModes, ["WHOLESALE_SUPPLIER", "RETAIL_SHOP"]);
  });
});
