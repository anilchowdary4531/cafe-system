/**
 * Rating Calculation Engine
 * Maintains accurate, transaction-safe rating aggregates and star distributions
 * for MenuItems and Restaurants based solely on verified, published reviews.
 */

export function buildEmptyDistribution() {
  return { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
}

export function computeDistributionPercentages(distribution, totalReviews) {
  const total = Number(totalReviews || 0);
  const pct = {};
  for (const star of [1, 2, 3, 4, 5]) {
    const count = Number(distribution[star] || 0);
    pct[star] = total > 0 ? Math.round((count / total) * 1000) / 10 : 0;
  }
  return pct;
}

export async function recomputeMenuItemRating(tx, menuItemId) {
  const id = Number(menuItemId);
  if (!id) return null;

  const grouped = await tx.menuItemReview.groupBy({
    by: ["foodRating"],
    where: {
      menuItemId: id,
      isVerifiedPurchase: true,
      moderationStatus: "PUBLISHED",
    },
    _count: { _all: true },
    _max: { createdAt: true },
  });

  const distribution = buildEmptyDistribution();
  let totalReviews = 0;
  let ratingSum = 0;
  let lastReviewedAt = null;

  for (const row of grouped) {
    const star = Number(row.foodRating);
    const count = Number(row._count?._all || 0);
    if (star >= 1 && star <= 5 && count > 0) {
      distribution[star] = count;
      totalReviews += count;
      ratingSum += star * count;
      if (row._max?.createdAt && (!lastReviewedAt || row._max.createdAt > lastReviewedAt)) {
        lastReviewedAt = row._max.createdAt;
      }
    }
  }

  const averageRating = totalReviews > 0 ? Math.round((ratingSum / totalReviews) * 100) / 100 : 0;

  await tx.menuItem.update({
    where: { id },
    data: {
      rating: averageRating,
      reviewCount: totalReviews,
      ratingSum,
      rating1Count: distribution[1],
      rating2Count: distribution[2],
      rating3Count: distribution[3],
      rating4Count: distribution[4],
      rating5Count: distribution[5],
      lastReviewedAt,
    },
  });

  return {
    menuItemId: id,
    averageRating,
    totalReviews,
    ratingSum,
    distribution,
    percentages: computeDistributionPercentages(distribution, totalReviews),
    lastReviewedAt,
  };
}

export async function recomputeRestaurantRating(tx, restaurantId) {
  const id = Number(restaurantId);
  if (!id) return null;

  const agg = await tx.menuItemReview.aggregate({
    where: {
      restaurantId: id,
      isVerifiedPurchase: true,
      moderationStatus: "PUBLISHED",
    },
    _count: { _all: true },
    _sum: { foodRating: true },
  });

  const totalReviews = Number(agg._count?._all || 0);
  const ratingSum = Number(agg._sum?.foodRating || 0);
  const averageFoodRating = totalReviews > 0 ? Math.round((ratingSum / totalReviews) * 100) / 100 : 0;

  await tx.restaurant.update({
    where: { id },
    data: {
      averageFoodRating,
      totalReviews,
    },
  });

  return {
    restaurantId: id,
    averageFoodRating,
    totalReviews,
  };
}

export async function getRatingTrends(prisma, { restaurantId = null, menuItemId = null, days = 30 } = {}) {
  const lookbackDays = Math.min(Math.max(Number(days || 30), 1), 365);
  const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);

  const where = {
    isVerifiedPurchase: true,
    moderationStatus: "PUBLISHED",
    createdAt: { gte: since },
    ...(restaurantId ? { restaurantId: Number(restaurantId) } : {}),
    ...(menuItemId ? { menuItemId: Number(menuItemId) } : {}),
  };

  const rows = await prisma.menuItemReview.findMany({
    where,
    select: {
      foodRating: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  const buckets = new Map();
  for (const row of rows) {
    const dayKey = row.createdAt.toISOString().slice(0, 10);
    const entry = buckets.get(dayKey) || { date: dayKey, count: 0, sum: 0 };
    entry.count += 1;
    entry.sum += Number(row.foodRating || 0);
    buckets.set(dayKey, entry);
  }

  return Array.from(buckets.values()).map((b) => ({
    date: b.date,
    reviewCount: b.count,
    averageRating: b.count > 0 ? Math.round((b.sum / b.count) * 100) / 100 : 0,
  }));
}

export async function getMenuItemRatingSummary(prisma, menuItemId, { trendDays = 30 } = {}) {
  const id = Number(menuItemId);
  const item = await prisma.menuItem.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      rating: true,
      reviewCount: true,
      rating1Count: true,
      rating2Count: true,
      rating3Count: true,
      rating4Count: true,
      rating5Count: true,
      lastReviewedAt: true,
    },
  });

  if (!item) return null;

  const distribution = {
    1: Number(item.rating1Count || 0),
    2: Number(item.rating2Count || 0),
    3: Number(item.rating3Count || 0),
    4: Number(item.rating4Count || 0),
    5: Number(item.rating5Count || 0),
  };

  const totalReviews = Number(item.reviewCount || 0);
  const averageRating = totalReviews > 0 ? Number(item.rating || 0) : 0;
  const trends = await getRatingTrends(prisma, { menuItemId: id, days: trendDays });

  return {
    menuItemId: item.id,
    name: item.name,
    averageRating: totalReviews > 0 ? averageRating : null,
    totalReviews,
    distribution,
    percentages: computeDistributionPercentages(distribution, totalReviews),
    lastReviewedAt: item.lastReviewedAt,
    trends,
  };
}
