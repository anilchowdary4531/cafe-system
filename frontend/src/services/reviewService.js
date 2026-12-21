import { api, cachedGet, invalidateGetCache } from "../utils/apiClient";

export function invalidateReviewCaches() {
  invalidateGetCache({ urlStartsWith: "/owner/" });
  invalidateGetCache({ urlStartsWith: "/super-admin/reviews" });
  invalidateGetCache({ urlStartsWith: "/public/menu-items" });
}

export async function getOwnerReviewAnalytics(restaurantId, params = {}) {
  return cachedGet(`/owner/${restaurantId}/reviews/analytics`, {
    params,
    ttlMs: 30_000,
    staleMs: 60_000,
    scope: "staff",
    force: Boolean(params._force),
  });
}

export async function postOwnerReviewReply(restaurantId, reviewId, reply) {
  const res = await api.post(`/owner/${restaurantId}/reviews/${reviewId}/reply`, { reply });
  invalidateReviewCaches();
  return res.data;
}

export async function reportOwnerReview(restaurantId, reviewId, { reason, details }) {
  const res = await api.post(`/owner/${restaurantId}/reviews/${reviewId}/report`, { reason, details });
  invalidateReviewCaches();
  return res.data;
}

export async function getSuperAdminReviewAnalytics(params = {}) {
  return cachedGet("/super-admin/reviews/analytics", {
    params,
    ttlMs: 30_000,
    staleMs: 60_000,
    scope: "staff",
    force: Boolean(params._force),
  });
}

export async function getSuperAdminMenuItemDetail(menuItemId, params = {}) {
  const res = await api.get(`/super-admin/reviews/menu-items/${menuItemId}`, { params });
  return res.data;
}

export async function getSuperAdminModerationQueue(params = {}) {
  const res = await api.get("/super-admin/reviews/moderation", { params });
  return res.data;
}

export async function moderateReviewAdmin(reviewId, { action, reason }) {
  const res = await api.post(`/super-admin/reviews/${reviewId}/moderate`, { action, reason });
  invalidateReviewCaches();
  return res.data;
}

export async function getReviewModerationLogs(reviewId) {
  const res = await api.get(`/super-admin/reviews/${reviewId}/audit-logs`);
  return res.data;
}
