import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    AlertCircle,
    ChefHat,
    Flame,
    LoaderCircle,
    RefreshCw,
    Search,
    Utensils,
} from "lucide-react";
import OwnerMenuButton from "../../components/OwnerMenuButton";
import { useAuth } from "../../context/AuthContext";
import { useStaffSocket } from "../../context/StaffSocketContext";
import { api } from "../../utils/apiClient";
import { resolveEffectiveStaffRole } from "../../utils/staffRole";

const getInitials = (name) => {
    const parts = String(name || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (parts.length === 0) return "CH";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const isChefRecord = (user) => {
    if (!user) return false;
    const eff = resolveEffectiveStaffRole(
        user.role,
        user.designation || user.staffDesignation || user.jobTitle
    );
    if (eff === "CHEF") return true;
    const des = String(user.designation || user.staffDesignation || "").toLowerCase();
    return des.includes("chef") || des.includes("cook");
};

const AVAILABILITY_BADGES = {
    Available: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
    Busy: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30",
    Offline: "bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/30",
};

const AVAILABILITY_DOTS = {
    Available: "bg-emerald-500",
    Busy: "bg-orange-500",
    Offline: "bg-slate-400",
};

export default function OwnerChefs() {
    const navigate = useNavigate();
    const { restaurantId } = useAuth();
    const { socket } = useStaffSocket();

    const [chefs, setChefs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState("");
    const [searchTerm, setSearchTerm] = useState("");
    const [statusFilter, setStatusFilter] = useState("ALL");

    const loadChefs = useCallback(async ({ silent = false } = {}) => {
        if (!restaurantId) {
            setChefs([]);
            setLoading(false);
            return;
        }
        if (silent) {
            setRefreshing(true);
        } else {
            setLoading(true);
        }
        setError("");

        try {
            const [staffRes, workloadRes] = await Promise.all([
                api.get(`/owner/${restaurantId}/staff`),
                api.get(`/owner/${restaurantId}/kitchen/workload`).catch(() => ({ data: { chefs: [] } })),
            ]);

            const rawUsers = Array.isArray(staffRes.data?.users)
                ? staffRes.data.users
                : Array.isArray(staffRes.data?.staff)
                ? staffRes.data.staff
                : Array.isArray(staffRes.data)
                ? staffRes.data
                : [];

            const workloadList = Array.isArray(workloadRes.data?.chefs) ? workloadRes.data.chefs : [];
            const workloadById = new Map();
            workloadList.forEach((w) => {
                if (w?.chefId != null) {
                    workloadById.set(String(w.chefId), w);
                }
            });

            const chefMap = new Map();
            rawUsers.filter(isChefRecord).forEach((u) => {
                const id = String(u.id);
                const wl = workloadById.get(id);
                const isActive = u.isActive !== false;
                const assigned = Number(wl?.assigned || 0);
                const availability = !isActive ? "Offline" : assigned > 0 ? "Busy" : "Available";

                chefMap.set(id, {
                    id: u.id,
                    name: String(u.name || u.userName || "Chef").trim(),
                    avatarUrl: u.avatarUrl || u.profileImage || u.photoUrl || null,
                    designation: u.designation || u.staffDesignation || u.role || "Chef",
                    station:
                        u.kitchenStation ||
                        u.stationName ||
                        u.station ||
                        wl?.stationName ||
                        "Main Kitchen",
                    isActive,
                    availability,
                    assigned,
                    pending: Number(wl?.pending || 0),
                    preparing: Number(wl?.preparing || 0),
                    ready: Number(wl?.ready || 0),
                    capacity: Number(wl?.capacity || u.maxActiveItems || 10),
                });
            });

            // Include any chef returned by workload endpoint that wasn't in staff list
            workloadList.forEach((wl) => {
                const id = String(wl.chefId);
                if (!wl.chefId || chefMap.has(id)) return;
                const assigned = Number(wl.assigned || 0);
                chefMap.set(id, {
                    id: wl.chefId,
                    name: String(wl.chefName || `Chef #${wl.chefId}`).trim(),
                    avatarUrl: null,
                    designation: wl.designation || "Chef",
                    station: wl.stationName || "Main Kitchen",
                    isActive: true,
                    availability: assigned > 0 ? "Busy" : "Available",
                    assigned,
                    pending: Number(wl.pending || 0),
                    preparing: Number(wl.preparing || 0),
                    ready: Number(wl.ready || 0),
                    capacity: Number(wl.capacity || 10),
                });
            });

            const sorted = Array.from(chefMap.values()).sort((a, b) =>
                a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
            );
            setChefs(sorted);
        } catch (err) {
            setError(err?.response?.data?.message || err?.message || "Failed to load chefs.");
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [restaurantId]);

    useEffect(() => {
        loadChefs();
    }, [loadChefs]);

    // Real-time workload updates via Socket.IO
    useEffect(() => {
        if (!socket) return;
        const refreshSilent = () => loadChefs({ silent: true });
        socket.on("kitchen:workload_updated", refreshSilent);
        socket.on("kot:created", refreshSilent);
        socket.on("kot:item_updated", refreshSilent);
        socket.on("order:updated", refreshSilent);
        return () => {
            socket.off("kitchen:workload_updated", refreshSilent);
            socket.off("kot:created", refreshSilent);
            socket.off("kot:item_updated", refreshSilent);
            socket.off("order:updated", refreshSilent);
        };
    }, [socket, loadChefs]);

    const filteredChefs = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return chefs.filter((chef) => {
            if (statusFilter !== "ALL" && chef.availability !== statusFilter) return false;
            if (!q) return true;
            return (
                chef.name.toLowerCase().includes(q) ||
                String(chef.designation || "").toLowerCase().includes(q) ||
                String(chef.station || "").toLowerCase().includes(q)
            );
        });
    }, [chefs, searchTerm, statusFilter]);

    const counts = useMemo(() => {
        return {
            total: chefs.length,
            Available: chefs.filter((c) => c.availability === "Available").length,
            Busy: chefs.filter((c) => c.availability === "Busy").length,
            Offline: chefs.filter((c) => c.availability === "Offline").length,
        };
    }, [chefs]);

    return (
        <div className="min-h-screen bg-[color:var(--app-bg)] text-[color:var(--app-text)] p-3 sm:p-6">
            <div className="max-w-6xl mx-auto space-y-5">
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--app-border)]/40 pb-4">
                    <div className="flex items-center gap-3 min-w-0">
                        <OwnerMenuButton />
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-orange-500/15 text-orange-500">
                            <ChefHat className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight truncate">
                                All Chefs
                            </h1>
                            <p className="text-xs theme-muted">
                                {counts.total} {counts.total === 1 ? "chef" : "chefs"} • {counts.Available} available • {counts.Busy} busy
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => loadChefs({ silent: true })}
                        disabled={loading || refreshing}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[color:var(--app-border)]/40 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold hover:border-orange-500/50 transition cursor-pointer disabled:opacity-50"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                        <span>Refresh</span>
                    </button>
                </div>

                {/* Filters */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                    <div className="relative flex-1 max-w-md">
                        <Search className="h-4 w-4 theme-muted absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Search chefs by name, role, or station..."
                            className="w-full rounded-xl border border-[color:var(--app-border)]/40 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-xs outline-none focus:border-orange-500"
                        />
                    </div>

                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                        {["ALL", "Available", "Busy", "Offline"].map((status) => (
                            <button
                                key={status}
                                type="button"
                                onClick={() => setStatusFilter(status)}
                                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                                    statusFilter === status
                                        ? "bg-orange-500 text-white shadow-xs"
                                        : "bg-black/5 dark:bg-white/5 theme-muted hover:bg-black/10 dark:hover:bg-white/10"
                                }`}
                            >
                                {status === "ALL" ? `All (${counts.total})` : `${status} (${counts[status]})`}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Content */}
                {loading ? (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-[color:var(--app-border)]/40 bg-white dark:bg-slate-900 py-16 text-xs theme-muted">
                        <LoaderCircle className="h-6 w-6 animate-spin text-orange-500" />
                        <span>Loading chefs...</span>
                    </div>
                ) : error ? (
                    <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-6 text-center space-y-3">
                        <div className="flex items-center justify-center gap-2 text-sm font-bold text-red-600 dark:text-red-400">
                            <AlertCircle className="h-5 w-5" />
                            <span>{error}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => loadChefs()}
                            className="rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white hover:bg-orange-600 transition cursor-pointer"
                        >
                            Retry
                        </button>
                    </div>
                ) : filteredChefs.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[color:var(--app-border)]/40 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
                        <ChefHat className="h-8 w-8 mx-auto text-orange-500/60" />
                        <p className="text-sm font-bold">No chefs found</p>
                        <p className="text-xs theme-muted">
                            {chefs.length === 0
                                ? "No chefs are currently configured for this restaurant."
                                : "No chefs match your current search or filter."}
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {filteredChefs.map((chef) => (
                            <button
                                key={chef.id}
                                type="button"
                                data-testid={`chef-card-${chef.id}`}
                                onClick={() => navigate(`/kitchen/chef/${chef.id}`)}
                                className="group flex flex-col justify-between gap-3 rounded-2xl border border-[color:var(--app-border)]/40 bg-white dark:bg-slate-900 p-4 text-left shadow-xs hover:border-orange-500/60 hover:shadow-md transition cursor-pointer"
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                        {chef.avatarUrl ? (
                                            <img
                                                src={chef.avatarUrl}
                                                alt={chef.name}
                                                className="h-11 w-11 shrink-0 rounded-full object-cover border border-orange-500/30"
                                            />
                                        ) : (
                                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-orange-500/15 border border-orange-500/30 text-sm font-extrabold text-orange-600 dark:text-orange-400">
                                                {getInitials(chef.name)}
                                            </span>
                                        )}
                                        <div className="min-w-0">
                                            <h2 className="text-sm font-bold truncate group-hover:text-orange-500 transition">
                                                {chef.name}
                                            </h2>
                                            <p className="text-xs theme-muted truncate">
                                                {chef.designation}
                                            </p>
                                        </div>
                                    </div>

                                    <span
                                        className={`inline-flex items-center gap-1.5 shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                                            AVAILABILITY_BADGES[chef.availability]
                                        }`}
                                    >
                                        <span
                                            className={`h-1.5 w-1.5 rounded-full ${
                                                AVAILABILITY_DOTS[chef.availability]
                                            }`}
                                        />
                                        <span>{chef.availability}</span>
                                    </span>
                                </div>

                                <div className="flex items-center justify-between gap-2 text-xs pt-2 border-t border-[color:var(--app-border)]/25">
                                    <span className="inline-flex items-center gap-1.5 theme-muted truncate">
                                        <Utensils className="h-3.5 w-3.5 text-orange-500 shrink-0" />
                                        <span className="truncate font-medium">{chef.station}</span>
                                    </span>

                                    <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold shrink-0">
                                        <Flame className="h-3.5 w-3.5 text-orange-500" />
                                        <span>
                                            {chef.assigned}/{chef.capacity} active
                                        </span>
                                    </span>
                                </div>

                                {chef.assigned > 0 && (
                                    <div className="flex items-center gap-2 text-[10px] theme-muted">
                                        <span>Pending: {chef.pending}</span>
                                        <span>•</span>
                                        <span>Preparing: {chef.preparing}</span>
                                        <span>•</span>
                                        <span>Ready: {chef.ready}</span>
                                    </div>
                                )}
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
