import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../utils/apiClient";
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  LoaderCircle,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useStaffSocket } from "../../context/StaffSocketContext";
import SeniorChefShell from "../../components/kitchen/SeniorChefShell";

const STATUS_FILTERS = ["ALL", "CONFIRMED", "ARRIVED", "SEATED", "COMPLETED", "CANCELLED"];

const statusBadgeClass = (status) => {
  const s = String(status || "").toUpperCase();
  if (s === "CONFIRMED") return "border-indigo-200 bg-indigo-50 text-indigo-700";
  if (s === "ARRIVED") return "border-sky-200 bg-sky-50 text-sky-700";
  if (s === "SEATED") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (s === "COMPLETED") return "border-slate-200 bg-slate-100 text-slate-600";
  if (s === "CANCELLED" || s === "NO_SHOW") return "border-red-200 bg-red-50 text-red-700";
  return "border-gray-200 bg-gray-100 text-gray-700";
};

const formatReservationDate = (isoDate) => {
  if (!isoDate) return "—";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return String(isoDate);
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
};

export default function KitchenReservations() {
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

  const [reservations, setReservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [dateScope, setDateScope] = useState("UPCOMING");

  const loadReservations = useCallback(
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
        const todayIso = new Date().toISOString().slice(0, 10);
        const res = await api.get(`/owner/${restaurantId}/reservations`, {
          params: {
            date: dateScope === "TODAY" ? todayIso : "ALL",
            ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
            ...(query.trim() ? { search: query.trim() } : {}),
          },
        });
        const list = Array.isArray(res.data?.reservations) ? res.data.reservations : [];
        setReservations(list);
      } catch (err) {
        setError(err?.response?.data?.message || err?.message || "Failed to load reservations.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [restaurantId, dateScope, statusFilter, query]
  );

  useEffect(() => {
    loadReservations();
  }, [restaurantId, dateScope, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadReservations({ silent: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!socket || !restaurantId) return undefined;
    const syncSilent = () => loadReservations({ silent: true });
    socket.on("reservation:updated", syncSilent);
    return () => {
      socket.off("reservation:updated", syncSilent);
    };
  }, [socket, restaurantId, loadReservations]);

  const visibleReservations = useMemo(() => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    return reservations.filter((r) => {
      if (dateScope === "UPCOMING") {
        const d = new Date(r.reservationDate);
        if (!Number.isNaN(d.getTime()) && d < todayStart) return false;
      }
      return true;
    });
  }, [reservations, dateScope]);

  const summary = useMemo(() => {
    const upcoming = visibleReservations.filter(
      (r) => !["CANCELLED", "NO_SHOW", "COMPLETED"].includes(String(r.status || "").toUpperCase())
    );
    const totalGuests = upcoming.reduce((sum, r) => sum + Number(r.guestCount || 0), 0);
    const withNotes = upcoming.filter((r) =>
      Boolean(String(r.specialRequests || r.dietaryNotes || r.notes || "").trim())
    ).length;
    return {
      upcomingCount: upcoming.length,
      totalGuests,
      withNotes,
    };
  }, [visibleReservations]);

  return (
    <SeniorChefShell
      activeItem="reservations"
      title="Reservations"
      subtitle="Read-only upcoming reservations for kitchen prep planning & dietary notes"
      headerActions={
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-[#E5E7EB] bg-[#F7F8FA] px-2.5 py-1 text-[11px] font-bold text-[#6B7280]">
            Read-Only Planning
          </span>
          <button
            type="button"
            onClick={() => loadReservations({ silent: true })}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-600 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>
      }
    >
      <div data-testid="kitchen-reservations-page" className="-m-4 sm:-m-6 p-4 sm:p-6 bg-white min-h-full space-y-5">
        {/* Compact Text-Based Booking Metrics */}
        <div className="grid grid-cols-3 gap-6 pb-3 border-b border-[#E5E7EB]">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
              Active / Upcoming Bookings
            </p>
            <p className="mt-0.5 text-2xl font-black text-[#1F2937]">{summary.upcomingCount}</p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">Expected Covers</p>
            <p className="mt-0.5 text-2xl font-black text-orange-600">{summary.totalGuests}</p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
              Special / Dietary Notes
            </p>
            <p className="mt-0.5 text-2xl font-black text-amber-600">{summary.withNotes}</p>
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
                placeholder="Search guest name or reservation #..."
                aria-label="Search reservations"
                className="w-full border-b border-[#E5E7EB] bg-transparent pl-8 pr-3 py-1.5 text-xs text-[#1F2937] focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-4">
              {[
                { key: "UPCOMING", label: "Upcoming" },
                { key: "TODAY", label: "Today" },
                { key: "ALL", label: "All History" },
              ].map((scope) => (
                <button
                  key={scope.key}
                  type="button"
                  onClick={() => setDateScope(scope.key)}
                  className={`pb-0.5 text-xs transition cursor-pointer ${
                    dateScope === scope.key
                      ? "text-orange-600 font-bold border-b-2 border-orange-500"
                      : "text-[#6B7280] font-semibold hover:text-[#1F2937]"
                  }`}
                >
                  {scope.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {STATUS_FILTERS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={`pb-0.5 text-[11px] transition cursor-pointer ${
                  statusFilter === s
                    ? "text-orange-600 font-bold border-b-2 border-orange-500"
                    : "text-[#6B7280] font-semibold hover:text-[#1F2937]"
                }`}
              >
                {s === "ALL" ? "All Statuses" : s}
              </button>
            ))}
          </div>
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
              onClick={() => loadReservations()}
              className="rounded-lg bg-orange-500 px-4 py-1.5 text-xs font-bold text-white hover:bg-orange-600 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : visibleReservations.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <CalendarClock size={24} className="mx-auto text-[#9CA3AF]" />
            <p className="text-sm font-bold text-[#1F2937]">No reservations found</p>
            <p className="text-xs text-[#6B7280]">No bookings match the selected date scope or filters.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#E5E7EB]">
            {visibleReservations.map((res) => {
              const noteText = String(res.specialRequests || res.dietaryNotes || res.notes || "").trim();
              const tableLabel = res.table?.tableNo || res.tableNo;
              return (
                <div
                  key={res.id || res.reservationNo}
                  className="py-3 space-y-1.5 hover:bg-[#F7F8FA]/50 transition px-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-sm font-black text-[#1F2937]">
                        {res.customerName || "Guest"}
                      </span>
                      {res.reservationNo && (
                        <span className="text-[11px] font-semibold text-[#6B7280]">
                          #{res.reservationNo}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-xs text-[#6B7280]">
                        <Clock size={12} />
                        {formatReservationDate(res.reservationDate)} · {res.startTime}
                        {res.endTime ? ` – ${res.endTime}` : ""}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F2937]">
                        <Users size={12} className="text-orange-500" />
                        {res.guestCount || 1} {Number(res.guestCount) === 1 ? "guest" : "guests"}
                      </span>
                      {tableLabel && (
                        <span className="text-xs font-bold text-[#1F2937]">
                          Table {tableLabel}
                        </span>
                      )}
                    </div>

                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${statusBadgeClass(
                        res.status
                      )}`}
                    >
                      {res.status}
                    </span>
                  </div>

                  {noteText ? (
                    <div className="border-l-2 border-amber-400 pl-2.5 text-xs text-amber-900">
                      <span className="font-bold">Special / Dietary Note:</span> {noteText}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#9CA3AF]">No special dietary notes recorded</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </SeniorChefShell>
  );
}
