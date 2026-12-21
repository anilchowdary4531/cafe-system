import { requireCustomerPhoneFromJwt } from "../services/customerProfileService.js";
import { requireStaffJwt } from "../services/staffAuthService.js";
import {
  MAX_REVIEW_PHOTOS_PER_REVIEW,
  readReviewPhotoStream,
  saveReviewPhotoBuffer,
} from "../services/reviewPhotoService.js";
import {
  editReview,
  getCustomerReviewHistory,
  getMenuItemReviews,
  getOrderReviewEligibility,
  getRestaurantOwnerReviewAnalytics,
  getSuperAdminModerationQueue,
  getSuperAdminRatingAnalytics,
  moderateReview,
  ownerReplyToReview,
  reportReview,
  submitReview,
} from "../services/reviewService.js";
import { sendGentleReviewReminderIfEligible } from "../services/reviewNotificationService.js";
import { getMenuItemRatingSummary } from "../services/ratingEngineService.js";
import { normalizePhone } from "../services/phoneService.js";

function handleReviewError(reply, err, fallbackMsg = "Request failed") {
  const status = Number(err?.statusCode || err?.status || 500);
  if (status >= 500) {
    console.error("[reviewsRoutes]", err);
  }
  return reply.code(status).send({
    message: err?.message || fallbackMsg,
    ...(err?.code ? { code: err.code } : {}),
  });
}

async function resolveOptionalActor(req, prisma) {
  if (!req.headers?.authorization) return null;
  try {
    await req.jwtVerify();
    return req.user || null;
  } catch {
    return null;
  }
}

export default async function reviewRoutes(app, deps) {
  const { prisma } = deps;

  const requireSuperAdmin = async (req, reply) => {
    const actor = await requireStaffJwt(req, reply, { prisma, allowedRoles: ["SUPER_ADMIN"] });
    if (!actor) return reply;
    req.staffActor = actor;
    return null;
  };

  // =========================================================
  // 1. PUBLIC / CUSTOMER MENU RATING & REVIEW READ ENDPOINTS
  // =========================================================
  app.get("/public/menu-items/:menuItemId/reviews", async (req, reply) => {
    try {
      const data = await getMenuItemReviews(prisma, req.params.menuItemId, req.query || {});
      return data;
    } catch (err) {
      return handleReviewError(reply, err, "Failed to fetch menu item reviews");
    }
  });

  app.get("/public/menu-items/:menuItemId/rating-summary", async (req, reply) => {
    try {
      const summary = await getMenuItemRatingSummary(prisma, req.params.menuItemId, {
        trendDays: Number(req.query?.days || 30),
      });
      if (!summary) return reply.code(404).send({ message: "Menu item not found" });
      return summary;
    } catch (err) {
      return handleReviewError(reply, err, "Failed to fetch rating summary");
    }
  });

  // Protected / moderation-aware image serving
  app.get("/api/reviews/images/:imageId", async (req, reply) => {
    try {
      const imageId = Number(req.params.imageId);
      if (!imageId) return reply.code(400).send({ message: "Invalid imageId" });

      const image = await prisma.reviewImage.findUnique({
        where: { id: imageId },
        include: {
          review: {
            select: {
              id: true,
              restaurantId: true,
              customerPhone: true,
              moderationStatus: true,
            },
          },
        },
      });
      if (!image || !image.review) {
        return reply.code(404).send({ message: "Image not found" });
      }

      const isPubliclyVisible = !image.isHidden && image.review.moderationStatus === "PUBLISHED";
      if (!isPubliclyVisible) {
        const actor = await resolveOptionalActor(req, prisma);
        const role = String(actor?.role || "").toUpperCase();
        const isSuperAdmin = role === "SUPER_ADMIN";
        const isRestaurantStaff =
          actor?.type !== "customer" &&
          Number(actor?.restaurantId || 0) === Number(image.review.restaurantId);
        const isAuthor =
          actor?.phone &&
          normalizePhone(actor.phone) === normalizePhone(image.review.customerPhone);

        if (!isSuperAdmin && !isRestaurantStaff && !isAuthor) {
          return reply.code(403).send({ message: "This image is restricted" });
        }
      }

      const stream = await readReviewPhotoStream(image.storageKey);
      if (!stream) return reply.code(404).send({ message: "Image file not found" });

      reply.header("Content-Type", image.mimeType || "image/jpeg");
      reply.header("Cache-Control", isPubliclyVisible ? "public, max-age=86400" : "private, no-store");
      return reply.send(stream);
    } catch (err) {
      return handleReviewError(reply, err, "Failed to load review image");
    }
  });

  // =========================================================
  // 2. CUSTOMER AUTHENTICATED REVIEW ENDPOINTS
  // =========================================================
  app.get("/customer/orders/:orderId/review-eligibility", async (req, reply) => {
    try {
      const phone = await requireCustomerPhoneFromJwt(req, prisma);
      if (!phone) return reply.code(401).send({ message: "Authentication required" });

      const data = await getOrderReviewEligibility(prisma, {
        orderId: req.params.orderId,
        customerPhone: phone,
      });
      return data;
    } catch (err) {
      return handleReviewError(reply, err, "Failed to check review eligibility");
    }
  });

  app.post("/customer/orders/:orderId/review-reminder", async (req, reply) => {
    try {
      const phone = await requireCustomerPhoneFromJwt(req, prisma);
      if (!phone) return reply.code(401).send({ message: "Authentication required" });

      const res = await sendGentleReviewReminderIfEligible({
        prisma,
        orderId: Number(req.params.orderId),
        customerPhone: phone,
        realtime: app.io || null,
      });
      return res;
    } catch (err) {
      return handleReviewError(reply, err, "Failed to send review reminder");
    }
  });

  app.post("/customer/reviews/upload-photo", async (req, reply) => {
    try {
      const phone = await requireCustomerPhoneFromJwt(req, prisma);
      if (!phone) return reply.code(401).send({ message: "Authentication required" });

      const file = await req.file();
      if (!file) return reply.code(400).send({ message: "Photo file is required" });

      const orderId = Number(req.query?.orderId || file.fields?.orderId?.value || 0);
      if (!orderId) return reply.code(400).send({ message: "orderId is required" });

      const order = await prisma.order.findUnique({
        where: { id: orderId },
        select: { id: true, restaurantId: true, phone: true, status: true },
      });
      if (!order) return reply.code(404).send({ message: "Order not found" });
      if (normalizePhone(order.phone) !== normalizePhone(phone)) {
        return reply.code(403).send({ message: "Access denied" });
      }
      if (String(order.status || "").toUpperCase() !== "DELIVERED") {
        return reply.code(400).send({ message: "Photos can only be uploaded for delivered orders" });
      }

      const buffer = await file.toBuffer();
      const saved = await saveReviewPhotoBuffer({
        restaurantId: order.restaurantId,
        orderId: order.id,
        buffer,
        declaredMimeType: file.mimetype,
      });

      return { photo: saved };
    } catch (err) {
      return handleReviewError(reply, err, "Failed to upload review photo");
    }
  });

  app.post("/customer/reviews", async (req, reply) => {
    try {
      const phone = await requireCustomerPhoneFromJwt(req, prisma);
      if (!phone) return reply.code(401).send({ message: "Authentication required" });

      const body = req.body || {};
      const uploadedImages = Array.isArray(body.images)
        ? body.images
            .slice(0, MAX_REVIEW_PHOTOS_PER_REVIEW)
            .filter((img) => img?.storageKey && String(img.storageKey).startsWith("reviews-private/"))
            .map((img) => ({
              storageKey: String(img.storageKey),
              mimeType: String(img.mimeType || "image/jpeg"),
              fileSize: Number(img.fileSize || 0),
            }))
        : [];

      const result = await submitReview({
        prisma,
        customerPhone: phone,
        customerAccountId: req.user?.customerAccountId || req.user?.id || null,
        customerName: req.user?.name || null,
        payload: body,
        uploadedImages,
      });

      return reply.code(201).send(result);
    } catch (err) {
      return handleReviewError(reply, err, "Failed to submit review");
    }
  });

  app.put("/customer/reviews/:reviewId", async (req, reply) => {
    try {
      const phone = await requireCustomerPhoneFromJwt(req, prisma);
      if (!phone) return reply.code(401).send({ message: "Authentication required" });

      const body = req.body || {};
      const uploadedImages = Array.isArray(body.newImages)
        ? body.newImages
            .slice(0, MAX_REVIEW_PHOTOS_PER_REVIEW)
            .filter((img) => img?.storageKey && String(img.storageKey).startsWith("reviews-private/"))
            .map((img) => ({
              storageKey: String(img.storageKey),
              mimeType: String(img.mimeType || "image/jpeg"),
              fileSize: Number(img.fileSize || 0),
            }))
        : [];

      const result = await editReview({
        prisma,
        customerPhone: phone,
        reviewId: req.params.reviewId,
        payload: body,
        uploadedImages,
      });

      return result;
    } catch (err) {
      return handleReviewError(reply, err, "Failed to edit review");
    }
  });

  app.get("/customer/reviews", async (req, reply) => {
    try {
      const phone = await requireCustomerPhoneFromJwt(req, prisma);
      if (!phone) return reply.code(401).send({ message: "Authentication required" });

      const result = await getCustomerReviewHistory(prisma, phone, req.query || {});
      return result;
    } catch (err) {
      return handleReviewError(reply, err, "Failed to fetch customer reviews");
    }
  });

  app.post("/customer/reviews/:reviewId/report", async (req, reply) => {
    try {
      const phone = await requireCustomerPhoneFromJwt(req, prisma);
      if (!phone) return reply.code(401).send({ message: "Authentication required" });

      const report = await reportReview({
        prisma,
        reporter: {
          type: "CUSTOMER",
          id: req.user?.customerAccountId || req.user?.id || null,
          phone,
        },
        reviewId: req.params.reviewId,
        reason: req.body?.reason,
        details: req.body?.details,
      });
      return reply.code(201).send({ report });
    } catch (err) {
      return handleReviewError(reply, err, "Failed to report review");
    }
  });

  // =========================================================
  // 3. RESTAURANT OWNER PANEL ENDPOINTS (protected by server.js /owner/* hook)
  // =========================================================
  app.get("/owner/:restaurantId/reviews/analytics", async (req, reply) => {
    try {
      const data = await getRestaurantOwnerReviewAnalytics(prisma, req.params.restaurantId, req.query || {});
      return data;
    } catch (err) {
      return handleReviewError(reply, err, "Failed to fetch restaurant review analytics");
    }
  });

  app.post("/owner/:restaurantId/reviews/:reviewId/reply", async (req, reply) => {
    try {
      const review = await ownerReplyToReview({
        prisma,
        actor: req.staffActor || req.user,
        restaurantId: req.params.restaurantId,
        reviewId: req.params.reviewId,
        replyText: req.body?.reply,
      });
      return { review };
    } catch (err) {
      return handleReviewError(reply, err, "Failed to post owner reply");
    }
  });

  app.post("/owner/:restaurantId/reviews/:reviewId/report", async (req, reply) => {
    try {
      const actor = req.staffActor || req.user;
      const report = await reportReview({
        prisma,
        reporter: {
          type: String(actor?.role || "OWNER").toUpperCase(),
          id: actor?.id,
          restaurantId: req.params.restaurantId,
        },
        reviewId: req.params.reviewId,
        reason: req.body?.reason,
        details: req.body?.details,
      });
      return reply.code(201).send({ report });
    } catch (err) {
      return handleReviewError(reply, err, "Failed to report review");
    }
  });

  // =========================================================
  // 4. SUPER ADMIN MENU & RATINGS + MODERATION ENDPOINTS
  // =========================================================
  app.get("/super-admin/reviews/analytics", { preHandler: requireSuperAdmin }, async (req, reply) => {
    try {
      const data = await getSuperAdminRatingAnalytics(prisma, req.query || {});
      return data;
    } catch (err) {
      return handleReviewError(reply, err, "Failed to fetch global rating analytics");
    }
  });

  app.get("/super-admin/reviews/menu-items/:menuItemId", { preHandler: requireSuperAdmin }, async (req, reply) => {
    try {
      const menuItemId = Number(req.params.menuItemId);
      const item = await prisma.menuItem.findUnique({
        where: { id: menuItemId },
        include: {
          restaurant: { select: { id: true, name: true, slug: true, city: true, averageFoodRating: true, totalReviews: true } },
        },
      });
      if (!item) return reply.code(404).send({ message: "Menu item not found" });

      const [summary, queue] = await Promise.all([
        getMenuItemRatingSummary(prisma, menuItemId, { trendDays: Number(req.query?.days || 30) }),
        getSuperAdminModerationQueue(prisma, { ...req.query, menuItemId }),
      ]);

      return {
        restaurant: item.restaurant,
        menuItem: {
          id: item.id,
          name: item.name,
          category: item.category,
          image: item.image,
          price: item.price,
          isAvailable: item.isAvailable,
          canonicalItemKey: item.canonicalItemKey,
        },
        summary,
        reviews: queue.reviews,
        pagination: queue.pagination,
      };
    } catch (err) {
      return handleReviewError(reply, err, "Failed to fetch menu item review details");
    }
  });

  app.get("/super-admin/reviews/moderation", { preHandler: requireSuperAdmin }, async (req, reply) => {
    try {
      const data = await getSuperAdminModerationQueue(prisma, req.query || {});
      return data;
    } catch (err) {
      return handleReviewError(reply, err, "Failed to fetch moderation queue");
    }
  });

  app.post("/super-admin/reviews/:reviewId/moderate", { preHandler: requireSuperAdmin }, async (req, reply) => {
    try {
      const result = await moderateReview({
        prisma,
        adminUser: req.staffActor,
        reviewId: req.params.reviewId,
        action: req.body?.action,
        reason: req.body?.reason,
      });
      return result;
    } catch (err) {
      return handleReviewError(reply, err, "Failed to moderate review");
    }
  });

  app.get("/super-admin/reviews/:reviewId/audit-logs", { preHandler: requireSuperAdmin }, async (req, reply) => {
    try {
      const reviewId = Number(req.params.reviewId);
      const logs = await prisma.reviewModerationLog.findMany({
        where: { reviewId },
        orderBy: { createdAt: "desc" },
      });
      return { logs };
    } catch (err) {
      return handleReviewError(reply, err, "Failed to fetch moderation logs");
    }
  });
}
