import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import {
  Star,
  MessageSquare,
  Flag,
  CheckCircle2,
  Search,
  TrendingUp,
  TrendingDown,
  Award,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  getOwnerReviewAnalytics,
  postOwnerReviewReply,
  reportOwnerReview,
} from "../../services/reviewService";

export default function OwnerMenuReviews() {
  const { user, activeRestaurantId } = useAuth();
  const restaurantId = activeRestaurantId || user?.restaurantId;

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [ratingFilter, setRatingFilter] = useState("");
  const [selectedMenuItemId, setSelectedMenuItemId] = useState("");
  const [page, setPage] = useState(1);

  const [replyTarget, setReplyTarget] = useState(null);
  const [replyText, setReplyText] = useState("");
  const [reportTarget, setReportTarget] = useState(null);
  const [reportReason, setReportReason] = useState("");
  const [reportDetails, setReportDetails] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  const loadAnalytics = useCallback(async (force = false) => {
    if (!restaurantId) return;
    setLoading(true);
    setError("");
    try {
      const res = await getOwnerReviewAnalytics(restaurantId, {
        search: search || undefined,
        rating: ratingFilter || undefined,
        menuItemId: selectedMenuItemId || undefined,
        page,
        limit: 15,
        _force: force || undefined,
      });
      setData(res);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load menu reviews");
    } finally {
      setLoading(false);
    }
  }, [restaurantId, search, ratingFilter, selectedMenuItemId, page]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const handleSubmitReply = async (e) => {
    e.preventDefault();
    if (!replyTarget || !replyText.trim()) return;
    setActionBusy(true);
    try {
      await postOwnerReviewReply(restaurantId, replyTarget.id, replyText.trim());
      setReplyTarget(null);
      setReplyText("");
      await loadAnalytics(true);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to post reply");
    } finally {
      setActionBusy(false);
    }
  };

  const handleSubmitReport = async (e) => {
    e.preventDefault();
    if (!reportTarget || !reportReason.trim()) return;
    setActionBusy(true);
    try {
      await reportOwnerReview(restaurantId, reportTarget.id, {
        reason: reportReason.trim(),
        details: reportDetails.trim() || undefined,
      });
      setReportTarget(null);
      setReportReason("");
      setReportDetails("");
      await loadAnalytics(true);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to report review");
    } finally {
      setActionBusy(false);
    }
  };

  const kpis = data?.kpis || {};
  const distribution = data?.distribution || { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const percentages = data?.percentages || { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

  return (
    <div className="p-4 md:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Menu Ratings & Reviews</h1>
          <p className="text-sm text-gray-500">
            Verified customer feedback, dish performance, and public responses for your restaurant.
          </p>
        </div>
        <button
          onClick={() => loadAnalytics(true)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-gray-200 bg-white text-sm font-medium hover:bg-gray-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white border border-gray-200 shadow-sm">
          <div className="text-xs font-medium text-gray-500 uppercase">Overall Food Rating</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-gray-900">
              {kpis.overallFoodRating ? kpis.overallFoodRating.toFixed(2) : "—"}
            </span>
            <Star className="w-5 h-5 text-amber-500 fill-amber-500" />
          </div>
          <div className="mt-1 text-xs text-gray-500">
            {kpis.totalReviews || 0} verified reviews
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white border border-gray-200 shadow-sm">
          <div className="text-xs font-medium text-gray-500 uppercase">Total Menu Items</div>
          <div className="mt-2 text-3xl font-extrabold text-gray-900">{kpis.totalMenuItems || 0}</div>
          <div className="mt-1 text-xs text-gray-500">
            {kpis.itemsWithReviewsCount || 0} with reviews • {kpis.itemsWithoutReviewsCount || 0} unrated
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white border border-gray-200 shadow-sm">
          <div className="text-xs font-medium text-gray-500 uppercase">Top Dish</div>
          <div className="mt-2 text-lg font-bold text-gray-900 truncate">
            {data?.highlights?.highestRatedDishes?.[0]?.name || "No ratings yet"}
          </div>
          <div className="mt-1 text-xs text-emerald-600 font-medium">
            {data?.highlights?.highestRatedDishes?.[0]
              ? `${data.highlights.highestRatedDishes[0].rating.toFixed(1)} ★ (${data.highlights.highestRatedDishes[0].reviewCount})`
              : "Awaiting first review"}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white border border-gray-200 shadow-sm">
          <div className="text-xs font-medium text-gray-500 uppercase">Needs Attention</div>
          <div className="mt-2 text-lg font-bold text-gray-900 truncate">
            {data?.highlights?.lowestRatedDishes?.[0]?.name || "None"}
          </div>
          <div className="mt-1 text-xs text-amber-600 font-medium">
            {data?.highlights?.lowestRatedDishes?.[0]
              ? `${data.highlights.lowestRatedDishes[0].rating.toFixed(1)} ★ (${data.highlights.lowestRatedDishes[0].reviewCount})`
              : "No low-rated dishes"}
          </div>
        </div>
      </div>

      {/* Distribution & Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-white border border-gray-200 shadow-sm">
          <h2 className="text-base font-semibold mb-4">Star Rating Distribution</h2>
          <div className="space-y-3">
            {[5, 4, 3, 2, 1].map((star) => (
              <div key={star} className="flex items-center gap-3 text-sm">
                <span className="w-10 font-medium text-gray-700">{star} ★</span>
                <div className="flex-1 h-2.5 bg-gray-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-400 rounded-full"
                    style={{ width: `${percentages[star] || 0}%` }}
                  />
                </div>
                <span className="w-20 text-right text-xs text-gray-500">
                  {distribution[star] || 0} ({percentages[star] || 0}%)
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white border border-gray-200 shadow-sm">
          <h2 className="text-base font-semibold mb-4">Rating Trend (Last 30 Days)</h2>
          {data?.trends?.length ? (
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.trends}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis domain={[1, 5]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="averageRating"
                    stroke="#f59e0b"
                    fill="#fef3c7"
                    name="Avg Rating"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-48 flex items-center justify-center text-sm text-gray-400">
              No rating trend data in the selected window yet.
            </div>
          )}
        </div>
      </div>

      {/* Dish Highlights */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <DishHighlightCard
          title="Highest Rated Dishes"
          icon={<Award className="w-4 h-4 text-emerald-600" />}
          items={data?.highlights?.highestRatedDishes || []}
          emptyText="No rated dishes yet"
        />
        <DishHighlightCard
          title="Most Reviewed Dishes"
          icon={<TrendingUp className="w-4 h-4 text-blue-600" />}
          items={data?.highlights?.mostReviewedDishes || []}
          emptyText="No reviewed dishes yet"
        />
        <DishHighlightCard
          title="Items Without Reviews"
          icon={<TrendingDown className="w-4 h-4 text-gray-500" />}
          items={data?.highlights?.itemsWithoutReviews || []}
          emptyText="All menu items have reviews"
          unrated
        />
      </div>

      {/* Filters & Reviews Feed */}
      <div className="p-5 rounded-xl bg-white border border-gray-200 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
          <h2 className="text-base font-semibold">Customer Reviews</h2>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search dish or review..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="pl-9 pr-3 py-1.5 text-sm border border-gray-200 rounded-lg"
              />
            </div>
            <select
              value={selectedMenuItemId}
              onChange={(e) => {
                setSelectedMenuItemId(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg"
            >
              <option value="">All Dishes</option>
              {(data?.menuItems || []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.reviewCount || 0})
                </option>
              ))}
            </select>
            <select
              value={ratingFilter}
              onChange={(e) => {
                setRatingFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg"
            >
              <option value="">All Stars</option>
              {[5, 4, 3, 2, 1].map((s) => (
                <option key={s} value={s}>{s} Stars</option>
              ))}
            </select>
          </div>
        </div>

        {loading && !data ? (
          <div className="py-10 text-center text-sm text-gray-500">Loading reviews...</div>
        ) : !data?.reviews?.length ? (
          <div className="py-10 text-center text-sm text-gray-500">No reviews match the current filter.</div>
        ) : (
          <div className="divide-y divide-gray-100">
            {data.reviews.map((rev) => (
              <div key={rev.id} className="py-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-gray-900">{rev.menuItemName}</span>
                    <span className="text-xs text-gray-400">•</span>
                    <span className="text-xs text-gray-600">{rev.customerName}</span>
                    {rev.isVerifiedPurchase && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-medium">
                        <CheckCircle2 className="w-3 h-3" /> Verified Purchase
                      </span>
                    )}
                    {rev.moderationStatus === "FLAGGED" && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[11px] font-medium">
                        <AlertTriangle className="w-3 h-3" /> Flagged
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1 font-bold text-sm text-amber-600">
                      {rev.foodRating}.0 <Star className="w-4 h-4 fill-amber-500 text-amber-500" />
                    </span>
                    <span className="text-xs text-gray-400">
                      {new Date(rev.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                </div>

                {rev.title && <div className="font-medium text-sm text-gray-800">{rev.title}</div>}
                {rev.description && <p className="text-sm text-gray-600">{rev.description}</p>}

                {(rev.packagingRating || rev.deliveryRating) && (
                  <div className="flex gap-4 text-xs text-gray-500">
                    {rev.packagingRating && <span>Packaging: {rev.packagingRating}/5</span>}
                    {rev.deliveryRating && <span>Delivery: {rev.deliveryRating}/5</span>}
                  </div>
                )}

                {rev.images?.length > 0 && (
                  <div className="flex gap-2 pt-1">
                    {rev.images.map((img) => (
                      <img
                        key={img.id}
                        src={img.url}
                        alt="Customer upload"
                        className="w-16 h-16 object-cover rounded-lg border border-gray-200"
                      />
                    ))}
                  </div>
                )}

                {rev.ownerReply && (
                  <div className="mt-2 p-3 rounded-lg bg-gray-50 border border-gray-200 text-sm">
                    <div className="text-xs font-semibold text-gray-700 mb-0.5">Your Public Response</div>
                    <div className="text-gray-600">{rev.ownerReply}</div>
                  </div>
                )}

                <div className="flex items-center gap-3 pt-1">
                  <button
                    onClick={() => {
                      setReplyTarget(rev);
                      setReplyText(rev.ownerReply || "");
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    {rev.ownerReply ? "Edit Reply" : "Reply"}
                  </button>
                  <button
                    onClick={() => {
                      setReportTarget(rev);
                      setReportReason("");
                      setReportDetails("");
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 hover:underline"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    Report
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {data?.pagination && data.pagination.totalPages > 1 && (
          <div className="flex items-center justify-between pt-3 border-t border-gray-100 text-sm">
            <span className="text-gray-500">
              Page {data.pagination.page} of {data.pagination.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded border border-gray-200 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                disabled={page >= data.pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded border border-gray-200 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Reply Modal */}
      {replyTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReply}
            className="bg-white rounded-xl max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold">Public Reply to {replyTarget.customerName}</h3>
            <textarea
              required
              rows={4}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Thank your customer or address their feedback..."
              className="w-full p-3 border border-gray-200 rounded-lg text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                className="px-4 py-2 text-sm rounded-lg border border-gray-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className="px-4 py-2 text-sm rounded-lg bg-amber-600 text-white font-medium disabled:opacity-50"
              >
                {actionBusy ? "Saving..." : "Post Reply"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReport}
            className="bg-white rounded-xl max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold">Report Inappropriate Review</h3>
            <p className="text-xs text-gray-500">
              Reported reviews are escalated to Super Admin moderation. Owners cannot directly delete or alter customer ratings.
            </p>
            <select
              required
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full p-2.5 border border-gray-200 rounded-lg text-sm"
            >
              <option value="">Select reason...</option>
              <option value="Abusive or profane language">Abusive or profane language</option>
              <option value="Spam or promotional content">Spam or promotional content</option>
              <option value="Irrelevant or off-topic">Irrelevant or off-topic</option>
              <option value="Suspected fake or malicious review">Suspected fake or malicious review</option>
            </select>
            <textarea
              rows={3}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Optional details for Super Admin..."
              className="w-full p-3 border border-gray-200 rounded-lg text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="px-4 py-2 text-sm rounded-lg border border-gray-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className="px-4 py-2 text-sm rounded-lg bg-rose-600 text-white font-medium disabled:opacity-50"
              >
                {actionBusy ? "Submitting..." : "Submit Report"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function DishHighlightCard({ title, icon, items, emptyText, unrated = false }) {
  return (
    <div className="p-4 rounded-xl bg-white border border-gray-200 shadow-sm">
      <div className="flex items-center gap-2 mb-3">
        {icon}
        <h3 className="text-sm font-semibold text-gray-800">{title}</h3>
      </div>
      {!items.length ? (
        <div className="text-xs text-gray-400">{emptyText}</div>
      ) : (
        <ul className="space-y-2">
          {items.slice(0, 5).map((item) => (
            <li key={item.id} className="flex items-center justify-between text-xs">
              <span className="font-medium text-gray-700 truncate pr-2">{item.name}</span>
              <span className="text-gray-500 shrink-0">
                {unrated ? "No ratings yet" : `${Number(item.rating || 0).toFixed(1)} ★ (${item.reviewCount})`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
