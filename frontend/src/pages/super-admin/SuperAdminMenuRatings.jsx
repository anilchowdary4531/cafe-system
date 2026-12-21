import { useCallback, useEffect, useState } from "react";
import SuperAdminSidebar from "../../components/super-admin/SuperAdminSidebar";
import {
  Menu as MenuIcon,
  Star,
  Search,
  ShieldAlert,
  Eye,
  EyeOff,
  RotateCcw,
  Flag,
  CheckCircle2,
  X,
  GitCompare,
  BarChart3,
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
  getSuperAdminMenuItemDetail,
  getSuperAdminModerationQueue,
  getSuperAdminReviewAnalytics,
  moderateReviewAdmin,
} from "../../services/reviewService";

export default function SuperAdminMenuRatings() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("overview"); // overview | items | compare | moderation

  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Table filters
  const [itemSearch, setItemSearch] = useState("");
  const [restaurantSearch, setRestaurantSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState("");
  const [minRating, setMinRating] = useState("");
  const [sortBy, setSortBy] = useState("reviewCount");
  const [sortDir, setSortDir] = useState("desc");
  const [page, setPage] = useState(1);

  // Item Detail Drawer
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedItemDetail, setSelectedItemDetail] = useState(null);

  // Moderation Queue
  const [modQueue, setModQueue] = useState({ reviews: [], pagination: null });
  const [modLoading, setModLoading] = useState(false);
  const [modStatus, setModStatus] = useState("");
  const [modReportedOnly, setModReportedOnly] = useState(false);
  const [modRating, setModRating] = useState("");
  const [modSearch, setModSearch] = useState("");
  const [modPage, setModPage] = useState(1);

  // Moderation Action Modal
  const [modTarget, setModTarget] = useState(null);
  const [modAction, setModAction] = useState("HIDE");
  const [modReason, setModReason] = useState("");
  const [modBusy, setModBusy] = useState(false);

  const loadAnalytics = useCallback(async (force = false) => {
    setLoading(true);
    setError("");
    try {
      const res = await getSuperAdminReviewAnalytics({
        itemSearch: itemSearch || undefined,
        restaurantSearch: restaurantSearch || undefined,
        category: categoryFilter || undefined,
        availability: availabilityFilter || undefined,
        minRating: minRating || undefined,
        sortBy,
        sortDir,
        page,
        limit: 20,
        _force: force || undefined,
      });
      setAnalytics(res);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load global rating analytics");
    } finally {
      setLoading(false);
    }
  }, [itemSearch, restaurantSearch, categoryFilter, availabilityFilter, minRating, sortBy, sortDir, page]);

  const loadModeration = useCallback(async () => {
    setModLoading(true);
    try {
      const res = await getSuperAdminModerationQueue({
        moderationStatus: modStatus || undefined,
        reportedOnly: modReportedOnly ? "true" : undefined,
        rating: modRating || undefined,
        search: modSearch || undefined,
        page: modPage,
        limit: 20,
      });
      setModQueue(res);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load moderation queue");
    } finally {
      setModLoading(false);
    }
  }, [modStatus, modReportedOnly, modRating, modSearch, modPage]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    if (activeTab === "moderation") {
      loadModeration();
    }
  }, [activeTab, loadModeration]);

  const openMenuItemDetail = async (menuItemId) => {
    setDetailLoading(true);
    try {
      const res = await getSuperAdminMenuItemDetail(menuItemId);
      setSelectedItemDetail(res);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load item review details");
    } finally {
      setDetailLoading(false);
    }
  };

  const handleModerate = async (e) => {
    e.preventDefault();
    if (!modTarget || !modReason.trim()) return;
    setModBusy(true);
    try {
      await moderateReviewAdmin(modTarget.id, {
        action: modAction,
        reason: modReason.trim(),
      });
      setModTarget(null);
      setModReason("");
      await Promise.all([loadModeration(), loadAnalytics(true)]);
      if (selectedItemDetail?.menuItem?.id) {
        await openMenuItemDetail(selectedItemDetail.menuItem.id);
      }
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to moderate review");
    } finally {
      setModBusy(false);
    }
  };

  const kpis = analytics?.kpis || {};

  return (
    <div className="min-h-screen flex bg-gray-50 text-gray-900">
      <SuperAdminSidebar open={sidebarOpen} setOpen={setSidebarOpen} currentKey="menu-ratings" />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-white border-b border-gray-200 px-4 md:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="p-2 rounded-lg border border-gray-200 hover:bg-gray-100"
              aria-label="Open menu"
            >
              <MenuIcon className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-xl font-bold tracking-tight">Menu & Ratings Intelligence</h1>
              <p className="text-xs text-gray-500">
                Platform-wide menu ratings, cross-restaurant comparisons, and review moderation.
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              loadAnalytics(true);
              if (activeTab === "moderation") loadModeration();
            }}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-sm font-medium hover:bg-gray-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </header>

        {/* Navigation Tabs */}
        <div className="bg-white border-b border-gray-200 px-4 md:px-6 flex gap-6 overflow-x-auto">
          {[
            { key: "overview", label: "Global Analytics", icon: BarChart3 },
            { key: "items", label: "All Menu Items", icon: Star },
            { key: "compare", label: "Cross-Restaurant Comparison", icon: GitCompare },
            { key: "moderation", label: "Review Moderation", icon: ShieldAlert },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-2 py-3 text-sm font-medium border-b-2 whitespace-nowrap ${
                  active
                    ? "border-amber-500 text-amber-600"
                    : "border-transparent text-gray-500 hover:text-gray-800"
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <main className="p-4 md:p-6 space-y-6">
          {error && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center justify-between gap-3">
              <span>{error}</span>
              <button
                onClick={() => {
                  loadAnalytics(true);
                  if (activeTab === "moderation") loadModeration();
                }}
                className="px-3 py-1 rounded-lg bg-red-100 hover:bg-red-200 text-red-800 font-medium text-xs shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {!error && (
            <>
              {/* TAB 1: GLOBAL ANALYTICS */}
              {activeTab === "overview" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <KpiCard label="Registered Restaurants" value={kpis.totalRestaurants ?? 0} />
                <KpiCard label="Total Menu Items" value={kpis.totalMenuItems ?? 0} />
                <KpiCard label="Verified Reviews" value={kpis.totalVerifiedReviews ?? 0} />
                <KpiCard
                  label="Platform Avg Rating"
                  value={kpis.overallPlatformRating ? `${kpis.overallPlatformRating.toFixed(2)} ★` : "—"}
                />
                <KpiCard label="Items Without Reviews" value={kpis.itemsWithoutReviewsCount ?? 0} />
              </div>

              <div className="p-5 rounded-xl bg-white border border-gray-200 shadow-sm">
                <h2 className="text-base font-semibold mb-4">Platform Rating Trend (Last 30 Days)</h2>
                {analytics?.trends?.length ? (
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={analytics.trends}>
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
                  <div className="h-44 flex items-center justify-center text-sm text-gray-400">
                    No trend data available yet.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <HighlightList
                  title="Highest-Rated Items"
                  items={analytics?.highlights?.highestRatedItems || []}
                  onSelect={(it) => openMenuItemDetail(it.id)}
                />
                <HighlightList
                  title="Lowest-Rated Items"
                  items={analytics?.highlights?.lowestRatedItems || []}
                  onSelect={(it) => openMenuItemDetail(it.id)}
                />
                <HighlightList
                  title="Most-Reviewed Items"
                  items={analytics?.highlights?.mostReviewedItems || []}
                  onSelect={(it) => openMenuItemDetail(it.id)}
                />
                <div className="p-4 rounded-xl bg-white border border-gray-200 shadow-sm">
                  <h3 className="text-sm font-semibold mb-3">Top Satisfaction Restaurants</h3>
                  {!analytics?.highlights?.topRestaurants?.length ? (
                    <div className="text-xs text-gray-400">No rated restaurants yet.</div>
                  ) : (
                    <ul className="space-y-2">
                      {analytics.highlights.topRestaurants.map((r) => (
                        <li key={r.id} className="flex items-center justify-between text-xs">
                          <span className="font-medium truncate pr-2">{r.name}</span>
                          <span className="text-amber-600 font-semibold shrink-0">
                            {Number(r.averageFoodRating || 0).toFixed(2)} ★ ({r.totalReviews})
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </>
          )}

          {/* TAB 2: ALL MENU ITEMS TABLE */}
          {activeTab === "items" && (
            <div className="p-5 rounded-xl bg-white border border-gray-200 shadow-sm space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search item..."
                    value={itemSearch}
                    onChange={(e) => {
                      setItemSearch(e.target.value);
                      setPage(1);
                    }}
                    className="w-full pl-9 pr-3 py-1.5 text-sm border border-gray-200 rounded-lg"
                  />
                </div>
                <input
                  type="text"
                  placeholder="Search restaurant..."
                  value={restaurantSearch}
                  onChange={(e) => {
                    setRestaurantSearch(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg"
                />
                <select
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg"
                >
                  <option value="">All Categories</option>
                  {(analytics?.categories || []).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={availabilityFilter}
                  onChange={(e) => {
                    setAvailabilityFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg"
                >
                  <option value="">All Availability</option>
                  <option value="available">Available</option>
                  <option value="unavailable">Unavailable</option>
                </select>
                <select
                  value={minRating}
                  onChange={(e) => {
                    setMinRating(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg"
                >
                  <option value="">Any Rating</option>
                  <option value="4">4.0+ Stars</option>
                  <option value="3">3.0+ Stars</option>
                </select>
                <select
                  value={`${sortBy}:${sortDir}`}
                  onChange={(e) => {
                    const [sb, sd] = e.target.value.split(":");
                    setSortBy(sb);
                    setSortDir(sd);
                  }}
                  className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg"
                >
                  <option value="reviewCount:desc">Most Reviewed</option>
                  <option value="rating:desc">Highest Rated</option>
                  <option value="rating:asc">Lowest Rated</option>
                  <option value="lastReviewedAt:desc">Recently Reviewed</option>
                  <option value="name:asc">Name A–Z</option>
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                    <tr>
                      <th className="px-3 py-2.5">Menu Item</th>
                      <th className="px-3 py-2.5">Restaurant (ID)</th>
                      <th className="px-3 py-2.5">Category</th>
                      <th className="px-3 py-2.5">Price</th>
                      <th className="px-3 py-2.5">Availability</th>
                      <th className="px-3 py-2.5">Avg Rating</th>
                      <th className="px-3 py-2.5">Reviews</th>
                      <th className="px-3 py-2.5">Last Review</th>
                      <th className="px-3 py-2.5">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {(analytics?.menuItemsTable || []).map((item) => (
                      <tr key={item.id} className="hover:bg-gray-50">
                        <td className="px-3 py-2.5 font-medium flex items-center gap-2">
                          {item.image && (
                            <img src={item.image} alt={item.name} className="w-8 h-8 rounded object-cover" />
                          )}
                          <span>{item.name}</span>
                        </td>
                        <td className="px-3 py-2.5 text-gray-600">
                          {item.restaurantName} <span className="text-xs text-gray-400">#{item.restaurantId}</span>
                        </td>
                        <td className="px-3 py-2.5 text-gray-600">{item.category}</td>
                        <td className="px-3 py-2.5">₹{item.price}</td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                              item.isAvailable ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-500"
                            }`}
                          >
                            {item.isAvailable ? "Available" : "Unavailable"}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-amber-600">
                          {item.averageRating ? `${item.averageRating.toFixed(1)} ★` : "No ratings yet"}
                        </td>
                        <td className="px-3 py-2.5">{item.totalReviews}</td>
                        <td className="px-3 py-2.5 text-xs text-gray-500">
                          {item.lastReviewedAt ? new Date(item.lastReviewedAt).toLocaleDateString() : "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          <button
                            onClick={() => openMenuItemDetail(item.id)}
                            className="text-xs font-medium text-blue-600 hover:underline"
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {analytics?.pagination && analytics.pagination.totalPages > 1 && (
                <div className="flex items-center justify-between pt-3 border-t border-gray-100 text-sm">
                  <span className="text-gray-500">
                    Page {analytics.pagination.page} of {analytics.pagination.totalPages} ({analytics.pagination.total} items)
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
                      disabled={page >= analytics.pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      className="px-3 py-1 rounded border border-gray-200 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CROSS-RESTAURANT COMPARISON */}
          {activeTab === "compare" && (
            <div className="space-y-4">
              {!analytics?.crossRestaurantComparisons?.length ? (
                <div className="p-8 rounded-xl bg-white border border-gray-200 text-center text-sm text-gray-500">
                  No equivalent dishes found across multiple restaurants yet.
                </div>
              ) : (
                analytics.crossRestaurantComparisons.map((group) => (
                  <div key={group.key} className="p-5 rounded-xl bg-white border border-gray-200 shadow-sm">
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <h3 className="text-base font-bold">{group.label}</h3>
                        <p className="text-xs text-gray-500">
                          Category: {group.category} {group.isCanonical ? "• Canonical Match" : "• Exact Name & Category Match"}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {group.entries.map((entry) => (
                        <div
                          key={entry.menuItemId}
                          onClick={() => openMenuItemDetail(entry.menuItemId)}
                          className="p-3 rounded-lg border border-gray-200 hover:border-amber-400 cursor-pointer flex items-center justify-between"
                        >
                          <div>
                            <div className="font-semibold text-sm">{entry.restaurantName}</div>
                            <div className="text-xs text-gray-500">₹{entry.price} • {entry.totalReviews} reviews</div>
                          </div>
                          <div className="text-sm font-bold text-amber-600">
                            {entry.averageRating ? `${entry.averageRating.toFixed(1)} ★` : "No ratings"}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 4: REVIEW MODERATION */}
          {activeTab === "moderation" && (
            <div className="p-5 rounded-xl bg-white border border-gray-200 shadow-sm space-y-4">
              <div className="flex flex-wrap gap-3 items-center justify-between">
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Search review text..."
                    value={modSearch}
                    onChange={(e) => {
                      setModSearch(e.target.value);
                      setModPage(1);
                    }}
                    className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg"
                  />
                  <select
                    value={modStatus}
                    onChange={(e) => {
                      setModStatus(e.target.value);
                      setModPage(1);
                    }}
                    className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg"
                  >
                    <option value="">All Statuses</option>
                    <option value="PUBLISHED">Published</option>
                    <option value="FLAGGED">Flagged</option>
                    <option value="HIDDEN">Hidden</option>
                  </select>
                  <select
                    value={modRating}
                    onChange={(e) => {
                      setModRating(e.target.value);
                      setModPage(1);
                    }}
                    className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg"
                  >
                    <option value="">All Stars</option>
                    {[5, 4, 3, 2, 1].map((s) => (
                      <option key={s} value={s}>{s} Stars</option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-2 px-3 py-1.5 text-sm border border-gray-200 rounded-lg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={modReportedOnly}
                      onChange={(e) => {
                        setModReportedOnly(e.target.checked);
                        setModPage(1);
                      }}
                    />
                    Reported Only
                  </label>
                </div>
              </div>

              {modLoading ? (
                <div className="py-10 text-center text-sm text-gray-500">Loading moderation queue...</div>
              ) : !modQueue.reviews?.length ? (
                <div className="py-10 text-center text-sm text-gray-500">No reviews in moderation queue.</div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {modQueue.reviews.map((rev) => (
                    <div key={rev.id} className="py-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm">{rev.menuItemName}</span>
                          <span className="text-xs text-gray-400">at</span>
                          <span className="text-xs font-medium text-gray-700">{rev.restaurantName}</span>
                          <span className="text-xs text-gray-500">by {rev.customerName}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              rev.moderationStatus === "PUBLISHED"
                                ? "bg-emerald-50 text-emerald-700"
                                : rev.moderationStatus === "FLAGGED"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {rev.moderationStatus}
                          </span>
                          {rev.reportCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[11px] font-semibold">
                              {rev.reportCount} report(s)
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-bold text-amber-600">{rev.foodRating}.0 ★</div>
                      </div>

                      {rev.title && <div className="font-medium text-sm">{rev.title}</div>}
                      {rev.description && <p className="text-sm text-gray-600">{rev.description}</p>}

                      {rev.images?.length > 0 && (
                        <div className="flex gap-2">
                          {rev.images.map((img) => (
                            <img
                              key={img.id}
                              src={img.url}
                              alt="Review"
                              className="w-16 h-16 rounded-lg object-cover border border-gray-200"
                            />
                          ))}
                        </div>
                      )}

                      {rev.moderationReason && (
                        <div className="text-xs text-gray-500">
                          Last moderation reason: <span className="font-medium">{rev.moderationReason}</span>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          onClick={() => {
                            setModTarget(rev);
                            setModAction("FLAG");
                            setModReason("");
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-200 text-amber-700 text-xs font-medium hover:bg-amber-50"
                        >
                          <Flag className="w-3.5 h-3.5" /> Flag
                        </button>
                        <button
                          onClick={() => {
                            setModTarget(rev);
                            setModAction("HIDE");
                            setModReason("");
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-200 text-rose-700 text-xs font-medium hover:bg-rose-50"
                        >
                          <EyeOff className="w-3.5 h-3.5" /> Hide
                        </button>
                        {rev.moderationStatus !== "PUBLISHED" && (
                          <button
                            onClick={() => {
                              setModTarget(rev);
                              setModAction("RESTORE");
                              setModReason("");
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-200 text-emerald-700 text-xs font-medium hover:bg-emerald-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Restore
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
            </>
          )}
        </main>
      </div>

      {/* Menu Item Detail Drawer */}
      {(selectedItemDetail || detailLoading) && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
          <div className="bg-white w-full max-w-2xl h-full overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h2 className="text-lg font-bold">
                  {selectedItemDetail?.menuItem?.name || "Loading..."}
                </h2>
                <p className="text-xs text-gray-500">
                  {selectedItemDetail?.restaurant?.name} • {selectedItemDetail?.menuItem?.category}
                </p>
              </div>
              <button
                onClick={() => setSelectedItemDetail(null)}
                className="p-2 rounded-lg hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading ? (
              <div className="py-12 text-center text-sm text-gray-500">Loading item review details...</div>
            ) : (
              selectedItemDetail && (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 rounded-lg bg-gray-50">
                      <div className="text-xs text-gray-500">Average Rating</div>
                      <div className="text-xl font-bold text-amber-600">
                        {selectedItemDetail.summary?.averageRating
                          ? `${selectedItemDetail.summary.averageRating.toFixed(2)} ★`
                          : "No ratings yet"}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-gray-50">
                      <div className="text-xs text-gray-500">Verified Reviews</div>
                      <div className="text-xl font-bold">{selectedItemDetail.summary?.totalReviews || 0}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-gray-50">
                      <div className="text-xs text-gray-500">Price</div>
                      <div className="text-xl font-bold">₹{selectedItemDetail.menuItem?.price}</div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold">Verified Customer Reviews</h3>
                    {!selectedItemDetail.reviews?.length ? (
                      <div className="text-xs text-gray-400">No reviews for this item yet.</div>
                    ) : (
                      selectedItemDetail.reviews.map((rev) => (
                        <div key={rev.id} className="p-3 rounded-lg border border-gray-200 space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold flex items-center gap-1.5">
                              {rev.customerName}
                              {rev.isVerifiedPurchase && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              )}
                            </span>
                            <span className="font-bold text-amber-600">{rev.foodRating}.0 ★</span>
                          </div>
                          {rev.title && <div className="text-sm font-medium">{rev.title}</div>}
                          {rev.description && <p className="text-xs text-gray-600">{rev.description}</p>}
                          {rev.images?.length > 0 && (
                            <div className="flex gap-2 pt-1">
                              {rev.images.map((img) => (
                                <img
                                  key={img.id}
                                  src={img.url}
                                  alt="Review"
                                  className="w-14 h-14 rounded object-cover"
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </>
              )
            )}
          </div>
        </div>
      )}

      {/* Moderation Reason Modal */}
      {modTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleModerate}
            className="bg-white rounded-xl max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold">
              Confirm Moderation: {modAction}
            </h3>
            <p className="text-xs text-gray-500">
              Every moderation action is logged with your Admin ID, timestamp, and reason. Review history is never silently deleted.
            </p>
            <textarea
              required
              rows={3}
              value={modReason}
              onChange={(e) => setModReason(e.target.value)}
              placeholder="Enter moderation reason (required)..."
              className="w-full p-3 border border-gray-200 rounded-lg text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModTarget(null)}
                className="px-4 py-2 text-sm rounded-lg border border-gray-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={modBusy}
                className="px-4 py-2 text-sm rounded-lg bg-amber-600 text-white font-medium disabled:opacity-50"
              >
                {modBusy ? "Applying..." : `Apply ${modAction}`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function KpiCard({ label, value }) {
  return (
    <div className="p-4 rounded-xl bg-white border border-gray-200 shadow-sm">
      <div className="text-xs font-medium text-gray-500 uppercase">{label}</div>
      <div className="mt-2 text-2xl font-extrabold text-gray-900">{value}</div>
    </div>
  );
}

function HighlightList({ title, items, onSelect }) {
  return (
    <div className="p-4 rounded-xl bg-white border border-gray-200 shadow-sm">
      <h3 className="text-sm font-semibold mb-3">{title}</h3>
      {!items.length ? (
        <div className="text-xs text-gray-400">No items yet.</div>
      ) : (
        <ul className="space-y-2">
          {items.slice(0, 5).map((item) => (
            <li
              key={item.id}
              onClick={() => onSelect(item)}
              className="flex items-center justify-between text-xs cursor-pointer hover:text-amber-600"
            >
              <span className="truncate pr-2">
                <span className="font-medium">{item.name}</span>
                {item.restaurantName ? ` • ${item.restaurantName}` : ""}
              </span>
              <span className="font-semibold text-amber-600 shrink-0">
                {Number(item.averageRating || 0).toFixed(1)} ★ ({item.totalReviews})
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
