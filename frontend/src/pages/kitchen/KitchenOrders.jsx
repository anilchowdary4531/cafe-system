import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import {
  AlertTriangle,
  ChefHat,
  Clock,
  ExternalLink,
  LoaderCircle,
  RefreshCw,
  Search,
  ShoppingBag,
  UtensilsCrossed,
} from "lucide-react";
import { API } from "../../config";
import { useAuth } from "../../context/AuthContext";
import { useStaffSocket } from "../../context/StaffSocketContext";
import SeniorChefShell from "../../components/kitchen/SeniorChefShell";

const STATUS_FILTERS = ["ALL", "PLACED", "ACCEPTED", "PREPARING", "READY", "DELIVERED", "CANCELLED"];
const TYPE_TABS = [
  { key: "ALL", label: "All Orders" },
  { key: "DINE_IN", label: "Dine In" },
  { key: "ONLINE", label: "Online" },
];
const ACTIVE_KITCHEN_STATUSES = new Set(["PLACED", "ACCEPTED", "PREPARING", "READY"]);

const statusBadgeClass = (status) => {
  const s = String(status || "").toUpperCase();
  if (s === "READY") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (s === "PREPARING") return "bg-amber-50 text-amber-700 border-amber-200";
  if (s === "ACCEPTED") return "bg-sky-50 text-sky-700 border-sky-200";
  if (s === "PLACED") return "bg-blue-50 text-blue-700 border-blue-200";
  if (s === "DELIVERED") return "bg-slate-100 text-slate-600 border-slate-200";
  if (s === "CANCELLED") return "bg-red-50 text-red-700 border-red-200";
  return "bg-gray-100 text-gray-700 border-gray-200";
};

const formatTimeAgo = (isoDate) => {
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return "—";
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m ago`;
  return `${Math.floor(hrs / 24)}d ago`;
};

const formatClockTime = (isoDate) => {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

const isDineInOrder = (order) => {
  const tableNo = String(order?.tableNo || "").trim();
  const fulfillment = String(order?.fulfillment || "").trim().toUpperCase();
  const source = String(order?.orderSource || "").trim().toUpperCase();
  return Boolean(tableNo) || fulfillment === "DINEIN" || source === "DINE_IN" || source === "POS";
};

const getNextKitchenAction = (status) => {
  const s = String(status || "").toUpperCase();
  if (s === "PLACED") return { nextStatus: "ACCEPTED", label: "Accept Order" };
  if (s === "ACCEPTED") return { nextStatus: "PREPARING", label: "Start Preparing" };
  if (s === "PREPARING") return { nextStatus: "READY", label: "Mark Ready" };
  return null;
};

export default function KitchenOrders() {
  const { user } = useAuth();
  const { socket } = useStaffSocket();
  const navigate = useNavigate();

  const restaurantId = Number(
    user?.restaurantId ||
      user?.restaurant?.id ||
      user?.restaurant_id ||
      localStorage.getItem("restaurantId") ||
      localStorage.getItem("selectedRestaurantId") ||
      0
  );

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [selectedOrder, setSelectedOrder] = useState(null);

  const loadOrders = useCallback(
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
        const res = await axios.get(`${API}/owner/${restaurantId}/orders`, {
          params: {
            ...(query.trim() ? { q: query.trim() } : {}),
            ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
          },
        });
        const list = Array.isArray(res.data?.orders) ? res.data.orders : [];
        setOrders(list);
        setSelectedOrder((prev) => {
          if (!prev) return null;
          return list.find((o) => Number(o.id) === Number(prev.id)) || prev;
        });
      } catch (err) {
        setError(err?.response?.data?.message || "Failed to load kitchen orders.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [restaurantId, query, statusFilter]
  );

  useEffect(() => {
    loadOrders();
  }, [restaurantId, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadOrders({ silent: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!socket || !restaurantId) return undefined;
    const syncSilent = () => loadOrders({ silent: true });
    socket.on("order:updated", syncSilent);
    socket.on("order:cancelled", syncSilent);
    socket.on("kot:cancelled", syncSilent);
    socket.on("order:status_updated", syncSilent);
    socket.on("order:created", syncSilent);
    socket.on("food:delivered", syncSilent);
    socket.on("kitchen:item_served", syncSilent);
    return () => {
      socket.off("order:updated", syncSilent);
      socket.off("order:cancelled", syncSilent);
      socket.off("kot:cancelled", syncSilent);
      socket.off("order:status_updated", syncSilent);
      socket.off("order:created", syncSilent);
      socket.off("food:delivered", syncSilent);
      socket.off("kitchen:item_served", syncSilent);
    };
  }, [socket, restaurantId, loadOrders]);

  const handleKitchenStatusUpdate = async (order, nextStatus) => {
    if (!restaurantId || !order?.id) return;
    setActionError("");
    setUpdatingId(order.id);
    try {
      const res = await axios.put(`${API}/owner/${restaurantId}/orders/${order.id}/status`, {
        status: nextStatus,
        changedByName: user?.name || "Senior Chef",
      });
      const updated = res.data?.order;
      if (updated) {
        setOrders((prev) => prev.map((row) => (Number(row.id) === Number(updated.id) ? updated : row)));
        setSelectedOrder((prev) => (prev && Number(prev.id) === Number(updated.id) ? updated : prev));
      } else {
        await loadOrders({ silent: true });
      }
    } catch (err) {
      setActionError(err?.response?.data?.message || "Could not update order status.");
    } finally {
      setUpdatingId(null);
    }
  };

  const visibleOrders = useMemo(() => {
    const filtered = orders.filter((order) => {
      if (typeFilter === "DINE_IN") return isDineInOrder(order);
      if (typeFilter === "ONLINE") return !isDineInOrder(order);
      return true;
    });
    return [...filtered].sort((a, b) => {
      const aCancelled = String(a?.status || "").toUpperCase() === "CANCELLED";
      const bCancelled = String(b?.status || "").toUpperCase() === "CANCELLED";
      if (aCancelled !== bCancelled) return aCancelled ? 1 : -1;
      return new Date(b?.createdAt || 0).getTime() - new Date(a?.createdAt || 0).getTime();
    });
  }, [orders, typeFilter]);

  const activeCount = useMemo(
    () => visibleOrders.filter((o) => ACTIVE_KITCHEN_STATUSES.has(String(o?.status || "").toUpperCase())).length,
    [visibleOrders]
  );

  return (
    <SeniorChefShell
      activeItem="orders"
      title="Orders"
      subtitle="Order-level context, items, timing & special instructions (use KDS for ticket execution)"
      headerActions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate("/kitchen")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-bold text-[#1F2937] hover:bg-[#F7F8FA] transition cursor-pointer"
          >
            <ChefHat size={14} className="text-orange-500" />
            <span>Open KDS</span>
            <ExternalLink size={12} className="text-[#6B7280]" />
          </button>
          <button
            type="button"
            onClick={() => loadOrders({ silent: true })}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-600 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>
      }
    >
      <div data-testid="kitchen-orders-page" className="-m-4 sm:-m-6 p-4 sm:p-6 bg-white min-h-full space-y-4">
        {/* Search & Filters */}
        <div className="space-y-2.5 pb-3 border-b border-[#E5E7EB]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search order #, table, or guest..."
                aria-label="Search orders"
                className="w-full border-b border-[#E5E7EB] bg-transparent pl-8 pr-3 py-1.5 text-xs text-[#1F2937] focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4">
              {TYPE_TABS.map((tab) => {
                const active = typeFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setTypeFilter(tab.key)}
                    className={`pb-0.5 text-xs transition cursor-pointer ${
                      active
                        ? "text-orange-600 font-bold border-b-2 border-orange-500"
                        : "text-[#6B7280] font-semibold hover:text-[#1F2937]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              {STATUS_FILTERS.map((s) => {
                const active = statusFilter === s;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatusFilter(s)}
                    className={`pb-0.5 text-[11px] transition cursor-pointer ${
                      active
                        ? "text-orange-600 font-bold border-b-2 border-orange-500"
                        : "text-[#6B7280] font-semibold hover:text-[#1F2937]"
                    }`}
                  >
                    {s === "ALL" ? "All Statuses" : s}
                  </button>
                );
              })}
            </div>
            <span className="text-xs font-semibold text-[#6B7280]">
              {activeCount} active kitchen {activeCount === 1 ? "order" : "orders"} · {visibleOrders.length} shown
            </span>
          </div>
        </div>

        {actionError && (
          <div className="border-l-2 border-red-500 pl-3 py-1 text-xs font-semibold text-red-700">
            {actionError}
          </div>
        )}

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
              onClick={() => loadOrders()}
              className="rounded-lg bg-orange-500 px-4 py-1.5 text-xs font-bold text-white hover:bg-orange-600 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : visibleOrders.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <ShoppingBag size={24} className="mx-auto text-[#9CA3AF]" />
            <p className="text-sm font-bold text-[#1F2937]">No orders match the current filter</p>
            <p className="text-xs text-[#6B7280]">Try clearing your search or switching status filters.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
            {/* Continuous Paper Order List */}
            <div data-testid="kitchen-orders-list" className="xl:col-span-2 divide-y divide-[#E5E7EB]">
              {visibleOrders.map((order) => {
                const items = Array.isArray(order?.items) ? order.items : [];
                const totalQty = items.reduce((sum, item) => sum + Number(item?.qty || 1), 0);
                const action = getNextKitchenAction(order?.status);
                const isSelected = Number(selectedOrder?.id) === Number(order.id);
                const dineIn = isDineInOrder(order);

                return (
                  <div
                    key={order.id}
                    onClick={() => setSelectedOrder(order)}
                    className={`py-3 px-2 transition cursor-pointer ${
                      isSelected
                        ? "border-l-2 border-orange-500 pl-3 bg-orange-50/30"
                        : "hover:bg-[#F7F8FA]/60"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                        <span className="text-sm font-black text-[#1F2937]">
                          #{order.orderNo || order.id}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${statusBadgeClass(
                            order.status
                          )}`}
                        >
                          {order.status}
                        </span>
                        <span className="text-xs font-semibold text-[#4B5563]">
                          {dineIn ? (order.tableNo ? `Table ${order.tableNo}` : "Dine In") : order.orderSource || "Online"}
                        </span>
                        <span className="text-xs text-[#6B7280]">{order.customerName || "Guest"}</span>
                        <span className="inline-flex items-center gap-1 text-xs text-[#6B7280]">
                          <Clock size={11} />
                          {formatClockTime(order.createdAt)} ({formatTimeAgo(order.createdAt)})
                        </span>
                        <span className="text-xs font-semibold text-[#4B5563]">
                          {totalQty} {totalQty === 1 ? "item" : "items"}
                        </span>
                      </div>

                      {action && (
                        <button
                          type="button"
                          disabled={updatingId === order.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleKitchenStatusUpdate(order, action.nextStatus);
                          }}
                          className="rounded-lg bg-orange-500 px-3 py-1 text-xs font-bold text-white hover:bg-orange-600 transition cursor-pointer disabled:opacity-60 shrink-0"
                        >
                          {updatingId === order.id ? "Updating..." : action.label}
                        </button>
                      )}
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#1F2937]">
                      {items.slice(0, 6).map((item, idx) => (
                        <span key={item.id || idx} className="inline-flex items-center gap-1">
                          <span className="font-black text-orange-600">{item.qty || 1}x</span>
                          <span>{item.name}</span>
                        </span>
                      ))}
                      {items.length > 6 && (
                        <span className="text-[11px] font-semibold text-[#6B7280]">
                          +{items.length - 6} more
                        </span>
                      )}
                    </div>

                    {order.notes && (
                      <div className="mt-1.5 border-l-2 border-amber-400 pl-2 text-xs text-amber-800">
                        <span className="font-bold">Special Instructions:</span> {order.notes}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Minimal Order Detail Panel */}
            <div data-testid="kitchen-order-detail-panel" className="xl:border-l xl:border-[#E5E7EB] xl:pl-6 h-fit">
              {selectedOrder ? (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#E5E7EB]">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                        Order Context
                      </p>
                      <h2 className="text-base font-black text-[#1F2937]">
                        #{selectedOrder.orderNo || selectedOrder.id}
                      </h2>
                      <p className="text-xs text-[#6B7280]">
                        {isDineInOrder(selectedOrder)
                          ? selectedOrder.tableNo
                            ? `Dine In · Table ${selectedOrder.tableNo}`
                            : "Dine In"
                          : selectedOrder.orderSource || "Online"}{" "}
                        · {selectedOrder.customerName || "Guest"}
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${statusBadgeClass(
                        selectedOrder.status
                      )}`}
                    >
                      {selectedOrder.status}
                    </span>
                  </div>

                  {selectedOrder.notes && (
                    <div className="border-l-2 border-amber-400 pl-2.5 py-0.5 text-xs text-amber-900">
                      <span className="font-bold">Order Notes:</span> {selectedOrder.notes}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
                      Items ({Array.isArray(selectedOrder.items) ? selectedOrder.items.length : 0})
                    </h3>
                    <div className="divide-y divide-[#E5E7EB]/70">
                      {(Array.isArray(selectedOrder.items) ? selectedOrder.items : []).map((item, idx) => (
                        <div key={item.id || idx} className="py-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#1F2937]">
                              <span className="text-orange-600">{item.qty || 1}x</span> {item.name}
                            </span>
                            {item.prepStatus && (
                              <span className="text-[10px] font-bold text-[#4B5563]">
                                {item.prepStatus}
                              </span>
                            )}
                          </div>
                          {item.notes && (
                            <p className="mt-0.5 text-[11px] text-amber-800">Note: {item.notes}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {getNextKitchenAction(selectedOrder.status) && (
                    <button
                      type="button"
                      disabled={updatingId === selectedOrder.id}
                      onClick={() =>
                        handleKitchenStatusUpdate(
                          selectedOrder,
                          getNextKitchenAction(selectedOrder.status).nextStatus
                        )
                      }
                      className="w-full rounded-lg bg-orange-500 px-4 py-2 text-xs font-bold text-white hover:bg-orange-600 transition cursor-pointer disabled:opacity-60"
                    >
                      {updatingId === selectedOrder.id
                        ? "Updating..."
                        : getNextKitchenAction(selectedOrder.status).label}
                    </button>
                  )}
                </div>
              ) : (
                <div className="py-10 text-center space-y-1.5">
                  <UtensilsCrossed size={20} className="mx-auto text-[#9CA3AF]" />
                  <p className="text-xs font-bold text-[#1F2937]">Select an order</p>
                  <p className="text-[11px] text-[#6B7280]">
                    Click any order row to inspect full item breakdown and special instructions.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </SeniorChefShell>
  );
}
