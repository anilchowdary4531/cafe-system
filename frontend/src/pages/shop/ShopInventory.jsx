import { useCallback, useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Boxes, Package, Store, Search } from "lucide-react";
import { api } from "../../utils/apiClient";
import PartnerPortalLayout from "../../components/partner/PartnerPortalLayout";
import ShopContextSelector from "../../components/shop/ShopContextSelector";
import ShopInventorySummary from "./ShopInventorySummary";
import ShopInventoryTable from "./ShopInventoryTable";
import ShopStockAdjustmentModal from "./ShopStockAdjustmentModal";
import ShopInventoryHistory from "./ShopInventoryHistory";
import { BUSINESS_MODES } from "../../utils/partnerAccess";
import { clearStaffSession, getActiveStaffSession } from "../../utils/staffSessionStorage";
import { resetAllClientCarts } from "../../utils/cartReset";

const SELECTED_SHOP_STORAGE_KEY = "tiffzy_selected_shop_id";

export default function ShopInventory() {
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [authorizedModes, setAuthorizedModes] = useState([]);
  const [shops, setShops] = useState([]);
  const [selectedShopId, setSelectedShopId] = useState(null);
  const [loadingContext, setLoadingContext] = useState(true);

  const [categories, setCategories] = useState([]);
  const [summary, setSummary] = useState({});
  const [lowStockAlerts, setLowStockAlerts] = useState([]);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [loadingInventory, setLoadingInventory] = useState(false);

  const [transactions, setTransactions] = useState([]);
  const [loadingTransactions, setLoadingTransactions] = useState(false);
  const [historyProduct, setHistoryProduct] = useState(null);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [stockStatusFilter, setStockStatusFilter] = useState("");
  const [page, setPage] = useState(1);

  const [adjustItem, setAdjustItem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [imageUrls, setImageUrls] = useState({});

  const staffSession = getActiveStaffSession();
  const hasSupplierToken = typeof window !== "undefined" && Boolean(localStorage.getItem("supplierToken"));

  const loadContext = useCallback(async () => {
    setLoadingContext(true);
    setError("");
    try {
      const [capRes, shopsRes, catRes] = await Promise.all([
        api.get("/partner/capabilities"),
        api.get("/api/shop/context/shops"),
        api.get("/api/shop/product-categories"),
      ]);
      setAuthorizedModes(capRes.data?.authorizedModes || []);
      const ownedShops = shopsRes.data?.shops || [];
      setShops(ownedShops);
      setCategories(catRes.data?.categories || []);

      if (ownedShops.length > 0) {
        const storedId = typeof window !== "undefined" ? Number(localStorage.getItem(SELECTED_SHOP_STORAGE_KEY)) : null;
        const matched = ownedShops.find((s) => s.id === storedId) || ownedShops[0];
        setSelectedShopId(matched.id);
        if (typeof window !== "undefined") {
          localStorage.setItem(SELECTED_SHOP_STORAGE_KEY, String(matched.id));
        }
      } else {
        setSelectedShopId(null);
      }
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load shop context");
    } finally {
      setLoadingContext(false);
    }
  }, []);

  useEffect(() => {
    loadContext();
  }, [loadContext]);

  const loadInventoryData = useCallback(async () => {
    if (!selectedShopId) return;
    setLoadingInventory(true);
    setError("");
    try {
      const [listRes, summaryRes] = await Promise.all([
        api.get(`/api/shop/${selectedShopId}/inventory`, {
          params: {
            page,
            limit: 20,
            search: search.trim() || undefined,
            categoryId: categoryFilter || undefined,
            stockStatus: stockStatusFilter || undefined,
          },
        }),
        api.get(`/api/shop/${selectedShopId}/inventory/summary`),
      ]);
      setItems(listRes.data?.items || []);
      setPagination(listRes.data?.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 });
      setSummary(summaryRes.data?.summary || {});
      setLowStockAlerts(summaryRes.data?.lowStockAlerts || []);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load inventory");
    } finally {
      setLoadingInventory(false);
    }
  }, [selectedShopId, page, search, categoryFilter, stockStatusFilter]);

  useEffect(() => {
    loadInventoryData();
  }, [loadInventoryData]);

  const loadTransactions = useCallback(async () => {
    if (!selectedShopId) return;
    setLoadingTransactions(true);
    try {
      const url = historyProduct
        ? `/api/shop/${selectedShopId}/inventory/${historyProduct.productId}/transactions`
        : `/api/shop/${selectedShopId}/inventory/transactions`;
      const res = await api.get(url, { params: { page: 1, limit: 20 } });
      setTransactions(res.data?.transactions || []);
    } catch {
      setTransactions([]);
    } finally {
      setLoadingTransactions(false);
    }
  }, [selectedShopId, historyProduct]);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  useEffect(() => {
    if (!selectedShopId || items.length === 0) return;
    let cancelled = false;
    const createdUrls = [];
    items.forEach((item) => {
      const primaryImg = item.images?.find((i) => i.isPrimary) || item.images?.[0];
      if (!primaryImg || imageUrls[primaryImg.id]) return;
      api
        .get(`/api/shop/${selectedShopId}/products/${item.productId}/images/${primaryImg.id}`, {
          responseType: "blob",
        })
        .then((res) => {
          if (cancelled || !(res.data instanceof Blob)) return;
          const url = URL.createObjectURL(res.data);
          createdUrls.push(url);
          setImageUrls((prev) => ({ ...prev, [primaryImg.id]: url }));
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [selectedShopId, items]);

  const handleSelectShop = (nextShopId) => {
    setSelectedShopId(nextShopId);
    setHistoryProduct(null);
    setPage(1);
    if (typeof window !== "undefined") {
      localStorage.setItem(SELECTED_SHOP_STORAGE_KEY, String(nextShopId));
    }
  };

  const handleLogout = () => {
    if (hasSupplierToken) {
      localStorage.removeItem("supplierToken");
      localStorage.removeItem("supplier");
      navigate("/supplier/login");
      return;
    }
    clearStaffSession();
    resetAllClientCarts("staff");
    navigate("/login");
  };

  const handleSelectMode = (mode) => {
    if (mode === BUSINESS_MODES.WHOLESALE_SUPPLIER && authorizedModes.includes(BUSINESS_MODES.WHOLESALE_SUPPLIER)) {
      navigate("/supplier");
    }
  };

  const handleSubmitOpeningStock = async (productId, payload) => {
    setSaving(true);
    try {
      await api.post(`/api/shop/${selectedShopId}/inventory/${productId}/opening-stock`, payload);
      setNotice("Opening stock recorded");
      setAdjustItem(null);
      await Promise.all([loadInventoryData(), loadTransactions()]);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitAdjustment = async (productId, payload) => {
    setSaving(true);
    try {
      await api.post(`/api/shop/${selectedShopId}/inventory/${productId}/adjust`, payload);
      setNotice("Stock adjustment recorded");
      setAdjustItem(null);
      await Promise.all([loadInventoryData(), loadTransactions()]);
    } finally {
      setSaving(false);
    }
  };

  return (
    <PartnerPortalLayout
      sidebarOpen={sidebarOpen}
      onToggleSidebar={() => setSidebarOpen((v) => !v)}
      onCloseSidebar={() => setSidebarOpen(false)}
      statusLabel={shops.length > 0 ? "RETAIL ACTIVE" : "APPROVAL REQUIRED"}
      isAccountActive={shops.length > 0}
      unreadNotifCount={lowStockAlerts.length}
      onOpenNotifications={() => {}}
      onLogout={handleLogout}
      navTabs={[
        { key: "products", label: "Retail Catalogue", icon: Package },
        { key: "inventory", label: "Retail Inventory", icon: Boxes },
        { key: "profile", label: "My Retail Shops", icon: Store },
      ]}
      activeTab="inventory"
      onSelectTab={(key) => {
        if (key === "products") navigate("/shop/products");
        if (key === "profile") navigate("/shop/profile");
      }}
      accountName={staffSession?.user?.name || "Retail Partner"}
      accountStatus={shops.length > 0 ? "APPROVED" : "PENDING"}
      authorizedModes={authorizedModes}
      activeMode={BUSINESS_MODES.RETAIL_SHOP}
      onSelectMode={handleSelectMode}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold">Retail Inventory Management</h1>
            <p className="theme-muted text-xs mt-0.5">
              Track stock on hand, reserved units, low-stock alerts, and immutable stock movements.
            </p>
          </div>
          <ShopContextSelector
            shops={shops}
            selectedShopId={selectedShopId}
            onSelectShop={handleSelectShop}
            loading={loadingContext}
          />
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-600 dark:text-red-300 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={loadInventoryData} className="font-bold underline">
              Retry
            </button>
          </div>
        )}

        {notice && (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-600 dark:text-emerald-300 flex items-center justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice("")} className="font-bold underline">
              Dismiss
            </button>
          </div>
        )}

        {!loadingContext && shops.length === 0 ? (
          <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3">
            <Store size={30} className="mx-auto text-orange-500" />
            <h2 className="font-bold text-base">No Approved Retail Shop Found</h2>
            <p className="theme-muted text-xs max-w-md mx-auto">
              Only approved and active retail shops can manage inventory.
            </p>
            <Link to="/shop/profile" className="inline-block px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold">
              View Shop Status
            </Link>
          </div>
        ) : (
          <>
            <ShopInventorySummary
              summary={summary}
              lowStockAlerts={lowStockAlerts}
              onSelectReplenish={(item) => setAdjustItem(item)}
            />

            <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 theme-muted" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search product name or SKU..."
                  className="theme-input w-full pl-8 pr-3 py-2 rounded-xl text-xs outline-none"
                />
              </div>

              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                className="theme-input rounded-xl px-3 py-2 text-xs outline-none"
              >
                <option value="">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={String(cat.id)}>
                    {cat.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by stock status"
                value={stockStatusFilter}
                onChange={(e) => {
                  setStockStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="theme-input rounded-xl px-3 py-2 text-xs outline-none"
              >
                <option value="">All Stock Statuses</option>
                <option value="IN_STOCK">In Stock</option>
                <option value="LOW_STOCK">Low Stock</option>
                <option value="OUT_OF_STOCK">Out of Stock</option>
                <option value="NEEDS_REPLENISHMENT">Needs Replenishment</option>
              </select>
            </div>

            <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <ShopInventoryTable
                items={items}
                loading={loadingInventory}
                imageUrls={imageUrls}
                onAdjustStock={(item) => setAdjustItem(item)}
                onViewHistory={(item) => setHistoryProduct(item)}
              />

              {pagination.totalPages > 1 && (
                <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                  <span className="theme-muted">
                    Page {pagination.page} of {pagination.totalPages}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>

            <ShopInventoryHistory
              transactions={transactions}
              loading={loadingTransactions}
              selectedProduct={historyProduct}
              onClearProductFilter={() => setHistoryProduct(null)}
            />
          </>
        )}
      </div>

      <ShopStockAdjustmentModal
        open={Boolean(adjustItem)}
        item={adjustItem}
        onClose={() => setAdjustItem(null)}
        onSubmitOpeningStock={handleSubmitOpeningStock}
        onSubmitAdjustment={handleSubmitAdjustment}
        saving={saving}
      />
    </PartnerPortalLayout>
  );
}
