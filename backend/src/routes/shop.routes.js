import prisma from "../prisma.js";
import rateLimiter from "../middleware/rateLimiter.js";
import { issueStaffSession } from "../services/staffSessionService.js";
import {
  createShopApplication,
  getMyShops,
  getOwnedShopById,
  listShopCategories,
  requestShopRegistrationOtp,
  verifyShopRegistrationOtp,
} from "../services/shopOnboardingService.js";
import { readShopDocumentStream, saveShopDocumentBuffer } from "../services/shopDocumentService.js";

function handleShopError(reply, err, fallback = "Request failed") {
  const status = Number(err?.statusCode || err?.status || 500);
  if (status >= 500) console.error("[shopRoutes]", err);
  return reply.code(status).send({
    error: status === 401 ? "Unauthorized" : status === 403 ? "Forbidden" : "Error",
    message: err?.message || fallback,
    ...(err?.code ? { code: err.code } : {}),
  });
}

export default async function shopRoutes(app) {
  // Public / Partner: Centralized Retail Shop Categories
  const categoriesHandler = async (_req, reply) => {
    try {
      const categories = await listShopCategories(prisma);
      return reply.code(200).send({ categories });
    } catch (err) {
      return handleShopError(reply, err, "Failed to load shop categories");
    }
  };
  app.get("/shop/categories", categoriesHandler);
  app.get("/api/shop/categories", categoriesHandler);

  // Shop Registration OTP (reuses AuthOtp with actorType: SHOP_REGISTRATION)
  const sendOtpHandler = async (req, reply) => {
    try {
      const res = await requestShopRegistrationOtp(req.body || {});
      return reply.code(200).send(res);
    } catch (err) {
      return handleShopError(reply, err, "Failed to send OTP");
    }
  };
  app.post("/shop/auth/send-otp", { preHandler: [rateLimiter] }, sendOtpHandler);
  app.post("/api/shop/auth/send-otp", { preHandler: [rateLimiter] }, sendOtpHandler);

  const verifyOtpHandler = async (req, reply) => {
    try {
      const verified = await verifyShopRegistrationOtp(req.body || {});
      const registrationToken = app.jwt.sign(
        {
          purpose: "SHOP_REGISTRATION",
          email: verified.email,
          phone: verified.phone,
        },
        { expiresIn: "30m" }
      );
      return reply.code(200).send({
        ...verified,
        registrationToken,
      });
    } catch (err) {
      return handleShopError(reply, err, "Failed to verify OTP");
    }
  };
  app.post("/shop/auth/verify-otp", { preHandler: [rateLimiter] }, verifyOtpHandler);
  app.post("/api/shop/auth/verify-otp", { preHandler: [rateLimiter] }, verifyOtpHandler);

  // Private KYC Document Upload (requires SUPPLIER, MERCHANT, or SHOP_REGISTRATION token)
  const uploadDocHandler = async (req, reply) => {
    try {
      await req.jwtVerify();
    } catch {
      return reply.code(401).send({ error: "Unauthorized", message: "Authentication required" });
    }

    try {
      const role = String(req.user?.role || "").toUpperCase();
      const purpose = req.user?.purpose;
      if (role !== "SUPPLIER" && role !== "MERCHANT" && purpose !== "SHOP_REGISTRATION") {
        return reply.code(403).send({ error: "Forbidden", message: "Not authorized to upload shop documents" });
      }

      const file = await req.file();
      if (!file) return reply.code(400).send({ message: "Document file is required" });

      const docType = req.query?.docType || file.fields?.docType?.value || "OTHER";
      const ownerKey =
        role === "SUPPLIER"
          ? `sup_${req.user.supplierId}`
          : role === "MERCHANT"
          ? `usr_${req.user.id}`
          : `reg_${String(req.user.phone || "anon").replace(/\D/g, "")}`;

      const buffer = await file.toBuffer();
      const saved = await saveShopDocumentBuffer({
        ownerKey,
        docType,
        fileName: file.filename,
        buffer,
        declaredMimeType: file.mimetype,
      });

      return reply.code(201).send({ document: saved });
    } catch (err) {
      return handleShopError(reply, err, "Failed to upload document");
    }
  };
  app.post("/shop/documents/upload", uploadDocHandler);
  app.post("/api/shop/documents/upload", uploadDocHandler);

  // Private KYC Document Viewer (strictly owner or SUPER_ADMIN — NEVER public)
  const viewDocHandler = async (req, reply) => {
    try {
      await req.jwtVerify();
    } catch {
      return reply.code(401).send({ error: "Unauthorized", message: "Authentication required" });
    }

    try {
      const docId = Number(req.params.documentId);
      const doc = await prisma.shopDocument.findUnique({
        where: { id: docId },
        include: {
          shop: { select: { id: true, ownerSupplierId: true, ownerUserId: true } },
        },
      });
      if (!doc || !doc.shop) {
        return reply.code(404).send({ message: "Document not found" });
      }

      const role = String(req.user?.role || "").toUpperCase();
      const isSuperAdmin = role === "SUPER_ADMIN";
      const isOwnerSupplier = role === "SUPPLIER" && doc.shop.ownerSupplierId === Number(req.user?.supplierId);
      const isOwnerUser = role === "MERCHANT" && doc.shop.ownerUserId === Number(req.user?.id);

      if (!isSuperAdmin && !isOwnerSupplier && !isOwnerUser) {
        return reply.code(403).send({ message: "Access denied to private shop document" });
      }

      const stream = await readShopDocumentStream(doc.storageKey);
      if (!stream) return reply.code(404).send({ message: "Document file not found" });

      reply.header("Content-Type", doc.mimeType || "application/octet-stream");
      reply.header("Content-Disposition", `inline; filename="${doc.fileName}"`);
      reply.header("Cache-Control", "private, no-store");
      return reply.send(stream);
    } catch (err) {
      return handleShopError(reply, err, "Failed to load document");
    }
  };
  app.get("/shop/documents/:documentId", viewDocHandler);
  app.get("/api/shop/documents/:documentId", viewDocHandler);

  // Register & Submit Shop Application
  const registerShopHandler = async (req, reply) => {
    try {
      await req.jwtVerify();
    } catch {
      return reply.code(401).send({ error: "Unauthorized", message: "Authentication required" });
    }

    try {
      const result = await createShopApplication({
        jwtUser: req.user,
        payload: req.body || {},
      });

      let sessionPayload = null;
      if (result.createdUser) {
        const session = await issueStaffSession({
          prisma,
          app,
          user: result.createdUser,
          effectiveRole: "MERCHANT",
        });
        sessionPayload = {
          token: session.token,
          refreshToken: session.refreshToken,
          user: {
            id: result.createdUser.id,
            name: result.createdUser.name,
            email: result.createdUser.email,
            phone: result.createdUser.phone,
            role: "MERCHANT",
          },
        };
      }

      return reply.code(result.deduplicated ? 200 : 201).send({
        shop: result.shop,
        deduplicated: result.deduplicated,
        ...(sessionPayload ? { session: sessionPayload } : {}),
      });
    } catch (err) {
      return handleShopError(reply, err, "Failed to register retail shop");
    }
  };
  app.post("/shop/register", registerShopHandler);
  app.post("/api/shop/register", registerShopHandler);

  // Owner's Shop Applications
  const myShopsHandler = async (req, reply) => {
    try {
      await req.jwtVerify();
    } catch {
      return reply.code(401).send({ error: "Unauthorized", message: "Authentication required" });
    }

    try {
      const shops = await getMyShops(req.user);
      return reply.code(200).send({ shops });
    } catch (err) {
      return handleShopError(reply, err, "Failed to fetch shops");
    }
  };
  app.get("/shop/my-shops", myShopsHandler);
  app.get("/api/shop/my-shops", myShopsHandler);

  const getShopHandler = async (req, reply) => {
    try {
      await req.jwtVerify();
    } catch {
      return reply.code(401).send({ error: "Unauthorized", message: "Authentication required" });
    }

    try {
      const shop = await getOwnedShopById(req.params.shopId, req.user);
      return reply.code(200).send({ shop });
    } catch (err) {
      return handleShopError(reply, err, "Failed to fetch shop details");
    }
  };
  app.get("/shop/:shopId", getShopHandler);
  app.get("/api/shop/:shopId", getShopHandler);
}
