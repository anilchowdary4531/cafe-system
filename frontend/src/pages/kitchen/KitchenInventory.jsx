import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../utils/apiClient";
import {
  AlertTriangle,
  BookOpen,
  LoaderCircle,
  Package,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { showToast } from "../../utils/toast";
import SeniorChefShell from "../../components/kitchen/SeniorChefShell";

const TABS = [
  { key: "stock", label: "Stock & Low Alerts", icon: Package },
  { key: "recipes", label: "Recipes", icon: BookOpen },
  { key: "wastage", label: "Log Wastage", icon: Trash2 },
];

const WASTAGE_REASONS = ["Spoilage", "Overcooked / Burnt", "Prep Mistake", "Spillage", "Expired", "Other"];

const isLowStock = (mat) => {
  const current = Number(mat?.currentStock ?? mat?.stockQty ?? 0);
  const threshold = Number(mat?.minStockLevel ?? mat?.reorderPoint ?? 0);
  return threshold > 0 && current <= threshold;
};

export default function KitchenInventory() {
  const { user } = useAuth();
  const restaurantId = Number(
    user?.restaurantId ||
      user?.restaurant?.id ||
      user?.restaurant_id ||
      localStorage.getItem("restaurantId") ||
      localStorage.getItem("selectedRestaurantId") ||
      0
  );

  const [activeTab, setActiveTab] = useState("stock");
  const [materials, setMaterials] = useState([]);
  const [recipes, setRecipes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [wastageForm, setWastageForm] = useState({
    rawMaterialId: "",
    quantity: "",
    unit: "",
    reason: "Spoilage",
    notes: "",
  });
  const [submittingWastage, setSubmittingWastage] = useState(false);

  const loadInventory = useCallback(
    async ({ silent = false } = {}) => {
      if (!restaurantId) {
        setLoading(false);
        setError("Restaurant context is missing for this account.");
        return;
      }
      try {
        if (silent) setRefreshing(true);
        else setLoading(true);
        setError("");
        const [matRes, recRes] = await Promise.all([
          api.get(`/owner/${restaurantId}/inventory/materials`),
          api.get(`/owner/${restaurantId}/inventory/recipes`).catch(() => ({ data: { recipes: [] } })),
        ]);
        const mats = Array.isArray(matRes.data?.materials) ? matRes.data.materials : [];
        const recs = Array.isArray(recRes.data?.recipes) ? recRes.data.recipes : [];
        setMaterials(mats);
        setRecipes(recs);
        if (mats.length > 0 && !wastageForm.rawMaterialId) {
          setWastageForm((prev) => ({
            ...prev,
            rawMaterialId: String(mats[0].id),
            unit: mats[0].unit || "",
          }));
        }
      } catch (err) {
        setError(err?.response?.data?.message || err?.message || "Failed to load kitchen inventory.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [restaurantId]
  );

  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  const lowStockCount = useMemo(() => materials.filter(isLowStock).length, [materials]);

  const visibleMaterials = useMemo(() => {
    const q = query.trim().toLowerCase();
    return materials.filter((mat) => {
      if (lowStockOnly && !isLowStock(mat)) return false;
      if (!q) return true;
      return (
        String(mat?.name || "").toLowerCase().includes(q) ||
        String(mat?.category || "").toLowerCase().includes(q)
      );
    });
  }, [materials, query, lowStockOnly]);

  const visibleRecipes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return recipes;
    return recipes.filter(
      (r) =>
        String(r?.name || "").toLowerCase().includes(q) ||
        String(r?.menuItem?.name || "").toLowerCase().includes(q)
    );
  }, [recipes, query]);

  const handleMaterialSelect = (matId) => {
    const found = materials.find((m) => String(m.id) === String(matId));
    setWastageForm((prev) => ({
      ...prev,
      rawMaterialId: String(matId),
      unit: found?.unit || prev.unit,
    }));
  };

  const handleSubmitWastage = async (e) => {
    e.preventDefault();
    if (!restaurantId) return;
    const qty = Number(wastageForm.quantity);
    if (!wastageForm.rawMaterialId || !Number.isFinite(qty) || qty <= 0) {
      showToast("Select a material and enter a valid positive quantity.", "error");
      return;
    }
    setSubmittingWastage(true);
    try {
      await api.post(`/owner/${restaurantId}/inventory/wastage`, {
        rawMaterialId: Number(wastageForm.rawMaterialId),
        quantity: qty,
        unit: wastageForm.unit || undefined,
        reason: wastageForm.reason,
        notes: wastageForm.notes.trim() || undefined,
      });
      showToast("Kitchen wastage logged", "success");
      setWastageForm((prev) => ({ ...prev, quantity: "", notes: "" }));
      await loadInventory({ silent: true });
      setActiveTab("stock");
    } catch (err) {
      showToast(err?.response?.data?.message || err?.message || "Failed to log wastage.", "error");
    } finally {
      setSubmittingWastage(false);
    }
  };

  return (
    <SeniorChefShell
      activeItem="inventory"
      title="Inventory"
      subtitle="Kitchen stock levels, low-stock alerts, recipes & wastage logging"
      headerActions={
        <button
          type="button"
          onClick={() => loadInventory({ silent: true })}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-600 transition cursor-pointer disabled:opacity-60"
        >
          <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
          <span>Refresh</span>
        </button>
      }
    >
      <div data-testid="kitchen-inventory-page" className="-m-4 sm:-m-6 p-4 sm:p-6 bg-white min-h-full space-y-5">
        {/* Compact Text Metrics */}
        <div className="grid grid-cols-3 gap-6 pb-3 border-b border-[#E5E7EB]">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">Raw Materials</p>
            <p className="mt-0.5 text-2xl font-black text-[#1F2937]">{materials.length}</p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">Low Stock Alerts</p>
            <p className={`mt-0.5 text-2xl font-black ${lowStockCount > 0 ? "text-red-600" : "text-emerald-600"}`}>
              {lowStockCount}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">Active Recipes</p>
            <p className="mt-0.5 text-2xl font-black text-[#1F2937]">{recipes.length}</p>
          </div>
        </div>

        {/* Navigation Tabs & Search */}
        <div className="pb-3 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-5">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex items-center gap-1.5 pb-1 text-xs transition cursor-pointer ${
                    active
                      ? "text-orange-600 font-bold border-b-2 border-orange-500"
                      : "text-[#6B7280] font-semibold hover:text-[#1F2937]"
                  }`}
                >
                  <Icon size={14} className={active ? "text-orange-500" : "text-[#6B7280]"} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {activeTab !== "wastage" && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-[200px]">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={activeTab === "recipes" ? "Search recipes..." : "Search ingredients..."}
                  className="w-full border-b border-[#E5E7EB] bg-transparent pl-8 pr-3 py-1 text-xs text-[#1F2937] focus:border-orange-500 focus:outline-none"
                />
              </div>
              {activeTab === "stock" && (
                <button
                  type="button"
                  onClick={() => setLowStockOnly((v) => !v)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                    lowStockOnly
                      ? "bg-red-600 text-white"
                      : "bg-red-50 text-red-700 hover:bg-red-100"
                  }`}
                >
                  Low Stock Only ({lowStockCount})
                </button>
              )}
            </div>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-16">
            <LoaderCircle className="animate-spin text-orange-500" size={24} />
          </div>
        ) : error ? (
          <div className="py-8 text-center space-y-2" role="alert">
            <AlertTriangle size={20} className="mx-auto text-[#EF4444]" />
            <p className="text-sm font-bold text-[#1F2937]">{error}</p>
            <button
              type="button"
              onClick={() => loadInventory()}
              className="rounded-lg bg-orange-500 px-4 py-1.5 text-xs font-bold text-white hover:bg-orange-600 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : activeTab === "stock" ? (
          visibleMaterials.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Package size={24} className="mx-auto text-[#9CA3AF]" />
              <p className="text-sm font-bold text-[#1F2937]">No ingredients found</p>
              <p className="text-xs text-[#6B7280]">Try clearing the search or low-stock filter.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E7EB] text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
                  <tr>
                    <th className="py-2.5 pr-4">Ingredient</th>
                    <th className="py-2.5 pr-4">Category</th>
                    <th className="py-2.5 pr-4">Current Stock</th>
                    <th className="py-2.5 pr-4">Min Threshold</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 text-right">Kitchen Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {visibleMaterials.map((mat) => {
                    const low = isLowStock(mat);
                    const current = Number(mat.currentStock ?? mat.stockQty ?? 0);
                    const threshold = Number(mat.minStockLevel ?? mat.reorderPoint ?? 0);
                    return (
                      <tr key={mat.id} className="hover:bg-[#F7F8FA]/60">
                        <td className="py-2.5 pr-4 font-bold text-[#1F2937]">{mat.name}</td>
                        <td className="py-2.5 pr-4 text-[#6B7280]">{mat.category || "General"}</td>
                        <td className="py-2.5 pr-4 font-bold text-[#1F2937]">
                          {current} {mat.unit}
                        </td>
                        <td className="py-2.5 pr-4 text-[#6B7280]">
                          {threshold > 0 ? `${threshold} ${mat.unit}` : "—"}
                        </td>
                        <td className="py-2.5 pr-4">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                              low
                                ? "border-red-200 bg-red-50 text-red-700"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {low ? "Low Stock" : "Healthy"}
                          </span>
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              handleMaterialSelect(mat.id);
                              setActiveTab("wastage");
                            }}
                            className="text-xs font-bold text-orange-600 hover:text-orange-700 cursor-pointer"
                          >
                            Log Wastage
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : activeTab === "recipes" ? (
          visibleRecipes.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <BookOpen size={24} className="mx-auto text-[#9CA3AF]" />
              <p className="text-sm font-bold text-[#1F2937]">No recipes available</p>
              <p className="text-xs text-[#6B7280]">Recipes configured for menu items will appear here.</p>
            </div>
          ) : (
            <div className="divide-y divide-[#E5E7EB]">
              {visibleRecipes.map((rec) => (
                <div key={rec.id} className="py-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-[#1F2937]">
                      {rec.menuItem?.name || rec.name || `Recipe #${rec.id}`}
                    </h3>
                    <span className="text-[11px] font-semibold text-[#6B7280]">
                      {(rec.items || []).length} {(rec.items || []).length === 1 ? "ingredient" : "ingredients"}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
                    {(rec.items || []).map((item, idx) => (
                      <span key={item.id || idx} className="text-[#1F2937]">
                        <span className="font-semibold">{item.rawMaterial?.name || `Material #${item.rawMaterialId}`}</span>:{" "}
                        <span className="font-bold text-orange-600">
                          {item.quantity} {item.unit || item.rawMaterial?.unit || ""}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <form
            onSubmit={handleSubmitWastage}
            data-testid="kitchen-wastage-form"
            className="rounded-2xl border border-[#E5E7EB] bg-white p-5 max-w-xl space-y-4"
          >
            <div>
              <h2 className="text-sm font-black text-[#1F2937]">Log Kitchen Wastage</h2>
              <p className="text-xs text-[#6B7280]">
                Record spoiled, burnt, or prep-wasted raw materials directly from the kitchen.
              </p>
            </div>

            <div className="space-y-1">
              <label htmlFor="wastage-material" className="text-xs font-bold text-[#1F2937]">
                Raw Material
              </label>
              <select
                id="wastage-material"
                value={wastageForm.rawMaterialId}
                onChange={(e) => handleMaterialSelect(e.target.value)}
                className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#1F2937] focus:border-orange-500 focus:outline-none"
              >
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.currentStock ?? 0} {m.unit})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="wastage-qty" className="text-xs font-bold text-[#1F2937]">
                  Quantity ({wastageForm.unit || "unit"})
                </label>
                <input
                  id="wastage-qty"
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={wastageForm.quantity}
                  onChange={(e) => setWastageForm((p) => ({ ...p, quantity: e.target.value }))}
                  placeholder="e.g. 1.5"
                  className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#1F2937] focus:border-orange-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="wastage-reason" className="text-xs font-bold text-[#1F2937]">
                  Reason
                </label>
                <select
                  id="wastage-reason"
                  value={wastageForm.reason}
                  onChange={(e) => setWastageForm((p) => ({ ...p, reason: e.target.value }))}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#1F2937] focus:border-orange-500 focus:outline-none"
                >
                  {WASTAGE_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="wastage-notes" className="text-xs font-bold text-[#1F2937]">
                Notes (optional)
              </label>
              <textarea
                id="wastage-notes"
                rows={2}
                value={wastageForm.notes}
                onChange={(e) => setWastageForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Shift or prep context..."
                className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#1F2937] focus:border-orange-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submittingWastage || materials.length === 0}
              className="rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white hover:bg-orange-600 transition cursor-pointer disabled:opacity-60"
            >
              {submittingWastage ? "Logging..." : "Submit Wastage"}
            </button>
          </form>
        )}
      </div>
    </SeniorChefShell>
  );
}
