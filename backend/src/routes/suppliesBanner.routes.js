import authorizeRoles from "../middleware/rbacGuard.js";
import {
  createSuppliesBanner,
  deleteSuppliesBanner,
  listActivePublicSuppliesBanners,
  listAllSuppliesBanners,
  updateSuppliesBanner,
  uploadBannerImageBuffer,
} from "../services/suppliesBannerService.js";

function handleError(reply, err, fallback = "Banner request failed") {
  const status = Number(err?.statusCode || err?.status || 500);
  if (status >= 500) console.error("[suppliesBannerRoutes]", err);
  return reply.code(status).send({
    error: status === 401 ? "Unauthorized" : status === 403 ? "Forbidden" : "Error",
    message: err?.message || fallback,
  });
}

export default async function suppliesBannerRoutes(app) {
  const authAdmin = authorizeRoles("SUPER_ADMIN");

  // Public active banners for /supplies homepage
  app.get("/api/supplies/banners", async (_req, reply) => {
    try {
      const banners = await listActivePublicSuppliesBanners();
      return reply.code(200).send({ banners });
    } catch (err) {
      return handleError(reply, err, "Failed to load supplies banners");
    }
  });

  // Super Admin CRUD
  app.get("/api/super-admin/supplies-banners", { preHandler: [authAdmin] }, async (_req, reply) => {
    try {
      const banners = await listAllSuppliesBanners();
      return reply.code(200).send({ banners });
    } catch (err) {
      return handleError(reply, err, "Failed to load supplies banners");
    }
  });

  app.post(
    "/api/super-admin/supplies-banners/upload-image",
    { preHandler: [authAdmin] },
    async (req, reply) => {
      try {
        let buffer = null;
        let variant = "desktop";

        if (typeof req.isMultipart === "function" && req.isMultipart()) {
          const part = await req.file();
          if (!part) {
            return reply.code(400).send({ error: "Error", message: "Image file is required" });
          }
          buffer = await part.toBuffer();
          variant = req.query?.variant === "mobile" ? "mobile" : "desktop";
        } else {
          const { base64Data, variant: bodyVariant } = req.body || {};
          if (!base64Data) {
            return reply.code(400).send({ error: "Error", message: "Image file data is required" });
          }
          const raw = String(base64Data).includes(",")
            ? String(base64Data).split(",")[1]
            : String(base64Data);
          buffer = Buffer.from(raw, "base64");
          variant = bodyVariant === "mobile" ? "mobile" : "desktop";
        }

        const uploaded = await uploadBannerImageBuffer({ buffer, variant });
        return reply.code(201).send(uploaded);
      } catch (err) {
        return handleError(reply, err, "Failed to upload banner image");
      }
    }
  );

  app.post("/api/super-admin/supplies-banners", { preHandler: [authAdmin] }, async (req, reply) => {
    try {
      const banner = await createSuppliesBanner(req.body || {}, req.user, req);
      return reply.code(201).send({ banner });
    } catch (err) {
      return handleError(reply, err, "Failed to create supplies banner");
    }
  });

  app.patch(
    "/api/super-admin/supplies-banners/:id",
    { preHandler: [authAdmin] },
    async (req, reply) => {
      try {
        const banner = await updateSuppliesBanner(req.params.id, req.body || {}, req.user, req);
        return reply.code(200).send({ banner });
      } catch (err) {
        return handleError(reply, err, "Failed to update supplies banner");
      }
    }
  );

  app.delete(
    "/api/super-admin/supplies-banners/:id",
    { preHandler: [authAdmin] },
    async (req, reply) => {
      try {
        const res = await deleteSuppliesBanner(req.params.id, req.user, req);
        return reply.code(200).send(res);
      } catch (err) {
        return handleError(reply, err, "Failed to delete supplies banner");
      }
    }
  );
}
