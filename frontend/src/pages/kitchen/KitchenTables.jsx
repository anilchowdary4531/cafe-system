import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../utils/apiClient";
import {
  AlertTriangle,
  Clock,
  Layers,
  LoaderCircle,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useStaffSocket } from "../../context/StaffSocketContext";
import SeniorChefShell from "../../components/kitchen/SeniorChefShell";

const STATUS_TABS = ["ALL", "OCCUPIED", "AVAILABLE", "RESERVED", "BLOCKED"];

const formatSeatedDuration = (sinceIso) => {
  if (!sinceIso) return null;
  const ts = new Date(sinceIso).getTime();
  if (Number.isNaN(ts)) return null;
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (mins < 60) return `${mins}m seated`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m seated`;
};

const tableBadgeClass = (table) => {
  const s = String(table?.status || "").toUpperCase();
  if (table?.isOccupied || s === "OCCUPIED" || s === "BILLING" || s === "DELIVERED" || s === "PAYMENT_PENDING") {
    return "bg-amber-50 text-amber-700 border-amber-200";
  }
  if (table?.isBlocked || s === "BLOCKED") return "bg-red-50 text-red-700 border-red-200";
  if (table?.isReserved || s === "RESERVED") return "bg-indigo-50 text-indigo-700 border-indigo-200";
  if (s === "DIRTY") return "bg-slate-100 text-slate-700 border-slate-200";
  return "bg-emerald-50 text-emerald-700 border-emerald-200";
};

export default function KitchenTables() {
  const { user } = useAuth();
  const { socket } = useStaffSocket();

  const restaurantId = Number(
    user?.restaurantId ||
      user?.restaurant?.id ||
      user?.restaurant_id ||
      localStorage.getItem("restaurantId") ||
      localStorage.getItem("selectedRestaurantId") ||
      0
  );

  const [tables, setTables] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [sectionFilter, setSectionFilter] = useState("ALL");

  const loadTables = useCallback(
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
        const res = await api.get(`/owner/${restaurantId}/tables`);
        const list = Array.isArray(res.data?.tables)
          ? res.data.tables
          : Array.isArray(res.data)
            ? res.data
            : [];
        setTables(list);
      } catch (err) {
        setError(err?.response?.data?.message || err?.message || "Failed to load tables.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [restaurantId]
  );

  useEffect(() => {
    loadTables();
  }, [loadTables]);

  useEffect(() => {
    if (!socket || !restaurantId) return undefined;
    const syncSilent = () => loadTables({ silent: true });
    socket.on("table:updated", syncSilent);
    socket.on("order:updated", syncSilent);
    socket.on("order:created", syncSilent);
    socket.on("food:delivered", syncSilent);
    return () => {
      socket.off("table:updated", syncSilent);
      socket.off("order:updated", syncSilent);
      socket.off("order:created", syncSilent);
      socket.off("food:delivered", syncSilent);
    };
  }, [socket, restaurantId, loadTables]);

  const sections = useMemo(() => {
    const set = new Set();
    for (const t of tables) {
      const sec = String(t?.section || "Main Floor").trim();
      if (sec) set.add(sec);
    }
    return ["ALL", ...Array.from(set)];
  }, [tables]);

  const counts = useMemo(() => {
    let occupied = 0;
    let available = 0;
    let reserved = 0;
    for (const t of tables) {
      const s = String(t?.status || "").toUpperCase();
      if (t?.isOccupied || ["OCCUPIED", "BILLING", "DELIVERED", "PAYMENT_PENDING"].includes(s)) {
        occupied += 1;
      } else if (t?.isReserved || s === "RESERVED") {
        reserved += 1;
      } else if (!t?.isBlocked && s !== "BLOCKED") {
        available += 1;
      }
    }
    return { total: tables.length, occupied, available, reserved };
  }, [tables]);

  const visibleTables = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tables.filter((table) => {
      const sec = String(table?.section || "Main Floor").trim();
      if (sectionFilter !== "ALL" && sec !== sectionFilter) return false;

      const s = String(table?.status || "").toUpperCase();
      if (statusFilter === "OCCUPIED") {
        if (!table?.isOccupied && !["OCCUPIED", "BILLING", "DELIVERED", "PAYMENT_PENDING"].includes(s)) return false;
      } else if (statusFilter === "AVAILABLE") {
        if (table?.isOccupied || table?.isReserved || table?.isBlocked || s !== "AVAILABLE") return false;
      } else if (statusFilter === "RESERVED") {
        if (!table?.isReserved && s !== "RESERVED") return false;
      } else if (statusFilter === "BLOCKED") {
        if (!table?.isBlocked && s !== "BLOCKED") return false;
      }

      if (!q) return true;
      const activeOrders = Array.isArray(table?.activeOrders) ? table.activeOrders : [];
      return (
        String(table?.tableNo || "").toLowerCase().includes(q) ||
        sec.toLowerCase().includes(q) ||
        activeOrders.some((o) => String(o?.orderNo || o?.id || "").toLowerCase().includes(q))
      );
    });
  }, [tables, query, statusFilter, sectionFilter]);

  return (
    <SeniorChefShell
      activeItem="tables"
      title="Tables"
      subtitle="Read-only floor occupancy, active sessions, linked orders & seated duration"
      headerActions={
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-[#E5E7EB] bg-[#F7F8FA] px-2.5 py-1 text-[11px] font-bold text-[#6B7280]">
            Read-Only View
          </span>
          <button
            type="button"
            onClick={() => loadTables({ silent: true })}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-600 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>
      }
    >
      <div data-testid="kitchen-tables-page" className="-m-4 sm:-m-6 p-4 sm:p-6 bg-white min-h-full space-y-5">
        {/* Compact Summary Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 pb-3 border-b border-[#E5E7EB]">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">Total Tables</p>
            <p className="mt-0.5 text-2xl font-black text-[#1F2937]">{counts.total}</p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">Occupied</p>
            <p className="mt-0.5 text-2xl font-black text-amber-600">{counts.occupied}</p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">Available</p>
            <p className="mt-0.5 text-2xl font-black text-emerald-600">{counts.available}</p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">Reserved</p>
            <p className="mt-0.5 text-2xl font-black text-orange-600">{counts.reserved}</p>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="space-y-2.5 pb-3 border-b border-[#E5E7EB]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B7280]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search table #, section, or order #..."
                aria-label="Search tables"
                className="w-full border-b border-[#E5E7EB] bg-transparent pl-8 pr-3 py-1.5 text-xs text-[#1F2937] focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4">
              {STATUS_TABS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`pb-0.5 text-xs transition cursor-pointer ${
                    statusFilter === s
                      ? "text-orange-600 font-bold border-b-2 border-orange-500"
                      : "text-[#6B7280] font-semibold hover:text-[#1F2937]"
                  }`}
                >
                  {s === "ALL" ? "All" : s}
                </button>
              ))}
            </div>
          </div>

          {sections.length > 2 && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[11px] font-bold text-[#6B7280] inline-flex items-center gap-1">
                <Layers size={12} /> Section:
              </span>
              {sections.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setSectionFilter(sec)}
                  className={`pb-0.5 text-[11px] transition cursor-pointer ${
                    sectionFilter === sec
                      ? "text-orange-600 font-bold border-b-2 border-orange-500"
                      : "text-[#6B7280] font-semibold hover:text-[#1F2937]"
                  }`}
                >
                  {sec === "ALL" ? "All Sections" : sec}
                </button>
              ))}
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
              onClick={() => loadTables()}
              className="rounded-lg bg-orange-500 px-4 py-1.5 text-xs font-bold text-white hover:bg-orange-600 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : visibleTables.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <Users size={24} className="mx-auto text-[#9CA3AF]" />
            <p className="text-sm font-bold text-[#1F2937]">No tables found</p>
            <p className="text-xs text-[#6B7280]">Adjust your section or status filters to view tables.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#E5E7EB]">
            {visibleTables.map((table) => {
              const activeOrders = Array.isArray(table?.activeOrders) ? table.activeOrders : [];
              const seatedText = formatSeatedDuration(table?.occupiedSince || table?.activeSession?.openedAt);
              const sessionStatus = table?.activeSession?.status || table?.session?.status || null;

              return (
                <div
                  key={table.id || table.tableNo}
                  className="py-3 px-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#F7F8FA]/50 transition"
                >
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
                    <span className="text-sm font-black text-[#1F2937] min-w-[80px]">
                      Table {table.tableNo}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${tableBadgeClass(
                        table
                      )}`}
                    >
                      {table.status || "AVAILABLE"}
                    </span>
                    <span className="text-xs font-semibold text-[#6B7280]">
                      {table.section || "Main Floor"}
                      {table.capacity ? ` · ${table.capacity} seats` : ""}
                    </span>
                    {sessionStatus && sessionStatus !== "CLOSED" && (
                      <span className="text-xs font-semibold text-[#1F2937]">
                        Session: {sessionStatus}
                      </span>
                    )}
                    {seatedText && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                        <Clock size={11} />
                        {seatedText}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {activeOrders.length > 0 ? (
                      activeOrders.map((ord) => (
                        <span key={ord.id || ord.orderNo} className="font-semibold text-[#1F2937]">
                          #{ord.orderNo || ord.id}{" "}
                          <span className="text-[#6B7280] font-normal">({ord.status})</span>
                        </span>
                      ))
                    ) : table.activeReservation ? (
                      <span className="text-indigo-700 font-medium">
                        Reserved: {table.activeReservation.customerName || "Guest"} ({table.activeReservation.startTime})
                      </span>
                    ) : (
                      <span className="text-[#9CA3AF]">No active kitchen orders</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </SeniorChefShell>
  );
}
