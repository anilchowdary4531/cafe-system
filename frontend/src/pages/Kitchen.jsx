import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import {
    AlertTriangle,
    Bell,
    CheckCircle2,
    ChefHat,
    Clock3,
    Flame,
    Filter,
    LoaderCircle,
    LogOut,
    Printer,
    RefreshCw,
    Search,
    Sparkles,
    UtensilsCrossed,
    Volume2,
    VolumeX,
    X,
    Users,
    UserCheck,
    CheckSquare,
    Square,
    Zap,
    ShieldAlert,
    Calendar,
    Clock,
    History,
    Inbox,
    LayoutDashboard,
    ShoppingBag,
    ClipboardList,
    CalendarCheck,
    Grid3X3,
    Package,
    Settings,
    Menu,
    User,
    Play,
    Pause,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { printKitchenSlipWindow } from "../utils/receiptPrinter";
import { useStaffSocket } from "../context/StaffSocketContext";
import { api } from "../utils/apiClient";
import NotificationSoundPicker from "../components/NotificationSoundPicker";
import { playNotificationSound } from "../utils/soundPlayer";
import { resolveEffectiveStaffRole, isSeniorChef as isSeniorChefCheck } from "../utils/staffRole";
import { showToast } from "../utils/toast";
import ServerProfileView from "../components/ServerProfileView";
import ServerNotificationsView from "../components/ServerNotificationsView";
import ChefWorkloadPanel from "../components/ChefWorkloadPanel";
import KitchenAssignmentDrawer from "../components/KitchenAssignmentDrawer";
import StaffWorkHistoryTabs from "../components/StaffWorkHistoryTabs";
import ChefAssignmentActions from "../components/ChefAssignmentActions";
import ReassignChefModal from "../components/ReassignChefModal";
import AssignmentDetailsModal from "../components/AssignmentDetailsModal";
import UnassignConfirmModal from "../components/UnassignConfirmModal";
import KdsSidebar from "../components/kitchen/KdsSidebar";
import KdsSummaryBar from "../components/kitchen/KdsSummaryBar";
import KitchenTableGroupedGrid from "../components/kitchen/KitchenTableGroupedGrid";
import PrintFailuresView from "../components/kitchen/PrintFailuresView";
import { resolveKdsStage, resolvePrintState } from "../utils/kitchenTableGrouping";

const KOT_STATUS_FILTERS = [
    { id: "ALL_ACTIVE", label: "All Active" },
    { id: "NEW", label: "New" },
    { id: "COOKING", label: "Cooking" },
    { id: "DONE", label: "Done" },
    { id: "ARCHIVED", label: "Archived" },
];
const PRIORITIES = ["ALL", "NORMAL", "HIGH", "URGENT"];

const formatAge = (minutes) => {
    if (minutes === null || minutes === undefined) return "-";
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
};

const getSlaStatus = (createdAtIso, estPrepMins = 15, nowMs = Date.now()) => {
    if (!createdAtIso) return { label: "ON TIME", badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200", elapsed: 0 };
    const elapsedMinutes = Math.max(0, Math.floor((nowMs - new Date(createdAtIso).getTime()) / 60000));
    const est = Math.max(1, Number(estPrepMins || 15));
    const ratio = elapsedMinutes / est;

    if (ratio > 1.0) {
        return { label: "OVERDUE", badgeClass: "bg-red-50 text-red-700 border-red-200 font-semibold", elapsed: elapsedMinutes };
    }
    if (ratio >= 0.8) {
        return { label: "WARNING", badgeClass: "bg-amber-50 text-amber-700 border-amber-200 font-semibold", elapsed: elapsedMinutes };
    }
    return { label: "ON TIME", badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200", elapsed: elapsedMinutes };
};

const priorityBadgeClass = (priority) => {
    switch (String(priority || "").toUpperCase()) {
        case "URGENT":
            return "bg-red-50 text-red-700 border border-red-200 font-bold";
        case "HIGH":
            return "bg-amber-50 text-amber-700 border border-amber-200 font-semibold";
        default:
            return "bg-slate-100 text-slate-600 border border-slate-200 font-medium";
    }
};

const sourceBadgeClass = (source) => {
    switch (String(source || "").toUpperCase()) {
        case "POS":
            return "bg-blue-50 text-blue-700 border border-blue-200";
        case "QR":
            return "bg-purple-50 text-purple-700 border border-purple-200";
        case "DELIVERY":
            return "bg-amber-50 text-amber-700 border border-amber-200";
        case "TAKEAWAY":
            return "bg-emerald-50 text-emerald-700 border border-emerald-200";
        default:
            return "bg-slate-100 text-slate-600 border border-slate-200";
    }
};

export default function Kitchen() {
    const { user, logout } = useAuth();
    const { socket, connected, error: socketError } = useStaffSocket();

    const restaurantId = Number(
        user?.restaurantId ||
        user?.restaurant?.id ||
        user?.restaurant_id ||
        localStorage.getItem("restaurantId") ||
        localStorage.getItem("selectedRestaurantId") ||
        1
    );

    const restaurantName = String(user?.restaurant?.name || "Restaurant").trim() || "Restaurant";
    const effectiveRole = resolveEffectiveStaffRole(user?.role, user?.designation);
    const isSeniorChefUser = isSeniorChefCheck(user?.role, user?.designation);
    const titleLabel = "Senior Chef Command Center";

    // Role-specific navigation: Line chef must be routed to their individual Chef Station
    if (user && effectiveRole === "CHEF" && !isSeniorChefUser) {
        const targetId = user?.id || user?.userId;
        return <Navigate to={targetId ? `/kitchen/chef/${targetId}` : "/"} replace />;
    }

    const location = useLocation();
    const navigate = useNavigate();

    // Active View Mode: "KDS" | "HISTORY" | "PROFILE" | "NOTIFICATIONS" | "PRINT_FAILURES"
    const getInitialViewMode = () => {
        if (location.pathname.endsWith("/profile")) return "PROFILE";
        if (location.pathname.endsWith("/notifications")) return "NOTIFICATIONS";
        if (location.pathname.endsWith("/print-failures")) return "PRINT_FAILURES";
        if (location.pathname.endsWith("/history") || new URLSearchParams(location.search).get("tab") === "history") return "HISTORY";
        return "KDS";
    };
    const [viewMode, setViewMode] = useState(getInitialViewMode);

    useEffect(() => {
        if (location.pathname.endsWith("/profile")) {
            setViewMode("PROFILE");
        } else if (location.pathname.endsWith("/notifications")) {
            setViewMode("NOTIFICATIONS");
        } else if (location.pathname.endsWith("/print-failures")) {
            setViewMode("PRINT_FAILURES");
        } else if (location.pathname.endsWith("/history") || new URLSearchParams(location.search).get("tab") === "history") {
            setViewMode("HISTORY");
        } else {
            setViewMode("KDS");
        }
    }, [location.pathname, location.search]);

    // Unread Notifications Badge
    const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [slaNowTick, setSlaNowTick] = useState(() => Date.now());
    const socketHadDisconnectRef = useRef(false);

    useEffect(() => {
        const timer = setInterval(() => {
            setSlaNowTick(Date.now());
        }, 30000);
        return () => clearInterval(timer);
    }, []);

    const fetchUnreadCount = useCallback(async () => {
        try {
            const res = await api.get("/api/notifications/unread-count");
            if (res.data?.success) {
                setUnreadNotificationCount(res.data.count || 0);
                return;
            }
        } catch {
            // fallback
        }
        try {
            const res = await api.get("/notifications/unread-count");
            if (res.data?.success) {
                setUnreadNotificationCount(res.data.count || 0);
            }
        } catch {
            // fallback silently
        }
    }, []);

    useEffect(() => {
        fetchUnreadCount();
    }, [fetchUnreadCount]);

    const handledNotificationIdsRef = useRef(new Map());
    const fetchUnreadCountRef = useRef(fetchUnreadCount);
    useEffect(() => {
        fetchUnreadCountRef.current = fetchUnreadCount;
    }, [fetchUnreadCount]);

    const [kots, setKots] = useState([]);
    const [stations, setStations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState("");
    const [lastSyncAt, setLastSyncAt] = useState(null);

    // Kitchen Config & Workload
    const [kitchenConfig, setKitchenConfig] = useState({
        mode: "DISPATCHER",
        scope: "ITEMS",
        defaultPrepMinutes: 15,
        printServingMode: false,
    });
    const [workload, setWorkload] = useState({ chefs: [] });
    const [showChefWorkload, setShowChefWorkload] = useState(false);
    const [selectedChefFilter, setSelectedChefFilter] = useState("ALL"); // "ALL" | "UNASSIGNED" | chefId
    const [updatingConfig, setUpdatingConfig] = useState(false);

    // Assignment Drawer State
    const [drawerKot, setDrawerKot] = useState(null);
    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const [isSubmittingAssignment, setIsSubmittingAssignment] = useState(false);
    const [dispatchingItemId, setDispatchingItemId] = useState(null);
    const [updatingItemIds, setUpdatingItemIds] = useState([]);
    const inFlightItemIdsRef = useRef(new Set());

    // Item-level assignment modal states
    const [reassignModalData, setReassignModalData] = useState(null); // { item, kot }
    const [detailsModalData, setDetailsModalData] = useState(null);   // { item, kot }
    const [unassignModalData, setUnassignModalData] = useState(null); // { item, kot }

    // Filters
    const [selectedStationId, setSelectedStationId] = useState(() => new URLSearchParams(location.search).get("stationId") || "ALL");
    const [selectedStatus, setSelectedStatus] = useState(() => {
        const param = String(new URLSearchParams(location.search).get("status") || "").toUpperCase();
        if (["ALL_ACTIVE", "NEW", "COOKING", "DONE", "ARCHIVED"].includes(param)) return param;
        if (param === "PENDING") return "NEW";
        if (param === "PREPARING") return "COOKING";
        if (param === "READY") return "DONE";
        if (param === "SERVED" || param === "CANCELLED") return "ARCHIVED";
        return "ALL_ACTIVE";
    });
    const [selectedPriority, setSelectedPriority] = useState(() => new URLSearchParams(location.search).get("priority") || "ALL");
    const [searchQuery, setSearchQuery] = useState(() => new URLSearchParams(location.search).get("q") || "");

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const stParam = params.get("stationId");
        const statusParam = params.get("status");
        const prioParam = params.get("priority");
        const chefParam = params.get("chef");
        const showWl = params.get("showWorkload");
        if (stParam) setSelectedStationId(stParam);
        if (statusParam) setSelectedStatus(statusParam);
        if (prioParam) setSelectedPriority(prioParam);
        if (chefParam) setSelectedChefFilter(chefParam);
        if (showWl === "1" || showWl === "true") setShowChefWorkload(true);
    }, [location.search]);

    // Senior Chef Whole-Kitchen History State
    const [historyItems, setHistoryItems] = useState([]);
    const [groupedHistory, setGroupedHistory] = useState([]);
    const [historySummary, setHistorySummary] = useState({
        completedItems: 0,
        completedKots: 0,
        activeChefs: 0,
        avgPrepTimeMinutes: 0,
        overdueCompletions: 0,
    });
    const [historyPagination, setHistoryPagination] = useState({
        page: 1,
        limit: 20,
        totalCount: 0,
        totalPages: 1,
        hasMore: false,
    });
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);
    const [historyDateRange, setHistoryDateRange] = useState("today");
    const [historyCustomDate, setHistoryCustomDate] = useState("");
    const [historyChefFilter, setHistoryChefFilter] = useState("ALL");
    const [historyStatusFilter, setHistoryStatusFilter] = useState("ALL");
    const [historySearch, setHistorySearch] = useState("");
    const [historySearchInput, setHistorySearchInput] = useState("");
    const historySearchTimeoutRef = useRef(null);

    // Audio & Action states
    const [updatingKotId, setUpdatingKotId] = useState(null);
    const [reprintingKotId, setReprintingKotId] = useState(null);
    const [soundModalOpen, setSoundModalOpen] = useState(false);
    const [soundMuted, setSoundMuted] = useState(() => {
        try {
            return localStorage.getItem("tiffzy_kitchen_sound_muted") === "true";
        } catch {
            return false;
        }
    });

    const toggleSoundMute = () => {
        setSoundMuted((prev) => {
            const next = !prev;
            try {
                localStorage.setItem("tiffzy_kitchen_sound_muted", String(next));
                if (!next) playNotificationSound();
            } catch { }
            return next;
        });
    };

    // Timer tick to trigger live timer re-renders
    const [, setTick] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => setTick((t) => t + 1), 10000);
        return () => clearInterval(timer);
    }, []);

    // Load Stations
    const loadStations = useCallback(async () => {
        if (!restaurantId) return;
        try {
            const res = await api.get(`/owner/${restaurantId}/stations`);
            const list = Array.isArray(res?.data?.stations) ? res.data.stations : [];
            setStations(list);
        } catch (err) {
            console.error("Failed to load stations:", err);
        }
    }, [restaurantId]);

    // Load KOTs
    const loadKots = useCallback(async ({ silent = false } = {}) => {
        if (!restaurantId) return;
        if (silent) {
            setRefreshing(true);
        } else {
            setLoading(true);
        }

        try {
            const res = await api.get(`/owner/${restaurantId}/kots?limit=100`);
            const list = Array.isArray(res?.data?.kots) ? res.data.kots : [];
            setKots(list);
            setError("");
            setLastSyncAt(new Date());
        } catch (err) {
            setError(err?.response?.data?.message || "Failed to load kitchen tickets.");
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [restaurantId]);

    // Load Kitchen Config (Mode, Scope & Hands-Free Mode)
    const loadKitchenConfig = useCallback(async () => {
        if (!restaurantId) return;
        try {
            const res = await api.get(`/owner/${restaurantId}/kitchen/config`);
            if (res.data?.ok) {
                setKitchenConfig({
                    mode: res.data.mode || "DISPATCHER",
                    scope: res.data.scope || "ITEMS",
                    defaultPrepMinutes: Number(res.data.defaultPrepMinutes || 15),
                    printServingMode: Boolean(res.data.printServingMode),
                });
            }
        } catch (err) {
            console.error("Failed to load kitchen config:", err);
        }
    }, [restaurantId]);

    // Load Kitchen Workload
    const loadWorkload = useCallback(async () => {
        if (!restaurantId) return;
        try {
            const res = await api.get(`/owner/${restaurantId}/kitchen/workload`);
            if (res.data?.ok) {
                setWorkload({ chefs: res.data.chefs || [] });
            }
        } catch (err) {
            console.error("Failed to load kitchen workload:", err);
        }
    }, [restaurantId]);

    // Load Senior Chef Whole-Kitchen History
    const loadHistoryData = useCallback(async (pageToLoad = 1, silent = false) => {
        if (!restaurantId) return;
        if (pageToLoad === 1 && !silent) {
            setLoadingHistory(true);
        } else if (pageToLoad > 1) {
            setLoadingMoreHistory(true);
        }

        try {
            const params = {
                page: pageToLoad,
                limit: 20,
                range: historyDateRange,
            };

            if (historyDateRange === "custom" && historyCustomDate) {
                params.date = historyCustomDate;
            }

            if (historyChefFilter && historyChefFilter !== "ALL") {
                params.chefId = historyChefFilter;
            }

            if (historyStatusFilter && historyStatusFilter !== "ALL") {
                params.status = historyStatusFilter;
            }

            if (historySearch.trim()) {
                params.search = historySearch.trim();
            }

            const res = await api.get(`/owner/${restaurantId}/kitchen/history`, { params });
            if (res.data?.ok) {
                const fetchedItems = res.data.items || [];
                const fetchedGrouped = res.data.groupedByDate || [];
                const pagination = res.data.pagination || {
                    page: 1,
                    limit: 20,
                    totalCount: fetchedItems.length,
                    totalPages: 1,
                    hasMore: false,
                };
                if (res.data.summary) {
                    setHistorySummary(res.data.summary);
                }

                if (pageToLoad === 1) {
                    setHistoryItems(fetchedItems);
                    setGroupedHistory(fetchedGrouped);
                } else {
                    setHistoryItems((prev) => {
                        const existingIds = new Set(prev.map((p) => p.id));
                        const newUnique = fetchedItems.filter((it) => !existingIds.has(it.id));
                        return [...prev, ...newUnique];
                    });

                    setGroupedHistory((prevGrouped) => {
                        const groupMap = new Map();
                        for (const g of prevGrouped) {
                            groupMap.set(g.dateKey, {
                                dateKey: g.dateKey,
                                dateHeading: g.dateHeading,
                                items: [...g.items],
                            });
                        }
                        for (const it of fetchedItems) {
                            if (!groupMap.has(it.dateKey)) {
                                groupMap.set(it.dateKey, {
                                    dateKey: it.dateKey,
                                    dateHeading: it.dateHeading,
                                    items: [],
                                });
                            }
                            const target = groupMap.get(it.dateKey);
                            if (!target.items.some((x) => x.id === it.id)) {
                                target.items.push(it);
                            }
                        }
                        return Array.from(groupMap.values());
                    });
                }

                setHistoryPagination(pagination);
            }
        } catch (err) {
            console.error("[Kitchen] Load senior chef history error:", err);
            if (!silent) {
                showToast(err.response?.data?.message || "Failed to load kitchen history", "error");
            }
        } finally {
            setLoadingHistory(false);
            setLoadingMoreHistory(false);
        }
    }, [restaurantId, historyDateRange, historyCustomDate, historyChefFilter, historyStatusFilter, historySearch]);

    useEffect(() => {
        loadHistoryData(1);
    }, [loadHistoryData]);

    const handleLoadMoreHistory = () => {
        if (historyPagination.hasMore && !loadingMoreHistory) {
            loadHistoryData(historyPagination.page + 1);
        }
    };

    const handleHistorySearchChange = (val) => {
        setHistorySearchInput(val);
        if (historySearchTimeoutRef.current) clearTimeout(historySearchTimeoutRef.current);
        historySearchTimeoutRef.current = setTimeout(() => {
            setHistorySearch(val);
        }, 350);
    };

    const handleClearHistorySearch = () => {
        setHistorySearchInput("");
        setHistorySearch("");
        if (historySearchTimeoutRef.current) clearTimeout(historySearchTimeoutRef.current);
    };

    const availableChefsList = useMemo(() => {
        const map = new Map();
        if (Array.isArray(workload.chefs)) {
            for (const c of workload.chefs) {
                if (c && c.id) {
                    map.set(Number(c.id), {
                        id: Number(c.id),
                        name: c.name || `Chef #${c.id}`,
                        designation: c.designation || "Chef",
                    });
                }
            }
        }
        for (const it of historyItems) {
            if (it.assignedChefId && !map.has(Number(it.assignedChefId))) {
                map.set(Number(it.assignedChefId), {
                    id: Number(it.assignedChefId),
                    name: it.assignedChefName || `Chef #${it.assignedChefId}`,
                    designation: "Chef",
                });
            }
        }
        return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    }, [workload.chefs, historyItems]);

    useEffect(() => {
        if (!restaurantId) return;
        loadStations();
        loadKots();
        loadKitchenConfig();
        loadWorkload();
    }, [loadStations, loadKots, loadKitchenConfig, loadWorkload, restaurantId]);

    // Change Assignment Mode (DISPATCHER | SELF_PICK)
    const handleUpdateMode = async (newMode) => {
        if (updatingConfig || newMode === kitchenConfig.mode) return;
        setUpdatingConfig(true);
        try {
            const res = await api.put(`/owner/${restaurantId}/kitchen/config`, { mode: newMode });
            if (res.data?.ok) {
                setKitchenConfig((prev) => ({ ...prev, mode: res.data.mode }));
                showToast(`Kitchen mode changed to ${newMode}`, "success");
            }
        } catch (err) {
            showToast(err?.response?.data?.message || "Failed to update kitchen mode", "error");
        } finally {
            setUpdatingConfig(false);
        }
    };

    // Change Self-Pick Scope (ITEMS | KOTS | BOTH)
    const handleUpdateScope = async (newScope) => {
        if (updatingConfig || newScope === kitchenConfig.scope) return;
        setUpdatingConfig(true);
        try {
            const res = await api.put(`/owner/${restaurantId}/kitchen/config`, { scope: newScope });
            if (res.data?.ok) {
                setKitchenConfig((prev) => ({ ...prev, scope: res.data.scope }));
                showToast(`Self-Pick scope changed to ${newScope}`, "success");
            }
        } catch (err) {
            showToast(err?.response?.data?.message || "Failed to update self-pick scope", "error");
        } finally {
            setUpdatingConfig(false);
        }
    };

    // Socket Event Handlers
    useEffect(() => {
        if (!socket) return undefined;

        const seenKotEventIdsRef = new Set();

        const onKotCreated = (kot) => {
            const id = Number(kot?.id || 0);
            setKots((prev) => {
                const list = Array.isArray(prev) ? prev : [];
                if (!id) return list;
                const idx = list.findIndex((k) => Number(k?.id || 0) === id);
                if (idx === -1) return [kot, ...list];
                const copy = list.slice();
                copy[idx] = {
                    ...copy[idx],
                    ...kot,
                    order: kot.order || copy[idx].order,
                    items: Array.isArray(kot.items) && kot.items.length > 0 ? kot.items : copy[idx].items,
                };
                return copy;
            });
            setLastSyncAt(new Date());

            if (!id || !seenKotEventIdsRef.has(id)) {
                if (id) seenKotEventIdsRef.add(id);
                if (!soundMuted) playNotificationSound();
                showToast({
                    title: `New Ticket ${kot?.kotNo || ""}`,
                    message: `Station: ${kot?.stationName || "Kitchen"} • Table: ${kot?.tableNo || "Takeaway"}`,
                    variant: "info",
                    durationMs: 2200,
                });
            }
            loadWorkload();
        };

        const onOrderCreated = (payload) => {
            const orderObj = payload?.order || payload;
            const orderKots = Array.isArray(orderObj?.kots) ? orderObj.kots : [];
            for (const kot of orderKots) {
                onKotCreated({
                    ...kot,
                    tableId: kot.tableId || orderObj.tableId || orderObj.tableSession?.tableId || null,
                    section: kot.section || orderObj.tableSession?.table?.section || null,
                    order: kot.order || orderObj,
                });
            }
            loadKots({ silent: true });
            loadWorkload();
        };

        const onKotUpdated = (kot) => {
            setKots((prev) => {
                const list = Array.isArray(prev) ? prev : [];
                const id = Number(kot?.id || 0);
                if (!id) return list;
                const idx = list.findIndex((k) => Number(k?.id || 0) === id);
                if (idx === -1) return [kot, ...list];
                const copy = list.slice();
                copy[idx] = kot;
                return copy;
            });
            setLastSyncAt(new Date());
        };

        const onKotItemUpdated = (payload) => {
            if (!payload) return;
            if (payload.kot) {
                onKotUpdated(payload.kot);
                return;
            }
            const targetKotId = Number(payload.kotId || payload.item?.kotId || 0);
            const targetItemId = Number(payload.itemId || payload.item?.id || 0);
            if (targetKotId && targetItemId) {
                setKots((prev) =>
                    (Array.isArray(prev) ? prev : []).map((k) => {
                        if (Number(k?.id || 0) !== targetKotId) return k;
                        const updatedItems = (k.items || []).map((it) =>
                            Number(it?.id || 0) === targetItemId
                                ? {
                                    ...it,
                                    ...(payload.item || {}),
                                    status: payload.status || payload.item?.status || it.status,
                                }
                                : it
                        );
                        return { ...k, items: updatedItems };
                    })
                );
                setLastSyncAt(new Date());
            } else {
                loadKots({ silent: true });
            }
        };

        const handleKitchenConfigUpdated = (cfg) => {
            if (cfg?.ok) {
                setKitchenConfig((prev) => ({
                    mode: cfg.mode || prev.mode,
                    scope: cfg.scope || prev.scope,
                    defaultPrepMinutes:
                        Number(cfg.defaultPrepMinutes) > 0
                            ? Number(cfg.defaultPrepMinutes)
                            : prev.defaultPrepMinutes,
                    printServingMode:
                        typeof cfg.printServingMode === "boolean"
                            ? cfg.printServingMode
                            : prev.printServingMode,
                }));
            }
        };

        const handleKitchenWorkloadUpdated = (data) => {
            if (data?.ok && Array.isArray(data.chefs)) {
                setWorkload({ chefs: data.chefs });
            }
        };

        const handleKitchenAssignmentEvent = () => {
            loadKots({ silent: true });
            loadWorkload();
        };

        const handleNewNotification = (notif) => {
            if (!notif) return;
            const notifKey = notif.id
                ? `id:${notif.id}`
                : (notif.idempotencyKey || notif.data?.idempotencyKey)
                    ? `idem:${notif.idempotencyKey || notif.data?.idempotencyKey}`
                    : null;

            if (notifKey) {
                const now = Date.now();
                const lastSeen = handledNotificationIdsRef.current.get(notifKey);
                if (handledNotificationIdsRef.current.size > 100) {
                    for (const [k, timestamp] of handledNotificationIdsRef.current.entries()) {
                        if (now - timestamp > 30000) {
                            handledNotificationIdsRef.current.delete(k);
                        }
                    }
                }
                if (lastSeen && now - lastSeen < 10000) {
                    return;
                }
                handledNotificationIdsRef.current.set(notifKey, now);
            }

            fetchUnreadCountRef.current?.();

            if (!soundMuted) {
                playNotificationSound();
            }

            if (notif.title || notif.message) {
                showToast({
                    title: notif.title || "New Notification",
                    message: notif.message || "",
                    variant: "info",
                    durationMs: 3000,
                });
            }
        };

        const onKitchenHistoryUpdated = () => {
            loadHistoryData(1, true);
        };

        const handleDeliveryAndHistorySync = () => {
            loadKots({ silent: true });
            loadWorkload();
            loadHistoryData(1, true);
        };

        const handleOrderCancelled = (payload) => {
            const cancelledOrderId = Number(payload?.orderId || payload?.id || 0);
            const cancelledKotId = Number(payload?.kotId || 0);
            if (cancelledOrderId || cancelledKotId) {
                setKots((prev) =>
                    (Array.isArray(prev) ? prev : []).filter((k) => {
                        if (cancelledOrderId && Number(k?.orderId) === cancelledOrderId) return false;
                        if (cancelledKotId && Number(k?.id) === cancelledKotId) return false;
                        return true;
                    })
                );
            }
            const orderLabel = payload?.orderNo ? `#${payload.orderNo}` : cancelledOrderId ? `#${cancelledOrderId}` : "Order";
            const tableLabel = payload?.tableNo ? ` (Table ${payload.tableNo})` : "";
            const reasonLabel = payload?.cancellationReason ? ` Reason: ${payload.cancellationReason}` : "";
            showToast({
                title: payload?.prepStarted
                    ? `⚠️ STOP PREP: ${orderLabel}${tableLabel} Cancelled!`
                    : `Order Cancelled: ${orderLabel}${tableLabel}`,
                message: payload?.prepStarted
                    ? `Preparation had already started. Remove from active station.${reasonLabel}`
                    : `Removed from active kitchen queue.${reasonLabel}`,
                variant: payload?.prepStarted ? "warning" : "info",
                durationMs: payload?.prepStarted ? 8000 : 4500,
            });
            loadKots({ silent: true });
            loadWorkload();
            loadHistoryData(1, true);
        };

        const handleSocketDisconnect = () => {
            socketHadDisconnectRef.current = true;
        };

        const handleSocketConnect = () => {
            if (!socketHadDisconnectRef.current) return;
            socketHadDisconnectRef.current = false;
            loadKots({ silent: true });
            loadWorkload();
            loadHistoryData(1, true);
            fetchUnreadCountRef.current?.();
        };

        socket.on("disconnect", handleSocketDisconnect);
        socket.on("connect", handleSocketConnect);
        socket.on("kot_created", onKotCreated);
        socket.on("kot:created", onKotCreated);
        socket.on("order:created", onOrderCreated);
        socket.on("order_created", onOrderCreated);
        socket.on("new_order", onOrderCreated);
        socket.on("order:updated", handleDeliveryAndHistorySync);
        socket.on("order:cancelled", handleOrderCancelled);
        socket.on("kot:cancelled", handleOrderCancelled);
        socket.on("table:session_updated", handleDeliveryAndHistorySync);
        socket.on("kot:status_updated", onKotUpdated);
        socket.on("kot:printed", onKotUpdated);
        socket.on("kot:print_failed", onKotUpdated);
        socket.on("kot:updated", onKotUpdated);
        socket.on("kot:item_updated", onKotItemUpdated);
        socket.on("kot:priority_updated", onKotUpdated);
        socket.on("notification:new", handleNewNotification);

        socket.on("kitchen:config_updated", handleKitchenConfigUpdated);
        socket.on("kitchen:workload_updated", handleKitchenWorkloadUpdated);
        socket.on("kitchen:item_assigned", handleKitchenAssignmentEvent);
        socket.on("kitchen:item_reassigned", handleKitchenAssignmentEvent);
        socket.on("kitchen:item_unassigned", handleKitchenAssignmentEvent);
        socket.on("kitchen:item_self_picked", handleKitchenAssignmentEvent);
        socket.on("kitchen:item_status_updated", handleKitchenAssignmentEvent);
        socket.on("kitchen:item_status_updated", onKitchenHistoryUpdated);
        socket.on("kitchen:item_served", handleDeliveryAndHistorySync);
        socket.on("food:delivered", handleDeliveryAndHistorySync);
        socket.on("kitchen:item_ready", handleDeliveryAndHistorySync);
        socket.on("kitchen.item.preparing", handleKitchenAssignmentEvent);
        socket.on("kitchen.item.ready", handleDeliveryAndHistorySync);
        socket.on("server.item.picked_up", handleKitchenAssignmentEvent);
        socket.on("server.item.delivered", handleDeliveryAndHistorySync);
        socket.on("order.status.updated", handleDeliveryAndHistorySync);

        return () => {
            socket.off("disconnect", handleSocketDisconnect);
            socket.off("connect", handleSocketConnect);
            socket.off("kot_created", onKotCreated);
            socket.off("kot:created", onKotCreated);
            socket.off("order:created", onOrderCreated);
            socket.off("order_created", onOrderCreated);
            socket.off("new_order", onOrderCreated);
            socket.off("order:updated", handleDeliveryAndHistorySync);
            socket.off("order:cancelled", handleOrderCancelled);
            socket.off("kot:cancelled", handleOrderCancelled);
            socket.off("table:session_updated", handleDeliveryAndHistorySync);
            socket.off("kot:status_updated", onKotUpdated);
            socket.off("kot:printed", onKotUpdated);
            socket.off("kot:print_failed", onKotUpdated);
            socket.off("kot:updated", onKotUpdated);
            socket.off("kot:item_updated", onKotItemUpdated);
            socket.off("kot:priority_updated", onKotUpdated);
            socket.off("notification:new", handleNewNotification);

            socket.off("kitchen:config_updated", handleKitchenConfigUpdated);
            socket.off("kitchen:workload_updated", handleKitchenWorkloadUpdated);
            socket.off("kitchen:item_assigned", handleKitchenAssignmentEvent);
            socket.off("kitchen:item_reassigned", handleKitchenAssignmentEvent);
            socket.off("kitchen:item_unassigned", handleKitchenAssignmentEvent);
            socket.off("kitchen:item_self_picked", handleKitchenAssignmentEvent);
            socket.off("kitchen:item_status_updated", handleKitchenAssignmentEvent);
            socket.off("kitchen:item_status_updated", onKitchenHistoryUpdated);
            socket.off("kitchen:item_served", handleDeliveryAndHistorySync);
            socket.off("food:delivered", handleDeliveryAndHistorySync);
            socket.off("kitchen:item_ready", handleDeliveryAndHistorySync);
            socket.off("kitchen.item.preparing", handleKitchenAssignmentEvent);
            socket.off("kitchen.item.ready", handleDeliveryAndHistorySync);
            socket.off("server.item.picked_up", handleKitchenAssignmentEvent);
            socket.off("server.item.delivered", handleDeliveryAndHistorySync);
            socket.off("order.status.updated", handleDeliveryAndHistorySync);
        };
    }, [socket, soundMuted, loadWorkload, loadKots, loadHistoryData]);

    // Update KOT Status (with optimistic expectedStatus concurrency guard)
    const handleUpdateKotStatus = async (kotId, status) => {
        try {
            setUpdatingKotId(kotId);
            const currentKot = kots.find((k) => k.id === kotId);
            const payload = currentKot?.status ? { status, expectedStatus: currentKot.status } : { status };
            const res = await api.put(`/owner/${restaurantId}/kots/${kotId}/status`, payload);
            if (res.data?.ok && res.data.kot) {
                setKots((prev) => prev.map((k) => (k.id === kotId ? res.data.kot : k)));
                showToast({
                    title: `Ticket ${res.data.kot.kotNo}`,
                    message: `Status updated to ${status}`,
                    variant: "success",
                });
                loadWorkload();
            }
        } catch (err) {
            if (err?.response?.status === 409) {
                await loadKots({ silent: true });
                loadWorkload();
                showToast({
                    title: "Ticket Updated Elsewhere",
                    message: err?.response?.data?.message || "This ticket was updated by another user. Refreshed.",
                    variant: "info",
                });
                return;
            }
            showToast({
                title: "Status Update Failed",
                message: err?.response?.data?.message || err?.message || "Failed to update KOT status",
                variant: "error",
            });
        } finally {
            setUpdatingKotId(null);
        }
    };

    // Update KOT Item Status (with optimistic expectedStatus concurrency guard)
    const handleUpdateItemStatus = async (kotId, itemId, status, itemName = "") => {
        if (!itemId || inFlightItemIdsRef.current.has(itemId)) return false;
        inFlightItemIdsRef.current.add(itemId);
        setUpdatingItemIds((prev) => (prev.includes(itemId) ? prev : [...prev, itemId]));
        try {
            const currentKot = kots.find((k) => k.id === kotId);
            const currentItem = (currentKot?.items || []).find((it) => it.id === itemId);
            const payload = currentItem?.status ? { status, expectedStatus: currentItem.status } : { status };
            const res = await api.put(`/owner/${restaurantId}/kots/${kotId}/items/${itemId}/status`, payload);
            if (res.data?.ok) {
                if (res.data.kot) {
                    setKots((prev) => prev.map((k) => (k.id === kotId ? res.data.kot : k)));
                } else {
                    await loadKots({ silent: true });
                }
                loadWorkload();
                const normalizedStatus = String(status || "").toUpperCase();
                const label = itemName || "Item";
                const msg =
                    normalizedStatus === "PREPARING"
                        ? `${label} moved to Preparing`
                        : normalizedStatus === "READY"
                            ? `${label} marked Ready`
                            : `${label} updated to ${normalizedStatus}`;
                showToast({
                    title: "Status Updated",
                    message: msg,
                    variant: "success",
                });
                return true;
            }
            return false;
        } catch (err) {
            if (err?.response?.status === 409) {
                await loadKots({ silent: true });
                loadWorkload();
                showToast({
                    title: "Item Updated Elsewhere",
                    message: err?.response?.data?.message || "This item was updated by another user. Refreshed.",
                    variant: "info",
                });
                return false;
            }
            showToast({
                title: "Item Update Failed",
                message: err?.response?.data?.message || err?.message || "Failed to update item status",
                variant: "error",
            });
            return false;
        } finally {
            inFlightItemIdsRef.current.delete(itemId);
            setUpdatingItemIds((prev) => prev.filter((id) => id !== itemId));
        }
    };

    // Update Priority
    const handleUpdatePriority = async (kotId, priority) => {
        try {
            const res = await api.put(`/owner/${restaurantId}/kots/${kotId}/priority`, { priority });
            if (res.data?.ok && res.data.kot) {
                setKots((prev) => prev.map((k) => (k.id === kotId ? res.data.kot : k)));
                showToast({
                    title: `Ticket ${res.data.kot.kotNo}`,
                    message: `Priority set to ${priority}`,
                    variant: "info",
                });
            }
        } catch (err) {
            showToast({
                title: "Priority Update Failed",
                message: err?.response?.data?.message || err?.message || "Failed to update priority",
                variant: "error",
            });
        }
    };

    // Reprint / Print Kitchen Order Slip (never alters preparation or delivery statuses)
    const [printRetryErrors, setPrintRetryErrors] = useState({});

    const failedPrintKots = useMemo(() => {
        const seenIds = new Set();
        const failed = [];
        for (const kot of kots) {
            const id = Number(kot?.id || 0);
            if (!id || seenIds.has(id)) continue;
            seenIds.add(id);
            const printState = resolvePrintState(kot);
            if (printState === "FAILED" || (printState !== "PRINTED" && Boolean(kot?.printError))) {
                failed.push(kot);
            }
        }
        return failed;
    }, [kots]);

    const handleReprintKot = async (kotId) => {
        if (reprintingKotId === kotId) return;
        const targetKot = kots.find((k) => k.id === kotId) || null;
        try {
            setReprintingKotId(kotId);
            const res = await api.post(`/owner/${restaurantId}/kots/${kotId}/reprint`);
            if (res.data?.ok) {
                setPrintRetryErrors((prev) => {
                    if (!prev[kotId]) return prev;
                    const next = { ...prev };
                    delete next[kotId];
                    return next;
                });
                const updatedKot = res.data?.result?.kot;
                if (updatedKot?.id) {
                    setKots((prev) => {
                        const list = Array.isArray(prev) ? prev : [];
                        const idx = list.findIndex((k) => Number(k?.id || 0) === Number(updatedKot.id));
                        if (idx === -1) return list;
                        const copy = list.slice();
                        copy[idx] = updatedKot;
                        return copy;
                    });
                }
                showToast({
                    title: "Print Dispatched",
                    message: `KOT #${kotId} print job sent to station printer`,
                    variant: "success",
                });
                loadKots({ silent: true });
                return;
            }
            const errMsg =
                res.data?.result?.error ||
                res.data?.error ||
                res.data?.message ||
                "Thermal printer communication failed";
            const updatedKot = res.data?.result?.kot;
            if (updatedKot?.id) {
                setKots((prev) => {
                    const list = Array.isArray(prev) ? prev : [];
                    const idx = list.findIndex((k) => Number(k?.id || 0) === Number(updatedKot.id));
                    if (idx === -1) return list;
                    const copy = list.slice();
                    copy[idx] = updatedKot;
                    return copy;
                });
            }
            setPrintRetryErrors((prev) => ({ ...prev, [kotId]: errMsg }));
            showToast({
                title: "Reprint Failed",
                message: errMsg,
                variant: "error",
            });
            if (kitchenConfig.printServingMode && targetKot && viewMode !== "PRINT_FAILURES") {
                const printed = printKitchenSlipWindow({
                    restaurantName: user?.restaurantName || "Tiffzy",
                    kot: targetKot,
                    onBlocked: () =>
                        showToast({
                            title: "Popup Blocked",
                            message: "Allow popups to print the kitchen order slip.",
                            variant: "error",
                        }),
                });
                if (printed) {
                    showToast({
                        title: "Order Slip Ready",
                        message: `Browser print opened for ${targetKot.kotNo || `KOT #${kotId}`}.`,
                        variant: "success",
                    });
                }
                return;
            }
        } catch (err) {
            const errMsg = err?.response?.data?.message || err?.message || "Thermal printer communication failed";
            setPrintRetryErrors((prev) => ({ ...prev, [kotId]: errMsg }));
            if (kitchenConfig.printServingMode && targetKot && viewMode !== "PRINT_FAILURES") {
                const printed = printKitchenSlipWindow({
                    restaurantName: user?.restaurantName || "Tiffzy",
                    kot: targetKot,
                    onBlocked: () =>
                        showToast({
                            title: "Popup Blocked",
                            message: "Allow popups to print the kitchen order slip.",
                            variant: "error",
                        }),
                });
                if (printed) {
                    showToast({
                        title: "Order Slip Ready",
                        message: `Browser print opened for ${targetKot.kotNo || `KOT #${kotId}`}.`,
                        variant: "success",
                    });
                    return;
                }
            }
            showToast({
                title: "Reprint Failed",
                message: errMsg,
                variant: "error",
            });
        } finally {
            setReprintingKotId(null);
        }
    };

    // Drawer Assignment Handlers
    const handleOpenAssignDrawer = (kot) => {
        setDrawerKot(kot);
        setIsDrawerOpen(true);
    };

    const handleAssignItem = async (itemId, chefId) => {
        setIsSubmittingAssignment(true);
        setDispatchingItemId(itemId);
        try {
            const res = await api.post(`/owner/${restaurantId}/kitchen/items/${itemId}/assign`, { chefId });
            if (res.data?.ok) {
                showToast("Item assigned successfully", "success");
                setSelectedUnassignedItemIds((prev) => prev.filter((id) => id !== itemId));
                await Promise.all([loadKots({ silent: true }), loadWorkload()]);
                // Update active drawer kot items
                setDrawerKot((prev) => {
                    if (!prev) return prev;
                    const items = (prev.items || []).map((it) =>
                        it.id === itemId
                            ? { ...it, assignedChefId: chefId, assignedChefName: res.data.item?.assignedChefName }
                            : it
                    );
                    return { ...prev, items };
                });
                return true;
            }
            return false;
        } catch (err) {
            showToast(err?.response?.data?.message || "Failed to assign item", "error");
            return false;
        } finally {
            setIsSubmittingAssignment(false);
            setDispatchingItemId((prev) => (prev === itemId ? null : prev));
        }
    };

    const handleBulkAssign = async (itemIds, chefId) => {
        setIsSubmittingAssignment(true);
        try {
            const res = await api.post(`/owner/${restaurantId}/kitchen/items/bulk-assign`, { itemIds, chefId });
            if (res.data?.ok) {
                showToast(`Assigned ${res.data.count} items`, "success");
                await Promise.all([loadKots({ silent: true }), loadWorkload()]);
                setIsDrawerOpen(false);
                return true;
            }
            return false;
        } catch (err) {
            showToast(err?.response?.data?.message || "Failed to assign items", "error");
            return false;
        } finally {
            setIsSubmittingAssignment(false);
        }
    };

    const handleAssignKot = async (kotId, chefId, overwrite) => {
        setIsSubmittingAssignment(true);
        try {
            const res = await api.post(`/owner/${restaurantId}/kitchen/kots/${kotId}/assign`, { chefId, overwriteAssigned: overwrite });
            if (res.data?.ok) {
                showToast(`Assigned ${res.data.count} items in KOT`, "success");
                await Promise.all([loadKots({ silent: true }), loadWorkload()]);
                setIsDrawerOpen(false);
            }
        } catch (err) {
            showToast(err?.response?.data?.message || "Failed to assign KOT", "error");
        } finally {
            setIsSubmittingAssignment(false);
        }
    };

    const handleReassignItem = async (itemId, newChefId) => {
        setIsSubmittingAssignment(true);
        try {
            const res = await api.post(`/owner/${restaurantId}/kitchen/items/${itemId}/reassign`, { newChefId });
            if (res.data?.ok) {
                showToast("Item reassigned successfully", "success");
                await Promise.all([loadKots({ silent: true }), loadWorkload()]);
                setIsDrawerOpen(false);
            }
        } catch (err) {
            showToast(err?.response?.data?.message || "Failed to reassign item", "error");
        } finally {
            setIsSubmittingAssignment(false);
        }
    };

    const handleUnassignItem = async (itemId) => {
        setIsSubmittingAssignment(true);
        try {
            const res = await api.post(`/owner/${restaurantId}/kitchen/items/${itemId}/unassign`);
            if (res.data?.ok) {
                showToast("Chef unassigned successfully", "success");
                setKots((prev) =>
                    prev.map((k) => ({
                        ...k,
                        items: (k.items || []).map((it) =>
                            it.id === itemId || it.orderItemId === itemId
                                ? {
                                    ...it,
                                    assignedChefId: null,
                                    assignedChefName: null,
                                    assignmentSource: null,
                                    assignedAt: null,
                                }
                                : it
                        ),
                    }))
                );
                await Promise.all([loadKots({ silent: true }), loadWorkload()]);
                setIsDrawerOpen(false);
            }
        } catch (err) {
            showToast(err?.response?.data?.message || "Failed to unassign item", "error");
            throw err;
        } finally {
            setIsSubmittingAssignment(false);
        }
    };

    const handleOpenReassignModal = useCallback((item, kot) => {
        setReassignModalData({ item, kot });
    }, []);

    const handleOpenDetailsModal = useCallback((item, kot) => {
        setDetailsModalData({ item, kot });
    }, []);

    const handleOpenUnassignModal = useCallback((item, kot) => {
        setUnassignModalData({ item, kot });
    }, []);

    // Calculate unassigned items and list for prominent queue
    const unassignedItemsList = useMemo(() => {
        const list = [];
        (kots || []).forEach((k) => {
            if (k.status !== "CANCELLED" && k.status !== "SERVED") {
                (k.items || []).forEach((it) => {
                    if (!it.assignedChefId && it.status !== "CANCELLED" && it.status !== "SERVED") {
                        const elapsedMins = k.createdAt
                            ? Math.max(0, Math.floor((Date.now() - new Date(k.createdAt).getTime()) / 60000))
                            : 0;
                        list.push({
                            ...it,
                            orderId: k.orderId,
                            kotId: k.id,
                            kotNo: k.kotNo,
                            tableNo: k.tableNo,
                            priority: k.priority || "NORMAL",
                            stationName: k.stationName || "Kitchen",
                            elapsedMinutes: elapsedMins,
                        });
                    }
                });
            }
        });
        return list;
    }, [kots]);

    const unassignedItemsCount = unassignedItemsList.length;
    const isPrintServingMode = Boolean(kitchenConfig.printServingMode);

    const isKotRouted = useCallback((kot) => {
        if (!kot) return false;
        const routingStatus = String(kot.routingStatus || "").trim().toUpperCase();
        if (
            routingStatus === "FAILED" ||
            routingStatus === "ROUTING_FAILED" ||
            Boolean(kot.routingError)
        ) {
            return false;
        }
        const activeItems = (kot.items || []).filter(
            (it) => !["CANCELLED", "SERVED", "DELIVERED", "ARCHIVED"].includes(String(it?.status || "").toUpperCase())
        );
        const hasStationRoute =
            Boolean(kot.stationId || kot.station?.id) ||
            (kot.stationId === undefined &&
                !kot.station &&
                Boolean(String(kot.stationName || "").trim()) &&
                String(kot.stationName).trim().toUpperCase() !== "UNASSIGNED");
        const hasChefAssignment = activeItems.some((it) => Boolean(it.assignedChefId));
        return hasStationRoute || hasChefAssignment;
    }, []);

    // Authoritative Print-Based Mode routing metrics derived from backend KOT routing/assignment status
    const routingMetrics = useMemo(() => {
        let autoRoutedCount = 0;
        let routingFailuresCount = 0;
        const seenKotIds = new Set();

        for (const k of kots || []) {
            const id = Number(k?.id || 0);
            if (!id || seenKotIds.has(id)) continue;
            seenKotIds.add(id);

            const st = String(k.status || "").toUpperCase();
            if (["CANCELLED", "SERVED", "DELIVERED", "ARCHIVED"].includes(st)) continue;

            if (isKotRouted(k)) {
                autoRoutedCount += 1;
            } else {
                routingFailuresCount += 1;
            }
        }

        return { autoRoutedCount, routingFailuresCount };
    }, [kots, isKotRouted]);

    // Total Chef Capacity and Kitchen Utilization
    const totalCapacity = useMemo(() => {
        return (workload.chefs || []).reduce((acc, c) => acc + (Number(c.capacity) || 10), 0);
    }, [workload.chefs]);

    const totalAssignedItems = useMemo(() => {
        return (workload.chefs || []).reduce((acc, c) => acc + (Number(c.assigned) || 0), 0);
    }, [workload.chefs]);

    const kitchenUtilizationPercent = useMemo(() => {
        if (totalCapacity <= 0) return 0;
        return Math.min(100, Math.round((totalAssignedItems / totalCapacity) * 100));
    }, [totalAssignedItems, totalCapacity]);

    // Quick Bulk Assignment state & handler
    const [selectedUnassignedItemIds, setSelectedUnassignedItemIds] = useState([]);
    const [bulkTargetChefId, setBulkTargetChefId] = useState("");
    const [isBulkAssigning, setIsBulkAssigning] = useState(false);

    // Prune stale selected IDs whenever unassigned items change
    useEffect(() => {
        const validIds = new Set(unassignedItemsList.map((it) => it.id));
        setSelectedUnassignedItemIds((prev) => {
            const next = prev.filter((id) => validIds.has(id));
            return next.length === prev.length ? prev : next;
        });
    }, [unassignedItemsList]);

    const handleQuickBulkAssign = async () => {
        if (isBulkAssigning) return;
        if (!bulkTargetChefId) {
            showToast("Please select a target chef to assign to", "warning");
            return;
        }
        if (!selectedUnassignedItemIds.length) {
            showToast("Please select at least one unassigned item", "warning");
            return;
        }
        setIsBulkAssigning(true);
        try {
            const ok = await handleBulkAssign(selectedUnassignedItemIds, Number(bulkTargetChefId));
            if (ok) {
                setSelectedUnassignedItemIds([]);
                setBulkTargetChefId("");
            }
        } finally {
            setIsBulkAssigning(false);
        }
    };

    // Base-filtered KOTs (Station, Priority, Chef, Search) before Status filter
    const baseFilteredKots = useMemo(() => {
        let list = Array.isArray(kots) ? kots : [];

        // Station Filter
        if (selectedStationId !== "ALL") {
            list = list.filter((k) => String(k.stationId || "") === String(selectedStationId));
        }

        // Priority Filter
        if (selectedPriority !== "ALL") {
            list = list.filter((k) => String(k.priority || "NORMAL").toUpperCase() === selectedPriority);
        }

        // Chef Filter (ALL | UNASSIGNED | specific chefId)
        if (selectedChefFilter === "UNASSIGNED") {
            list = list.filter((k) =>
                (k.items || []).some((it) => !it.assignedChefId && it.status !== "CANCELLED" && it.status !== "SERVED")
            );
        } else if (selectedChefFilter !== "ALL") {
            list = list.filter((k) =>
                (k.items || []).some((it) => String(it.assignedChefId) === String(selectedChefFilter))
            );
        }

        // Search Query
        if (searchQuery.trim()) {
            const q = searchQuery.trim().toLowerCase();
            list = list.filter((k) => {
                const matchNo = String(k.kotNo || "").toLowerCase().includes(q);
                const matchTable = String(k.tableNo || "").toLowerCase().includes(q);
                const matchOrder = String(k.orderId || "").toLowerCase().includes(q);
                const matchCustomer = String(k.order?.customerName || k.customerName || "").toLowerCase().includes(q);
                const matchItem = Array.isArray(k.items) && k.items.some((it) =>
                    String(it.itemName || it.name || "").toLowerCase().includes(q) ||
                    String(it.assignedChefName || "").toLowerCase().includes(q)
                );
                return matchNo || matchTable || matchOrder || matchCustomer || matchItem;
            });
        }

        return list;
    }, [kots, selectedStationId, selectedPriority, selectedChefFilter, searchQuery]);

    const statusFilterCounts = useMemo(() => {
        let newCount = 0;
        let cookingCount = 0;
        let doneCount = 0;
        let archivedCount = 0;
        for (const k of baseFilteredKots) {
            const stage = resolveKdsStage(k);
            if (stage === "NEW") newCount += 1;
            else if (stage === "COOKING") cookingCount += 1;
            else if (stage === "DONE") doneCount += 1;
            else if (stage === "ARCHIVED") archivedCount += 1;
        }
        return {
            ALL_ACTIVE: newCount + cookingCount + doneCount,
            NEW: newCount,
            COOKING: cookingCount,
            DONE: doneCount,
            ARCHIVED: archivedCount,
        };
    }, [baseFilteredKots]);

    // Filter KOTs by active KDS status tab
    const filteredKots = useMemo(() => {
        if (selectedStatus === "ALL_ACTIVE") {
            return baseFilteredKots.filter((k) => resolveKdsStage(k) !== "ARCHIVED");
        }
        return baseFilteredKots.filter((k) => resolveKdsStage(k) === selectedStatus);
    }, [baseFilteredKots, selectedStatus]);

    // Group filtered KOTs into NEW, PREPARING, READY columns
    const groupedKots = useMemo(() => {
        const groups = { NEW: [], PREPARING: [], READY: [] };
        filteredKots.forEach((kot) => {
            const status = String(kot.status || "").toUpperCase();
            if (status === "PENDING" || status === "ACCEPTED" || status === "PRINTED" || status === "PRINT_FAILED") {
                groups.NEW.push(kot);
            } else if (status === "PREPARING") {
                groups.PREPARING.push(kot);
            } else if (status === "READY" || status === "READY_ESTIMATED") {
                groups.READY.push(kot);
            }
        });
        return groups;
    }, [filteredKots]);

    // Quick Metrics
    const metrics = useMemo(() => {
        const rawList = Array.isArray(kots) ? kots : [];
        const list = [];
        const dedupKotIds = new Set();
        for (const k of rawList) {
            const kotId = Number(k?.id || 0);
            if (kotId) {
                if (dedupKotIds.has(kotId)) continue;
                dedupKotIds.add(kotId);
            }
            list.push(k);
        }

        const newCount = list.filter((k) => ["PENDING", "ACCEPTED", "PRINTED", "PRINT_FAILED"].includes(k.status)).length;
        const prepCount = list.filter((k) => k.status === "PREPARING").length;
        const readyCount = list.filter((k) => k.status === "READY").length;
        const urgentCount = list.filter((k) => k.priority === "URGENT" && k.status !== "SERVED" && k.status !== "CANCELLED").length;

        let pendingItemsCount = 0;
        let inKitchenCount = 0;
        let preparingItemsCount = 0;
        let readyItemsCount = 0;
        let overdueCount = 0;
        let delayedItemsCount = 0;
        const seenItemIds = new Set();
        const inactiveStatuses = new Set(["CANCELLED", "SERVED", "DELIVERED", "ARCHIVED"]);

        list.forEach((k) => {
            const kotStatus = String(k.status || "").toUpperCase();
            if (["PENDING", "ACCEPTED", "PRINTED", "PRINT_FAILED"].includes(kotStatus)) {
                pendingItemsCount += (k.items || [])
                    .filter((it) => it.status !== "CANCELLED" && it.status !== "SERVED" && it.status !== "DELIVERED")
                    .reduce((sum, it) => sum + Math.max(1, Number(it?.qty ?? it?.quantity ?? 1) || 1), 0);
            }
            if (k.status !== "SERVED" && k.status !== "CANCELLED") {
                const sla = getSlaStatus(k.createdAt, k.estimatedPrepTimeMinutes, slaNowTick);
                if (sla.label === "OVERDUE") {
                    overdueCount += 1;
                    delayedItemsCount += (k.items || []).filter((it) => it.status !== "CANCELLED" && it.status !== "SERVED").length;
                }
            }

            if (!inactiveStatuses.has(kotStatus) && isKotRouted(k)) {
                for (const it of k.items || []) {
                    if (it?.isActive === false) continue;
                    const itemId = Number(it?.id || 0);
                    if (itemId) {
                        if (seenItemIds.has(itemId)) continue;
                        seenItemIds.add(itemId);
                    }
                    const itemStatus = String(it?.status || kotStatus || "PENDING").toUpperCase();
                    if (inactiveStatuses.has(itemStatus)) continue;

                    const qty = Math.max(1, Number(it?.qty ?? it?.quantity ?? 1) || 1);
                    inKitchenCount += qty;
                    if (itemStatus === "PREPARING") {
                        preparingItemsCount += qty;
                    } else if (itemStatus === "READY") {
                        readyItemsCount += qty;
                    }
                }
            }
        });

        const activeChefsCount = (workload.chefs || []).filter((c) => (c.assigned || 0) > 0 || (c.preparing || 0) > 0).length;

        return {
            newCount,
            pendingItemsCount,
            prepCount,
            inKitchenCount,
            preparingItemsCount,
            readyCount,
            readyItemsCount,
            urgentCount,
            overdueCount,
            delayedItemsCount,
            activeChefsCount,
        };
    }, [kots, workload.chefs, slaNowTick, isKotRouted]);

    const topModuleLinks = [
        { id: "orders", label: "Orders", path: "/kitchen/orders" },
        { id: "kitchen", label: "Kitchen", path: "/kitchen", active: true },
        { id: "reservations", label: "Reservation", path: "/kitchen/reservations" },
        { id: "tables", label: "Table", path: "/kitchen/tables" },
    ];

    return (
        <div
            data-testid="kds-app-shell"
            style={{
                "--kds-bg": "#F7F8FA",
                "--kds-surface": "#FFFFFF",
                "--kds-border": "#E5E7EB",
                "--kds-text": "#1F2937",
                "--kds-muted": "#6B7280",
                "--kds-blue": "#ea580c",
                "--kds-orange": "#f97316",
                "--kds-red": "#EF4444",
                "--kds-green": "#429B50",
            }}
            className="min-h-screen lg:h-screen w-screen flex bg-[#F7F8FA] text-[#1F2937] font-sans overflow-x-hidden lg:overflow-hidden"
        >
            {/* Fixed Left Vertical Sidebar */}
            <KdsSidebar
                restaurantName={restaurantName}
                user={user}
                isOpen={sidebarOpen}
                onClose={() => setSidebarOpen(false)}
                onNavigate={(item) => {
                    setSidebarOpen(false);
                    if (item.id === "kitchen") setViewMode("KDS");
                    navigate(item.path);
                }}
                onOpenProfile={() => {
                    setSidebarOpen(false);
                    setViewMode("PROFILE");
                    navigate("/kitchen/profile");
                }}
                onLogout={() => logout && logout()}
            />

            {/* Right Main Column (Top Navbar + Independently Scrollable Workspace) */}
            <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
                {/* Horizontal Top Navigation */}
                <header className="border-b border-[#E5E7EB] bg-white px-4 py-2.5 sm:px-5 shrink-0">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex items-center gap-3 min-w-0 flex-wrap">
                            <button
                                type="button"
                                onClick={() => setSidebarOpen(true)}
                                className="lg:hidden inline-flex items-center justify-center rounded-lg border border-[#E5E7EB] bg-white p-1.5 text-[#1F2937] hover:bg-[#F7F8FA]"
                                aria-label="Open sidebar"
                            >
                                <Menu size={18} />
                            </button>

                            {/* Module Top Tabs */}
                            <nav className="hidden xl:flex items-center gap-4" aria-label="Top module navigation">
                                {topModuleLinks.map((mod) => (
                                    <button
                                        key={mod.id}
                                        type="button"
                                        onClick={() => {
                                            if (mod.id === "kitchen") setViewMode("KDS");
                                            navigate(mod.path);
                                        }}
                                        className={`pb-0.5 text-xs transition cursor-pointer ${mod.active
                                                ? "text-orange-600 font-bold border-b-2 border-orange-500"
                                                : "text-[#6B7280] font-semibold hover:text-[#1F2937]"
                                            }`}
                                    >
                                        {mod.label}
                                    </button>
                                ))}
                            </nav>

                            <div className="flex items-center gap-2 flex-wrap min-w-0">
                                <h1 className="text-base sm:text-lg font-black tracking-tight text-[#1F2937] truncate">
                                    Senior Chef Command Center
                                </h1>
                                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-[#429B50] border border-emerald-200 flex items-center gap-1">
                                    <span className="h-1.5 w-1.5 rounded-full bg-[#429B50]" />
                                    LIVE OPERATIONS
                                </span>
                            </div>
                        </div>

                        {/* Mode Toggle & Header Actions */}
                        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                            {/* Workspace Navigation (Command Center, History, Chef Stations) */}
                            <div className="shrink-0 flex items-center gap-1.5" data-testid="kitchen-navbar-nav-group">
                                <StaffWorkHistoryTabs
                                    designation="SENIOR_CHEF"
                                    activeTab={viewMode}
                                    onTabChange={(tabId) => {
                                        if (tabId === "HISTORY") {
                                            setViewMode("HISTORY");
                                            navigate("/kitchen/history");
                                        } else {
                                            setViewMode("KDS");
                                            navigate("/kitchen");
                                        }
                                    }}
                                    className="border-b-0 pb-0 gap-1.5"
                                    iconOnly
                                    tabs={[
                                        {
                                            id: "KDS",
                                            label: "Command Center",
                                            ariaLabel: "Command Center",
                                            title: "Command Center",
                                            icon: Zap,
                                            badge: kots.length,
                                            testId: "tab-command-center",
                                        },
                                        {
                                            id: "HISTORY",
                                            label: "History",
                                            ariaLabel: "History",
                                            title: "History",
                                            icon: History,
                                            badge: historySummary?.completedItems || 0,
                                            testId: "tab-kitchen-history",
                                        },
                                    ]}
                                />

                                <button
                                    type="button"
                                    data-testid="chef-stations-nav-btn"
                                    aria-label="Chef Stations"
                                    aria-pressed={showChefWorkload}
                                    title="Chef Stations"
                                    onClick={() => {
                                        if (viewMode !== "KDS") {
                                            setViewMode("KDS");
                                            navigate("/kitchen");
                                            setShowChefWorkload(true);
                                        } else {
                                            setShowChefWorkload((prev) => !prev);
                                        }
                                    }}
                                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1.5 min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] text-xs font-bold transition shadow-xs whitespace-nowrap cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 ${showChefWorkload
                                        ? "border-orange-300 bg-orange-50 text-orange-800 hover:bg-orange-100 ring-1 ring-orange-200"
                                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                        }`}
                                >
                                    <ChefHat size={16} aria-hidden="true" className={showChefWorkload ? "text-orange-600" : "text-slate-600"} />
                                    <span
                                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${showChefWorkload ? "bg-orange-600 text-white" : "bg-slate-100 text-slate-600"
                                            }`}
                                    >
                                        {workload.chefs?.length || 0}
                                    </span>
                                </button>
                            </div>

                            {/* Assignment Mode Controls (Hidden in Print-Based Order Serving Mode) */}
                            {!isPrintServingMode && (
                                <div className="inline-flex items-center rounded-lg border border-slate-200 p-0.5 bg-slate-100 text-xs">
                                    <button
                                        type="button"
                                        disabled={updatingConfig}
                                        onClick={() => handleUpdateMode("DISPATCHER")}
                                        className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${kitchenConfig.mode === "DISPATCHER"
                                            ? "bg-orange-500 text-white shadow-xs"
                                            : "text-slate-600 hover:text-slate-900"
                                            }`}
                                    >
                                        DISPATCHER
                                    </button>
                                    <button
                                        type="button"
                                        disabled={updatingConfig}
                                        onClick={() => handleUpdateMode("SELF_PICK")}
                                        className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${kitchenConfig.mode === "SELF_PICK"
                                            ? "bg-emerald-600 text-white shadow-xs"
                                            : "text-slate-600 hover:text-slate-900"
                                            }`}
                                    >
                                        SELF-PICK
                                    </button>
                                </div>
                            )}

                            {/* Scope Controls when SELF_PICK (Traditional Mode Only) */}
                            {!isPrintServingMode && kitchenConfig.mode === "SELF_PICK" && (
                                <div className="inline-flex items-center rounded-lg border border-emerald-200 bg-emerald-50/60 p-0.5 text-xs animate-fade-in">
                                    <span className="text-[10px] font-bold text-emerald-800 px-1.5 uppercase">Scope:</span>
                                    {["ITEMS", "KOTS", "BOTH"].map((scp) => (
                                        <button
                                            key={scp}
                                            type="button"
                                            disabled={updatingConfig}
                                            onClick={() => handleUpdateScope(scp)}
                                            className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold transition ${kitchenConfig.scope === scp
                                                ? "bg-emerald-600 text-white shadow-xs"
                                                : "text-emerald-700 hover:bg-emerald-200/50"
                                                }`}
                                        >
                                            {scp}
                                        </button>
                                    ))}
                                </div>
                            )}

                            <button
                                type="button"
                                data-testid="refresh-nav-btn"
                                aria-label="Refresh"
                                title="Refresh"
                                onClick={() => {
                                    loadKots({ silent: true });
                                    loadWorkload();
                                }}
                                disabled={refreshing}
                                className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-2 min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-1"
                            >
                                <RefreshCw size={16} className={refreshing ? "animate-spin text-orange-500" : "text-slate-600"} aria-hidden="true" />
                            </button>

                            {/* Print Failures Alert Button (visible only when >= 1 print failure exists) */}
                            {failedPrintKots.length > 0 && (
                                <button
                                    type="button"
                                    data-testid="print-failures-nav-btn"
                                    aria-label={`Print Failures (${failedPrintKots.length})`}
                                    title={`Print Failures (${failedPrintKots.length})`}
                                    onClick={() => {
                                        if (viewMode === "PRINT_FAILURES") {
                                            setViewMode("KDS");
                                            navigate("/kitchen");
                                        } else {
                                            setViewMode("PRINT_FAILURES");
                                            navigate("/kitchen/print-failures");
                                        }
                                    }}
                                    className={`relative inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1.5 min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] text-[11px] sm:text-xs font-bold transition cursor-pointer whitespace-nowrap shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-1 ${viewMode === "PRINT_FAILURES"
                                            ? "border-rose-600 bg-rose-600 text-white"
                                            : "border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600"
                                        }`}
                                >
                                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                                    <span
                                        data-testid="print-failures-badge"
                                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-black leading-none ${viewMode === "PRINT_FAILURES"
                                                ? "bg-white text-rose-600"
                                                : "bg-rose-600 text-white"
                                            }`}
                                    >
                                        {failedPrintKots.length}
                                    </span>
                                </button>
                            )}

                            {/* Notifications Button */}
                            <button
                                type="button"
                                data-testid="notifications-nav-btn"
                                aria-label={
                                    unreadNotificationCount > 0
                                        ? `Notifications (${unreadNotificationCount} unread)`
                                        : "Notifications"
                                }
                                onClick={() => {
                                    if (viewMode === "NOTIFICATIONS") {
                                        setViewMode("KDS");
                                        navigate("/kitchen");
                                    } else {
                                        setViewMode("NOTIFICATIONS");
                                        navigate("/kitchen/notifications");
                                    }
                                }}
                                className={`relative inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1.5 min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] text-[11px] sm:text-xs font-bold transition cursor-pointer whitespace-nowrap shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-1 ${viewMode === "NOTIFICATIONS"
                                    ? "border-orange-500 bg-orange-500 text-white"
                                    : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                                    }`}
                                title="Kitchen Notifications"
                            >
                                <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
                                {unreadNotificationCount > 0 && (
                                    <span className="rounded-full bg-rose-500 text-white px-1.5 py-0.2 text-[9px] sm:text-[10px] font-black animate-pulse">
                                        {unreadNotificationCount}
                                    </span>
                                )}
                            </button>

                            {/* Profile Button */}
                            <button
                                type="button"
                                onClick={() => {
                                    if (viewMode === "PROFILE") {
                                        setViewMode("KDS");
                                        navigate("/kitchen");
                                    } else {
                                        setViewMode("PROFILE");
                                        navigate("/kitchen/profile");
                                    }
                                }}
                                className={`flex items-center gap-1.5 rounded-xl border px-2 sm:px-3 py-1.5 min-h-[36px] sm:min-h-[40px] text-[11px] sm:text-xs font-bold transition cursor-pointer whitespace-nowrap shadow-xs ${viewMode === "PROFILE"
                                    ? "border-orange-500 bg-orange-500 text-white"
                                    : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                                    }`}
                                title="My Profile"
                            >
                                <div className={`h-5 w-5 rounded-full flex items-center justify-center font-black text-[10px] ${viewMode === "PROFILE" ? "bg-white text-orange-600" : "bg-orange-500 text-white"
                                    }`}>
                                    {(user?.name || user?.username || "C").charAt(0).toUpperCase()}
                                </div>
                                <span className="hidden sm:inline font-bold">{user?.name?.split(" ")[0] || "Profile"}</span>
                            </button>
                        </div>
                    </div>
                </header>

                {/* Scrollable Workspace Body */}
                <div className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col">
                    {/* KITCHEN HEADER, 4 SUMMARY CARDS & OPERATIONAL TELEMETRY */}
                    {viewMode === "KDS" && (
                        <KdsSummaryBar
                            metrics={metrics}
                            isPrintServingMode={isPrintServingMode}
                            unassignedItemsCount={isPrintServingMode ? routingMetrics.routingFailuresCount : unassignedItemsCount}
                            autoRoutedCount={routingMetrics.autoRoutedCount}
                            routingFailuresCount={routingMetrics.routingFailuresCount}
                            chefsCount={workload.chefs?.length || 0}
                            totalAssignedItems={totalAssignedItems}
                            totalCapacity={totalCapacity}
                            kitchenUtilizationPercent={kitchenUtilizationPercent}
                            refreshing={refreshing}
                            onRefresh={() => {
                                loadKots({ silent: true });
                                loadWorkload();
                            }}
                            searchQuery={searchQuery}
                            onSearchChange={setSearchQuery}
                        />
                    )}

                    {/* Main Content Body */}
                    {viewMode === "PROFILE" ? (
                        <div className="flex-1 p-3 sm:p-4 max-w-7xl mx-auto w-full min-w-0">
                            <ServerProfileView
                                onBackToFloorPlan={() => {
                                    setViewMode("KDS");
                                    navigate("/kitchen");
                                }}
                                onBack={() => {
                                    setViewMode("KDS");
                                    navigate("/kitchen");
                                }}
                                backLabel="Kitchen"
                                title="Kitchen Profile"
                            />
                        </div>
                    ) : viewMode === "NOTIFICATIONS" ? (
                        <div className="flex-1 p-3 sm:p-4 max-w-7xl mx-auto w-full min-w-0">
                            <ServerNotificationsView
                                onUnreadCountChange={setUnreadNotificationCount}
                                onNavigateToTable={(tableNo) => {
                                    setViewMode("KDS");
                                    navigate("/kitchen");
                                    if (tableNo) setSearchQuery(String(tableNo));
                                }}
                                onBackToFloorPlan={() => {
                                    setViewMode("KDS");
                                    navigate("/kitchen");
                                }}
                                onBack={() => {
                                    setViewMode("KDS");
                                    navigate("/kitchen");
                                }}
                                backLabel="Kitchen"
                                headerActions={
                                    <button
                                        type="button"
                                        data-testid="sound-alert-panel-btn"
                                        aria-label={soundMuted ? "Sound Alerts Muted" : "Sound Alerts On"}
                                        aria-haspopup="dialog"
                                        title={soundMuted ? "Sound Alerts Muted (click to configure)" : "Sound Alerts On (click to configure)"}
                                        onClick={() => setSoundModalOpen(true)}
                                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-1 ${soundMuted
                                                ? "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                                : "border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100"
                                            }`}
                                    >
                                        {soundMuted ? (
                                            <VolumeX size={14} className="text-slate-400 shrink-0" aria-hidden="true" />
                                        ) : (
                                            <Volume2 size={14} className="text-orange-500 shrink-0" aria-hidden="true" />
                                        )}
                                        <span>{soundMuted ? "Sound Alerts Muted" : "Sound Alerts On"}</span>
                                    </button>
                                }
                            />
                        </div>
                    ) : viewMode === "PRINT_FAILURES" ? (
                        <PrintFailuresView
                            failedKots={failedPrintKots}
                            restaurantId={restaurantId}
                            reprintingKotId={reprintingKotId}
                            retryErrors={printRetryErrors}
                            nowMs={slaNowTick}
                            refreshing={refreshing}
                            onRetryPrint={handleReprintKot}
                            onRefresh={() => loadKots({ silent: true })}
                            onBack={() => {
                                setViewMode("KDS");
                                navigate("/kitchen");
                            }}
                        />
                    ) : viewMode === "HISTORY" ? (
                        <div className="flex-1 p-4 sm:p-6 max-w-7xl mx-auto w-full min-w-0 space-y-6" data-testid="senior-chef-history-container">
                            {/* Top Header & Operational Metrics Summary Banner */}
                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
                                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                                    <div>
                                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                                            <History className="text-emerald-600 shrink-0" size={22} />
                                            <h2 className="text-lg font-black tracking-tight text-slate-900">
                                                Whole-Kitchen Completed Preparation History
                                            </h2>
                                            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                                Whole Kitchen Scope
                                            </span>
                                        </div>
                                        <p className="text-xs text-slate-500">
                                            Authoritative kitchen preparation history across all chefs in {restaurantName}. Grouped by calendar date with completion timestamps and prep performance.
                                        </p>
                                    </div>
                                </div>

                                {/* Authoritative Operational Summary Metrics */}
                                <div className="mt-5 grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3" data-testid="history-summary-cards">
                                    {/* 1. Completed Items */}
                                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                                        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Completed Items</div>
                                        <div className="text-2xl font-black text-emerald-600 mt-1" data-testid="summary-completed-items">
                                            {historySummary.completedItems}
                                        </div>
                                        <div className="text-[10px] text-slate-400 font-semibold mt-0.5">Authoritative order items</div>
                                    </div>

                                    {/* 2. Completed KOTs */}
                                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                                        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Completed KOTs</div>
                                        <div className="text-2xl font-black text-slate-900 mt-1" data-testid="summary-completed-kots">
                                            {historySummary.completedKots}
                                        </div>
                                        <div className="text-[10px] text-slate-400 font-semibold mt-0.5">Distinct kitchen tickets</div>
                                    </div>

                                    {/* 3. Active Chefs */}
                                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                                        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Active Chefs</div>
                                        <div className="text-2xl font-black text-orange-600 mt-1" data-testid="summary-active-chefs">
                                            {historySummary.activeChefs}
                                        </div>
                                        <div className="text-[10px] text-slate-400 font-semibold mt-0.5">Chefs with completions</div>
                                    </div>

                                    {/* 4. Avg Preparation Time */}
                                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                                        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Avg Prep Time</div>
                                        <div className="text-2xl font-black text-purple-600 mt-1" data-testid="summary-avg-prep-time">
                                            {historySummary.avgPrepTimeMinutes > 0 ? `${historySummary.avgPrepTimeMinutes}m` : "-"}
                                        </div>
                                        <div className="text-[10px] text-slate-400 font-semibold mt-0.5">From start to ready</div>
                                    </div>

                                    {/* 5. Overdue Completions */}
                                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                                        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Overdue Completions</div>
                                        <div className="text-2xl font-black text-amber-600 mt-1" data-testid="summary-overdue-completions">
                                            {historySummary.overdueCompletions}
                                        </div>
                                        <div className="text-[10px] text-slate-400 font-semibold mt-0.5">Exceeded target SLA</div>
                                    </div>
                                </div>

                                {/* Filters Bar: Date presets, Custom date, Chef dropdown, Status filter, Search input */}
                                <div className="mt-5 pt-4 border-t border-slate-200 flex flex-col gap-3">
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        {/* Date Presets */}
                                        <div className="flex flex-wrap items-center gap-1.5" data-testid="history-date-filters">
                                            {[
                                                { id: "today", label: "Today" },
                                                { id: "yesterday", label: "Yesterday" },
                                                { id: "7d", label: "Last 7 Days" },
                                                { id: "30d", label: "Last 30 Days" },
                                                { id: "all", label: "All Time" },
                                                { id: "custom", label: "Custom Date" },
                                            ].map((filter) => (
                                                <button
                                                    key={filter.id}
                                                    type="button"
                                                    data-testid={`history-filter-${filter.id}`}
                                                    onClick={() => setHistoryDateRange(filter.id)}
                                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${historyDateRange === filter.id
                                                        ? "bg-emerald-600 text-white shadow-xs"
                                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                                                        }`}
                                                >
                                                    {filter.label}
                                                </button>
                                            ))}

                                            {historyDateRange === "custom" && (
                                                <input
                                                    type="date"
                                                    data-testid="history-custom-date-input"
                                                    value={historyCustomDate}
                                                    onChange={(e) => setHistoryCustomDate(e.target.value)}
                                                    className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                                                />
                                            )}
                                        </div>

                                        {/* Status Filter */}
                                        <div className="flex items-center gap-1.5" data-testid="history-status-filters">
                                            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Status:</span>
                                            {["ALL", "READY", "SERVED"].map((st) => (
                                                <button
                                                    key={st}
                                                    type="button"
                                                    data-testid={`history-status-${st.toLowerCase()}`}
                                                    onClick={() => setHistoryStatusFilter(st)}
                                                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${historyStatusFilter === st
                                                        ? "bg-orange-500 text-white shadow-xs"
                                                        : "bg-slate-100 text-[#374151] hover:bg-orange-50 hover:text-orange-700"
                                                        }`}
                                                >
                                                    {st}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
                                        {/* Chef Filter Dropdown */}
                                        <div className="flex items-center gap-2">
                                            <label htmlFor="senior-chef-history-chef-filter" className="text-xs font-bold text-slate-600 whitespace-nowrap">
                                                Chef:
                                            </label>
                                            <select
                                                id="senior-chef-history-chef-filter"
                                                data-testid="history-chef-filter"
                                                value={historyChefFilter}
                                                onChange={(e) => setHistoryChefFilter(e.target.value)}
                                                className="text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-emerald-500 shadow-xs"
                                            >
                                                <option value="ALL">ALL CHEFS ({availableChefsList.length})</option>
                                                {availableChefsList.map((c) => (
                                                    <option key={c.id} value={c.id}>
                                                        {c.name} {c.designation ? `(${c.designation})` : ""}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        {/* Search Input */}
                                        <div className="relative w-full sm:w-72">
                                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                            <input
                                                type="text"
                                                data-testid="senior-chef-history-search"
                                                placeholder="Search KOT, Order, Table, Item, Chef..."
                                                value={historySearchInput}
                                                onChange={(e) => handleHistorySearchChange(e.target.value)}
                                                className="w-full pl-9 pr-8 py-1.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 placeholder:text-slate-400 focus:outline-hidden focus:ring-1 focus:ring-emerald-500 shadow-xs"
                                            />
                                            {historySearchInput && (
                                                <button
                                                    type="button"
                                                    onClick={handleClearHistorySearch}
                                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                                    title="Clear search"
                                                >
                                                    <X size={13} />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Date-wise Grouped History Display */}
                            {loadingHistory && !historyItems.length ? (
                                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs text-slate-500 shadow-xs">
                                    <RefreshCw size={24} className="animate-spin text-emerald-600 mx-auto mb-3" />
                                    Loading completed kitchen history...
                                </div>
                            ) : groupedHistory.length === 0 ? (
                                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-xs">
                                    <div className="w-14 h-14 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-3">
                                        <Inbox size={28} />
                                    </div>
                                    <h3 className="text-sm font-black text-slate-900 mb-1">
                                        {historySearch.trim()
                                            ? `No completed items found matching "${historySearch}"`
                                            : historyChefFilter !== "ALL"
                                                ? "No completed items found for the selected chef."
                                                : "No completed items found for this filter criteria."}
                                    </h3>
                                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                                        When kitchen items reach READY or SERVED status, they appear here grouped chronologically by date.
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-6">
                                    {groupedHistory.map((group) => (
                                        <div key={group.dateKey} className="space-y-3" data-testid={`history-group-${group.dateKey}`}>
                                            {/* Group Header */}
                                            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                                                <div className="flex items-center gap-2">
                                                    <Calendar size={15} className="text-emerald-600" />
                                                    <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                                                        {group.dateHeading}
                                                    </span>
                                                </div>
                                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                                    {group.items.length} {group.items.length === 1 ? "item" : "items"}
                                                </span>
                                            </div>

                                            {/* High-density Operational Cards Grid */}
                                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                                {group.items.map((item) => (
                                                    <div
                                                        key={item.orderItemId ? `kitchen-history-orderItem-${item.orderItemId}` : `kitchen-history-item-${item.id}`}
                                                        data-testid={`history-item-${item.id}`}
                                                        data-kot-id={item.kotId}
                                                        data-order-item-id={item.orderItemId}
                                                        data-kot-item-id={item.kotItemId || item.id}
                                                        data-menu-item-id={item.menuItemId}
                                                        data-order-id={item.orderId}
                                                        data-chef-id={item.assignedChefId}
                                                        className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-col justify-between hover:border-slate-300 transition"
                                                    >
                                                        <div>
                                                            {/* Card Top Row: KOT # | Order # | Table | Priority | Completed Badge */}
                                                            <div className="flex items-center justify-between gap-2 mb-2">
                                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                                    <span className="text-xs font-black text-slate-900 tracking-tight">
                                                                        #{item.kotNumber || item.kotId}
                                                                    </span>
                                                                    {item.orderNo && (
                                                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                                                            {item.orderNo}
                                                                        </span>
                                                                    )}
                                                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                                                        {item.tableNo}
                                                                    </span>
                                                                    {item.priority === "URGENT" || item.priority === "HIGH" ? (
                                                                        <span className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded ${priorityBadgeClass(item.priority)}`}>
                                                                            {item.priority}
                                                                        </span>
                                                                    ) : null}
                                                                </div>
                                                                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 flex items-center gap-1 border border-emerald-200">
                                                                    <CheckCircle2 size={11} />
                                                                    {item.status || "COMPLETED"}
                                                                </span>
                                                            </div>

                                                            {/* Item Name and Quantity */}
                                                            <div className="flex items-start justify-between gap-2 mb-1.5">
                                                                <div className="text-sm font-bold text-slate-900 leading-snug">
                                                                    {item.name || item.itemName}
                                                                </div>
                                                                <span className="text-xs font-black px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 shrink-0 border border-orange-200">
                                                                    Qty {item.quantity || item.qty}
                                                                </span>
                                                            </div>

                                                            {/* Variant / Modifiers / Notes */}
                                                            {item.variantName && (
                                                                <div className="text-[11px] text-slate-500 font-medium mb-1">
                                                                    Variant: {item.variantName}
                                                                </div>
                                                            )}
                                                            {item.notes && (
                                                                <div className="text-[11px] italic text-amber-800 bg-amber-50 rounded px-2 py-1 mb-2 border border-amber-200">
                                                                    Note: {item.notes}
                                                                </div>
                                                            )}

                                                            {/* Chef attribution */}
                                                            <div className="mt-2 flex items-center gap-1.5 text-xs font-bold text-slate-700 bg-slate-50 rounded-lg p-2 border border-slate-100">
                                                                <ChefHat size={14} className="text-orange-500 shrink-0" />
                                                                <span className="truncate">
                                                                    Completed by: <strong className="text-slate-900">{item.assignedChefName || "Unassigned"}</strong>
                                                                </span>
                                                            </div>
                                                        </div>

                                                        {/* Card Footer: Completion Time and Assignment Source */}
                                                        <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 mt-2">
                                                            <div className="flex items-center gap-1.5">
                                                                <Clock size={12} className="text-emerald-600" />
                                                                <span>Completed <strong>{item.completedTime}</strong></span>
                                                                {typeof item.prepTimeMinutes === "number" && (
                                                                    <span className="text-[10px] text-slate-400">({item.prepTimeMinutes}m prep)</span>
                                                                )}
                                                            </div>
                                                            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                                                {item.assignmentSource === "SELF_PICKED"
                                                                    ? "Self-Picked"
                                                                    : item.assignmentSource === "SHARED_QUEUE_CLAIM"
                                                                        ? "Shared Queue"
                                                                        : item.assignmentSource === "PRINT_SERVING"
                                                                            ? "Auto-Routed"
                                                                            : "Dispatched"}
                                                            </div>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ))}

                                    {/* Pagination: Load More Button */}
                                    {historyPagination.hasMore && (
                                        <div className="flex justify-center pt-4 pb-2">
                                            <button
                                                type="button"
                                                data-testid="senior-chef-history-load-more"
                                                onClick={handleLoadMoreHistory}
                                                disabled={loadingMoreHistory}
                                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-bold text-xs transition shadow-md disabled:opacity-50 cursor-pointer"
                                            >
                                                {loadingMoreHistory ? (
                                                    <>
                                                        <RefreshCw size={14} className="animate-spin" />
                                                        <span>Loading More...</span>
                                                    </>
                                                ) : (
                                                    <span>
                                                        Load More Completed Items ({historyItems.length} of {historyPagination.totalCount})
                                                    </span>
                                                )}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ) : (
                        <>
                            {/* CHEF WORKLOAD PANEL (Hidden by default; toggled via "Chef Stations" button) */}
                            {showChefWorkload && (
                                <div className="px-4 pt-3 sm:px-5 w-full min-w-0" data-testid="chef-stations-section-wrapper">
                                    <ChefWorkloadPanel
                                        chefs={workload.chefs}
                                        selectedChefId={selectedChefFilter}
                                        onSelectChef={setSelectedChefFilter}
                                        unassignedCount={isPrintServingMode ? routingMetrics.routingFailuresCount : unassignedItemsCount}
                                        loading={loading}
                                        showChefWorkload={showChefWorkload}
                                        isExpanded={showChefWorkload}
                                        onToggleExpand={() => setShowChefWorkload((prev) => !prev)}
                                    />
                                </div>
                            )}

                            {/* DEDICATED UNASSIGNED WORK QUEUE (Traditional Mode Only) */}
                            {!isPrintServingMode && (
                                <div className="px-4 pt-3 sm:px-5 w-full min-w-0">
                                    <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                                        <div className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 bg-slate-50/70">
                                            <div className="flex items-center gap-2">
                                                <span className="flex h-2.5 w-2.5 rounded-full bg-amber-500 ring-4 ring-amber-100" />
                                                <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">
                                                    Unassigned Work Queue
                                                </h2>
                                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-black text-amber-800 border border-amber-200">
                                                    {unassignedItemsCount} items
                                                </span>
                                            </div>

                                            {unassignedItemsCount > 0 && (
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            if (selectedUnassignedItemIds.length === unassignedItemsList.length) {
                                                                setSelectedUnassignedItemIds([]);
                                                            } else {
                                                                setSelectedUnassignedItemIds(unassignedItemsList.map((it) => it.id));
                                                            }
                                                        }}
                                                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
                                                    >
                                                        {selectedUnassignedItemIds.length === unassignedItemsList.length ? (
                                                            <>
                                                                <CheckSquare size={13} className="text-orange-600" /> Deselect All
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Square size={13} className="text-slate-400" /> Select All
                                                            </>
                                                        )}
                                                    </button>

                                                    <select
                                                        value={bulkTargetChefId}
                                                        onChange={(e) => setBulkTargetChefId(e.target.value)}
                                                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 outline-none"
                                                    >
                                                        <option value="">Select Target Chef...</option>
                                                        {(workload.chefs || []).map((c) => (
                                                            <option key={c.chefId} value={String(c.chefId)}>
                                                                {c.chefName} ({c.assigned} active)
                                                            </option>
                                                        ))}
                                                    </select>

                                                    <button
                                                        type="button"
                                                        disabled={!selectedUnassignedItemIds.length || !bulkTargetChefId || isBulkAssigning}
                                                        onClick={handleQuickBulkAssign}
                                                        className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-3 py-1 text-xs font-black text-white hover:bg-orange-700 disabled:opacity-40 transition shadow-xs"
                                                    >
                                                        {isBulkAssigning ? <LoaderCircle size={13} className="animate-spin" /> : <UserCheck size={13} />}
                                                        BULK DISPATCH ({selectedUnassignedItemIds.length})
                                                    </button>
                                                </div>
                                            )}
                                        </div>

                                        {unassignedItemsList.length === 0 ? (
                                            <div className="p-4 text-center text-xs text-slate-400 font-medium">
                                                All kitchen items are currently assigned to chefs. Great job!
                                            </div>
                                        ) : (
                                            <>
                                                {/* Mobile Cards View (< 768px) */}
                                                <div className="md:hidden divide-y divide-slate-100 p-2 space-y-2.5">
                                                    {unassignedItemsList.map((it) => {
                                                        const isSelected = selectedUnassignedItemIds.includes(it.id);
                                                        return (
                                                            <div
                                                                key={`unassigned-m-${it.id}`}
                                                                className={`p-3 rounded-xl border border-slate-200/80 bg-white space-y-2 transition shadow-xs ${isSelected ? "bg-orange-50/50 border-orange-300 ring-1 ring-orange-300" : ""
                                                                    }`}
                                                            >
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <label className="flex items-center gap-2 cursor-pointer">
                                                                        <input
                                                                            type="checkbox"
                                                                            aria-label={`Select ${it.itemName || it.name}`}
                                                                            checked={isSelected}
                                                                            onChange={() => {
                                                                                setSelectedUnassignedItemIds((prev) =>
                                                                                    isSelected ? prev.filter((id) => id !== it.id) : [...prev, it.id]
                                                                                );
                                                                            }}
                                                                            className="rounded text-orange-600 focus:ring-orange-500 cursor-pointer h-4 w-4"
                                                                        />
                                                                        <span className="font-extrabold text-xs text-slate-900">
                                                                            #{it.kotNo || it.kotId}
                                                                        </span>
                                                                        <span className="text-[10px] text-slate-400">Order #{it.orderId}</span>
                                                                    </label>
                                                                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-black text-xs">
                                                                        Table {it.tableNo || "-"}
                                                                    </span>
                                                                </div>

                                                                <div className="flex items-start justify-between gap-2">
                                                                    <div>
                                                                        <p className="font-bold text-sm text-slate-900">{it.itemName || it.name || "Item"}</p>
                                                                        <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500">
                                                                            <span>{it.stationName || "Kitchen"}</span>
                                                                            <span>•</span>
                                                                            <span>{formatAge(it.elapsedMinutes)} wait</span>
                                                                        </div>
                                                                    </div>
                                                                    <span className="font-black text-xs px-2 py-0.5 rounded bg-orange-100 text-orange-800 shrink-0">
                                                                        {it.quantity || it.qty || 1}x
                                                                    </span>
                                                                </div>

                                                                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                                                                    <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-extrabold ${priorityBadgeClass(it.priority)}`}>
                                                                        {it.priority}
                                                                    </span>

                                                                    <button
                                                                        type="button"
                                                                        disabled={dispatchingItemId === it.id}
                                                                        onClick={() => {
                                                                            if (bulkTargetChefId) {
                                                                                handleAssignItem(it.id, Number(bulkTargetChefId));
                                                                            } else {
                                                                                const targetKot = kots.find((k) => k.id === it.kotId);
                                                                                if (targetKot) handleOpenAssignDrawer(targetKot);
                                                                                else showToast("Select a chef or open KOT drawer", "info");
                                                                            }
                                                                        }}
                                                                        className="inline-flex items-center justify-center gap-1 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold px-3 py-2 text-xs min-h-[44px] disabled:opacity-50 transition shadow-xs"
                                                                    >
                                                                        {dispatchingItemId === it.id ? <LoaderCircle size={14} className="animate-spin" /> : <UserCheck size={14} />}
                                                                        {dispatchingItemId === it.id ? "Dispatching..." : "Dispatch"}
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>

                                                {/* Desktop & Wide Tablet Table (>= 768px) */}
                                                <div className="hidden md:block overflow-x-auto">
                                                    <table className="w-full text-left text-xs">
                                                        <thead className="border-b border-slate-100 bg-slate-50/50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                                            <tr>
                                                                <th className="py-2 px-3 w-8">
                                                                    <input
                                                                        type="checkbox"
                                                                        aria-label="Select all unassigned items"
                                                                        checked={
                                                                            selectedUnassignedItemIds.length > 0 &&
                                                                            selectedUnassignedItemIds.length === unassignedItemsList.length
                                                                        }
                                                                        onChange={(e) => {
                                                                            if (e.target.checked) {
                                                                                setSelectedUnassignedItemIds(unassignedItemsList.map((it) => it.id));
                                                                            } else {
                                                                                setSelectedUnassignedItemIds([]);
                                                                            }
                                                                        }}
                                                                        className="rounded text-orange-600 focus:ring-orange-500 cursor-pointer"
                                                                    />
                                                                </th>
                                                                <th className="py-2 px-3">Ticket / Order</th>
                                                                <th className="py-2 px-3">Table</th>
                                                                <th className="py-2 px-3">Item</th>
                                                                <th className="py-2 px-3">Qty</th>
                                                                <th className="py-2 px-3">Priority</th>
                                                                <th className="py-2 px-3">Wait Time</th>
                                                                <th className="py-2 px-3">Station</th>
                                                                <th className="py-2 px-3">Status</th>
                                                                <th className="py-2 px-3 text-right">Action</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-slate-100">
                                                            {unassignedItemsList.map((it) => {
                                                                const isSelected = selectedUnassignedItemIds.includes(it.id);
                                                                return (
                                                                    <tr
                                                                        key={`unassigned-${it.id}`}
                                                                        className={`hover:bg-slate-50/80 transition-colors ${isSelected ? "bg-orange-50/40" : ""
                                                                            }`}
                                                                    >
                                                                        <td className="py-2.5 px-3">
                                                                            <input
                                                                                type="checkbox"
                                                                                aria-label={`Select ${it.itemName || it.name}`}
                                                                                checked={isSelected}
                                                                                onChange={() => {
                                                                                    setSelectedUnassignedItemIds((prev) =>
                                                                                        isSelected ? prev.filter((id) => id !== it.id) : [...prev, it.id]
                                                                                    );
                                                                                }}
                                                                                className="rounded text-orange-600 focus:ring-orange-500 cursor-pointer"
                                                                            />
                                                                        </td>
                                                                        <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                                                                            <span>#{it.kotNo || it.kotId}</span>
                                                                            <span className="text-[10px] text-slate-400 block font-normal">
                                                                                Order #{it.orderId}
                                                                            </span>
                                                                        </td>
                                                                        <td className="py-2.5 px-3 font-bold text-slate-800 whitespace-nowrap">
                                                                            Table {it.tableNo || "-"}
                                                                        </td>
                                                                        <td className="py-2.5 px-3 font-bold text-slate-900">
                                                                            {it.itemName || it.name || "Item"}
                                                                        </td>
                                                                        <td className="py-2.5 px-3 font-black text-slate-700">
                                                                            {it.quantity || it.qty || 1}x
                                                                        </td>
                                                                        <td className="py-2.5 px-3">
                                                                            <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-extrabold ${priorityBadgeClass(it.priority)}`}>
                                                                                {it.priority}
                                                                            </span>
                                                                        </td>
                                                                        <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap font-medium">
                                                                            {formatAge(it.elapsedMinutes)}
                                                                        </td>
                                                                        <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                                                                            {it.stationName || "Kitchen"}
                                                                        </td>
                                                                        <td className="py-2.5 px-3">
                                                                            <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                                                                                {it.status}
                                                                            </span>
                                                                        </td>
                                                                        <td className="py-2.5 px-3 text-right">
                                                                            <button
                                                                                type="button"
                                                                                disabled={dispatchingItemId === it.id}
                                                                                onClick={() => {
                                                                                    if (bulkTargetChefId) {
                                                                                        handleAssignItem(it.id, Number(bulkTargetChefId));
                                                                                    } else {
                                                                                        const targetKot = kots.find((k) => k.id === it.kotId);
                                                                                        if (targetKot) handleOpenAssignDrawer(targetKot);
                                                                                        else showToast("Select a chef or open KOT drawer", "info");
                                                                                    }
                                                                                }}
                                                                                className="inline-flex items-center gap-1 rounded bg-orange-100 hover:bg-orange-200 text-orange-800 font-bold px-2 py-0.5 text-[11px] disabled:opacity-50 transition"
                                                                            >
                                                                                {dispatchingItemId === it.id && <LoaderCircle size={11} className="animate-spin" />}
                                                                                {dispatchingItemId === it.id ? "Dispatching..." : "Dispatch"}
                                                                            </button>
                                                                        </td>
                                                                    </tr>
                                                                );
                                                            })}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Filter Bar & Controls */}
                            <div className="border-b border-[#E5E7EB] bg-white px-4 py-2.5 sm:px-5 mt-3 w-full min-w-0">
                                <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                                    <div className="flex flex-wrap items-center gap-2 text-xs">
                                        {/* Station Filter */}
                                        <div className="flex items-center gap-1 text-slate-500 font-semibold">
                                            Station:
                                        </div>
                                        <select
                                            value={selectedStationId}
                                            onChange={(e) => setSelectedStationId(e.target.value)}
                                            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 outline-none"
                                        >
                                            <option value="ALL">ALL STATIONS ({kots.length})</option>
                                            {stations.map((st) => (
                                                <option key={st.id} value={String(st.id)}>
                                                    {st.name}
                                                </option>
                                            ))}
                                        </select>

                                        {!isPrintServingMode && (
                                            <>
                                                <span className="text-slate-300">|</span>

                                                {/* Chef Filter Dropdown */}
                                                <div className="flex items-center gap-1 text-slate-500 font-semibold">
                                                    <UserCheck size={13} className="text-orange-500" /> Chef:
                                                </div>
                                                <select
                                                    value={selectedChefFilter}
                                                    onChange={(e) => setSelectedChefFilter(e.target.value)}
                                                    className={`rounded-lg border px-2 py-1 text-xs font-bold outline-none ${selectedChefFilter === "UNASSIGNED"
                                                        ? "border-amber-400 bg-amber-50 text-amber-800"
                                                        : selectedChefFilter !== "ALL"
                                                            ? "border-orange-400 bg-orange-50 text-orange-800"
                                                            : "border-slate-200 bg-slate-50 text-slate-700"
                                                        }`}
                                                >
                                                    <option value="ALL">ALL CHEFS</option>
                                                    <option value="UNASSIGNED">UNASSIGNED ONLY ({unassignedItemsCount})</option>
                                                    {workload.chefs.map((c) => (
                                                        <option key={c.chefId} value={String(c.chefId)}>
                                                            {c.chefName} ({c.assigned} assigned)
                                                        </option>
                                                    ))}
                                                </select>
                                            </>
                                        )}

                                        <span className="text-slate-300">|</span>

                                        {/* Priority Filter */}
                                        <div className="flex items-center gap-1 text-slate-500 font-semibold">
                                            <Filter size={13} /> Priority:
                                        </div>
                                        <div className="inline-flex items-center rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                                            {PRIORITIES.map((prio) => (
                                                <button
                                                    key={prio}
                                                    type="button"
                                                    onClick={() => setSelectedPriority(prio)}
                                                    className={`rounded-md px-2 py-0.5 text-xs font-semibold transition-all ${selectedPriority === prio
                                                        ? "bg-orange-500 text-white shadow-xs"
                                                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                                                        }`}
                                                >
                                                    {prio}
                                                </button>
                                            ))}
                                        </div>

                                        <span className="text-slate-300">|</span>

                                        {/* Status Filter */}
                                        <div className="flex items-center gap-1 text-slate-500 font-semibold">
                                            Status:
                                        </div>
                                        <div className="inline-flex items-center rounded-lg border border-slate-200 p-0.5 bg-slate-50 overflow-x-auto max-w-full">
                                            {KOT_STATUS_FILTERS.map((st) => (
                                                <button
                                                    key={st.id}
                                                    type="button"
                                                    data-testid={`senior-status-filter-${st.id}`}
                                                    onClick={() => setSelectedStatus(st.id)}
                                                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${selectedStatus === st.id
                                                        ? "bg-orange-500 text-white shadow-xs"
                                                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                                                        }`}
                                                >
                                                    <span>{st.label}</span>
                                                    <span
                                                        className={`px-1 rounded text-[10px] font-black tabular-nums ${selectedStatus === st.id
                                                            ? "bg-white/25 text-white"
                                                            : "bg-white text-slate-700 border border-slate-200"
                                                            }`}
                                                    >
                                                        {statusFilterCounts[st.id] ?? 0}
                                                    </span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Instant Search Input */}
                                    <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 shadow-xs sm:w-64 focus-within:border-orange-500 focus-within:ring-1 focus-within:ring-orange-500">
                                        <Search size={14} className="text-slate-400" />
                                        <input
                                            type="text"
                                            value={searchQuery}
                                            onChange={(e) => setSearchQuery(e.target.value)}
                                            placeholder="Search KOT#, Table#, Chef..."
                                            className="w-full bg-transparent text-xs text-slate-900 placeholder-slate-400 outline-none"
                                        />
                                        {searchQuery && (
                                            <button type="button" onClick={() => setSearchQuery("")} className="text-slate-400 hover:text-slate-600">
                                                <X size={14} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Main KDS Multi-Column Order Grid */}
                            <main className="p-4 sm:p-5 w-full min-w-0 flex-1">
                                {error && (
                                    <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                                        <span>{error}</span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                loadKots();
                                                loadWorkload();
                                            }}
                                            className="rounded-lg border border-red-300 bg-white px-2.5 py-1 font-bold text-red-700 hover:bg-red-100 transition cursor-pointer"
                                        >
                                            Retry
                                        </button>
                                    </div>
                                )}

                                {loading ? (
                                    <div className="flex items-center justify-center gap-2 py-20 text-slate-500 text-sm">
                                        <LoaderCircle size={20} className="animate-spin text-orange-500" />
                                        Loading Kitchen Display System...
                                    </div>
                                ) : filteredKots.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-white py-16 text-slate-500 shadow-sm">
                                        <UtensilsCrossed size={32} className="text-slate-400" />
                                        <p className="text-sm font-semibold text-slate-700">No active kitchen tickets match this filter</p>
                                        <p className="text-xs text-slate-400">Try switching your chef filter, priority, or search parameters.</p>
                                    </div>
                                ) : (
                                    <KitchenTableGroupedGrid
                                        restaurantId={restaurantId}
                                        kots={filteredKots}
                                        nowMs={slaNowTick}
                                        getSlaStatus={getSlaStatus}
                                        updatingKotId={updatingKotId}
                                        reprintingKotId={reprintingKotId}
                                        isPrintServingMode={isPrintServingMode}
                                        onUpdateKotStatus={handleUpdateKotStatus}
                                        onReprintKot={handleReprintKot}
                                        onOpenAssignDrawer={handleOpenAssignDrawer}
                                        onOpenReassignModal={handleOpenReassignModal}
                                        onOpenDetailsModal={handleOpenDetailsModal}
                                        onOpenUnassignModal={handleOpenUnassignModal}
                                    />
                                )}
                            </main>
                        </>
                    )}

                    {/* Kitchen Assignment Drawer */}
                    <KitchenAssignmentDrawer
                        isOpen={isDrawerOpen}
                        onClose={() => setIsDrawerOpen(false)}
                        kot={drawerKot}
                        chefs={workload.chefs}
                        onAssignItem={handleAssignItem}
                        onBulkAssign={handleBulkAssign}
                        onAssignKot={handleAssignKot}
                        onReassign={handleReassignItem}
                        isSubmitting={isSubmittingAssignment}
                    />

                    {/* Reassign Chef Modal */}
                    <ReassignChefModal
                        isOpen={Boolean(reassignModalData)}
                        onClose={() => setReassignModalData(null)}
                        item={reassignModalData?.item}
                        kot={reassignModalData?.kot}
                        chefs={workload.chefs}
                        onReassign={handleReassignItem}
                    />

                    {/* Assignment Details Modal */}
                    <AssignmentDetailsModal
                        isOpen={Boolean(detailsModalData)}
                        onClose={() => setDetailsModalData(null)}
                        item={detailsModalData?.item}
                        kot={detailsModalData?.kot}
                    />

                    {/* Unassign Confirm Modal */}
                    <UnassignConfirmModal
                        isOpen={Boolean(unassignModalData)}
                        onClose={() => setUnassignModalData(null)}
                        item={unassignModalData?.item}
                        kot={unassignModalData?.kot}
                        onConfirm={handleUnassignItem}
                    />

                    {/* Sound Notification Modal */}
                    {soundModalOpen ? (
                        <div
                            className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 px-4 py-6 backdrop-blur-sm"
                            onClick={() => setSoundModalOpen(false)}
                            role="presentation"
                        >
                            <div
                                role="dialog"
                                aria-modal="true"
                                className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-6 py-4">
                                    <div className="flex items-center gap-3">
                                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
                                            <Bell size={20} />
                                        </div>
                                        <div>
                                            <h3 className="text-base font-bold text-slate-900">Kitchen Order Audio Alerts</h3>
                                            <p className="text-xs text-slate-500">Sound notification setup for new incoming tickets</p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setSoundModalOpen(false)}
                                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 transition"
                                    >
                                        <X size={16} />
                                    </button>
                                </div>

                                <div className="min-h-0 flex-1 overflow-y-auto p-6 space-y-4">
                                    <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-4">
                                        <div className="flex items-center gap-3">
                                            {soundMuted ? <VolumeX size={20} className="text-slate-400" /> : <Volume2 size={20} className="text-orange-600" />}
                                            <div>
                                                <p className="text-sm font-bold text-slate-900">{soundMuted ? "Audio Chime Muted" : "Audio Chime Active"}</p>
                                                <p className="text-xs text-slate-500">Plays automatically when KOT arrives</p>
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={toggleSoundMute}
                                            className={`rounded-lg px-4 py-2 text-xs font-bold transition ${soundMuted
                                                ? "bg-orange-500 text-white hover:bg-orange-600 shadow-sm"
                                                : "bg-slate-200 text-slate-700 hover:bg-slate-300"
                                                }`}
                                        >
                                            {soundMuted ? "Unmute" : "Mute"}
                                        </button>
                                    </div>

                                    <NotificationSoundPicker />
                                </div>
                            </div>
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
