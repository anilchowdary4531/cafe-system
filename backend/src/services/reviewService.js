import { getPhoneVariants, normalizePhone } from "./phoneService.js";
import {
  recomputeMenuItemRating,
  recomputeRestaurantRating,
  getMenuItemRatingSummary,
  getRatingTrends,
  computeDistributionPercentages,
} from "./ratingEngineService.js";

export const MAX_REVIEW_EDITS = 3;
export const REVIEW_EDIT_WINDOW_DAYS = 30;

export function sanitizeReviewText(value, maxLength = 2000) {
  if (value === undefined || value === null) return null;
  const cleaned = String(value)
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLength);
}

export function validateRatingValue(value, fieldName = "rating", { required = true } = {}) {
  if (value === undefined || value === null || value === "") {
    if (!required) return null;
    const err = new Error(`${fieldName} is required and must be an integer between 1 and 5`);
    err.statusCode = 400;
    throw err;
  }
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 5) {
    const err = new Error(`${fieldName} must be an integer between 1 and 5`);
    err.statusCode = 400;
    throw err;
  }
  return num;
}

export function maskCustomerName(name) {
  const raw = String(name || "").trim();
  if (!raw) return "Verified Customer";
  const parts = raw.split(/\s+/);
  if (parts.length === 1) {
    return parts[0].length <= 2 ? `${parts[0][0]}*` : `${parts[0].slice(0, 2)}***`;
  }
  return `${parts[0]} ${parts[1][0]}.`;
}

export function isReviewEditable(review) {
  if (!review) return false;
  if (review.moderationStatus === "HIDDEN" || review.moderationStatus === "DELETED") return false;
  if (Number(review.editCount || 0) >= MAX_REVIEW_EDITS) return false;
  const ageMs = Date.now() - new Date(review.createdAt).getTime();
  return ageMs <= REVIEW_EDIT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}

function buildKotStatusMap(kotItems) {
  const map = new Map();
  for (const ki of kotItems || []) {
    if (!ki.orderItemId) continue;
    const list = map.get(ki.orderItemId) || [];
    list.push(String(ki.status || "").toUpperCase());
    map.set(ki.orderItemId, list);
  }
  return map;
}

export function isOrderItemCancelled(order, orderItemId, kotStatusMap) {
  if (String(order?.status || "").toUpperCase() === "CANCELLED") return true;
  const statuses = kotStatusMap.get(orderItemId);
  if (!statuses || statuses.length === 0) return false;
  return statuses.every((s) => s === "CANCELLED");
}

function serializePublicReview(review, { includeModeration = false } = {}) {
  const visibleImages = (review.images || [])
    .filter((img) => includeModeration || !img.isHidden)
    .map((img) => ({
      id: img.id,
      url: `/api/reviews/images/${img.id}`,
      thumbnailUrl: img.thumbnailUrl || `/api/reviews/images/${img.id}`,
      mimeType: img.mimeType,
      isHidden: Boolean(img.isHidden),
    }));

  return {
    id: review.id,
    orderId: review.orderId,
    orderItemId: review.orderItemId,
    restaurantId: review.restaurantId,
    restaurantName: review.restaurant?.name || undefined,
    menuItemId: review.menuItemId,
    menuItemName: review.menuItem?.name || review.orderItem?.itemName || undefined,
    customerName: maskCustomerName(review.customerName || review.customer?.name || review.customerAccount?.name),
    foodRating: review.foodRating,
    packagingRating: review.packagingRating,
    deliveryRating: review.deliveryRating,
    title: review.title,
    description: review.description,
    isVerifiedPurchase: Boolean(review.isVerifiedPurchase && review.verificationStatus === "VERIFIED"),
    verificationStatus: review.verificationStatus,
    moderationStatus: review.moderationStatus,
    ownerReply: review.ownerReply,
    ownerRepliedAt: review.ownerRepliedAt,
    editCount: review.editCount,
    lastEditedAt: review.lastEditedAt,
    images: visibleImages,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    ...(includeModeration
      ? {
          moderationReason: review.moderationReason,
          moderatedByUserId: review.moderatedByUserId,
          moderatedAt: review.moderatedAt,
          reportCount: review.reportCount,
        }
      : {}),
  };
}

/**
 * Check review eligibility for all items in a given order for the authenticated customer.
 */
export async function getOrderReviewEligibility(prisma, { orderId, customerPhone }) {
  const id = Number(orderId);
  if (!id) {
    const err = new Error("Invalid orderId");
    err.statusCode = 400;
    throw err;
  }

  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      restaurant: { select: { id: true, name: true, slug: true, logoUrl: true } },
      items: {
        include: {
          menuItem: { select: { id: true, name: true, image: true, category: true, price: true } },
          review: { include: { images: { orderBy: { sortOrder: "asc" } } } },
        },
      },
      kots: {
        include: {
          items: { select: { orderItemId: true, status: true } },
        },
      },
    },
  });

  if (!order) {
    const err = new Error("Order not found");
    err.statusCode = 404;
    throw err;
  }

  if (normalizePhone(order.phone) !== normalizePhone(customerPhone)) {
    const err = new Error("Access denied. Order belongs to another customer.");
    err.statusCode = 403;
    throw err;
  }

  const orderStatus = String(order.status || "").toUpperCase();
  const isDelivered = orderStatus === "DELIVERED";
  const allKotItems = (order.kots || []).flatMap((k) => k.items || []);
  const kotStatusMap = buildKotStatusMap(allKotItems);

  const items = order.items.map((item) => {
    const cancelled = isOrderItemCancelled(order, item.id, kotStatusMap);
    const hasMenuItem = Boolean(item.menuItemId && item.menuItem);
    const existingReview = item.review ? { ...serializePublicReview(item.review), canEdit: isReviewEditable(item.review) } : null;

    let eligible = false;
    let ineligibleReason = null;
    if (!isDelivered) {
      ineligibleReason = orderStatus === "CANCELLED" ? "ORDER_CANCELLED" : "ORDER_NOT_DELIVERED";
    } else if (cancelled) {
      ineligibleReason = "ITEM_CANCELLED";
    } else if (!hasMenuItem) {
      ineligibleReason = "ITEM_NOT_LINKED_TO_MENU";
    } else if (existingReview) {
      ineligibleReason = "ALREADY_REVIEWED";
    } else {
      eligible = true;
    }

    return {
      orderItemId: item.id,
      menuItemId: item.menuItemId,
      itemName: item.itemName,
      variantName: item.variantName,
      qty: item.qty,
      price: item.price,
      image: item.menuItem?.image || null,
      eligible,
      ineligibleReason,
      review: existingReview,
    };
  });

  return {
    orderId: order.id,
    orderNo: order.orderNo,
    orderStatus,
    restaurant: order.restaurant,
    canReviewOrder: isDelivered && items.some((it) => it.eligible),
    items,
  };
}

/**
 * Submit a verified review for a single purchased order item.
 */
export async function submitReview({ prisma, customerPhone, customerAccountId = null, customerName = null, payload, uploadedImages = [] }) {
  const orderId = Number(payload?.orderId);
  const orderItemId = Number(payload?.orderItemId);
  const menuItemId = payload?.menuItemId ? Number(payload.menuItemId) : null;

  if (!orderId || !orderItemId) {
    const err = new Error("orderId and orderItemId are required");
    err.statusCode = 400;
    throw err;
  }

  const foodRating = validateRatingValue(payload?.foodRating ?? payload?.rating, "foodRating", { required: true });
  const packagingRating = validateRatingValue(payload?.packagingRating, "packagingRating", { required: false });
  const deliveryRating = validateRatingValue(payload?.deliveryRating, "deliveryRating", { required: false });
  const title = sanitizeReviewText(payload?.title, 120);
  const description = sanitizeReviewText(payload?.description ?? payload?.comment, 2000);

  try {
    return await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: {
          items: true,
          kots: { include: { items: { select: { orderItemId: true, status: true } } } },
        },
      });

      if (!order) {
        const err = new Error("Order not found");
        err.statusCode = 404;
        throw err;
      }

      // Rule 2: Customer must own the order (never trust frontend-supplied customerId)
      if (normalizePhone(order.phone) !== normalizePhone(customerPhone)) {
        const err = new Error("You are not authorized to review this order");
        err.statusCode = 403;
        throw err;
      }

      // Rule 3: Order must have reached authoritative DELIVERED state
      const orderStatus = String(order.status || "").toUpperCase();
      if (orderStatus !== "DELIVERED") {
        const err = new Error(
          orderStatus === "CANCELLED"
            ? "Cancelled orders cannot be reviewed"
            : "Reviews can only be submitted after the order is delivered"
        );
        err.statusCode = 400;
        throw err;
      }

      // Rule 5: Item must have been purchased in the order
      const orderItem = order.items.find((it) => it.id === orderItemId);
      if (!orderItem) {
        const err = new Error("Purchased item not found in this order");
        err.statusCode = 404;
        throw err;
      }

      const resolvedMenuItemId = Number(orderItem.menuItemId || 0);
      if (!resolvedMenuItemId || (menuItemId && menuItemId !== resolvedMenuItemId)) {
        const err = new Error("Menu item does not match the purchased order item");
        err.statusCode = 400;
        throw err;
      }

      // Rule 4: Menu item must belong to the restaurant associated with the order
      const menuItem = await tx.menuItem.findUnique({
        where: { id: resolvedMenuItemId },
        select: { id: true, restaurantId: true, name: true },
      });
      if (!menuItem || menuItem.restaurantId !== order.restaurantId) {
        const err = new Error("Menu item does not belong to the order's restaurant");
        err.statusCode = 400;
        throw err;
      }

      // Rule 6: Cancelled items cannot receive verified reviews
      const kotStatusMap = buildKotStatusMap((order.kots || []).flatMap((k) => k.items || []));
      if (isOrderItemCancelled(order, orderItem.id, kotStatusMap)) {
        const err = new Error("Cancelled items cannot be reviewed");
        err.statusCode = 400;
        throw err;
      }

      // Rule 7: Prevent duplicate reviews for the same order item
      const existing = await tx.menuItemReview.findUnique({
        where: { orderItemId: orderItem.id },
        select: { id: true },
      });
      if (existing) {
        const err = new Error("A review has already been submitted for this item");
        err.statusCode = 409;
        err.code = "DUPLICATE_REVIEW";
        throw err;
      }

      const created = await tx.menuItemReview.create({
        data: {
          customerId: order.customerId || null,
          customerAccountId: customerAccountId ? Number(customerAccountId) : null,
          customerPhone: normalizePhone(customerPhone),
          customerName: sanitizeReviewText(customerName || order.customerName, 80),
          restaurantId: order.restaurantId,
          menuItemId: menuItem.id,
          orderId: order.id,
          orderItemId: orderItem.id,
          foodRating,
          packagingRating,
          deliveryRating,
          title,
          description,
          isVerifiedPurchase: true,
          verificationStatus: "VERIFIED",
          moderationStatus: "PUBLISHED",
          ...(uploadedImages.length > 0
            ? {
                images: {
                  create: uploadedImages.map((img, idx) => ({
                    storageKey: img.storageKey,
                    url: "",
                    mimeType: img.mimeType,
                    fileSize: img.fileSize,
                    sortOrder: idx,
                  })),
                },
              }
            : {}),
        },
        include: {
          images: { orderBy: { sortOrder: "asc" } },
          menuItem: { select: { id: true, name: true } },
          restaurant: { select: { id: true, name: true } },
        },
      });

      if (created.images.length > 0) {
        await Promise.all(
          created.images.map((img) =>
            tx.reviewImage.update({
              where: { id: img.id },
              data: { url: `/api/reviews/images/${img.id}` },
            })
          )
        );
      }

      const itemSummary = await recomputeMenuItemRating(tx, menuItem.id);
      const restaurantSummary = await recomputeRestaurantRating(tx, order.restaurantId);

      const refreshed = await tx.menuItemReview.findUnique({
        where: { id: created.id },
        include: {
          images: { orderBy: { sortOrder: "asc" } },
          menuItem: { select: { id: true, name: true } },
          restaurant: { select: { id: true, name: true } },
        },
      });

      return {
        review: serializePublicReview(refreshed),
        itemSummary,
        restaurantSummary,
      };
    });
  } catch (err) {
    if (err?.code === "P2002") {
      const dup = new Error("A review has already been submitted for this item");
      dup.statusCode = 409;
      dup.code = "DUPLICATE_REVIEW";
      throw dup;
    }
    throw err;
  }
}

/**
 * Edit an existing eligible review by its owner.
 */
export async function editReview({ prisma, customerPhone, reviewId, payload, uploadedImages = [] }) {
  const id = Number(reviewId);
  if (!id) {
    const err = new Error("Invalid reviewId");
    err.statusCode = 400;
    throw err;
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.menuItemReview.findUnique({
      where: { id },
      include: { images: { orderBy: { sortOrder: "asc" } } },
    });
    if (!existing) {
      const err = new Error("Review not found");
      err.statusCode = 404;
      throw err;
    }

    if (normalizePhone(existing.customerPhone) !== normalizePhone(customerPhone)) {
      const err = new Error("You can only edit your own reviews");
      err.statusCode = 403;
      throw err;
    }

    if (!isReviewEditable(existing)) {
      const err = new Error("This review can no longer be edited under the review policy");
      err.statusCode = 400;
      throw err;
    }

    const foodRating = payload?.foodRating !== undefined
      ? validateRatingValue(payload.foodRating, "foodRating", { required: true })
      : existing.foodRating;
    const packagingRating = payload?.packagingRating !== undefined
      ? validateRatingValue(payload.packagingRating, "packagingRating", { required: false })
      : existing.packagingRating;
    const deliveryRating = payload?.deliveryRating !== undefined
      ? validateRatingValue(payload.deliveryRating, "deliveryRating", { required: false })
      : existing.deliveryRating;
    const title = payload?.title !== undefined ? sanitizeReviewText(payload.title, 120) : existing.title;
    const description = payload?.description !== undefined
      ? sanitizeReviewText(payload.description, 2000)
      : existing.description;

    const removeImageIds = Array.isArray(payload?.removeImageIds)
      ? payload.removeImageIds.map(Number).filter(Boolean)
      : [];

    if (removeImageIds.length > 0) {
      await tx.reviewImage.deleteMany({
        where: { reviewId: id, id: { in: removeImageIds } },
      });
    }

    if (uploadedImages.length > 0) {
      const currentCount = existing.images.filter((img) => !removeImageIds.includes(img.id)).length;
      if (currentCount + uploadedImages.length > 5) {
        const err = new Error("Maximum 5 images allowed per review");
        err.statusCode = 400;
        throw err;
      }
      for (let i = 0; i < uploadedImages.length; i++) {
        const img = uploadedImages[i];
        const createdImg = await tx.reviewImage.create({
          data: {
            reviewId: id,
            storageKey: img.storageKey,
            url: "",
            mimeType: img.mimeType,
            fileSize: img.fileSize,
            sortOrder: currentCount + i,
          },
        });
        await tx.reviewImage.update({
          where: { id: createdImg.id },
          data: { url: `/api/reviews/images/${createdImg.id}` },
        });
      }
    }

    const updated = await tx.menuItemReview.update({
      where: { id },
      data: {
        foodRating,
        packagingRating,
        deliveryRating,
        title,
        description,
        editCount: { increment: 1 },
        lastEditedAt: new Date(),
      },
      include: {
        images: { orderBy: { sortOrder: "asc" } },
        menuItem: { select: { id: true, name: true } },
        restaurant: { select: { id: true, name: true } },
      },
    });

    await tx.reviewModerationLog.create({
      data: {
        reviewId: id,
        adminId: existing.customerAccountId || existing.customerId || 0,
        actorRole: "CUSTOMER",
        action: "EDIT",
        previousStatus: existing.moderationStatus,
        newStatus: updated.moderationStatus,
        reason: "Customer edited review",
        metadata: {
          previousFoodRating: existing.foodRating,
          newFoodRating: foodRating,
        },
      },
    });

    const itemSummary = await recomputeMenuItemRating(tx, existing.menuItemId);
    const restaurantSummary = await recomputeRestaurantRating(tx, existing.restaurantId);

    return {
      review: serializePublicReview(updated),
      itemSummary,
      restaurantSummary,
    };
  });
}

/**
 * Retrieve paginated, sorted, filtered public reviews + summary for a menu item.
 */
export async function getMenuItemReviews(prisma, menuItemId, query = {}) {
  const id = Number(menuItemId);
  const page = Math.max(Number(query.page || 1), 1);
  const limit = Math.min(Math.max(Number(query.limit || 20), 1), 100);
  const sort = String(query.sort || "recent").toLowerCase();
  const star = query.rating ? Number(query.rating) : null;

  const summary = await getMenuItemRatingSummary(prisma, id);
  if (!summary) {
    const err = new Error("Menu item not found");
    err.statusCode = 404;
    throw err;
  }

  const where = {
    menuItemId: id,
    isVerifiedPurchase: true,
    moderationStatus: "PUBLISHED",
    ...(star >= 1 && star <= 5 ? { foodRating: star } : {}),
  };

  let orderBy = [{ createdAt: "desc" }];
  if (sort === "highest") orderBy = [{ foodRating: "desc" }, { createdAt: "desc" }];
  else if (sort === "lowest") orderBy = [{ foodRating: "asc" }, { createdAt: "desc" }];

  const [total, rows] = await Promise.all([
    prisma.menuItemReview.count({ where }),
    prisma.menuItemReview.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
      include: {
        images: { where: { isHidden: false }, orderBy: { sortOrder: "asc" } },
        customer: { select: { name: true } },
        customerAccount: { select: { name: true } },
        menuItem: { select: { id: true, name: true } },
        restaurant: { select: { id: true, name: true } },
      },
    }),
  ]);

  return {
    summary,
    reviews: rows.map((r) => serializePublicReview(r)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(Math.ceil(total / limit), 1),
    },
  };
}

/**
 * Retrieve authenticated customer's review history.
 */
export async function getCustomerReviewHistory(prisma, customerPhone, query = {}) {
  const page = Math.max(Number(query.page || 1), 1);
  const limit = Math.min(Math.max(Number(query.limit || 20), 1), 100);
  const variants = getPhoneVariants(customerPhone);

  const where = {
    customerPhone: { in: variants.length ? variants : [normalizePhone(customerPhone)] },
  };

  const [total, rows] = await Promise.all([
    prisma.menuItemReview.count({ where }),
    prisma.menuItemReview.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        images: { orderBy: { sortOrder: "asc" } },
        menuItem: { select: { id: true, name: true, image: true, price: true } },
        restaurant: { select: { id: true, name: true, slug: true, logoUrl: true } },
      },
    }),
  ]);

  return {
    reviews: rows.map((r) => ({
      ...serializePublicReview(r),
      canEdit: isReviewEditable(r),
      menuItemImage: r.menuItem?.image || null,
    })),
    pagination: { page, limit, total, totalPages: Math.max(Math.ceil(total / limit), 1) },
  };
}

/**
 * Restaurant Owner: Reply publicly to a review belonging to their restaurant.
 */
export async function ownerReplyToReview({ prisma, actor, restaurantId, reviewId, replyText }) {
  const rid = Number(restaurantId);
  const id = Number(reviewId);
  const sanitized = sanitizeReviewText(replyText, 1000);
  if (!sanitized) {
    const err = new Error("Reply text is required");
    err.statusCode = 400;
    throw err;
  }

  return prisma.$transaction(async (tx) => {
    const review = await tx.menuItemReview.findUnique({ where: { id } });
    if (!review || review.restaurantId !== rid) {
      const err = new Error("Review not found for this restaurant");
      err.statusCode = 404;
      throw err;
    }

    const updated = await tx.menuItemReview.update({
      where: { id },
      data: {
        ownerReply: sanitized,
        ownerRepliedByUserId: Number(actor.id),
        ownerRepliedAt: new Date(),
      },
      include: {
        images: { orderBy: { sortOrder: "asc" } },
        menuItem: { select: { id: true, name: true } },
        restaurant: { select: { id: true, name: true } },
      },
    });

    await tx.reviewModerationLog.create({
      data: {
        reviewId: id,
        adminId: Number(actor.id),
        actorRole: String(actor.role || "OWNER"),
        action: "OWNER_REPLY",
        previousStatus: review.moderationStatus,
        newStatus: review.moderationStatus,
        reason: "Restaurant owner public reply",
        metadata: { restaurantId: rid },
      },
    });

    return serializePublicReview(updated);
  });
}

/**
 * Report an inappropriate or abusive review (customer or owner).
 */
export async function reportReview({ prisma, reporter, reviewId, reason, details = null }) {
  const id = Number(reviewId);
  const cleanReason = sanitizeReviewText(reason, 200);
  if (!cleanReason) {
    const err = new Error("Report reason is required");
    err.statusCode = 400;
    throw err;
  }

  return prisma.$transaction(async (tx) => {
    const review = await tx.menuItemReview.findUnique({ where: { id } });
    if (!review) {
      const err = new Error("Review not found");
      err.statusCode = 404;
      throw err;
    }
    if (reporter.restaurantId && review.restaurantId !== Number(reporter.restaurantId)) {
      const err = new Error("You can only report reviews for your own restaurant");
      err.statusCode = 403;
      throw err;
    }

    const report = await tx.reviewReport.create({
      data: {
        reviewId: id,
        reporterType: reporter.type,
        reporterId: reporter.id ? Number(reporter.id) : null,
        reporterPhone: reporter.phone ? normalizePhone(reporter.phone) : null,
        restaurantId: reporter.restaurantId ? Number(reporter.restaurantId) : review.restaurantId,
        reason: cleanReason,
        details: sanitizeReviewText(details, 1000),
      },
    });

    await tx.menuItemReview.update({
      where: { id },
      data: { reportCount: { increment: 1 } },
    });

    await tx.reviewModerationLog.create({
      data: {
        reviewId: id,
        adminId: Number(reporter.id || 0),
        actorRole: reporter.type,
        action: "REPORT",
        previousStatus: review.moderationStatus,
        newStatus: review.moderationStatus,
        reason: cleanReason,
      },
    });

    return report;
  });
}

/**
 * Super Admin: Moderate a review (FLAG, HIDE, RESTORE) with full audit log and aggregate recomputation.
 */
export async function moderateReview({ prisma, adminUser, reviewId, action, reason }) {
  const id = Number(reviewId);
  const normalizedAction = String(action || "").trim().toUpperCase();
  const cleanReason = sanitizeReviewText(reason, 500);

  const actionToStatus = {
    FLAG: "FLAGGED",
    HIDE: "HIDDEN",
    RESTORE: "PUBLISHED",
  };
  const nextStatus = actionToStatus[normalizedAction];
  if (!nextStatus) {
    const err = new Error("Invalid moderation action. Expected FLAG, HIDE, or RESTORE.");
    err.statusCode = 400;
    throw err;
  }
  if (!cleanReason) {
    const err = new Error("Moderation reason is required");
    err.statusCode = 400;
    throw err;
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.menuItemReview.findUnique({ where: { id } });
    if (!existing) {
      const err = new Error("Review not found");
      err.statusCode = 404;
      throw err;
    }

    const updated = await tx.menuItemReview.update({
      where: { id },
      data: {
        moderationStatus: nextStatus,
        moderationReason: cleanReason,
        moderatedByUserId: Number(adminUser.id),
        moderatedAt: new Date(),
      },
      include: {
        images: { orderBy: { sortOrder: "asc" } },
        menuItem: { select: { id: true, name: true } },
        restaurant: { select: { id: true, name: true } },
      },
    });

    if (normalizedAction === "HIDE" || normalizedAction === "RESTORE") {
      await tx.reviewImage.updateMany({
        where: { reviewId: id },
        data: { isHidden: normalizedAction === "HIDE" },
      });
    }

    await tx.reviewModerationLog.create({
      data: {
        reviewId: id,
        adminId: Number(adminUser.id),
        actorRole: String(adminUser.role || "SUPER_ADMIN"),
        action: normalizedAction,
        previousStatus: existing.moderationStatus,
        newStatus: nextStatus,
        reason: cleanReason,
      },
    });

    const itemSummary = await recomputeMenuItemRating(tx, existing.menuItemId);
    const restaurantSummary = await recomputeRestaurantRating(tx, existing.restaurantId);

    return {
      review: serializePublicReview(updated, { includeModeration: true }),
      itemSummary,
      restaurantSummary,
    };
  });
}

/**
 * Restaurant Owner: Menu Ratings & Reviews Dashboard Analytics (strictly scoped to restaurantId).
 */
export async function getRestaurantOwnerReviewAnalytics(prisma, restaurantId, query = {}) {
  const rid = Number(restaurantId);
  const page = Math.max(Number(query.page || 1), 1);
  const limit = Math.min(Math.max(Number(query.limit || 20), 1), 100);
  const search = String(query.search || "").trim().toLowerCase();
  const menuItemIdFilter = query.menuItemId ? Number(query.menuItemId) : null;
  const ratingFilter = query.rating ? Number(query.rating) : null;

  const [restaurant, menuItems, trends] = await Promise.all([
    prisma.restaurant.findUnique({
      where: { id: rid },
      select: { id: true, name: true, averageFoodRating: true, totalReviews: true },
    }),
    prisma.menuItem.findMany({
      where: { restaurantId: rid },
      select: {
        id: true,
        name: true,
        category: true,
        image: true,
        price: true,
        isAvailable: true,
        rating: true,
        reviewCount: true,
        rating1Count: true,
        rating2Count: true,
        rating3Count: true,
        rating4Count: true,
        rating5Count: true,
        lastReviewedAt: true,
      },
    }),
    getRatingTrends(prisma, { restaurantId: rid, days: Number(query.days || 30) }),
  ]);

  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const item of menuItems) {
    distribution[1] += Number(item.rating1Count || 0);
    distribution[2] += Number(item.rating2Count || 0);
    distribution[3] += Number(item.rating3Count || 0);
    distribution[4] += Number(item.rating4Count || 0);
    distribution[5] += Number(item.rating5Count || 0);
  }
  const totalReviews = Object.values(distribution).reduce((a, b) => a + b, 0);

  const filteredItems = search
    ? menuItems.filter(
        (m) => m.name.toLowerCase().includes(search) || String(m.category || "").toLowerCase().includes(search)
      )
    : menuItems;

  const reviewedItems = menuItems.filter((m) => m.reviewCount > 0);
  const highestRatedDishes = [...reviewedItems].sort((a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount).slice(0, 5);
  const lowestRatedDishes = [...reviewedItems].sort((a, b) => a.rating - b.rating || b.reviewCount - a.reviewCount).slice(0, 5);
  const mostReviewedDishes = [...reviewedItems].sort((a, b) => b.reviewCount - a.reviewCount).slice(0, 5);
  const itemsWithoutReviews = menuItems.filter((m) => m.reviewCount === 0);

  const reviewWhere = {
    restaurantId: rid,
    moderationStatus: { in: ["PUBLISHED", "FLAGGED"] },
    ...(menuItemIdFilter ? { menuItemId: menuItemIdFilter } : {}),
    ...(ratingFilter >= 1 && ratingFilter <= 5 ? { foodRating: ratingFilter } : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
            { menuItem: { name: { contains: search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [reviewTotal, reviews] = await Promise.all([
    prisma.menuItemReview.count({ where: reviewWhere }),
    prisma.menuItemReview.findMany({
      where: reviewWhere,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        images: { where: { isHidden: false }, orderBy: { sortOrder: "asc" } },
        menuItem: { select: { id: true, name: true, category: true, image: true } },
        restaurant: { select: { id: true, name: true } },
      },
    }),
  ]);

  return {
    kpis: {
      totalMenuItems: menuItems.length,
      totalReviews,
      overallFoodRating: totalReviews > 0 ? Number(restaurant?.averageFoodRating || 0) : null,
      itemsWithReviewsCount: reviewedItems.length,
      itemsWithoutReviewsCount: itemsWithoutReviews.length,
    },
    distribution,
    percentages: computeDistributionPercentages(distribution, totalReviews),
    trends,
    highlights: {
      highestRatedDishes,
      lowestRatedDishes,
      mostReviewedDishes,
      itemsWithoutReviews: itemsWithoutReviews.slice(0, 20),
    },
    menuItems: filteredItems.map((m) => ({
      ...m,
      averageRating: m.reviewCount > 0 ? m.rating : null,
    })),
    reviews: reviews.map((r) => serializePublicReview(r, { includeModeration: true })),
    pagination: { page, limit, total: reviewTotal, totalPages: Math.max(Math.ceil(reviewTotal / limit), 1) },
  };
}

/**
 * Super Admin: Global Analytics, Menu-Item Table, Cross-Restaurant Comparison, and Moderation Queue.
 */
export async function getSuperAdminRatingAnalytics(prisma, query = {}) {
  const page = Math.max(Number(query.page || 1), 1);
  const limit = Math.min(Math.max(Number(query.limit || 20), 1), 100);
  const itemSearch = String(query.itemSearch || query.search || "").trim().toLowerCase();
  const restaurantSearch = String(query.restaurantSearch || "").trim().toLowerCase();
  const categoryFilter = String(query.category || "").trim();
  const availabilityFilter = query.availability !== undefined && query.availability !== "" ? String(query.availability) : "";
  const minRating = query.minRating ? Number(query.minRating) : null;
  const maxRating = query.maxRating ? Number(query.maxRating) : null;
  const sortBy = String(query.sortBy || "reviewCount");
  const sortDir = String(query.sortDir || "desc").toLowerCase() === "asc" ? "asc" : "desc";

  const [restaurantsCount, menuItems, totalVerifiedReviews, trends] = await Promise.all([
    prisma.restaurant.count({ where: { isActive: true } }),
    prisma.menuItem.findMany({
      include: {
        restaurant: { select: { id: true, name: true, slug: true, city: true, averageFoodRating: true, totalReviews: true } },
      },
    }),
    prisma.menuItemReview.count({ where: { isVerifiedPurchase: true, moderationStatus: "PUBLISHED" } }),
    getRatingTrends(prisma, { days: Number(query.days || 30) }),
  ]);

  let sumPoints = 0;
  let totalCount = 0;
  const restaurantMap = new Map();
  for (const item of menuItems) {
    sumPoints += Number(item.ratingSum || 0);
    totalCount += Number(item.reviewCount || 0);
    if (item.restaurant) {
      restaurantMap.set(item.restaurant.id, item.restaurant);
    }
  }
  const overallPlatformRating = totalCount > 0 ? Math.round((sumPoints / totalCount) * 100) / 100 : null;

  const reviewedItems = menuItems.filter((m) => m.reviewCount > 0);
  const highestRatedItems = [...reviewedItems].sort((a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount).slice(0, 10);
  const lowestRatedItems = [...reviewedItems].sort((a, b) => a.rating - b.rating || b.reviewCount - a.reviewCount).slice(0, 10);
  const mostReviewedItems = [...reviewedItems].sort((a, b) => b.reviewCount - a.reviewCount).slice(0, 10);
  const itemsWithoutReviews = menuItems.filter((m) => m.reviewCount === 0);

  const topRestaurants = Array.from(restaurantMap.values())
    .filter((r) => Number(r.totalReviews || 0) > 0)
    .sort((a, b) => b.averageFoodRating - a.averageFoodRating || b.totalReviews - a.totalReviews)
    .slice(0, 10);

  // Filter global menu item table
  let tableItems = menuItems.filter((m) => {
    if (itemSearch && !m.name.toLowerCase().includes(itemSearch)) return false;
    if (restaurantSearch && !String(m.restaurant?.name || "").toLowerCase().includes(restaurantSearch)) return false;
    if (categoryFilter && String(m.category || "").toLowerCase() !== categoryFilter.toLowerCase()) return false;
    if (availabilityFilter === "available" && !m.isAvailable) return false;
    if (availabilityFilter === "unavailable" && m.isAvailable) return false;
    if (minRating !== null && (m.reviewCount === 0 || m.rating < minRating)) return false;
    if (maxRating !== null && (m.reviewCount === 0 || m.rating > maxRating)) return false;
    if (query.dateFrom && m.lastReviewedAt && new Date(m.lastReviewedAt) < new Date(query.dateFrom)) return false;
    if (query.dateTo && m.lastReviewedAt && new Date(m.lastReviewedAt) > new Date(query.dateTo)) return false;
    return true;
  });

  tableItems.sort((a, b) => {
    const mul = sortDir === "asc" ? 1 : -1;
    if (sortBy === "rating") return (a.rating - b.rating) * mul;
    if (sortBy === "price") return (a.price - b.price) * mul;
    if (sortBy === "name") return a.name.localeCompare(b.name) * mul;
    if (sortBy === "lastReviewedAt") {
      return ((a.lastReviewedAt ? new Date(a.lastReviewedAt).getTime() : 0) - (b.lastReviewedAt ? new Date(b.lastReviewedAt).getTime() : 0)) * mul;
    }
    return (a.reviewCount - b.reviewCount) * mul;
  });

  const pagedTableItems = tableItems.slice((page - 1) * limit, page * limit).map((m) => ({
    id: m.id,
    name: m.name,
    image: m.image,
    category: m.category,
    canonicalItemKey: m.canonicalItemKey,
    price: m.price,
    isAvailable: m.isAvailable,
    averageRating: m.reviewCount > 0 ? m.rating : null,
    totalReviews: m.reviewCount,
    lastReviewedAt: m.lastReviewedAt,
    restaurantId: m.restaurantId,
    restaurantName: m.restaurant?.name || "",
  }));

  // Cross-restaurant comparison: group ONLY by canonicalItemKey when present,
  // or by exact normalized (name + category) across distinct restaurants.
  const comparisonGroups = new Map();
  for (const m of menuItems) {
    const key = m.canonicalItemKey
      ? `canonical:${m.canonicalItemKey.toLowerCase()}`
      : `exact:${m.name.trim().toLowerCase()}::${String(m.category || "").trim().toLowerCase()}`;
    const group = comparisonGroups.get(key) || {
      key,
      label: m.name.trim(),
      category: m.category,
      isCanonical: Boolean(m.canonicalItemKey),
      entries: [],
    };
    group.entries.push({
      menuItemId: m.id,
      restaurantId: m.restaurantId,
      restaurantName: m.restaurant?.name || "",
      averageRating: m.reviewCount > 0 ? m.rating : null,
      totalReviews: m.reviewCount,
      price: m.price,
    });
    comparisonGroups.set(key, group);
  }

  const crossRestaurantComparisons = Array.from(comparisonGroups.values())
    .filter((g) => new Set(g.entries.map((e) => e.restaurantId)).size >= 2)
    .slice(0, 25);

  const categories = Array.from(new Set(menuItems.map((m) => m.category).filter(Boolean))).sort();

  return {
    kpis: {
      totalRestaurants: restaurantsCount,
      totalMenuItems: menuItems.length,
      totalVerifiedReviews,
      overallPlatformRating,
      itemsWithoutReviewsCount: itemsWithoutReviews.length,
    },
    trends,
    highlights: {
      highestRatedItems: highestRatedItems.map((m) => ({
        id: m.id,
        name: m.name,
        restaurantId: m.restaurantId,
        restaurantName: m.restaurant?.name,
        averageRating: m.rating,
        totalReviews: m.reviewCount,
      })),
      lowestRatedItems: lowestRatedItems.map((m) => ({
        id: m.id,
        name: m.name,
        restaurantId: m.restaurantId,
        restaurantName: m.restaurant?.name,
        averageRating: m.rating,
        totalReviews: m.reviewCount,
      })),
      mostReviewedItems: mostReviewedItems.map((m) => ({
        id: m.id,
        name: m.name,
        restaurantId: m.restaurantId,
        restaurantName: m.restaurant?.name,
        averageRating: m.rating,
        totalReviews: m.reviewCount,
      })),
      topRestaurants,
    },
    categories,
    menuItemsTable: pagedTableItems,
    pagination: {
      page,
      limit,
      total: tableItems.length,
      totalPages: Math.max(Math.ceil(tableItems.length / limit), 1),
    },
    crossRestaurantComparisons,
  };
}

export async function getSuperAdminModerationQueue(prisma, query = {}) {
  const page = Math.max(Number(query.page || 1), 1);
  const limit = Math.min(Math.max(Number(query.limit || 20), 1), 100);
  const statusFilter = query.moderationStatus ? String(query.moderationStatus).toUpperCase() : null;
  const reportedOnly = String(query.reportedOnly || "") === "true";
  const restaurantId = query.restaurantId ? Number(query.restaurantId) : null;
  const menuItemId = query.menuItemId ? Number(query.menuItemId) : null;
  const rating = query.rating ? Number(query.rating) : null;
  const search = String(query.search || "").trim();

  const where = {
    ...(statusFilter ? { moderationStatus: statusFilter } : {}),
    ...(reportedOnly ? { reportCount: { gt: 0 } } : {}),
    ...(restaurantId ? { restaurantId } : {}),
    ...(menuItemId ? { menuItemId } : {}),
    ...(rating >= 1 && rating <= 5 ? { foodRating: rating } : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.menuItemReview.count({ where }),
    prisma.menuItemReview.findMany({
      where,
      orderBy: [{ reportCount: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      include: {
        images: { orderBy: { sortOrder: "asc" } },
        menuItem: { select: { id: true, name: true, category: true } },
        restaurant: { select: { id: true, name: true } },
        reports: { orderBy: { createdAt: "desc" }, take: 5 },
        moderationLogs: { orderBy: { createdAt: "desc" }, take: 10 },
      },
    }),
  ]);

  return {
    reviews: rows.map((r) => ({
      ...serializePublicReview(r, { includeModeration: true }),
      reports: r.reports,
      moderationLogs: r.moderationLogs,
    })),
    pagination: { page, limit, total, totalPages: Math.max(Math.ceil(total / limit), 1) },
  };
}
