import prisma from "../prisma.js";
import { requireStaffJwt } from "../services/staffAuthService.js";
import {
  createShopCategory,
  getOwnedShopById,
  listShopApplicationsAdmin,
  listShopCategories,
  reviewShopApplicationAdmin,
} from "../services/shopOnboardingService.js";

function handleAdminShopError(reply, err, fallback = "Request failed") {
  const status = Number(err?.statusCode || err?.status || 500);
  if (status >= 500) console.error("[superAdminShopRoutes]", err);
  return reply.code(status).send({
    message: err?.message || fallback,
    ...(err?.code ? { code: err.code } : {}),
  });
}

export default async function superAdminShopRoutes(app) {
  const requireSuperAdmin = async (req, reply) => {
    const actor = await requireStaffJwt(req, reply, { prisma, allowedRoles: ["SUPER_ADMIN"] });
    if (!actor) return reply;
    req.staffActor = actor;
    return null;
  };

  app.get("/super-admin/shops", { preHandler: requireSuperAdmin }, async (req, reply) => {
    try {
      const data = await listShopApplicationsAdmin(req.query || {});
      return data;
    } catch (err) {
      return handleAdminShopError(reply, err, "Failed to fetch shop applications");
    }
  });

  app.get("/super-admin/shops/categories", { preHandler: requireSuperAdmin }, async (_req, reply) => {
    try {
      const categories = await listShopCategories(prisma, { includeInactive: true });
      return { categories };
    } catch (err) {
      return handleAdminShopError(reply, err, "Failed to fetch shop categories");
    }
  });

  app.post("/super-admin/shops/categories", { preHandler: requireSuperAdmin }, async (req, reply) => {
    try {
      const category = await createShopCategory(prisma, req.body || {});
      return reply.code(201).send({ category });
    } catch (err) {
      return handleAdminShopError(reply, err, "Failed to create shop category");
    }
  });

  app.get("/super-admin/shops/:shopId", { preHandler: requireSuperAdmin }, async (req, reply) => {
    try {
      const shop = await getOwnedShopById(req.params.shopId, req.staffActor);
      return { shop };
    } catch (err) {
      return handleAdminShopError(reply, err, "Failed to fetch shop details");
    }
  });

  app.post("/super-admin/shops/:shopId/review", { preHandler: requireSuperAdmin }, async (req, reply) => {
    try {
      const shop = await reviewShopApplicationAdmin({
        shopId: req.params.shopId,
        adminUser: req.staffActor,
        action: req.body?.action,
        reason: req.body?.reason,
      });
      return { shop };
    } catch (err) {
      return handleAdminShopError(reply, err, "Failed to review shop application");
    }
  });
}
