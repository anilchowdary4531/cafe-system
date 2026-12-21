import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import reviewRoutes from "../routes/reviews.js";
import { validateReviewImageBuffer, MAX_REVIEW_PHOTO_BYTES } from "../services/reviewPhotoService.js";
import { triggerOrderDeliveredReviewRequest } from "../services/reviewNotificationService.js";

/**
 * In-memory transactional Prisma mock for isolated, deterministic testing
 * of all 20 review & rating scenarios without requiring an external Postgres daemon.
 */
function createInMemoryPrisma() {
  const state = {
    restaurants: [
      { id: 1, name: "Cafe King", slug: "cafe-king", city: "Hyderabad", isActive: true, averageFoodRating: 0, totalReviews: 0 },
      { id: 2, name: "Spice Hub", slug: "spice-hub", city: "Hyderabad", isActive: true, averageFoodRating: 0, totalReviews: 0 },
    ],
    users: [
      { id: 10, email: "owner1@tiffzy.com", role: "OWNER", restaurantId: 1, isActive: true, sessionVersion: 1, mustChangePassword: false },
      { id: 20, email: "owner2@tiffzy.com", role: "OWNER", restaurantId: 2, isActive: true, sessionVersion: 1, mustChangePassword: false },
      { id: 99, email: "super@tiffzy.com", role: "SUPER_ADMIN", restaurantId: null, isActive: true, sessionVersion: 1, mustChangePassword: false },
    ],
    menuItems: [
      {
        id: 101, restaurantId: 1, name: "Chicken Biryani", category: "Biryani", price: 250,
        isAvailable: true, rating: 0, reviewCount: 0, ratingSum: 0,
        rating1Count: 0, rating2Count: 0, rating3Count: 0, rating4Count: 0, rating5Count: 0,
        lastReviewedAt: null, canonicalItemKey: "chicken-biryani", image: "/uploads/biryani.jpg",
      },
      {
        id: 102, restaurantId: 1, name: "Paneer Tikka", category: "Starters", price: 220,
        isAvailable: true, rating: 0, reviewCount: 0, ratingSum: 0,
        rating1Count: 0, rating2Count: 0, rating3Count: 0, rating4Count: 0, rating5Count: 0,
        lastReviewedAt: null, canonicalItemKey: null, image: null,
      },
      {
        id: 201, restaurantId: 2, name: "Chicken Biryani", category: "Biryani", price: 270,
        isAvailable: true, rating: 0, reviewCount: 0, ratingSum: 0,
        rating1Count: 0, rating2Count: 0, rating3Count: 0, rating4Count: 0, rating5Count: 0,
        lastReviewedAt: null, canonicalItemKey: "chicken-biryani", image: null,
      },
    ],
    customers: [
      { id: 501, restaurantId: 1, phone: "9876543210", name: "Anil Kumar" },
      { id: 502, restaurantId: 2, phone: "9876543210", name: "Anil Kumar" },
      { id: 503, restaurantId: 1, phone: "9111111111", name: "Other User" },
    ],
    orders: [
      { id: 1001, orderNo: "TK10245", restaurantId: 1, customerId: 501, phone: "9876543210", customerName: "Anil Kumar", status: "DELIVERED", createdAt: new Date(), updatedAt: new Date() },
      { id: 1002, orderNo: "TK10246", restaurantId: 1, customerId: 501, phone: "9876543210", customerName: "Anil Kumar", status: "PREPARING", createdAt: new Date(), updatedAt: new Date() },
      { id: 1003, orderNo: "TK10247", restaurantId: 2, customerId: 502, phone: "9876543210", customerName: "Anil Kumar", status: "DELIVERED", createdAt: new Date(), updatedAt: new Date() },
      { id: 1004, orderNo: "TK10248", restaurantId: 1, customerId: 503, phone: "9111111111", customerName: "Other User", status: "DELIVERED", createdAt: new Date(), updatedAt: new Date() },
    ],
    orderItems: [
      { id: 2001, orderId: 1001, menuItemId: 101, itemName: "Chicken Biryani", qty: 1, price: 250, total: 250 },
      { id: 2002, orderId: 1001, menuItemId: 102, itemName: "Paneer Tikka", qty: 1, price: 220, total: 220 },
      { id: 2003, orderId: 1002, menuItemId: 101, itemName: "Chicken Biryani", qty: 1, price: 250, total: 250 },
      { id: 2004, orderId: 1003, menuItemId: 201, itemName: "Chicken Biryani", qty: 1, price: 270, total: 270 },
      { id: 2005, orderId: 1004, menuItemId: 101, itemName: "Chicken Biryani", qty: 1, price: 250, total: 250 },
    ],
    kotItems: [
      // Order item 2002 in order 1001 was cancelled in KOT
      { id: 3001, orderId: 1001, orderItemId: 2001, status: "SERVED" },
      { id: 3002, orderId: 1001, orderItemId: 2002, status: "CANCELLED" },
    ],
    reviews: [],
    reviewImages: [],
    moderationLogs: [],
    reports: [],
    notifications: [],
    notificationPreferences: [],
    deviceTokens: [],
    seq: { review: 1, image: 1, log: 1, report: 1, notif: 1 },
  };

  const prisma = {
    $transaction: async (fn) => fn(prisma),
    restaurant: {
      findUnique: async ({ where }) => state.restaurants.find((r) => r.id === Number(where.id)) || null,
      count: async ({ where } = {}) => state.restaurants.filter((r) => (where?.isActive !== undefined ? r.isActive === where.isActive : true)).length,
      update: async ({ where, data }) => {
        const r = state.restaurants.find((x) => x.id === Number(where.id));
        if (r) Object.assign(r, data);
        return r;
      },
    },
    user: {
      findUnique: async ({ where }) => state.users.find((u) => u.id === Number(where.id)) || null,
    },
    customer: {
      findFirst: async ({ where }) => state.customers.find((c) => c.restaurantId === where.restaurantId) || null,
    },
    customerAccount: {
      findFirst: async () => null,
    },
    menuItem: {
      findUnique: async ({ where, include }) => {
        const m = state.menuItems.find((x) => x.id === Number(where.id)) || null;
        if (!m) return null;
        if (include?.restaurant) {
          return { ...m, restaurant: state.restaurants.find((r) => r.id === m.restaurantId) };
        }
        return m;
      },
      findMany: async ({ where, include } = {}) => {
        return state.menuItems
          .filter((m) => (!where?.restaurantId ? true : m.restaurantId === Number(where.restaurantId)))
          .map((m) => ({
            ...m,
            ...(include?.restaurant ? { restaurant: state.restaurants.find((r) => r.id === m.restaurantId) } : {}),
          }));
      },
      update: async ({ where, data }) => {
        const m = state.menuItems.find((x) => x.id === Number(where.id));
        if (m) Object.assign(m, data);
        return m;
      },
    },
    order: {
      findUnique: async ({ where, include }) => {
        const o = state.orders.find((x) => x.id === Number(where.id)) || null;
        if (!o) return null;
        const items = state.orderItems
          .filter((it) => it.orderId === o.id)
          .map((it) => ({
            ...it,
            menuItem: state.menuItems.find((m) => m.id === it.menuItemId) || null,
            review: state.reviews.find((r) => r.orderItemId === it.id) || null,
          }));
        const kots = [
          {
            items: state.kotItems.filter((ki) => ki.orderId === o.id),
          },
        ];
        return {
          ...o,
          ...(include?.restaurant ? { restaurant: state.restaurants.find((r) => r.id === o.restaurantId) } : {}),
          ...(include?.items ? { items } : {}),
          ...(include?.kots ? { kots } : {}),
        };
      },
    },
    orderItem: {
      findMany: async ({ where }) => state.orderItems.filter((it) => it.orderId === Number(where.orderId)),
    },
    kitchenOrderTicketItem: {
      findMany: async ({ where }) => state.kotItems.filter((ki) => ki.orderId === Number(where.kot?.orderId)),
    },
    menuItemReview: {
      findUnique: async ({ where, include }) => {
        const r = state.reviews.find((x) =>
          where.id !== undefined ? x.id === Number(where.id) : x.orderItemId === Number(where.orderItemId)
        ) || null;
        if (!r) return null;
        return {
          ...r,
          ...(include?.images ? { images: state.reviewImages.filter((im) => im.reviewId === r.id) } : {}),
          ...(include?.menuItem ? { menuItem: state.menuItems.find((m) => m.id === r.menuItemId) } : {}),
          ...(include?.restaurant ? { restaurant: state.restaurants.find((rest) => rest.id === r.restaurantId) } : {}),
        };
      },
      create: async ({ data }) => {
        if (state.reviews.some((r) => r.orderItemId === data.orderItemId)) {
          const err = new Error("Unique constraint failed");
          err.code = "P2002";
          throw err;
        }
        const now = new Date();
        const rev = {
          id: state.seq.review++,
          ...data,
          reportCount: 0,
          editCount: 0,
          lastEditedAt: null,
          ownerReply: null,
          ownerRepliedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        delete rev.images;
        state.reviews.push(rev);
        return {
          ...rev,
          images: [],
          menuItem: state.menuItems.find((m) => m.id === rev.menuItemId),
          restaurant: state.restaurants.find((r) => r.id === rev.restaurantId),
        };
      },
      update: async ({ where, data, include }) => {
        const rev = state.reviews.find((r) => r.id === Number(where.id));
        if (!rev) return null;
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === "object" && v.increment !== undefined) {
            rev[k] = Number(rev[k] || 0) + v.increment;
          } else {
            rev[k] = v;
          }
        }
        rev.updatedAt = new Date();
        return {
          ...rev,
          ...(include?.images ? { images: state.reviewImages.filter((im) => im.reviewId === rev.id) } : {}),
          ...(include?.menuItem ? { menuItem: state.menuItems.find((m) => m.id === rev.menuItemId) } : {}),
          ...(include?.restaurant ? { restaurant: state.restaurants.find((r) => r.id === rev.restaurantId) } : {}),
        };
      },
      count: async ({ where } = {}) => {
        return prisma.menuItemReview._filter(where).length;
      },
      findMany: async ({ where, orderBy, skip = 0, take = 50, include } = {}) => {
        let list = prisma.menuItemReview._filter(where);
        if (Array.isArray(orderBy) && orderBy[0]?.foodRating === "desc") {
          list = [...list].sort((a, b) => b.foodRating - a.foodRating);
        } else if (Array.isArray(orderBy) && orderBy[0]?.foodRating === "asc") {
          list = [...list].sort((a, b) => a.foodRating - b.foodRating);
        } else {
          list = [...list].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        }
        return list.slice(skip, skip + take).map((r) => ({
          ...r,
          ...(include?.images ? { images: state.reviewImages.filter((im) => im.reviewId === r.id) } : {}),
          ...(include?.menuItem ? { menuItem: state.menuItems.find((m) => m.id === r.menuItemId) } : {}),
          ...(include?.restaurant ? { restaurant: state.restaurants.find((rest) => rest.id === r.restaurantId) } : {}),
          ...(include?.reports ? { reports: state.reports.filter((rp) => rp.reviewId === r.id) } : {}),
          ...(include?.moderationLogs ? { moderationLogs: state.moderationLogs.filter((lg) => lg.reviewId === r.id) } : {}),
        }));
      },
      groupBy: async ({ where }) => {
        const list = prisma.menuItemReview._filter(where);
        const byStar = new Map();
        for (const r of list) {
          const entry = byStar.get(r.foodRating) || { foodRating: r.foodRating, _count: { _all: 0 }, _max: { createdAt: r.createdAt } };
          entry._count._all += 1;
          if (r.createdAt > entry._max.createdAt) entry._max.createdAt = r.createdAt;
          byStar.set(r.foodRating, entry);
        }
        return Array.from(byStar.values());
      },
      aggregate: async ({ where }) => {
        const list = prisma.menuItemReview._filter(where);
        const sum = list.reduce((acc, r) => acc + r.foodRating, 0);
        return { _count: { _all: list.length }, _sum: { foodRating: sum } };
      },
      _filter: (where = {}) => {
        return state.reviews.filter((r) => {
          if (where.menuItemId !== undefined && r.menuItemId !== Number(where.menuItemId)) return false;
          if (where.restaurantId !== undefined && r.restaurantId !== Number(where.restaurantId)) return false;
          if (where.isVerifiedPurchase !== undefined && r.isVerifiedPurchase !== where.isVerifiedPurchase) return false;
          if (where.moderationStatus) {
            if (typeof where.moderationStatus === "string" && r.moderationStatus !== where.moderationStatus) return false;
            if (where.moderationStatus.in && !where.moderationStatus.in.includes(r.moderationStatus)) return false;
          }
          if (where.foodRating !== undefined && r.foodRating !== Number(where.foodRating)) return false;
          if (where.reportCount?.gt !== undefined && r.reportCount <= where.reportCount.gt) return false;
          if (where.customerPhone?.in && !where.customerPhone.in.includes(r.customerPhone)) return false;
          return true;
        });
      },
    },
    reviewImage: {
      updateMany: async ({ where, data }) => {
        for (const im of state.reviewImages) {
          if (im.reviewId === Number(where.reviewId)) Object.assign(im, data);
        }
      },
    },
    reviewModerationLog: {
      create: async ({ data }) => {
        const log = { id: state.seq.log++, ...data, createdAt: new Date() };
        state.moderationLogs.push(log);
        return log;
      },
      findMany: async ({ where }) => state.moderationLogs.filter((l) => l.reviewId === Number(where.reviewId)),
    },
    reviewReport: {
      create: async ({ data }) => {
        const rp = { id: state.seq.report++, ...data, createdAt: new Date() };
        state.reports.push(rp);
        return rp;
      },
    },
    notification: {
      findUnique: async ({ where }) => {
        if (where.idempotencyKey) {
          return state.notifications.find((n) => n.idempotencyKey === where.idempotencyKey) || null;
        }
        return null;
      },
      create: async ({ data }) => {
        if (data.idempotencyKey && state.notifications.some((n) => n.idempotencyKey === data.idempotencyKey)) {
          const err = new Error("Unique constraint failed");
          err.code = "P2002";
          throw err;
        }
        const n = { id: state.seq.notif++, ...data, createdAt: new Date() };
        state.notifications.push(n);
        return n;
      },
    },
    notificationPreference: {
      findUnique: async () => null,
      findFirst: async () => null,
    },
    customerNotification: {
      create: async () => ({ id: 1 }),
    },
    deviceToken: {
      findMany: async () => [],
    },
  };

  return { prisma, state };
}

async function buildTestApp(prisma) {
  const app = Fastify();
  await app.register(jwt, { secret: "test-secret" });
  app.addHook("preHandler", async (req, reply) => {
    // Simulate server.js /owner/* guard
    if (req.url.startsWith("/owner/")) {
      await req.jwtVerify();
      if (req.user?.type === "customer") return reply.code(403).send({ message: "Forbidden" });
      const rid = Number(req.params?.restaurantId || 0);
      if (req.user?.role !== "SUPER_ADMIN" && Number(req.user?.restaurantId) !== rid) {
        return reply.code(403).send({ message: "Cross-restaurant access denied" });
      }
      req.staffActor = req.user;
    }
  });
  await reviewRoutes(app, { prisma });
  return app;
}

describe("Tiffzy Customer Reviews & Menu Rating Intelligence System", () => {
  let prisma;
  let state;
  let app;
  let customerToken;
  let otherCustomerToken;
  let owner1Token;
  let superAdminToken;

  beforeEach(async () => {
    ({ prisma, state } = createInMemoryPrisma());
    app = await buildTestApp(prisma);
    customerToken = app.jwt.sign({ type: "customer", phone: "9876543210", customerAccountId: 1, name: "Anil Kumar" });
    otherCustomerToken = app.jwt.sign({ type: "customer", phone: "9111111111", customerAccountId: 2, name: "Other User" });
    owner1Token = app.jwt.sign({ id: 10, role: "OWNER", restaurantId: 1, sessionVersion: 1 });
    superAdminToken = app.jwt.sign({ id: 99, role: "SUPER_ADMIN", restaurantId: null, sessionVersion: 1 });
  });

  it("1-7: Verified submission, delivery/cancelled/ownership/duplicate checks, and controlled editing", async () => {
    // 2. Reject before delivery
    const beforeDelivery = await app.inject({
      method: "POST",
      url: "/customer/reviews",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { orderId: 1002, orderItemId: 2003, menuItemId: 101, foodRating: 5 },
    });
    assert.equal(beforeDelivery.statusCode, 400);

    // 3. Reject cancelled KOT item (2002)
    const cancelledItem = await app.inject({
      method: "POST",
      url: "/customer/reviews",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { orderId: 1001, orderItemId: 2002, menuItemId: 102, foodRating: 4 },
    });
    assert.equal(cancelledItem.statusCode, 400);

    // 4. Reject reviewing another customer's order
    const wrongOwner = await app.inject({
      method: "POST",
      url: "/customer/reviews",
      headers: { authorization: `Bearer ${otherCustomerToken}` },
      payload: { orderId: 1001, orderItemId: 2001, menuItemId: 101, foodRating: 5 },
    });
    assert.equal(wrongOwner.statusCode, 403);

    // 5. Reject unpurchased item
    const unpurchased = await app.inject({
      method: "POST",
      url: "/customer/reviews",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { orderId: 1001, orderItemId: 9999, menuItemId: 101, foodRating: 5 },
    });
    assert.equal(unpurchased.statusCode, 404);

    // 1. Successful verified review submission
    const okRes = await app.inject({
      method: "POST",
      url: "/customer/reviews",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        orderId: 1001,
        orderItemId: 2001,
        menuItemId: 101,
        foodRating: 5,
        packagingRating: 4,
        deliveryRating: 5,
        title: "Amazing Biryani",
        description: "Rich aroma and generous portion!",
      },
    });
    assert.equal(okRes.statusCode, 201);
    const created = okRes.json();
    assert.equal(created.review.isVerifiedPurchase, true);
    assert.equal(created.itemSummary.averageRating, 5);
    assert.equal(created.itemSummary.totalReviews, 1);

    // 6. Duplicate review prevention
    const dupRes = await app.inject({
      method: "POST",
      url: "/customer/reviews",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { orderId: 1001, orderItemId: 2001, menuItemId: 101, foodRating: 4 },
    });
    assert.equal(dupRes.statusCode, 409);

    // 7 & 11. Review editing & aggregate recomputation
    const editRes = await app.inject({
      method: "PUT",
      url: `/customer/reviews/${created.review.id}`,
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { foodRating: 4, title: "Very Good Biryani" },
    });
    assert.equal(editRes.statusCode, 200);
    const edited = editRes.json();
    assert.equal(edited.itemSummary.averageRating, 4);
    assert.equal(edited.review.editCount, 1);
  });

  it("8-12: Rating distribution, Super Admin moderation (HIDE/RESTORE), and cross-restaurant isolation", async () => {
    // Customer 1 rates Cafe King Chicken Biryani = 5
    await app.inject({
      method: "POST",
      url: "/customer/reviews",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { orderId: 1001, orderItemId: 2001, menuItemId: 101, foodRating: 5 },
    });
    // Other customer rates Cafe King Chicken Biryani = 3
    const r2 = await app.inject({
      method: "POST",
      url: "/customer/reviews",
      headers: { authorization: `Bearer ${otherCustomerToken}` },
      payload: { orderId: 1004, orderItemId: 2005, menuItemId: 101, foodRating: 3 },
    });
    const rev2Id = r2.json().review.id;

    // Customer 1 rates Spice Hub Chicken Biryani (menuItemId 201) = 2
    await app.inject({
      method: "POST",
      url: "/customer/reviews",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { orderId: 1003, orderItemId: 2004, menuItemId: 201, foodRating: 2 },
    });

    // Cafe King Chicken Biryani should be (5+3)/2 = 4.0, NOT polluted by Spice Hub's 2.0
    const summaryRes = await app.inject({ method: "GET", url: "/public/menu-items/101/rating-summary" });
    assert.equal(summaryRes.statusCode, 200);
    const sum = summaryRes.json();
    assert.equal(sum.averageRating, 4);
    assert.equal(sum.totalReviews, 2);
    assert.equal(sum.distribution["5"], 1);
    assert.equal(sum.distribution["3"], 1);

    // Super Admin hides rev2 -> Cafe King Biryani becomes 5.0 (1 review)
    const hideRes = await app.inject({
      method: "POST",
      url: `/super-admin/reviews/${rev2Id}/moderate`,
      headers: { authorization: `Bearer ${superAdminToken}` },
      payload: { action: "HIDE", reason: "Policy violation" },
    });
    assert.equal(hideRes.statusCode, 200);
    assert.equal(hideRes.json().itemSummary.averageRating, 5);
    assert.equal(hideRes.json().itemSummary.totalReviews, 1);

    // Super Admin restores rev2 -> back to 4.0 (2 reviews)
    const restoreRes = await app.inject({
      method: "POST",
      url: `/super-admin/reviews/${rev2Id}/moderate`,
      headers: { authorization: `Bearer ${superAdminToken}` },
      payload: { action: "RESTORE", reason: "Cleared on review" },
    });
    assert.equal(restoreRes.statusCode, 200);
    assert.equal(restoreRes.json().itemSummary.averageRating, 4);
    assert.equal(state.moderationLogs.length, 2);

    // Super Admin global analytics & cross-restaurant comparison
    const globalRes = await app.inject({
      method: "GET",
      url: "/super-admin/reviews/analytics",
      headers: { authorization: `Bearer ${superAdminToken}` },
    });
    assert.equal(globalRes.statusCode, 200);
    const globalData = globalRes.json();
    assert.equal(globalData.kpis.totalVerifiedReviews, 3);
    assert.ok(globalData.crossRestaurantComparisons.length >= 1);
  });

  it("13-14: Restaurant-level access restrictions & owner reply", async () => {
    const sub = await app.inject({
      method: "POST",
      url: "/customer/reviews",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { orderId: 1001, orderItemId: 2001, menuItemId: 101, foodRating: 5, description: "Loved it" },
    });
    const reviewId = sub.json().review.id;

    // Owner 1 cannot access Restaurant 2 analytics
    const forbidden = await app.inject({
      method: "GET",
      url: "/owner/2/reviews/analytics",
      headers: { authorization: `Bearer ${owner1Token}` },
    });
    assert.equal(forbidden.statusCode, 403);

    // Owner 1 can reply to Restaurant 1 review
    const replyRes = await app.inject({
      method: "POST",
      url: `/owner/1/reviews/${reviewId}/reply`,
      headers: { authorization: `Bearer ${owner1Token}` },
      payload: { reply: "Thank you for dining with Cafe King!" },
    });
    assert.equal(replyRes.statusCode, 200);
    assert.equal(replyRes.json().review.ownerReply, "Thank you for dining with Cafe King!");
  });

  it("15: Photo upload magic-byte & size validation", () => {
    const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const ok = validateReviewImageBuffer(validJpeg, "image/jpeg");
    assert.equal(ok.mimeType, "image/jpeg");

    const spoofedHtml = Buffer.from("<html><script>alert(1)</script></html>");
    assert.throws(() => validateReviewImageBuffer(spoofedHtml, "image/jpeg"), /Invalid image format/);

    const tooLarge = Buffer.alloc(MAX_REVIEW_PHOTO_BYTES + 1, 0xff);
    assert.throws(() => validateReviewImageBuffer(tooLarge, "image/jpeg"), /exceeds maximum/);
  });

  it("19: No duplicate review request notifications for the same order", async () => {
    const order = state.orders[0];
    const first = await triggerOrderDeliveredReviewRequest({ prisma, order });
    const second = await triggerOrderDeliveredReviewRequest({ prisma, order });
    assert.equal(first.sent, true);
    assert.equal(second.sent, true);
    assert.equal(first.notification.id, second.notification.id);
    assert.equal(state.notifications.length, 1);
  });
});
