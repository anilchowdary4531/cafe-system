import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import KitchenServiceQueue from "../components/server/KitchenServiceQueue";
import { DEFAULT_DELIVERED_DATE_FILTER } from "../utils/deliveryDateFilter";
import {
    AlertTriangle,
    Bell,
    Calendar,
    CalendarPlus,
    Check,
    ChefHat,
    ChevronDown,
    Clock,
    Columns3,
    ConciergeBell,
    Filter,
    Grid,
    History as HistoryIcon,
    LayoutGrid,
    LoaderCircle,
    Lock,
    LogOut,
    MapPin,
    Minus,
    PackageCheck,
    Plus,
    RefreshCw,
    Search,
    Settings2,
    ShoppingBag,
    SlidersHorizontal,
    Sparkles,
    Trash2,
    Unlock,
    User,
    UserCheck,
    UserPlus,
    Users,
    UtensilsCrossed,
    X,
    XCircle,
} from "lucide-react";
import axios from "axios";
import { useAuth } from "../context/AuthContext";
import { useStaffSocket } from "../context/StaffSocketContext";
import useCachedGet from "../hooks/useCachedGet";
import useStaffCapabilities from "../hooks/useStaffCapabilities";
import { API } from "../config";
import { api } from "../utils/apiClient";
import { resolveImageUrl } from "../utils/resolveImageUrl";
import { showToast } from "../utils/toast";
import { playNotificationSound } from "../utils/soundPlayer";
import ItemCustomizationModal from "../components/ItemCustomizationModal";
import WaitlistDrawer from "../components/WaitlistDrawer";
import TableBlockModal from "../components/TableBlockModal";
import MealShiftConfigModal from "../components/MealShiftConfigModal";
import ReservationModal from "../components/ReservationModal";
import OwnerMenuButton from "../components/OwnerMenuButton";
import BrandLogo from "../components/BrandLogo";
import { useCanonicalTables } from "../context/TableStateContext";
import TablePaymentSettlementModal from "../components/TablePaymentSettlementModal";
import ServerProfileView from "../components/ServerProfileView";
import { getTableId, isSameTable, formatTableDisplayLabel } from "../utils/tableIdentity";
import ServerNotificationsView from "../components/ServerNotificationsView";
import ServerHistoryView from "../components/ServerHistoryView";

const FALLBACK_IMAGE = "https://images.unsplash.com/photo-1546069901-ba9599a7e63c";

const formatMoney = (value) => {
    const amount = Number(value || 0);
    if (!Number.isFinite(amount)) return "₹0.00";
    return `₹${amount.toFixed(2)}`;
};

export const normalizeTableKey = (val) => {
    if (!val) return "";
    return String(val).trim().toLowerCase();
};

export const isGenuineFoodItem = (obj) => {
    if (!obj || typeof obj !== "object") return false;
    // An object cannot be an individual food item if it is an entire Order or KOT or Table
    if (obj.orderNo && !obj.kotItemId && (Array.isArray(obj.items) || !obj.itemName)) return false;
    if (obj.kotNo && !obj.kotItemId && (Array.isArray(obj.items) || !obj.itemName)) return false;
    if (obj.tableNumber || (obj.capacity !== undefined && obj.sectionName !== undefined)) return false;
    // It must have a valid non-empty item name
    const name = obj.itemName || obj.name;
    if (!name || typeof name !== "string" || !name.trim()) return false;
    // It must have a canonical KOTItem identifier
    const id = Number(obj.kotItemId || obj.id);
    if (!id) return false;
    return true;
};

export const ORDER_STATUS_CONFIG = {
    PLACED: {
        label: "PLACED",
        icon: "🔵",
        className: "bg-sky-500/10 text-sky-600 dark:text-sky-300 border-sky-500/30",
    },
    ACCEPTED: {
        label: "ACCEPTED",
        icon: "🟡",
        className: "bg-amber-500/10 text-amber-600 dark:text-amber-300 border-amber-500/30",
    },
    PREPARING: {
        label: "PREPARING",
        icon: "🟠",
        className: "bg-orange-500/10 text-orange-600 dark:text-orange-300 border-orange-500/30",
    },
    READY: {
        label: "READY",
        icon: "🟣",
        className: "bg-purple-500/10 text-purple-600 dark:text-purple-300 border-purple-500/30",
    },
    SERVED: {
        label: "SERVED",
        icon: "🟢",
        className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/30",
    },
    OUT_FOR_DELIVERY: {
        label: "OUT FOR DELIVERY",
        icon: "🚚",
        className: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border-indigo-500/30",
    },
    DELIVERED: {
        label: "DELIVERED",
        icon: "📦",
        className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/30",
    },
    PAYMENT_PENDING: {
        label: "PAYMENT_PENDING",
        icon: "💳",
        className: "bg-amber-500/10 text-amber-600 dark:text-amber-300 border-amber-500/30",
    },
    PAID: {
        label: "PAID",
        icon: "✅",
        className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/30",
    },
    SETTLED: {
        label: "SETTLED",
        icon: "✅",
        className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/30",
    },
    CANCELLED: {
        label: "CANCELLED",
        icon: "⚪",
        className: "bg-slate-500/10 text-slate-500 border-slate-500/30",
    },
};

export const isTablePaymentPending = (table) => {
    if (!table) return false;

    // A table that is explicitly AVAILABLE, not occupied, or has a CLOSED session cannot be PAYMENT_PENDING
    const tableStatus = String(table.status || "").toUpperCase();
    if (tableStatus === "AVAILABLE") return false;
    if (table.isOccupied === false) return false;
    if (table.session?.status === "CLOSED" || table.activeSession?.status === "CLOSED") return false;

    // Explicit payment pending statuses
    const activeStatus = String(resolveTableActiveOrderStatus(table) || "").toUpperCase();
    if (activeStatus === "PAYMENT_PENDING") return true;

    const rawActiveStatus = String(table.activeOrderStatus || table.orderStatus || "").toUpperCase();
    if (rawActiveStatus === "PAYMENT_PENDING" || rawActiveStatus === "BILLING") return true;

    if (tableStatus === "PAYMENT_PENDING" || tableStatus === "BILLING") return true;

    const sessionStatus = String(table.activeSession?.status || table.session?.status || "").toUpperCase();
    if (sessionStatus === "BILLING" || sessionStatus === "PAYMENT_PENDING") return true;

    const payStatus = String(table.paymentStatus || "").toUpperCase();
    if (payStatus === "PENDING" || payStatus === "PAYMENT_PENDING") return true;

    const activeOrders = Array.isArray(table.activeOrders) ? table.activeOrders : [];
    if (activeOrders.length > 0) {
        const hasUnpaid = activeOrders.some((o) => {
            const ps = String(o?.paymentStatus || "").toUpperCase();
            return ps !== "PAID" && ps !== "SUCCESS";
        });
        const hasServedOrDelivered = activeOrders.some((o) => {
            const st = String(o?.status || "").toUpperCase();
            return ["DELIVERED", "SERVED", "COMPLETED", "PAYMENT_PENDING"].includes(st);
        });
        if (hasUnpaid && hasServedOrDelivered) return true;
    }

    // Only inspect historical lastOrderStatus if table is actually occupied
    if (table.isOccupied && table.lastOrderStatus) {
        const lastSt = String(table.lastOrderStatus).toUpperCase();
        const lastPay = String(table.lastPaymentStatus || "").toUpperCase();
        if (["DELIVERED", "SERVED", "COMPLETED"].includes(lastSt) && lastPay !== "PAID" && lastPay !== "SUCCESS") {
            return true;
        }
    }

    return false;
};

export const resolveTableActiveOrderStatus = (table) => {
    if (!table) return null;

    const tableStatus = String(table.status || "").toUpperCase();
    if (tableStatus === "AVAILABLE") return null;
    if (table.isOccupied === false) return null;
    if (table.session?.status === "CLOSED" || table.activeSession?.status === "CLOSED") return null;

    if (table.activeOrderStatus) {
        return String(table.activeOrderStatus).toUpperCase();
    }
    if (table.orderStatus) {
        return String(table.orderStatus).toUpperCase();
    }

    const activeOrders = Array.isArray(table.activeOrders) ? table.activeOrders : [];
    if (activeOrders.length === 0) {
        if (table.isOccupied && table.lastOrderStatus) {
            const lastStatus = String(table.lastOrderStatus).toUpperCase();
            if (["DELIVERED", "SERVED", "COMPLETED", "PAYMENT_PENDING"].includes(lastStatus)) {
                const lastPay = String(table.lastPaymentStatus || "").toUpperCase();
                if (lastPay !== "PAID" && lastPay !== "SUCCESS") return "PAYMENT_PENDING";
                return "PAID";
            }
            return lastStatus;
        }
        return null;
    }

    // Canonical priority rule: In-flight kitchen action > Delivered > Paid
    if (activeOrders.some((o) => String(o?.status || "").toUpperCase() === "READY")) return "READY";
    if (activeOrders.some((o) => String(o?.status || "").toUpperCase() === "PREPARING")) return "PREPARING";
    if (activeOrders.some((o) => String(o?.status || "").toUpperCase() === "ACCEPTED")) return "ACCEPTED";
    if (activeOrders.some((o) => String(o?.status || "").toUpperCase() === "PLACED")) return "PLACED";

    const allDelivered = activeOrders.every((o) => {
        const s = String(o?.status || "").toUpperCase();
        return s === "DELIVERED" || s === "SERVED" || s === "COMPLETED";
    });

    if (allDelivered) {
        const anyUnpaid = activeOrders.some((o) => {
            const ps = String(o?.paymentStatus || "").toUpperCase();
            return ps !== "PAID" && ps !== "SUCCESS";
        });
        if (anyUnpaid) return "PAYMENT_PENDING";
        return "PAID";
    }

    if (activeOrders.some((o) => ["PAYMENT_PENDING", "BILLING"].includes(String(o?.status || "").toUpperCase()))) {
        return "PAYMENT_PENDING";
    }

    return String(activeOrders[activeOrders.length - 1]?.status || "").toUpperCase();
};

const globalHandledNotificationKeys = new Map();

export default function Server() {
    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams, setSearchParams] = useSearchParams();
    const { user, token, logout } = useAuth();
    const { socket } = useStaffSocket();

    const restaurantId = Number(
        user?.restaurantId ||
        user?.restaurant?.id ||
        user?.restaurant_id ||
        localStorage.getItem("restaurantId") ||
        localStorage.getItem("selectedRestaurantId") ||
        1
    );
    const restaurantName = String(user?.restaurant?.name || "Tiffzy Restaurant").trim();

    const { hasSteward, hasCleaner } = useStaffCapabilities(restaurantId);

    // Time ticker for local clock
    const [currentTime, setCurrentTime] = useState(new Date());
    useEffect(() => {
        const timer = setInterval(() => setCurrentTime(new Date()), 1000);
        return () => clearInterval(timer);
    }, []);

    // Active View Mode: "FLOOR_PLAN" | "ORDERING" | "PROFILE" | "NOTIFICATIONS" | "HISTORY"
    const getInitialViewMode = () => {
        if (location.pathname.endsWith("/history")) return "HISTORY";
        if (location.pathname.endsWith("/profile") || location.pathname.endsWith("/settings")) return "PROFILE";
        if (location.pathname.endsWith("/notifications")) return "NOTIFICATIONS";
        return "FLOOR_PLAN";
    };
    const [viewMode, setViewMode] = useState(getInitialViewMode);

    useEffect(() => {
        if (location.pathname.endsWith("/history")) {
            setViewMode("HISTORY");
        } else if (location.pathname.endsWith("/profile") || location.pathname.endsWith("/settings")) {
            setViewMode("PROFILE");
        } else if (location.pathname.endsWith("/notifications")) {
            setViewMode("NOTIFICATIONS");
        } else if (viewMode !== "ORDERING") {
            setViewMode("FLOOR_PLAN");
        }
    }, [location.pathname]);

    // Unread Notifications Badge
    const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);

    const fetchUnreadCount = useCallback(async () => {
        try {
            const res = await api.get("/api/notifications/unread-count");
            if (res.data?.success) {
                setUnreadNotificationCount(res.data.count || 0);
                return;
            }
        } catch {
            // fallback to alias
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

    // Meal Shift Selection: "BREAKFAST" | "LUNCH" | "DINNER"
    const [activeShift, setActiveShift] = useState("LUNCH");
    const [shiftConfig, setShiftConfig] = useState({
        breakfast: { start: "07:00", end: "11:30" },
        lunch: { start: "11:30", end: "16:00" },
        dinner: { start: "16:00", end: "23:00" },
    });

    // Group section & table filters: "ALL" | section name / table id
    const [activeSectionFilter, setActiveSectionFilter] = useState(() => {
        try {
            return sessionStorage.getItem(`server_section_filter_${restaurantId}`) || "ALL";
        } catch {
            return "ALL";
        }
    });
    const [selectedTableFilter, setSelectedTableFilter] = useState(() => {
        try {
            return sessionStorage.getItem(`server_table_filter_${restaurantId}`) || "ALL";
        } catch {
            return "ALL";
        }
    });
    const [searchQuery, setSearchQuery] = useState("");

    // Modal & Drawer States
    const [isWaitlistOpen, setIsWaitlistOpen] = useState(false);
    const [waitlistSummary, setWaitlistSummary] = useState({ waitingCount: 0 });

    const [blockModalTable, setBlockModalTable] = useState(null);
    const [settlementTable, setSettlementTable] = useState(null);
    const [isShiftConfigOpen, setIsShiftConfigOpen] = useState(false);
    const [isReservationModalOpen, setIsReservationModalOpen] = useState(false);
    const [editingReservation, setEditingReservation] = useState(null);
    const [isServiceQueueOpen, setIsServiceQueueOpen] = useState(false);
    const [serviceQueueTab, setServiceQueueTab] = useState("READY");
    const [deliveredDateFilter, setDeliveredDateFilter] = useState(DEFAULT_DELIVERED_DATE_FILTER);
    const serviceQueueTriggerRef = useRef(null);
    const serviceQueuePanelRef = useRef(null);

    const [isMealPeriodOpen, setIsMealPeriodOpen] = useState(false);
    const mealPeriodTriggerRef = useRef(null);
    const mealPeriodPanelRef = useRef(null);

    const TABLE_COLUMN_OPTIONS = [
        { key: "seats", label: "Seats" },
        { key: "section", label: "Section" },
        { key: "status", label: "Status" },
        { key: "orderDetails", label: "Order Details" },
        { key: "server", label: "Assigned Server" },
        { key: "actions", label: "Actions" },
    ];
    const [isColumnVisibilityOpen, setIsColumnVisibilityOpen] = useState(false);
    const [visibleColumns, setVisibleColumns] = useState({
        seats: true,
        section: true,
        status: true,
        orderDetails: true,
        server: true,
        actions: true,
    });
    const columnVisibilityTriggerRef = useRef(null);
    const columnVisibilityPanelRef = useRef(null);

    useEffect(() => {
        if (!isColumnVisibilityOpen) return undefined;
        const handleKeyDown = (e) => {
            if (e.key === "Escape") {
                setIsColumnVisibilityOpen(false);
            }
        };
        const handleMouseDown = (e) => {
            const target = e.target;
            if (
                columnVisibilityPanelRef.current?.contains(target) ||
                columnVisibilityTriggerRef.current?.contains(target)
            ) {
                return;
            }
            setIsColumnVisibilityOpen(false);
        };
        window.addEventListener("keydown", handleKeyDown);
        document.addEventListener("mousedown", handleMouseDown);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            document.removeEventListener("mousedown", handleMouseDown);
        };
    }, [isColumnVisibilityOpen]);

    useEffect(() => {
        if (!isMealPeriodOpen) return undefined;
        const handleKeyDown = (e) => {
            if (e.key === "Escape") {
                setIsMealPeriodOpen(false);
            }
        };
        const handleMouseDown = (e) => {
            const target = e.target;
            if (
                mealPeriodPanelRef.current?.contains(target) ||
                mealPeriodTriggerRef.current?.contains(target)
            ) {
                return;
            }
            setIsMealPeriodOpen(false);
        };
        window.addEventListener("keydown", handleKeyDown);
        document.addEventListener("mousedown", handleMouseDown);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            document.removeEventListener("mousedown", handleMouseDown);
        };
    }, [isMealPeriodOpen]);

    useEffect(() => {
        if (!isServiceQueueOpen) return undefined;
        const handleKeyDown = (e) => {
            if (e.key === "Escape") {
                setIsServiceQueueOpen(false);
            }
        };
        const handleMouseDown = (e) => {
            const target = e.target;
            if (
                serviceQueuePanelRef.current?.contains(target) ||
                serviceQueueTriggerRef.current?.contains(target)
            ) {
                return;
            }
            setIsServiceQueueOpen(false);
        };
        window.addEventListener("keydown", handleKeyDown);
        document.addEventListener("mousedown", handleMouseDown);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            document.removeEventListener("mousedown", handleMouseDown);
        };
    }, [isServiceQueueOpen]);

    // Ordering / Selected Table state
    const [selectedTable, setSelectedTable] = useState(null);
    const [cart, setCart] = useState({});
    const [activeCategory, setActiveCategory] = useState("ALL");
    const [customizingItem, setCustomizingItem] = useState(null);
    const [placingOrder, setPlacingOrder] = useState(false);
    const placingOrderRef = useRef(false);
    const [cancelOrderTarget, setCancelOrderTarget] = useState(null);
    const [cancelReasonPreset, setCancelReasonPreset] = useState("Mistakenly placed");
    const [cancelCustomReason, setCancelCustomReason] = useState("");
    const [cancellingOrder, setCancellingOrder] = useState(false);
    const [cancelError, setCancelError] = useState("");
    const [sessionCancelledOrdersByTable, setSessionCancelledOrdersByTable] = useState({});

    // Authoritative table state overrides driven by realtime events & immediate releases
    const [tableOverrides, setTableOverrides] = useState({});
    const tableReleasedTimestampsRef = useRef(new Map());

    const applyTableRelease = useCallback((target) => {
        if (!target) return;
        const targetId = target.tableId || target.id;
        const targetNo = target.tableNo || target.table_no;
        const now = Date.now();

        const idKey = targetId ? String(targetId) : null;
        const noKey = targetNo ? String(targetNo).trim().toLowerCase() : null;

        if (idKey) tableReleasedTimestampsRef.current.set(`id:${idKey}`, now);
        if (noKey) tableReleasedTimestampsRef.current.set(`no:${noKey}`, now);

        const releasePatch = {
            status: "AVAILABLE",
            isOccupied: false,
            activeOrderCount: 0,
            activeOrders: [],
            activeOrderStatus: null,
            paymentStatus: null,
            occupiedSince: null,
            assignedServer: null,
            assignedWaiterId: null,
            assignedWaiterName: null,
            session: { status: "CLOSED" },
            activeSession: null,
            lastOrderStatus: null,
            lastPaymentStatus: null,
            releasedAt: now,
        };

        setTableOverrides((prev) => {
            const next = { ...prev };
            if (idKey) next[idKey] = releasePatch;
            else if (noKey) next[noKey] = releasePatch;
            return next;
        });

        setSelectedTable((prev) => {
            if (!prev) return prev;
            const matchesPrev = targetId
                ? (Number(prev.id) === Number(targetId) || String(prev.id) === String(targetId))
                : (targetNo && String(prev.tableNo).trim().toLowerCase() === String(targetNo).trim().toLowerCase());
            if (matchesPrev) {
                return {
                    ...prev,
                    ...releasePatch,
                };
            }
            return prev;
        });
    }, []);

    // Canonical Global Table State
    const { tables: canonicalTables, refreshTables: refreshCanonicalTables } = useCanonicalTables();

    // Data fetching via useCachedGet
    const {
        data: tablesData,
        loading: tablesLoading,
        refresh: refreshTables,
    } = useCachedGet(restaurantId ? `/owner/${restaurantId}/tables` : "/owner/_/tables", {
        enabled: Boolean(restaurantId),
        ttlMs: 15_000,
        scope: `server-tables:${restaurantId}`,
    });

    const combinedRefreshTables = useCallback((opts) => {
        refreshTables?.(opts);
        refreshCanonicalTables?.(opts);
    }, [refreshTables, refreshCanonicalTables]);

    const { data: menuData, loading: menuLoading } = useCachedGet(
        restaurantId ? `/owner/${restaurantId}/menu` : "/owner/_/menu",
        {
            enabled: Boolean(restaurantId),
            ttlMs: 60_000,
            scope: `server-menu:${restaurantId}`,
        }
    );

    const { data: reservationsData, refresh: refreshReservations } = useCachedGet(
        restaurantId ? `/owner/${restaurantId}/reservations` : "/owner/_/reservations",
        {
            enabled: Boolean(restaurantId),
            ttlMs: 15_000,
            scope: `server-reservations:${restaurantId}`,
        }
    );

    const { data: liveOrdersData, refresh: refreshLiveOrders } = useCachedGet(
        restaurantId ? `/owner/${restaurantId}/orders` : "/owner/_/orders",
        {
            enabled: Boolean(restaurantId),
            ttlMs: 5_000,
            scope: `server-live-orders:${restaurantId}`,
        }
    );

    const { data: readyKotsData, refresh: refreshReadyKots } = useCachedGet(
        restaurantId ? `/owner/${restaurantId}/kots?scope=live` : null,
        {
            enabled: Boolean(restaurantId),
            ttlMs: 4_000,
            scope: `server-ready-kots:${restaurantId}`,
        }
    );

    const { data: readyRunnerData, refresh: refreshReadyRunnerData } = useCachedGet(
        restaurantId ? `/api/v1/staff/food-runner-items?restaurantId=${restaurantId}` : null,
        {
            enabled: Boolean(restaurantId),
            ttlMs: 3_000,
            scope: `server-ready-runner:${restaurantId}`,
        }
    );

    const serviceQueueUrl = useMemo(() => {
        if (!restaurantId) return null;
        const params = new URLSearchParams({
            restaurantId: String(restaurantId),
            deliveredRange: String(deliveredDateFilter?.range || "today"),
        });
        if (deliveredDateFilter?.range === "specific" && deliveredDateFilter?.date) {
            params.set("deliveredDate", deliveredDateFilter.date);
        }
        if (deliveredDateFilter?.range === "custom") {
            if (deliveredDateFilter.from) params.set("deliveredFrom", deliveredDateFilter.from);
            if (deliveredDateFilter.to) params.set("deliveredTo", deliveredDateFilter.to);
        }
        return `/api/v1/staff/kitchen-service-queue?${params.toString()}`;
    }, [restaurantId, deliveredDateFilter]);

    const { data: serviceQueueData, refresh: refreshServiceQueueData } = useCachedGet(
        serviceQueueUrl,
        {
            enabled: Boolean(restaurantId),
            ttlMs: 3_000,
            scope: `server-service-queue:${restaurantId}:${deliveredDateFilter?.range || "today"}:${deliveredDateFilter?.date || ""}:${deliveredDateFilter?.from || ""}:${deliveredDateFilter?.to || ""}`,
        }
    );

    const { data: kitchenConfigData, refresh: refreshKitchenConfig } = useCachedGet(
        restaurantId ? `/owner/${restaurantId}/kitchen/config` : "/owner/_/kitchen/config",
        {
            enabled: Boolean(restaurantId),
            ttlMs: 30_000,
            scope: `server-kitchen-config:${restaurantId}`,
        }
    );
    const [printServingModeOverride, setPrintServingModeOverride] = useState(null);
    const isPrintServingMode =
        printServingModeOverride !== null
            ? Boolean(printServingModeOverride)
            : Boolean(kitchenConfigData?.printServingMode);

    const [realtimeItemStatusOverrides, setRealtimeItemStatusOverrides] = useState({});
    const [bulkDeliveringTableIds, setBulkDeliveringTableIds] = useState({});

    const [distributingItemIds, setDistributingItemIds] = useState({});
    const [realtimeAddedReadyItems, setRealtimeAddedReadyItems] = useState([]);
    const [realtimeRemovedItemIds, setRealtimeRemovedItemIds] = useState(new Set());
    const [expandedTableId, setExpandedTableId] = useState(null);

    // Automatic Reconciliation: When canonical readyRunnerData refreshes from backend API,
    // reconcile realtimeAddedReadyItems and realtimeRemovedItemIds against database truth.
    useEffect(() => {
        if (readyRunnerData?.items && Array.isArray(readyRunnerData.items)) {
            const canonicalIds = new Set(readyRunnerData.items.map((it) => Number(it.kotItemId || it.id)));
            // 1. Remove items from realtimeAddedReadyItems that are now canonically in readyRunnerData
            setRealtimeAddedReadyItems((prev) => {
                const next = prev.filter((it) => !canonicalIds.has(Number(it.kotItemId || it.id)));
                return next.length === prev.length ? prev : next;
            });
            // 2. Prune realtimeRemovedItemIds for items that the database has confirmed are no longer ready
            setRealtimeRemovedItemIds((prev) => {
                if (prev.size === 0) return prev;
                let changed = false;
                const next = new Set(prev);
                prev.forEach((id) => {
                    if (!canonicalIds.has(id)) {
                        next.delete(id);
                        changed = true;
                    }
                });
                return changed ? next : prev;
            });
        }
    }, [readyRunnerData]);

    const tables = useMemo(() => {
        const rawTables = canonicalTables.length > 0
            ? canonicalTables
            : (!tablesData ? [] : Array.isArray(tablesData.tables) ? tablesData.tables : Array.isArray(tablesData) ? tablesData : []);
        if (!rawTables.length) return [];

        // Canonical Table Deduplication: Ensure each database table ID appears exactly once
        const seenIds = new Set();
        const uniqueRawTables = [];
        for (const t of rawTables) {
            const tid = t?.id ? Number(t.id) : null;
            if (tid) {
                if (seenIds.has(tid)) continue;
                seenIds.add(tid);
            }
            uniqueRawTables.push(t);
        }

        return uniqueRawTables.map((t) => {
            const idKey = t.id ? String(t.id) : null;
            const noKey = t.tableNo ? String(t.tableNo).trim().toLowerCase() : null;
            const override = (idKey && tableOverrides[idKey]) ? tableOverrides[idKey] : (!idKey && noKey && tableOverrides[noKey] ? tableOverrides[noKey] : null);

            if (override) {
                // Stale HTTP response rejection:
                // Only allow HTTP response to supersede if it has a newer active session opened strictly AFTER the release timestamp
                const incomingOpenedAt = t.activeSession?.openedAt || t.session?.openedAt || t.occupiedSince;
                const isNewerSession = incomingOpenedAt && new Date(incomingOpenedAt).getTime() > override.releasedAt;

                if (!isNewerSession) {
                    return {
                        ...t,
                        ...override,
                    };
                }
            }

            // Check for strict sanitation DIRTY state
            const isDirty = t.cleaningStatus === "DIRTY" || t.status === "DIRTY";
            if (isDirty) {
                return {
                    ...t,
                    status: "DIRTY",
                    cleaningStatus: "DIRTY",
                    isOccupied: false,
                    activeOrderCount: 0,
                    activeOrders: [],
                    activeOrderStatus: null,
                    paymentStatus: null,
                    occupiedSince: null,
                    session: { status: "CLOSED" },
                    activeSession: null,
                };
            }

            // Active in-flight orders or active session ALWAYS mean OCCUPIED
            const hasActiveOrders = Array.isArray(t.activeOrders) && t.activeOrders.length > 0;
            const hasActiveSession = Boolean(
                (t.activeSession && !["CLOSED", "CANCELLED"].includes(String(t.activeSession.status).toUpperCase())) ||
                (t.session && !["CLOSED", "CANCELLED"].includes(String(t.session.status).toUpperCase()))
            );

            // A table is ONLY explicitly free if it has NO active orders and NO active session
            const isExplicitlyFree = !hasActiveOrders && !hasActiveSession && (
                t.status === "AVAILABLE" ||
                t.isOccupied === false ||
                t.session?.status === "CLOSED" ||
                t.activeSession?.status === "CLOSED"
            );
            if (isExplicitlyFree) {
                return {
                    ...t,
                    status: "AVAILABLE",
                    cleaningStatus: "CLEAN",
                    isOccupied: false,
                    activeOrderCount: 0,
                    activeOrders: [],
                    activeOrderStatus: null,
                    paymentStatus: null,
                    occupiedSince: null,
                    assignedServer: t.assignedServer || t.assignedWaiterName || null,
                    assignedWaiterId: t.assignedWaiterId || null,
                    assignedWaiterName: t.assignedWaiterName || null,
                    session: { status: "CLOSED" },
                    activeSession: null,
                    lastOrderStatus: null,
                    lastPaymentStatus: null,
                };
            }

            if (Array.isArray(t.activeOrders)) {
                const seenOids = new Set();
                const uniqueOrders = [];
                for (const ord of t.activeOrders) {
                    if (String(ord?.status || "").toUpperCase() === "CANCELLED") continue;
                    const oid = ord?.id ? Number(ord.id) : null;
                    if (oid) {
                        if (seenOids.has(oid)) continue;
                        seenOids.add(oid);
                    }
                    uniqueOrders.push(ord);
                }
                return {
                    ...t,
                    activeOrders: uniqueOrders,
                    activeOrderCount: uniqueOrders.length,
                };
            }

            return t;
        });
    }, [tablesData, tableOverrides, canonicalTables]);

    // Authoritative per-table active kitchen/order items (excludes delivered/cancelled, no duplicates)
    const activeItemsByTable = useMemo(() => {
        const map = new Map();
        const queueItems = Array.isArray(serviceQueueData?.allItems) ? serviceQueueData.allItems : [];
        const isTerminalItem = (st) => ["SERVED", "DELIVERED", "CANCELLED"].includes(String(st || "").toUpperCase());
        const isTerminalOrder = (st) => ["DELIVERED", "COMPLETED", "CANCELLED"].includes(String(st || "").toUpperCase());

        tables.forEach((t) => {
            const tid = Number(t.id);
            const tNo = String(t.tableNo || "").trim().toLowerCase();
            const tableOrderIds = new Set(
                (Array.isArray(t.activeOrders) ? t.activeOrders : []).map((o) => Number(o.id)).filter(Boolean)
            );
            const defaultServer = t.assignedWaiterName || t.activeSession?.waiterName || null;

            const seenKotItemIds = new Set();
            const coveredOrderItemIds = new Set();
            const items = [];

            for (const qItem of queueItems) {
                const qTid = qItem.tableId ? Number(qItem.tableId) : null;
                const qOrderId = qItem.orderId ? Number(qItem.orderId) : null;
                const qTno = String(qItem.tableNo || "").trim().toLowerCase();

                const matchesTable =
                    (qTid && qTid === tid) ||
                    (!qTid && qOrderId && tableOrderIds.has(qOrderId)) ||
                    (!qTid && !qOrderId && tNo && qTno === tNo);

                if (!matchesTable) continue;

                // Track orderItemId even for terminal (SERVED/DELIVERED/CANCELLED) items
                // so the order.items fallback does not re-add already-delivered items.
                if (qItem.orderItemId) coveredOrderItemIds.add(Number(qItem.orderItemId));

                const kotItemKey = Number(qItem.kotItemId || qItem.id);
                if (kotItemKey && seenKotItemIds.has(kotItemKey)) continue;

                const rawStatusUpper = String(
                    (kotItemKey && realtimeItemStatusOverrides[kotItemKey]?.status) || qItem.status || ""
                ).toUpperCase();
                if (rawStatusUpper === "CANCELLED") continue;
                if (isTerminalOrder(qItem.kot?.order?.status)) continue;
                if (kotItemKey) seenKotItemIds.add(kotItemKey);

                const isDelivered = rawStatusUpper === "SERVED" || rawStatusUpper === "DELIVERED";
                const resolvedKitchenStatus = isDelivered
                    ? "DELIVERED"
                    : String((kotItemKey && realtimeItemStatusOverrides[kotItemKey]?.status) || qItem.kitchenStatus || qItem.status || "PENDING").toUpperCase();
                const resolvedDeliveryStatus = isDelivered
                    ? "DELIVERED"
                    : resolvedKitchenStatus === "READY"
                        ? "READY_TO_SERVE"
                        : resolvedKitchenStatus === "OUT_FOR_SERVICE"
                            ? "OUT_FOR_SERVICE"
                            : (realtimeItemStatusOverrides[kotItemKey]?.deliveryStatus || qItem.deliveryStatus || "IN_KITCHEN");
                items.push({
                    key: `kot-${kotItemKey || items.length}`,
                    id: kotItemKey || null,
                    kotItemId: kotItemKey || null,
                    kotId: qItem.kotId || null,
                    orderId: qItem.orderId || null,
                    tableNo: qItem.tableNo || t.tableNo || null,
                    name: qItem.itemName || qItem.name || "Item",
                    itemName: qItem.itemName || qItem.name || "Item",
                    qty: Number(qItem.qty || qItem.quantity || 1),
                    orderNo: qItem.orderNo || (qItem.orderId ? `#${qItem.orderId}` : "—"),
                    kotNo: qItem.kotNo || (qItem.kotId ? `KOT-${qItem.kotId}` : "—"),
                    prepStatus: resolvedKitchenStatus,
                    printStatus: qItem.printStatus || (qItem.printed ? "PRINTED" : null),
                    deliveryStatus: resolvedDeliveryStatus,
                    isDelivered,
                    assignedServer: qItem.waiterName || defaultServer,
                    variantName: qItem.variantName || null,
                    notes: qItem.notes || null,
                });
            }

            if (Array.isArray(t.activeOrders)) {
                for (const ord of t.activeOrders) {
                    if (isTerminalOrder(ord.status)) continue;
                    const ordItems = Array.isArray(ord.items) ? ord.items : [];
                    for (const oi of ordItems) {
                        if (oi.id && coveredOrderItemIds.has(Number(oi.id))) continue;
                        if (isTerminalItem(oi.status)) continue;
                        items.push({
                            key: `oi-${oi.id || `${ord.id}-${items.length}`}`,
                            itemName: oi.itemName || oi.name || "Item",
                            qty: Number(oi.qty || oi.quantity || 1),
                            orderNo: ord.orderNo || `#${ord.id}`,
                            kotNo: "—",
                            prepStatus: String(oi.status || ord.status || "PLACED").toUpperCase(),
                            printStatus: null,
                            deliveryStatus: "IN_KITCHEN",
                            assignedServer: defaultServer,
                            variantName: oi.variantName || null,
                            notes: oi.notes || null,
                        });
                    }
                }
            }

            map.set(tid, items);
        });

        return map;
    }, [tables, serviceQueueData?.allItems, realtimeItemStatusOverrides]);

    const menuItems = useMemo(() => {
        if (!menuData) return [];
        return Array.isArray(menuData.items) ? menuData.items : Array.isArray(menuData) ? menuData : [];
    }, [menuData]);

    const reservations = useMemo(() => {
        if (!reservationsData) return [];
        return Array.isArray(reservationsData.reservations) ? reservationsData.reservations : [];
    }, [reservationsData]);

    // Unified Authoritative Item-Level Queue of Ready Items to Distribute (from KOTItems)
    const readyItemsToDistribute = useMemo(() => {
        const list = [];
        const seenItemIds = new Set();

        // 1. Primary Source of Truth: Canonical food runner / ready distribution items from backend
        const rawRunner = Array.isArray(readyRunnerData?.items) ? readyRunnerData.items : [];
        const runnerItems = rawRunner
            .concat(realtimeAddedReadyItems)
            .filter((it) => {
                if (!isGenuineFoodItem(it)) return false;
                // Tenant isolation: if restaurantId is provided, item must belong to this restaurant
                if (restaurantId && it.restaurantId && Number(it.restaurantId) !== Number(restaurantId)) {
                    return false;
                }
                const itemId = Number(it.kotItemId || it.id);
                if (!itemId) return false;
                if (realtimeRemovedItemIds.has(itemId)) return false;
                return true;
            });

        runnerItems.forEach((it) => {
            const itemId = Number(it.kotItemId || it.id);
            if (!itemId || seenItemIds.has(itemId)) return;
            seenItemIds.add(itemId);

            const itemName = String(it.itemName || it.name || "").trim();
            if (!itemName) return; // Strict guard: Never display an item without a product name

            list.push({
                key: `ready-kotitem-${itemId}`,
                id: itemId, // Canonical KOTItem.id
                kotItemId: itemId,
                orderItemId: it.orderItemId || null,
                orderId: it.orderId || it.kot?.orderId || null,
                kotId: it.kotId || it.kot?.id || null,
                tableId: it.tableId ? Number(it.tableId) : (it.kot?.tableId ? Number(it.kot.tableId) : (it.kot?.order?.tableId ? Number(it.kot.order.tableId) : null)),
                restaurantId: it.restaurantId || restaurantId,
                type: "KOT_ITEM",
                kotNo: it.kotNo || it.kot?.kotNo || "",
                orderNo: it.orderNo || it.kot?.order?.orderNo || "",
                tableNo: String(it.tableNo || it.kot?.tableNo || it.kot?.order?.tableNo || "N/A").trim(),
                waiterName: it.waiterName || it.kot?.waiterName || it.kot?.order?.assignedWaiterName || it.kot?.order?.customerName || null,
                stationName: it.stationName || it.kot?.stationName || "Kitchen",
                readyAt: it.readyAt || it.createdAt,
                name: itemName,
                itemName: itemName,
                qty: it.qty || it.quantity || 1,
                variantName: it.variantName || null,
                notes: it.notes || null,
                preparedByName: it.preparedByName || null,
                status: "READY",
                itemsList: [
                    {
                        id: itemId,
                        orderItemId: it.orderItemId || null,
                        name: itemName,
                        itemName: itemName,
                        qty: it.qty || it.quantity || 1,
                        notes: it.notes || null,
                        status: "READY",
                    },
                ],
            });
        });

        // 2. Compatibility Fallback: If runner items endpoint is empty and no realtime items exist
        if (list.length === 0) {
            const rawKots = Array.isArray(readyKotsData?.kots) ? readyKotsData.kots : Array.isArray(readyKotsData) ? readyKotsData : [];
            rawKots.forEach((kot) => {
                if (restaurantId && kot.restaurantId && Number(kot.restaurantId) !== Number(restaurantId)) {
                    return;
                }
                const kotStatus = String(kot.status || "").toUpperCase();
                const rawItems = Array.isArray(kot.items) ? kot.items : [];
                const isKotReady = kotStatus === "READY";
                const readyItemsInKot = rawItems.filter((it) => String(it.status || "").toUpperCase() === "READY");
                const itemsToInclude = isKotReady ? (readyItemsInKot.length > 0 ? readyItemsInKot : rawItems) : readyItemsInKot;

                const validItems = itemsToInclude.filter((it) => isGenuineFoodItem(it));
                if (validItems.length > 0) {
                    list.push({
                        key: `ready-kot-${kot.id}`,
                        id: kot.id,
                        kotId: kot.id,
                        orderId: kot.orderId,
                        tableId: kot.tableId ? Number(kot.tableId) : (kot.order?.tableId ? Number(kot.order.tableId) : (kot.tableSession?.tableId ? Number(kot.tableSession.tableId) : null)),
                        type: "KOT",
                        kotNo: kot.kotNo || "",
                        orderNo: kot.order?.orderNo || "",
                        tableNo: String(kot.tableNo || kot.order?.tableNo || "N/A").trim(),
                        waiterName: kot.waiterName || kot.order?.customerName || null,
                        stationName: kot.stationName || "Kitchen",
                        readyAt: kot.updatedAt || kot.createdAt,
                        itemsList: validItems.map((it) => ({
                            id: it.id,
                            name: it.itemName || it.name,
                            itemName: it.itemName || it.name,
                            qty: it.qty || it.quantity || 1,
                            notes: it.notes,
                            status: "READY",
                        })),
                    });
                }
            });
        }

        return list;
    }, [readyRunnerData, readyKotsData, restaurantId, realtimeAddedReadyItems, realtimeRemovedItemIds]);

    // Map table identity (canonical tableId, exact tableNo, and lowercased tableNo) to count of ready items waiting for pickup
    const readyItemsByTable = useMemo(() => {
        const map = new Map();
        readyItemsToDistribute.forEach((item) => {
            if (item.tableId) {
                const tid = Number(item.tableId);
                map.set(tid, (map.get(tid) || 0) + 1);
            }
            const raw = String(item.tableNo || "").trim();
            if (!raw || raw === "N/A") return;
            const keysToIncrement = new Set([raw, raw.toLowerCase()]);
            // Only add normalized key if no canonical tableId is available, to avoid fuzzy cross-table collision
            if (!item.tableId) {
                const norm = normalizeTableKey(raw);
                if (norm) keysToIncrement.add(norm);
            }
            keysToIncrement.forEach((k) => {
                map.set(k, (map.get(k) || 0) + 1);
            });
        });
        return map;
    }, [readyItemsToDistribute]);

    const readyOrders = useMemo(() => {
        if (!liveOrdersData) return [];
        const raw = Array.isArray(liveOrdersData.orders) ? liveOrdersData.orders : Array.isArray(liveOrdersData) ? liveOrdersData : [];
        return raw.filter((o) => String(o.status || "").toUpperCase() === "READY");
    }, [liveOrdersData]);

    // Compute unique sections
    const sections = useMemo(() => {
        const set = new Set(["ALL"]);
        tables.forEach((t) => {
            const sec = String(t.section || "Location not configured").trim();
            if (sec) set.add(sec);
        });
        return Array.from(set);
    }, [tables]);

    const handledNotificationIdsRef = useRef(new Map());
    const callbacksRef = useRef({
        refreshTables: combinedRefreshTables,
        refreshReservations,
        refreshLiveOrders,
        refreshReadyKots,
        refreshReadyRunnerData,
        fetchUnreadCount,
        handleViewAssignedTable: null,
        user,
        applyTableRelease,
    });
    useEffect(() => {
        callbacksRef.current = {
            refreshTables: combinedRefreshTables,
            refreshReservations,
            refreshLiveOrders,
            refreshReadyKots,
            refreshReadyRunnerData,
            refreshServiceQueueData,
            refreshKitchenConfig,
            fetchUnreadCount,
            handleViewAssignedTable,
            user,
            applyTableRelease,
        };
    });

    // Socket real-time updates & Ready Order alerts
    useEffect(() => {
        if (!socket) return;
        const handleRealtimeUpdate = (data) => {
            callbacksRef.current.refreshServiceQueueData?.({ force: true });
            const isReleaseEvent =
                data &&
                (data.status === "AVAILABLE" ||
                    data.isOccupied === false ||
                    data.status === "CLOSED" ||
                    data.session?.status === "CLOSED" ||
                    data.activeSession?.status === "CLOSED" ||
                    (data.status === "PAID" && (data.tableId || data.tableNo)));

            if (isReleaseEvent) {
                callbacksRef.current.applyTableRelease?.(data);
            }

            callbacksRef.current.refreshTables?.({ force: true });
            callbacksRef.current.refreshReservations?.({ force: true });
            callbacksRef.current.refreshLiveOrders?.({ force: true });
            callbacksRef.current.refreshReadyKots?.({ force: true });
            callbacksRef.current.refreshReadyRunnerData?.({ force: true });
            callbacksRef.current.refreshServiceQueueData?.({ force: true });

            // Tenant isolation: Ignore events explicitly destined for a different restaurant
            if (restaurantId && data?.restaurantId && Number(data.restaurantId) !== Number(restaurantId)) {
                return;
            }

            // 1. Instant Realtime Ready-Item Queue Synchronization
            // Extract genuine ready food items (never whole Order, never whole KOT, never Table)
            const incomingReadyItems = [];
            if (data?.item && isGenuineFoodItem(data.item) && (data.item.status === "READY" || data.action === "READY")) {
                incomingReadyItems.push({
                    ...data.item,
                    tableNo: data.item.tableNo || data.tableNo || data.kot?.tableNo || data.order?.tableNo,
                    tableId: data.item.tableId || data.tableId || data.kot?.tableId || data.order?.tableId,
                    kotNo: data.item.kotNo || data.kot?.kotNo,
                    orderNo: data.item.orderNo || data.order?.orderNo || data.kot?.order?.orderNo,
                    restaurantId: data.item.restaurantId || data.restaurantId || restaurantId,
                });
            } else if (isGenuineFoodItem(data) && (data.status === "READY" || data.action === "READY")) {
                incomingReadyItems.push({
                    ...data,
                    restaurantId: data.restaurantId || restaurantId,
                });
            } else if (data?.kotNo && Array.isArray(data.items) && (data.status === "READY" || data.action === "READY")) {
                // If whole KOT is marked READY, add its genuine items
                data.items.forEach((it) => {
                    if (isGenuineFoodItem(it) && it.status !== "CANCELLED") {
                        incomingReadyItems.push({
                            ...it,
                            tableNo: it.tableNo || data.tableNo,
                            tableId: it.tableId || data.tableId,
                            kotNo: it.kotNo || data.kotNo,
                            kotId: it.kotId || data.id,
                            restaurantId: it.restaurantId || data.restaurantId || restaurantId,
                            status: "READY",
                        });
                    }
                });
            }

            if (incomingReadyItems.length > 0) {
                setRealtimeRemovedItemIds((prev) => {
                    const next = new Set(prev);
                    let changed = false;
                    incomingReadyItems.forEach((it) => {
                        const id = Number(it.kotItemId || it.id);
                        if (next.has(id)) {
                            next.delete(id);
                            changed = true;
                        }
                    });
                    return changed ? next : prev;
                });

                setRealtimeAddedReadyItems((prev) => {
                    const existingIds = new Set(prev.map((it) => Number(it.kotItemId || it.id)));
                    const toAdd = incomingReadyItems.filter((it) => {
                        const id = Number(it.kotItemId || it.id);
                        return id && !existingIds.has(id);
                    });
                    if (toAdd.length === 0) return prev;
                    return [...prev, ...toAdd];
                });
            }

            // 2. Instant Realtime Delivery / Served Queue Pruning
            const isDeliveredEvent =
                data?.status === "SERVED" ||
                data?.status === "DELIVERED" ||
                data?.action === "SERVED" ||
                data?.action === "DELIVERED" ||
                data?.item?.status === "SERVED" ||
                data?.item?.status === "DELIVERED" ||
                Boolean(data?.deliveredBy);

            const deliveredItemIds = new Set();
            if (isDeliveredEvent) {
                if (data?.itemId) deliveredItemIds.add(Number(data.itemId));
                if (data?.kotItemId) deliveredItemIds.add(Number(data.kotItemId));
                if (Array.isArray(data?.deliveredItemIds)) {
                    data.deliveredItemIds.forEach((id) => {
                        if (id) deliveredItemIds.add(Number(id));
                    });
                }
                if (data?.item && isGenuineFoodItem(data.item)) {
                    deliveredItemIds.add(Number(data.item.kotItemId || data.item.id));
                }
                if (isGenuineFoodItem(data)) {
                    deliveredItemIds.add(Number(data.kotItemId || data.id));
                }
            }

            // Whole KOT served/delivered: remove all items of this KOT
            if ((data?.kotNo || data?.kotId) && (data.status === "SERVED" || data.status === "DELIVERED")) {
                const targetKotId = Number(data.id || data.kotId);
                if (Array.isArray(data.items)) {
                    data.items.forEach((it) => {
                        const id = Number(it.kotItemId || it.id);
                        if (id) deliveredItemIds.add(id);
                    });
                }
                setRealtimeAddedReadyItems((prev) => prev.filter((it) => Number(it.kotId || it.kot?.id) !== targetKotId));
            }

            // Whole Order delivered: remove all items of this Order
            if (data?.orderNo && (data.status === "SERVED" || data.status === "DELIVERED")) {
                const targetOrderId = Number(data.id || data.orderId);
                setRealtimeAddedReadyItems((prev) => prev.filter((it) => Number(it.orderId || it.kot?.orderId) !== targetOrderId));
            }

            if (deliveredItemIds.size > 0) {
                setRealtimeRemovedItemIds((prev) => {
                    const next = new Set(prev);
                    deliveredItemIds.forEach((id) => next.add(id));
                    return next;
                });
                setRealtimeAddedReadyItems((prev) => prev.filter((it) => !deliveredItemIds.has(Number(it.kotItemId || it.id))));
                setRealtimeItemStatusOverrides((prev) => {
                    const next = { ...prev };
                    deliveredItemIds.forEach((id) => {
                        next[id] = { status: "SERVED", deliveryStatus: "DELIVERED" };
                    });
                    return next;
                });
            } else {
                const targetItemId = Number(data?.itemId || data?.kotItemId || data?.item?.kotItemId || data?.item?.id || 0);
                const nextItemSt = String(data?.status || data?.item?.status || "").toUpperCase();
                if (targetItemId && nextItemSt) {
                    setRealtimeItemStatusOverrides((prev) => ({
                        ...prev,
                        [targetItemId]: {
                            status: nextItemSt,
                            deliveryStatus:
                                nextItemSt === "READY"
                                    ? "READY_TO_SERVE"
                                    : nextItemSt === "OUT_FOR_SERVICE"
                                      ? "OUT_FOR_SERVICE"
                                      : nextItemSt === "SERVED" || nextItemSt === "DELIVERED"
                                        ? "DELIVERED"
                                        : "IN_KITCHEN",
                        },
                    }));
                }
            }

            if (data?.tableId) {
                setSelectedTable((prev) => {
                    if (!prev || Number(prev.id) !== Number(data.tableId)) {
                        return prev;
                    }
                    if (isReleaseEvent) {
                        return {
                            ...prev,
                            status: "AVAILABLE",
                            isOccupied: false,
                            activeOrderCount: 0,
                            activeOrders: [],
                            activeOrderStatus: null,
                            paymentStatus: null,
                            assignedWaiterId: null,
                            assignedWaiterName: null,
                            assignedServer: null,
                            occupiedSince: null,
                            session: { status: "CLOSED" },
                            activeSession: null,
                        };
                    }
                    return {
                        ...prev,
                        assignedWaiterId: data.assignedWaiterId !== undefined ? data.assignedWaiterId : prev.assignedWaiterId,
                        assignedWaiterName: data.assignedWaiterName !== undefined ? data.assignedWaiterName : prev.assignedWaiterName,
                    };
                });
            }

            const status = String(data?.status || data?.kot?.status || "").toUpperCase();
            if (status === "READY") {
                playNotificationSound();
                const tableNum = data?.tableNo || data?.kot?.tableNo || data?.order?.tableNo;
                const orderNum = data?.orderNo || data?.kot?.kotNo || data?.order?.orderNo;
                showToast({
                    title: "🔔 Food Ready to Distribute!",
                    message: `${tableNum ? `Table ${tableNum}: ` : ""}${orderNum ? `Ticket #${orderNum}` : "Items"} ready at kitchen pass!`,
                    variant: "success",
                });
            }
        };

        const handleNewNotification = (notif) => {
            if (!notif) return;

            // Defense in depth: Verify recipient if specified in notification payload
            const currentUid = Number(callbacksRef.current.user?.id || callbacksRef.current.user?.userId || 0);
            if (notif.recipientType === "USER" && notif.recipientId) {
                const targetUid = Number(notif.recipientId);
                if (targetUid && currentUid && targetUid !== currentUid) {
                    return;
                }
            } else if (notif.data?.waiterId) {
                const targetUid = Number(notif.data.waiterId);
                if (targetUid && currentUid && targetUid !== currentUid) {
                    return;
                }
            }

            // Defensive deduplication using stable identifier (id or idempotencyKey or table+action)
            const notifKey = notif.id
                ? `id:${notif.id}`
                : (notif.idempotencyKey || notif.data?.idempotencyKey)
                    ? `idem:${notif.idempotencyKey || notif.data?.idempotencyKey}`
                    : (notif.tableId || notif.data?.tableId) && (notif.data?.action || notif.notificationType)
                        ? `table:${notif.tableId || notif.data?.tableId}:${notif.data?.action || notif.notificationType}`
                        : null;

            if (notifKey) {
                const now = Date.now();
                const lastSeen = handledNotificationIdsRef.current.get(notifKey) || globalHandledNotificationKeys.get(notifKey);

                // Periodic eviction of IDs older than 30s to keep map bounded
                if (handledNotificationIdsRef.current.size > 100) {
                    for (const [k, timestamp] of handledNotificationIdsRef.current.entries()) {
                        if (now - timestamp > 30000) {
                            handledNotificationIdsRef.current.delete(k);
                        }
                    }
                }
                if (globalHandledNotificationKeys.size > 100) {
                    for (const [k, timestamp] of globalHandledNotificationKeys.entries()) {
                        if (now - timestamp > 30000) {
                            globalHandledNotificationKeys.delete(k);
                        }
                    }
                }

                if (lastSeen && now - lastSeen < 10000) {
                    // Duplicate event arriving within 10s dedupe window; suppress duplicate toast/sound/count
                    return;
                }
                handledNotificationIdsRef.current.set(notifKey, now);
                globalHandledNotificationKeys.set(notifKey, now);
            }

            callbacksRef.current.fetchUnreadCount?.();
            const typeUpper = String(notif?.notificationType || notif?.type || "").toUpperCase();
            const isAssigned = typeUpper === "TABLE_ASSIGNMENT" || notif?.data?.action === "ASSIGNED" || notif?.data?.action === "REASSIGNED";
            const isUnassigned = typeUpper === "TABLE_UNASSIGNED" || notif?.data?.action === "UNASSIGNED";
            const isKotSent = typeUpper === "KOT_SENT" || typeUpper === "ORDER_PLACED" || notif?.data?.action === "KOT_SENT" || notif?.data?.action === "ORDER_PLACED" || String(notif?.title || "").toLowerCase().includes("kitchen");
            const isDelivered = typeUpper === "ORDER_DELIVERED" || notif?.data?.action === "DELIVERED";

            if (isAssigned || isUnassigned || isKotSent || isDelivered) {
                playNotificationSound();
                const targetTableNo = notif.tableNo || notif.data?.tableNo || "";
                const targetTableId = notif.tableId || notif.data?.tableId || null;

                const toastTitle = notif.title || (
                    isAssigned
                        ? (targetTableNo ? `📋 Table Assigned — Table ${targetTableNo}` : "📋 Table Assigned")
                        : isKotSent
                            ? (targetTableNo ? `🍳 Order Sent to Kitchen — Table ${targetTableNo}` : "🍳 Order Sent to Kitchen")
                            : isDelivered
                                ? (targetTableNo ? `🍽️ Food Delivered — Table ${targetTableNo}` : "🍽️ Food Delivered")
                                : "Table Unassigned"
                );

                const toastMessage = notif.message || (
                    isAssigned
                        ? (targetTableNo ? `Table ${targetTableNo} has been assigned to you. Please check/attend Table ${targetTableNo}.` : "A table has been assigned to you.")
                        : isKotSent
                            ? (targetTableNo ? `Order sent to kitchen for Table ${targetTableNo}` : "Order sent to kitchen")
                            : isDelivered
                                ? (targetTableNo ? `Food delivered to Table ${targetTableNo}.` : "Food delivered.")
                                : (targetTableNo ? `Table ${targetTableNo} assignment updated.` : "Table assignment updated.")
                );

                showToast({
                    title: toastTitle,
                    message: toastMessage,
                    variant: (isAssigned || isKotSent || isDelivered) ? "success" : "info",
                    actionLabel: (isAssigned || isKotSent || isDelivered) && (targetTableNo || targetTableId) ? "View Table" : undefined,
                    durationMs: (isAssigned || isKotSent || isDelivered) ? 8000 : 4000,
                    onAction: (isAssigned || isKotSent || isDelivered) && (targetTableNo || targetTableId) ? () => {
                        callbacksRef.current.handleViewAssignedTable?.(targetTableNo, targetTableId);
                    } : undefined,
                });
                callbacksRef.current.refreshTables?.({ force: true });
                if (isDelivered || isKotSent) {
                    callbacksRef.current.refreshLiveOrders?.({ force: true });
                    callbacksRef.current.refreshReadyKots?.({ force: true });
                    callbacksRef.current.refreshReadyRunnerData?.({ force: true });
                }
            }
        };

        const handleConnect = () => {
            setRealtimeAddedReadyItems([]);
            setRealtimeRemovedItemIds(new Set());
            callbacksRef.current.refreshTables?.({ force: true });
            callbacksRef.current.refreshLiveOrders?.({ force: true });
            callbacksRef.current.refreshReadyKots?.({ force: true });
            callbacksRef.current.refreshReadyRunnerData?.({ force: true });
            callbacksRef.current.refreshServiceQueueData?.({ force: true });
            callbacksRef.current.refreshServiceQueueData?.({ force: true });
        };

        const handleKitchenConfigUpdated = (cfg) => {
            if (typeof cfg?.printServingMode === "boolean") {
                setPrintServingModeOverride(cfg.printServingMode);
            }
            callbacksRef.current.refreshKitchenConfig?.({ force: true });
        };

        socket.on("connect", handleConnect);
        socket.on("kitchen:config_updated", handleKitchenConfigUpdated);
        socket.on("table:updated", handleRealtimeUpdate);
        socket.on("table.status.updated", handleRealtimeUpdate);
        socket.on("table:waiter_assigned", handleRealtimeUpdate);
        socket.on("table:session_updated", handleRealtimeUpdate);
        socket.on("reservation:updated", handleRealtimeUpdate);
        socket.on("waitlist:updated", handleRealtimeUpdate);
        socket.on("kot:created", handleRealtimeUpdate);
        socket.on("kot_created", handleRealtimeUpdate);
        socket.on("kot:printed", handleRealtimeUpdate);
        socket.on("kot:print_failed", handleRealtimeUpdate);
        socket.on("kot:updated", handleRealtimeUpdate);
        socket.on("kot:status_updated", handleRealtimeUpdate);
        socket.on("kot:item_updated", handleRealtimeUpdate);
        socket.on("kitchen:item_ready", handleRealtimeUpdate);
        socket.on("kitchen.item.ready", handleRealtimeUpdate);
        socket.on("kitchen.item.preparing", handleRealtimeUpdate);
        socket.on("kitchen:item_served", handleRealtimeUpdate);
        socket.on("server.item.picked_up", handleRealtimeUpdate);
        socket.on("server.item.delivered", handleRealtimeUpdate);
        socket.on("food:delivered", handleRealtimeUpdate);
        socket.on("kitchen:item_status_updated", handleRealtimeUpdate);
        socket.on("order:updated", handleRealtimeUpdate);
        socket.on("order:cancelled", handleRealtimeUpdate);
        socket.on("kot:cancelled", handleRealtimeUpdate);
        socket.on("order:status_updated", handleRealtimeUpdate);
        socket.on("order.status.updated", handleRealtimeUpdate);
        socket.on("order:created", handleRealtimeUpdate);
        socket.on("order_created", handleRealtimeUpdate);
        socket.on("payment:updated", handleRealtimeUpdate);
        socket.on("new_order", handleRealtimeUpdate);
        socket.on("notification:new", handleNewNotification);

        return () => {
            socket.off("connect", handleConnect);
            socket.off("kitchen:config_updated", handleKitchenConfigUpdated);
            socket.off("table:updated", handleRealtimeUpdate);
            socket.off("table.status.updated", handleRealtimeUpdate);
            socket.off("table:waiter_assigned", handleRealtimeUpdate);
            socket.off("table:session_updated", handleRealtimeUpdate);
            socket.off("reservation:updated", handleRealtimeUpdate);
            socket.off("waitlist:updated", handleRealtimeUpdate);
            socket.off("kot:created", handleRealtimeUpdate);
            socket.off("kot_created", handleRealtimeUpdate);
            socket.off("kot:printed", handleRealtimeUpdate);
            socket.off("kot:print_failed", handleRealtimeUpdate);
            socket.off("kot:updated", handleRealtimeUpdate);
            socket.off("kot:status_updated", handleRealtimeUpdate);
            socket.off("kot:item_updated", handleRealtimeUpdate);
            socket.off("kitchen:item_ready", handleRealtimeUpdate);
            socket.off("kitchen.item.ready", handleRealtimeUpdate);
            socket.off("kitchen.item.preparing", handleRealtimeUpdate);
            socket.off("kitchen:item_served", handleRealtimeUpdate);
            socket.off("server.item.picked_up", handleRealtimeUpdate);
            socket.off("server.item.delivered", handleRealtimeUpdate);
            socket.off("food:delivered", handleRealtimeUpdate);
            socket.off("kitchen:item_status_updated", handleRealtimeUpdate);
            socket.off("order:updated", handleRealtimeUpdate);
            socket.off("order:cancelled", handleRealtimeUpdate);
            socket.off("kot:cancelled", handleRealtimeUpdate);
            socket.off("order:status_updated", handleRealtimeUpdate);
            socket.off("order.status.updated", handleRealtimeUpdate);
            socket.off("order:created", handleRealtimeUpdate);
            socket.off("order_created", handleRealtimeUpdate);
            socket.off("payment:updated", handleRealtimeUpdate);
            socket.off("new_order", handleRealtimeUpdate);
            socket.off("notification:new", handleNewNotification);
        };
    }, [socket]);

    // Ordering Actions & Auto Server Assignment
    const handleSelectTableForOrder = useCallback(async (table) => {
        if (!table) return;
        if (table.isBlocked) {
            if (itemId && item.type !== "ORDER" && item.type !== "KOT") {
                setRealtimeItemStatusOverrides((prev) => ({
                    ...prev,
                    [itemId]: { status: "SERVED", deliveryStatus: "DELIVERED" },
                }));
            }

            showToast({
                title: "Table Blocked 🔒",
                message: `Table ${table.tableNo} is BLOCKED (${table.blockReason || "Maintenance"}). Unblock table before placing orders.`,
                variant: "warning",
            });
            return;
        }

        if (table.cleaningStatus === "DIRTY" || table.status === "DIRTY") {
            if (itemId && item.type !== "ORDER" && item.type !== "KOT") {
                setRealtimeItemStatusOverrides((prev) => ({
                    ...prev,
                    [itemId]: { status: "SERVED", deliveryStatus: "DELIVERED" },
                }));
            }

            showToast({
                title: "Table Needs Cleaning 🧹",
                message: `Table ${table.tableNo} is awaiting sanitation. Cleaner has been alerted. Please wait until table is cleaned.`,
                variant: "warning",
            });
            return;
        }

        const serverId = user?.id || user?.userId;
        const serverName = user?.name || user?.username || "Server";

        let activeTable = table;

        // Auto-assign authenticated server to selected table if unassigned
        const isUnassigned = !table?.assignedWaiterId;
        const isAssignedToOther = Boolean(table?.assignedWaiterId && Number(table.assignedWaiterId) !== Number(serverId));
        const isManagerOrOwner = user?.role === "OWNER" || user?.role === "MANAGER";

        if (serverId && table?.id && (isUnassigned || (isAssignedToOther && isManagerOrOwner))) {
            try {
                activeTable = {
                    ...table,
                    assignedWaiterId: Number(serverId),
                    assignedWaiterName: serverName,
                };
                setSelectedTable(activeTable);

                await axios.post(`${API}/owner/${restaurantId}/tables/${table.id}/assign-waiter`, {
                    waiterId: Number(serverId),
                    reason: "Assigned on table selection in Server Station",
                });

                refreshTables({ force: true });
            } catch (err) {
                console.error("Failed to assign server on table selection:", err);
            }
        } else {
            setSelectedTable(table);
        }

        setViewMode("ORDERING");
        setSearchParams({ table: activeTable.tableNo, ...(activeTable.id ? { tableId: activeTable.id } : {}) }, { replace: true });
    }, [user, restaurantId, refreshTables, setSearchParams]);

    // Auto-select table if query param ?tableId=X or ?table=X is provided
    const urlTableIdParam = searchParams.get("tableId");
    const urlTableParam = searchParams.get("table");
    const autoSelectedRef = useRef(null);

    const handleViewAssignedTable = useCallback((tableNo, tableId) => {
        if (!tableNo && !tableId) return;
        setViewMode("FLOOR_PLAN");
        autoSelectedRef.current = null;

        const matched = tables.find((t) => {
            if (tableId) return Number(t.id) === Number(tableId);
            if (tableNo) return String(t.tableNo).trim().toLowerCase() === String(tableNo).trim().toLowerCase();
            return false;
        });

        if (matched) {
            handleSelectTableForOrder(matched);
        } else if (tableId) {
            navigate(`/server?tableId=${encodeURIComponent(tableId)}`);
        } else if (tableNo) {
            navigate(`/server?table=${encodeURIComponent(tableNo)}`);
        }
    }, [tables, handleSelectTableForOrder, navigate]);
    useEffect(() => {
        if (!urlTableIdParam && !urlTableParam) {
            autoSelectedRef.current = null;
            return;
        }
        if (tables.length === 0) return;
        const currentParamKey = urlTableIdParam ? `id:${urlTableIdParam}` : `no:${urlTableParam}`;
        if (autoSelectedRef.current === currentParamKey) return;

        const matched = tables.find((t) => {
            if (urlTableIdParam) {
                return Number(t.id) === Number(urlTableIdParam);
            }
            const tNo = String(t.tableNo || "").trim().toLowerCase();
            return tNo === String(urlTableParam).trim().toLowerCase();
        });
        if (matched) {
            autoSelectedRef.current = currentParamKey;
            handleSelectTableForOrder(matched);
        }
    }, [urlTableIdParam, urlTableParam, tables, handleSelectTableForOrder]);

    // Keep selectedTable in sync with refreshed tables data
    useEffect(() => {
        if (!selectedTable) return;
        const fresh = tables.find(
            (t) => selectedTable.id
                ? Number(t.id) === Number(selectedTable.id)
                : (
                    String(t.tableNo).trim() === String(selectedTable.tableNo).trim() &&
                    (!selectedTable.section || String(t.section || "").trim().toLowerCase() === String(selectedTable.section || "").trim().toLowerCase())
                )
        );
        if (
            fresh &&
            (fresh.assignedWaiterId !== selectedTable.assignedWaiterId ||
                fresh.assignedWaiterName !== selectedTable.assignedWaiterName ||
                fresh.isOccupied !== selectedTable.isOccupied ||
                fresh.activeSession?.waiterName !== selectedTable.activeSession?.waiterName)
        ) {
            setSelectedTable(fresh);
        }
    }, [tables, selectedTable]);

    const handleMarkItemServed = async (item) => {
        if (!item) return;
        const itemId = Number(item.kotItemId || item.id);
        if (itemId && distributingItemIds[itemId]) return; // Prevent double-trigger

        if (itemId) {
            setDistributingItemIds((prev) => ({ ...prev, [itemId]: true }));
            setRealtimeRemovedItemIds((prev) => {
                const next = new Set(prev);
                next.add(itemId);
                return next;
            });
            setRealtimeAddedReadyItems((prev) => prev.filter((existing) => Number(existing.kotItemId || existing.id) !== itemId));
        }
        try {
            if (item.type === "ORDER") {
                await api.put(`/owner/${restaurantId}/orders/${item.id}/status`, {
                    status: "DELIVERED",
                    changedByName: user?.name || "Server",
                });
            } else if (item.type === "KOT") {
                await api.put(`/owner/${restaurantId}/kots/${item.id}/status`, {
                    status: "SERVED",
                });
            } else {
                // Authoritative KOTItem delivery
                try {
                    await api.put(`/api/v1/staff/food-runner-items/${itemId}/delivered`);
                } catch (runnerErr) {
                    // If backend responded that it was already served, treat as idempotent success
                    if (runnerErr?.response?.data?.alreadyServed || runnerErr?.response?.data?.code === "item_already_served") {
                        // success idempotent
                    } else if (item.kotId) {
                        await api.put(`/owner/${restaurantId}/kitchen/items/${itemId}/status`, {
                            status: "SERVED",
                        });
                    } else {
                        throw runnerErr;
                    }
                }
            }

            if (itemId && item.type !== "ORDER" && item.type !== "KOT") {
                setRealtimeItemStatusOverrides((prev) => ({
                    ...prev,
                    [itemId]: { status: "SERVED", deliveryStatus: "DELIVERED" },
                }));
            }

            showToast({
                title: "Delivered 🍽️",
                message: `${item.tableNo ? `Table ${item.tableNo}: ` : ""}${item.name || item.itemName || (item.kotNo ? `Ticket #${item.kotNo}` : "Item")} marked served!`,
                variant: "success",
            });
            refreshReadyRunnerData?.({ force: true });
            refreshServiceQueueData?.({ force: true });
            refreshReadyKots?.({ force: true });
            refreshLiveOrders?.({ force: true });
            refreshTables?.({ force: true });
        } catch (err) {
            if (itemId) {
                setRealtimeRemovedItemIds((prev) => {
                    if (!prev.has(itemId)) return prev;
                    const next = new Set(prev);
                    next.delete(itemId);
                    return next;
                });
            }

            showToast({
                title: "Error",
                message: err?.response?.data?.message || err?.message || "Failed to mark item served",
                variant: "error",
            });
        } finally {
            if (itemId) {
                setDistributingItemIds((prev) => ({ ...prev, [itemId]: false }));
            }
        }
    };

    const handleBulkMarkAllDelivered = async (table, activeItemsToDeliver = []) => {
        const tid = Number(table?.id || 0);
        if (!tid || !Array.isArray(activeItemsToDeliver) || activeItemsToDeliver.length === 0) return;
        if (bulkDeliveringTableIds[tid]) return;

        const itemIds = activeItemsToDeliver.map((it) => Number(it.kotItemId || it.id)).filter(Boolean);
        if (itemIds.length === 0) return;

        setBulkDeliveringTableIds((prev) => ({ ...prev, [tid]: true }));
        try {
            const res = await api.put(`/api/v1/staff/tables/${tid}/deliver-all`, { itemIds });
            const confirmedIds = Array.isArray(res?.data?.deliveredItemIds) && res.data.deliveredItemIds.length > 0
                ? res.data.deliveredItemIds.map((id) => Number(id)).filter(Boolean)
                : itemIds;

            setRealtimeItemStatusOverrides((prev) => {
                const next = { ...prev };
                confirmedIds.forEach((id) => {
                    next[id] = { status: "SERVED", deliveryStatus: "DELIVERED" };
                });
                return next;
            });
            setRealtimeRemovedItemIds((prev) => {
                const next = new Set(prev);
                confirmedIds.forEach((id) => next.add(id));
                return next;
            });
            setRealtimeAddedReadyItems((prev) =>
                prev.filter((existing) => !confirmedIds.includes(Number(existing.kotItemId || existing.id)))
            );

            const deliveredCount = Number(res?.data?.deliveredCount ?? confirmedIds.length);
            showToast({
                title: "Delivered 🍽️",
                message: `Table ${table.tableNo}: ${deliveredCount} item${deliveredCount === 1 ? "" : "s"} marked delivered.`,
                variant: "success",
            });
            refreshReadyRunnerData?.({ force: true });
            refreshServiceQueueData?.({ force: true });
            refreshReadyKots?.({ force: true });
            refreshLiveOrders?.({ force: true });
            refreshTables?.({ force: true });
        } catch (err) {
            showToast({
                title: "Error",
                message: err?.response?.data?.message || err?.message || "Failed to mark all items delivered",
                variant: "error",
            });
        } finally {
            setBulkDeliveringTableIds((prev) => ({ ...prev, [tid]: false }));
        }
    };

    const handlePickUpItem = async (item) => {
        if (!item) return;
        const itemId = Number(item.kotItemId || item.id);
        if (!itemId || distributingItemIds[itemId]) return;

        setDistributingItemIds((prev) => ({ ...prev, [itemId]: true }));
        try {
            await api.put(`/api/v1/staff/food-runner-items/${itemId}/pickup`);
            showToast({
                title: "Out for Service",
                message: `${item.tableNo ? `Table ${item.tableNo}: ` : ""}${item.itemName || item.name || "Item"} picked up for delivery.`,
                variant: "info",
            });
            refreshServiceQueueData?.({ force: true });
            refreshReadyRunnerData?.({ force: true });
            refreshReadyKots?.({ force: true });
            refreshLiveOrders?.({ force: true });
        } catch (err) {
            if (itemId && item.type !== "ORDER" && item.type !== "KOT") {
                setRealtimeItemStatusOverrides((prev) => ({
                    ...prev,
                    [itemId]: { status: "SERVED", deliveryStatus: "DELIVERED" },
                }));
            }

            showToast({
                title: "Pickup Failed",
                message: err?.response?.data?.message || err?.message || "Failed to mark item out for service",
                variant: "error",
            });
        } finally {
            setDistributingItemIds((prev) => ({ ...prev, [itemId]: false }));
        }
    };

    const handleMarkServed = async (orderId, tableNo) => {
        try {
            await api.put(`/owner/${restaurantId}/orders/${orderId}/status`, {
                status: "DELIVERED",
                changedByName: user?.name || "Server",
            });
            if (itemId && item.type !== "ORDER" && item.type !== "KOT") {
                setRealtimeItemStatusOverrides((prev) => ({
                    ...prev,
                    [itemId]: { status: "SERVED", deliveryStatus: "DELIVERED" },
                }));
            }

            showToast({
                title: "Order Served 🍽️",
                message: `Order for Table ${tableNo || ""} marked as served.`,
                variant: "success",
            });
            refreshLiveOrders();
            refreshReadyKots();
            refreshTables();
        } catch (err) {
            if (itemId && item.type !== "ORDER" && item.type !== "KOT") {
                setRealtimeItemStatusOverrides((prev) => ({
                    ...prev,
                    [itemId]: { status: "SERVED", deliveryStatus: "DELIVERED" },
                }));
            }

            showToast({
                title: "Error",
                message: err.response?.data?.message || err.message || "Failed to mark order served",
                variant: "error",
            });
        }
    };

    const restaurantSections = useMemo(() => {
        return sections.filter((s) => s !== "ALL");
    }, [sections]);

    const getTableAvailabilityInfo = useCallback((t) => {
        if (!t) return { label: "Available", badgeClass: "bg-slate-100 text-slate-700 border-slate-300" };
        const isBlocked = Boolean(t.isBlocked);
        const isDirty = t.cleaningStatus === "DIRTY" || t.status === "DIRTY";
        const hasActiveOrders = Array.isArray(t.activeOrders) && t.activeOrders.length > 0;
        const hasActiveSession = Boolean(
            (t.activeSession && !["CLOSED", "CANCELLED"].includes(String(t.activeSession.status).toUpperCase())) ||
            (t.session && !["CLOSED", "CANCELLED"].includes(String(t.session.status).toUpperCase()))
        );
        const isOccupied = !isBlocked && !isDirty && (hasActiveOrders || hasActiveSession || (t.isOccupied === true && t.status !== "AVAILABLE"));
        const isReserved = !isBlocked && !isOccupied && !isDirty && Boolean(t.activeReservation || t.isReserved || t.status === "RESERVED");

        if (isBlocked) return { label: "Blocked", badgeClass: "bg-slate-100 text-slate-700 border-slate-300" };
        if (isDirty) return { label: "Cleaning Needed", badgeClass: "bg-amber-50 text-amber-700 border-amber-300" };
        if (isOccupied) return { label: "Occupied", badgeClass: "bg-sky-50 text-sky-700 border-sky-300" };
        if (isReserved) return { label: "Reserved", badgeClass: "bg-purple-50 text-purple-700 border-purple-300" };
        return { label: "Available", badgeClass: "bg-emerald-50 text-[#429B50] border-emerald-300" };
    }, []);

    const tablesForSelectedSection = useMemo(() => {
        if (activeSectionFilter === "ALL") return tables;
        return tables.filter((t) => String(t.section || "Location not configured").trim() === activeSectionFilter);
    }, [tables, activeSectionFilter]);

    const selectedFilterTableObj = useMemo(() => {
        if (selectedTableFilter === "ALL") return null;
        return tablesForSelectedSection.find((t) => String(t.id) === String(selectedTableFilter)) || null;
    }, [tablesForSelectedSection, selectedTableFilter]);

    // Persist section/table filter selections across refreshes
    useEffect(() => {
        if (!restaurantId) return;
        try {
            sessionStorage.setItem(`server_section_filter_${restaurantId}`, activeSectionFilter);
            sessionStorage.setItem(`server_table_filter_${restaurantId}`, selectedTableFilter);
        } catch {
            // ignore storage errors
        }
    }, [restaurantId, activeSectionFilter, selectedTableFilter]);

    const handleSectionFilterChange = (nextSection) => {
        setActiveSectionFilter(nextSection);
        if (selectedTableFilter !== "ALL") {
            const belongsToNewSection =
                nextSection === "ALL"
                    ? tables.some((t) => String(t.id) === String(selectedTableFilter))
                    : tables.some(
                        (t) =>
                            String(t.id) === String(selectedTableFilter) &&
                            String(t.section || "Location not configured").trim() === nextSection
                    );
            if (!belongsToNewSection) {
                setSelectedTableFilter("ALL");
            }
        }
    };

    // Filter tables based on Section, Selected Table, and Search query
    const filteredTables = useMemo(() => {
        return tables.filter((t) => {
            if (activeSectionFilter !== "ALL" && String(t.section || "Location not configured").trim() !== activeSectionFilter) {
                return false;
            }
            if (selectedTableFilter !== "ALL" && String(t.id) !== String(selectedTableFilter)) {
                return false;
            }
            if (searchQuery) {
                const q = searchQuery.toLowerCase();
                const tableNo = String(t.tableNo || "").toLowerCase();
                const waiter = String(t.assignedWaiterName || "").toLowerCase();
                const guestName = String(t.activeReservation?.customerName || "").toLowerCase();
                if (!tableNo.includes(q) && !waiter.includes(q) && !guestName.includes(q)) {
                    return false;
                }
            }
            return true;
        });
    }, [tables, activeSectionFilter, selectedTableFilter, searchQuery]);

    // Table Counts
    const statusCounts = useMemo(() => {
        let available = 0;
        let occupied = 0;
        let reserved = 0;
        let blocked = 0;
        let dirty = 0;

        tables.forEach((t) => {
            const isBlocked = Boolean(t.isBlocked);
            const isDirty = t.cleaningStatus === "DIRTY" || t.status === "DIRTY";
            const isExplicitlyFree = !isDirty && (t.status === "AVAILABLE" || t.isOccupied === false || t.session?.status === "CLOSED" || t.activeSession?.status === "CLOSED");
            const isPendingPayment = !isBlocked && !isExplicitlyFree && !isDirty && isTablePaymentPending(t);
            const isOcc = !isBlocked && !isExplicitlyFree && !isDirty && Boolean(t.isOccupied || isPendingPayment || t.status === "OCCUPIED" || (Array.isArray(t.activeOrders) && t.activeOrders.length > 0));

            if (isBlocked) blocked++;
            else if (isDirty) dirty++;
            else if (isOcc) occupied++;
            else if (t.isReserved || t.activeReservation) reserved++;
            else available++;
        });

        return { total: tables.length, available, occupied, reserved, blocked, dirty };
    }, [tables]);

    const handleAddToCart = (item) => {
        const key = item.id;
        setCart((prev) => {
            const existing = prev[key];
            const newQty = existing ? existing.qty + 1 : 1;
            return {
                ...prev,
                [key]: {
                    ...item,
                    qty: newQty,
                },
            };
        });
    };

    const handleRemoveFromCart = (itemId) => {
        setCart((prev) => {
            const next = { ...prev };
            delete next[itemId];
            return next;
        });
    };

    const cartTotal = useMemo(() => {
        return Object.values(cart).reduce((sum, item) => sum + item.price * item.qty, 0);
    }, [cart]);

    const activePlacedOrders = useMemo(() => {
        const list = Array.isArray(selectedTable?.activeOrders) ? selectedTable.activeOrders : [];
        return list.filter((ord) => String(ord?.status || "").toUpperCase() !== "CANCELLED");
    }, [selectedTable?.activeOrders]);

    const placedOrdersSubtotal = useMemo(() => {
        return activePlacedOrders.reduce((sum, ord) => {
            const ordTotal = Number(ord?.total || 0);
            if (ordTotal > 0) return sum + ordTotal;
            const itemSum = Array.isArray(ord?.items)
                ? ord.items.reduce((s, it) => s + Number(it?.total || Number(it?.price || 0) * Number(it?.qty || 1)), 0)
                : 0;
            return sum + itemSum;
        }, 0);
    }, [activePlacedOrders]);

    const selectedTableKey = selectedTable?.id ? String(selectedTable.id) : String(selectedTable?.tableNo || "");
    const tableCancelledOrders = useMemo(() => {
        if (!selectedTableKey) return [];
        return Array.isArray(sessionCancelledOrdersByTable[selectedTableKey])
            ? sessionCancelledOrdersByTable[selectedTableKey]
            : [];
    }, [selectedTableKey, sessionCancelledOrdersByTable]);

    const handleOpenCancelOrder = (order) => {
        setCancelOrderTarget(order);
        setCancelReasonPreset("Mistakenly placed");
        setCancelCustomReason("");
        setCancelError("");
    };

    const handleConfirmCancelOrder = async () => {
        if (!cancelOrderTarget || !restaurantId || cancellingOrder) return;
        const resolvedReason =
            cancelReasonPreset === "Other"
                ? String(cancelCustomReason || "").trim()
                : String(cancelReasonPreset || "Mistakenly placed").trim();

        if (!resolvedReason) {
            showToast({
                title: "Reason Required",
                message: "Please enter a cancellation reason.",
                variant: "warning",
            });
            return;
        }

        setCancellingOrder(true);
        setCancelError("");
        try {
            const headers = token ? { Authorization: `Bearer ${token}` } : {};
            const res = await axios.post(
                `${API}/owner/${restaurantId}/orders/${cancelOrderTarget.id}/cancel`,
                {
                    reason: resolvedReason,
                    changedByName: user?.name || user?.userName || undefined,
                },
                { headers, withCredentials: true }
            );

            const cancelledOrder = res.data?.order || {
                ...cancelOrderTarget,
                status: "CANCELLED",
                cancellationReason: resolvedReason,
                cancelledAt: new Date().toISOString(),
                cancelledByName: user?.name || user?.userName || "Server",
            };

            const cancelledId = Number(cancelOrderTarget.id);

            // Immediately update selectedTable and tableOverrides without cancelling the table session
            setSelectedTable((prev) => {
                if (!prev) return prev;
                const remaining = (Array.isArray(prev.activeOrders) ? prev.activeOrders : []).filter(
                    (o) => Number(o.id) !== cancelledId && String(o.status || "").toUpperCase() !== "CANCELLED"
                );
                return {
                    ...prev,
                    activeOrders: remaining,
                    activeOrderCount: remaining.length,
                };
            });

            if (selectedTableKey) {
                setSessionCancelledOrdersByTable((prev) => {
                    const existing = Array.isArray(prev[selectedTableKey]) ? prev[selectedTableKey] : [];
                    if (existing.some((o) => Number(o.id) === cancelledId)) return prev;
                    return {
                        ...prev,
                        [selectedTableKey]: [cancelledOrder, ...existing],
                    };
                });
            }

            if (selectedTable?.id) {
                setTableOverrides((prev) => {
                    const current = prev[selectedTable.id] || {};
                    const baseOrders = Array.isArray(current.activeOrders)
                        ? current.activeOrders
                        : Array.isArray(selectedTable.activeOrders)
                            ? selectedTable.activeOrders
                            : [];
                    const remaining = baseOrders.filter(
                        (o) => Number(o.id) !== cancelledId && String(o.status || "").toUpperCase() !== "CANCELLED"
                    );
                    return {
                        ...prev,
                        [selectedTable.id]: {
                            ...current,
                            activeOrders: remaining,
                            activeOrderCount: remaining.length,
                        },
                    };
                });
            }

            showToast({
                title: res.data?.alreadyCancelled ? "Order Already Cancelled" : "Order Cancelled",
                message: `Order #${cancelOrderTarget.orderNo || cancelOrderTarget.id} was cancelled (${resolvedReason}).`,
                variant: "success",
            });
            setCancelOrderTarget(null);
            setCancelError("");
            combinedRefreshTables?.({ force: true });
        } catch (err) {
            const msg = err?.response?.data?.message || err?.message || "Failed to cancel order.";
            setCancelError(msg);
            showToast({ title: "Cancellation Failed", message: msg, variant: "error" });
        } finally {
            setCancellingOrder(false);
        }
    };

    const handleSendKOT = async () => {
        if (!selectedTable) return;
        if (placingOrderRef.current || placingOrder) return;

        const itemsList = Object.values(cart);
        if (itemsList.length === 0) {
            if (itemId && item.type !== "ORDER" && item.type !== "KOT") {
                setRealtimeItemStatusOverrides((prev) => ({
                    ...prev,
                    [itemId]: { status: "SERVED", deliveryStatus: "DELIVERED" },
                }));
            }

            showToast({ title: "Cart Empty", message: "Add menu items to place order.", variant: "warning" });
            return;
        }

        placingOrderRef.current = true;
        setPlacingOrder(true);

        try {
            const assignedId = selectedTable.assignedWaiterId || selectedTable.activeSession?.waiterId || (user?.role === "WAITER" || user?.role === "SERVER" ? user?.id : null);
            const assignedName = selectedTable.assignedWaiterName || selectedTable.activeSession?.waiterName || (user?.role === "WAITER" || user?.role === "SERVER" ? user?.name : null);

            const canonicalTableSessionId = selectedTable.tableSessionId || selectedTable.sessionId || selectedTable.activeSession?.id || null;
            const clientOperationId = `srv_ord_${selectedTable.id || selectedTable.tableNo}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

            const payload = {
                clientOperationId,
                idempotencyKey: clientOperationId,
                tableNo: selectedTable.tableNo,
                tableId: selectedTable.id,
                tableSessionId: canonicalTableSessionId,
                waiterId: assignedId || null,
                waiterName: assignedName || null,
                items: itemsList.map((i) => ({
                    menuItemId: i.id,
                    qty: i.qty,
                    notes: i.notes || null,
                })),
                orderSource: "POS",
                fulfillment: "DINEIN",
            };

            const res = token
                ? await axios.post(`${API}/owner/${restaurantId}/orders`, payload, {
                    headers: { Authorization: `Bearer ${token}` },
                    withCredentials: true,
                })
                : await axios.post(`${API}/owner/${restaurantId}/orders`, payload);
            if (res.data?.success) {
                if (itemId && item.type !== "ORDER" && item.type !== "KOT") {
                setRealtimeItemStatusOverrides((prev) => ({
                    ...prev,
                    [itemId]: { status: "SERVED", deliveryStatus: "DELIVERED" },
                }));
            }

            showToast({
                    title: "KOT Sent to Kitchen! 🍳",
                    message: `Order for Table ${selectedTable.tableNo} placed successfully.`,
                    variant: "success",
                });
                setCart({});
                setViewMode("FLOOR_PLAN");
                setSelectedTable(null);
                setSearchParams({}, { replace: true });
                combinedRefreshTables?.({ force: true });
            }
        } catch (err) {
            if (itemId && item.type !== "ORDER" && item.type !== "KOT") {
                setRealtimeItemStatusOverrides((prev) => ({
                    ...prev,
                    [itemId]: { status: "SERVED", deliveryStatus: "DELIVERED" },
                }));
            }

            showToast({ title: "Order Error", message: err.message || "Failed to send KOT.", variant: "error" });
        } finally {
            placingOrderRef.current = false;
            setPlacingOrder(false);
        }
    };

    const handleClearTable = async (tableToClear, options = {}) => {
        const target = tableToClear || selectedTable;
        if (!target || !restaurantId) return;

        try {
            const res = await axios.post(`${API}/owner/${restaurantId}/tables/${target.id}/clear`, {
                force: options.force || false,
                reason: options.reason || "Customer left table - freed by server",
                performedByUserId: user?.id || null,
                performedByName: user?.name || user?.email || "Server",
                performedByUserRole: "SERVER",
            });

            if (res.data?.success) {
                if (itemId && item.type !== "ORDER" && item.type !== "KOT") {
                setRealtimeItemStatusOverrides((prev) => ({
                    ...prev,
                    [itemId]: { status: "SERVED", deliveryStatus: "DELIVERED" },
                }));
            }

            showToast({
                    title: "Table Freed 🎉",
                    message: `Table ${target.tableNo} is now free and available.`,
                    variant: "success",
                });
                if (selectedTable?.id === target.id) {
                    setSelectedTable(null);
                    setCart({});
                    setViewMode("FLOOR_PLAN");
                }
                refreshTables();
            }
        } catch (err) {
            const data = err.response?.data;
            if (data?.requiresConfirmation && !options.force) {
                if (window.confirm(`${data.message}\n\nDo you want to FORCE-FREE Table ${target.tableNo}?`)) {
                    handleClearTable(target, { ...options, force: true });
                    return;
                }
            }
            if (itemId && item.type !== "ORDER" && item.type !== "KOT") {
                setRealtimeItemStatusOverrides((prev) => ({
                    ...prev,
                    [itemId]: { status: "SERVED", deliveryStatus: "DELIVERED" },
                }));
            }

            showToast({
                title: "Error",
                message: data?.message || err.message || "Failed to free table.",
                variant: "error",
            });
        }
    };

    return (
        <div className="min-h-screen w-full overflow-x-hidden bg-white text-[#1F2937] font-sans flex flex-col">
            {/* Top Navigation & Status Bar */}
            <header className="sticky top-0 z-30 border-b border-[color:var(--app-border)]/50 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-2.5 sm:px-4 h-14 sm:h-[60px] max-h-[64px] shadow-xs flex items-center justify-between gap-1.5 sm:gap-2.5 overflow-x-auto lg:overflow-visible scrollbar-none">
                {/* Brand & Branch Info + Primary Nav Icons */}
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
                    <Link
                        to="/server"
                        className="flex items-center gap-1.5 shrink-0 group focus:outline-none"
                        title="Tiffzy"
                    >
                        <BrandLogo className="theme-brand-logo h-6 w-6 sm:h-7 sm:w-7 shrink-0" title="Tiffzy logo" />
                        <span className="theme-brand-text text-base sm:text-lg font-bold tracking-tight group-hover:opacity-90 transition-opacity">
                            Tiffzy
                        </span>
                    </Link>
                    <div className="min-w-0 flex items-center gap-1.5 sm:gap-2">
                        <h1 className="text-xs sm:text-sm font-extrabold tracking-tight text-[color:var(--app-text)] truncate max-w-[75px] min-[375px]:max-w-[100px] sm:max-w-[160px] lg:max-w-[200px]">
                            {restaurantName}
                        </h1>
                        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                            {/* Floor Plan / Active Service Button */}
                            <button
                                type="button"
                                data-testid="server-active-service-nav-btn"
                                onClick={() => {
                                    setViewMode("FLOOR_PLAN");
                                    navigate("/server");
                                }}
                                className={`flex items-center justify-center rounded-lg sm:rounded-xl border w-8 h-8 min-w-[34px] min-h-[34px] sm:min-w-[38px] sm:min-h-[38px] transition cursor-pointer shrink-0 shadow-xs ${viewMode === "FLOOR_PLAN" || viewMode === "ORDERING"
                                        ? "border-orange-500 bg-orange-500 text-white shadow-xs shadow-orange-500/20"
                                        : "border-[color:var(--app-border)]/40 bg-white/60 dark:bg-slate-900/60 theme-muted hover:text-[color:var(--app-text)]"
                                    }`}
                                title="Active Service"
                                aria-label="Active Service"
                            >
                                <ConciergeBell className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                                <span className="sr-only">Active Service</span>
                            </button>

                            {/* History Button */}
                            <button
                                type="button"
                                data-testid="server-history-nav-btn"
                                onClick={() => {
                                    if (viewMode === "HISTORY") {
                                        setViewMode("FLOOR_PLAN");
                                        navigate("/server");
                                    } else {
                                        setViewMode("HISTORY");
                                        navigate("/server/history");
                                    }
                                }}
                                className={`relative flex items-center justify-center rounded-lg sm:rounded-xl border w-8 h-8 min-w-[34px] min-h-[34px] sm:min-w-[38px] sm:min-h-[38px] transition cursor-pointer shrink-0 shadow-xs ${viewMode === "HISTORY"
                                        ? "border-orange-500 bg-orange-500 text-white shadow-xs shadow-orange-500/20"
                                        : "border-[color:var(--app-border)]/40 bg-white/60 dark:bg-slate-900/60 theme-muted hover:text-[color:var(--app-text)]"
                                    }`}
                                title="History"
                                aria-label="History"
                            >
                                <HistoryIcon className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                            </button>
                        </div>
                    </div>
                </div>

                {/* Action Buttons */}
                <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                    {/* Collapsible Meal Period Selector Trigger */}
                    <button
                        ref={mealPeriodTriggerRef}
                        type="button"
                        data-testid="meal-period-selector-trigger"
                        aria-label="Meal Period Selector"
                        aria-expanded={isMealPeriodOpen}
                        aria-controls="meal-period-selector-popover"
                        title="Meal Period"
                        onClick={() => setIsMealPeriodOpen((prev) => !prev)}
                        className={`flex items-center justify-center rounded-lg sm:rounded-xl border w-8 h-8 min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] transition cursor-pointer shrink-0 shadow-xs ${
                            isMealPeriodOpen
                                ? "border-orange-500 bg-orange-500 text-white shadow-xs shadow-orange-500/20"
                                : "border-[color:var(--app-border)]/40 bg-white/60 dark:bg-slate-900/60 theme-muted hover:text-orange-600 hover:border-orange-300"
                        }`}
                    >
                        <SlidersHorizontal className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                    </button>
                    {/* Ready to Distribute / Kitchen Ready Floating Queue Trigger */}
                    {(() => {
                        const activeKitchenItemsCount = (serviceQueueData?.allItems || []).filter(
                            (it) => !["SERVED", "DELIVERED", "CANCELLED"].includes(String(it?.status || "").toUpperCase())
                        ).length;
                        const badgeCount = readyItemsToDistribute.length > 0 ? readyItemsToDistribute.length : activeKitchenItemsCount;
                        return (
                    <button
                        ref={serviceQueueTriggerRef}
                        type="button"
                        data-testid="server-ready-distribute-nav-btn"
                        aria-expanded={isServiceQueueOpen}
                        aria-controls="kitchen-service-queue-popover"
                        onClick={() => {
                            if (!isServiceQueueOpen) {
                                setServiceQueueTab("READY");
                            }
                            setIsServiceQueueOpen((prev) => !prev);
                        }}
                        className={`relative flex items-center justify-center gap-1 sm:gap-1.5 rounded-lg sm:rounded-xl border px-2 sm:px-2.5 min-h-[36px] sm:min-h-[40px] text-[11px] sm:text-xs font-extrabold transition cursor-pointer whitespace-nowrap shadow-xs ${
                            isServiceQueueOpen
                                ? "border-orange-500 bg-orange-500 text-white"
                                : readyItemsToDistribute.length > 0
                                    ? "border-emerald-500 bg-emerald-500 text-white shadow-emerald-500/25 animate-pulse"
                                    : activeKitchenItemsCount > 0
                                        ? "border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                        : "border-[color:var(--app-border)]/40 bg-white/60 dark:bg-slate-900/60 theme-muted hover:text-[color:var(--app-text)]"
                        }`}
                        title={readyItemsToDistribute.length > 0 ? "Ready to Distribute" : activeKitchenItemsCount > 0 ? `${activeKitchenItemsCount} Active Kitchen Item(s)` : "Kitchen Service Queue"}
                        aria-label="Ready to Distribute"
                    >
                        <PackageCheck className={`h-4 w-4 sm:h-4.5 sm:w-4.5 ${readyItemsToDistribute.length > 0 && !isServiceQueueOpen ? "animate-bounce" : ""}`} />
                        <span className="sr-only">Ready to Distribute</span>
                        <span
                            data-testid="server-kitchen-queue-badge"
                            className={`rounded-full px-1.5 py-0.2 text-[9px] sm:text-[10px] font-black ${
                            isServiceQueueOpen
                                ? "bg-white text-orange-600"
                                : readyItemsToDistribute.length > 0
                                    ? "bg-white text-emerald-700"
                                    : activeKitchenItemsCount > 0
                                        ? "bg-amber-500 text-white"
                                        : "bg-black/10 dark:bg-white/10"
                        }`}>
                            {badgeCount}
                        </span>
                    </button>
                        );
                    })()}

                    {/* Waitlist Drawer Trigger */}
                    <button
                        type="button"
                        data-testid="server-waitlist-nav-btn"
                        onClick={() => setIsWaitlistOpen(true)}
                        className="relative flex items-center justify-center rounded-lg sm:rounded-xl border border-orange-500/30 bg-orange-500/10 w-8 h-8 min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] text-orange-600 dark:text-orange-400 hover:bg-orange-500/20 transition cursor-pointer shrink-0 shadow-xs"
                        title="Waitlist"
                        aria-label="Waitlist"
                    >
                        <Users className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                        <span className="sr-only">Waitlist</span>
                        {waitlistSummary.waitingCount > 0 && (
                            <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-orange-500 text-[9px] sm:text-[10px] font-black text-white shadow-xs">
                                {waitlistSummary.waitingCount}
                            </span>
                        )}
                    </button>

                    {/* New Reservation Trigger */}
                    <button
                        type="button"
                        data-testid="server-new-reservation-nav-btn"
                        onClick={() => {
                            setEditingReservation(null);
                            setIsReservationModalOpen(true);
                        }}
                        className="flex items-center justify-center rounded-lg sm:rounded-xl bg-orange-500 w-8 h-8 min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] text-white hover:bg-orange-600 transition shadow-xs cursor-pointer shrink-0"
                        title="New Reservation"
                        aria-label="New Reservation"
                    >
                        <CalendarPlus className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                        <span className="sr-only">New Reservation</span>
                    </button>

                    {/* Notifications Button */}
                    <button
                        type="button"
                        data-testid="server-notifications-nav-btn"
                        onClick={() => {
                            if (viewMode === "NOTIFICATIONS") {
                                setViewMode("FLOOR_PLAN");
                                navigate("/server");
                            } else {
                                setViewMode("NOTIFICATIONS");
                                navigate("/server/notifications");
                            }
                        }}
                        className={`relative flex items-center justify-center rounded-lg sm:rounded-xl border w-8 h-8 min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] transition cursor-pointer shrink-0 shadow-xs ${viewMode === "NOTIFICATIONS"
                                ? "border-orange-500 bg-orange-500 text-white shadow-xs shadow-orange-500/20"
                                : "border-[color:var(--app-border)]/40 bg-white/60 dark:bg-slate-900/60 theme-muted hover:text-[color:var(--app-text)]"
                            }`}
                        title="Notifications"
                        aria-label="Notifications"
                    >
                        <Bell className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                        {unreadNotificationCount > 0 && (
                            <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-rose-500 text-[9px] sm:text-[10px] font-black text-white shadow-xs animate-pulse">
                                {unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}
                            </span>
                        )}
                    </button>

                    {/* Staff Profile Area with Time & Date aligned horizontally on the same baseline */}
                    <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                        {/* Time & Date Display (Authoritative) */}
                        <div className="text-right leading-none select-none hidden min-[400px]:flex flex-col items-end justify-center py-0.5" data-testid="server-station-clock">
                            <span className="text-[10px] sm:text-[11px] font-bold text-[color:var(--app-text,#0f172a)] tabular-nums tracking-tight">
                                {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                            <span className="text-[8.5px] sm:text-[9.5px] font-medium text-[color:var(--app-muted,#64748b)] whitespace-nowrap mt-0.5 hidden sm:inline">
                                {currentTime.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/,/g, '')}
                            </span>
                        </div>

                        {/* Profile Button */}
                        <button
                            type="button"
                            data-testid="server-profile-btn"
                            onClick={() => {
                                if (viewMode === "PROFILE" && !location.pathname.endsWith("/settings")) {
                                    setViewMode("FLOOR_PLAN");
                                    navigate("/server");
                                } else {
                                    setViewMode("PROFILE");
                                    navigate("/server/profile");
                                }
                            }}
                            className={`flex items-center justify-center rounded-lg sm:rounded-xl border w-8 h-8 min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] transition cursor-pointer shrink-0 shadow-xs ${viewMode === "PROFILE" && !location.pathname.endsWith("/settings")
                                    ? "border-orange-500 bg-orange-500 text-white shadow-xs shadow-orange-500/20"
                                    : "border-[color:var(--app-border)]/40 bg-white/60 dark:bg-slate-900/60 theme-muted hover:text-[color:var(--app-text)]"
                                }`}
                            title="Profile"
                            aria-label="Server Profile"
                        >
                            <User className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                        </button>
                    </div>
                </div>
            </header>

            {/* Collapsible Meal Period Floating Popover / Mobile Bottom Sheet */}
            {isMealPeriodOpen && (
                <div
                    ref={mealPeriodPanelRef}
                    id="meal-period-selector-popover"
                    data-testid="meal-period-selector-popover"
                    role="dialog"
                    aria-label="Select Meal Period"
                    className="fixed inset-x-0 bottom-0 sm:inset-x-auto sm:bottom-auto sm:top-16 sm:right-4 z-50 w-full sm:w-[360px] bg-white text-[#1F2937] rounded-t-2xl sm:rounded-xl border border-slate-200 shadow-xl p-3 sm:p-3.5 pb-[env(safe-area-inset-bottom)] sm:pb-3.5 space-y-2.5 animate-in fade-in duration-150"
                >
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                        <div className="flex items-center gap-2">
                            <SlidersHorizontal className="h-4 w-4 text-orange-500" />
                            <span className="text-xs font-black uppercase tracking-wider text-[#1F2937]">
                                Meal Period
                            </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => {
                                    setIsMealPeriodOpen(false);
                                    setIsShiftConfigOpen(true);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#1F2937] hover:bg-slate-50 transition cursor-pointer"
                                title="Configure Shift Timings"
                                aria-label="Configure Shift Timings"
                            >
                                <Settings2 className="h-3 w-3 text-orange-500" />
                                <span>Timings</span>
                            </button>
                            <button
                                type="button"
                                data-testid="close-meal-period-btn"
                                onClick={() => setIsMealPeriodOpen(false)}
                                aria-label="Close Meal Period selector"
                                className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1 text-[#6B7280] hover:text-[#1F2937] hover:bg-slate-50 transition cursor-pointer"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-1.5">
                        {[
                            { id: "BREAKFAST", label: "🍳 Breakfast", time: `${shiftConfig.breakfast.start}–${shiftConfig.breakfast.end}` },
                            { id: "LUNCH", label: "🍱 Lunch", time: `${shiftConfig.lunch.start}–${shiftConfig.lunch.end}` },
                            { id: "DINNER", label: "🕯️ Dinner", time: `${shiftConfig.dinner.start}–${shiftConfig.dinner.end}` },
                        ].map((shift) => {
                            const isSelected = activeShift === shift.id;
                            return (
                                <button
                                    key={shift.id}
                                    type="button"
                                    data-testid={`meal-period-option-${shift.id.toLowerCase()}`}
                                    aria-pressed={isSelected}
                                    onClick={() => setActiveShift(shift.id)}
                                    className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-bold transition cursor-pointer ${
                                        isSelected
                                            ? "bg-orange-500 text-white"
                                            : "bg-slate-50 hover:bg-slate-100 text-[#1F2937] border border-slate-200"
                                    }`}
                                >
                                    <span>{shift.label}</span>
                                    <span className={`text-[11px] font-medium ${isSelected ? "text-white/90" : "text-[#6B7280]"}`}>
                                        {shift.time}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Main Content Body */}
            {isServiceQueueOpen && (
                <div
                    ref={serviceQueuePanelRef}
                    className="fixed inset-x-0 bottom-0 sm:inset-x-auto sm:bottom-auto sm:top-16 sm:right-4 z-50 w-full sm:w-[540px] md:w-[640px] pb-[env(safe-area-inset-bottom)] sm:pb-0"
                >
                    <KitchenServiceQueue
                        floating
                        activeTab={serviceQueueTab}
                        onTabChange={setServiceQueueTab}
                        deliveredDateFilter={deliveredDateFilter}
                        onDeliveredDateFilterChange={setDeliveredDateFilter}
                        onClose={() => setIsServiceQueueOpen(false)}
                        serviceQueueData={serviceQueueData}
                        readyItemsFallback={readyItemsToDistribute}
                        distributingItemIds={distributingItemIds}
                        onPickUpItem={handlePickUpItem}
                        onMarkServed={handleMarkItemServed}
                        onViewHistory={() => {
                            setIsServiceQueueOpen(false);
                            setViewMode("HISTORY");
                            navigate("/server/history");
                        }}
                    />
                </div>
            )}
            {viewMode === "PROFILE" ? (
                <div className="flex-1 p-3 sm:p-4 max-w-7xl mx-auto w-full min-w-0">
                    <ServerProfileView
                        onBackToFloorPlan={() => {
                            setViewMode("FLOOR_PLAN");
                            navigate("/server");
                        }}
                    />
                </div>
            ) : viewMode === "NOTIFICATIONS" ? (
                <div className="flex-1 p-3 sm:p-4 max-w-7xl mx-auto w-full min-w-0">
                    <ServerNotificationsView
                        onUnreadCountChange={setUnreadNotificationCount}
                        onNavigateToTable={(tableNo, tableId) => {
                            if (tableId) {
                                handleViewAssignedTable(tableNo, tableId);
                            } else {
                                setViewMode("FLOOR_PLAN");
                                navigate(`/server?table=${encodeURIComponent(tableNo)}`);
                            }
                        }}
                        onBackToFloorPlan={() => {
                            setViewMode("FLOOR_PLAN");
                            navigate("/server");
                        }}
                    />
                </div>
            ) : viewMode === "HISTORY" ? (
                <div className="flex-1 p-3 sm:p-4 max-w-7xl mx-auto w-full min-w-0">
                    <ServerHistoryView
                        onBackToFloorPlan={() => {
                            setViewMode("FLOOR_PLAN");
                            navigate("/server");
                        }}
                    />
                </div>
            ) : viewMode === "FLOOR_PLAN" ? (
                <div className="flex-1 bg-white text-[#1F2937] px-3 sm:px-5 py-2.5 sm:py-3.5 space-y-3 max-w-7xl mx-auto w-full min-w-0">
                    {readyItemsToDistribute.length > 0 && (
                        <div
                            id="ready-distribution-section"
                            className="pb-3 border-b border-emerald-200 text-xs space-y-2"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-emerald-200/80">
                                <div className="flex items-center gap-2">
                                    <Bell className="h-4 w-4 text-[#429B50] shrink-0" />
                                    <div>
                                        <h3 className="font-black text-[#1F2937] text-sm flex items-center gap-2">
                                            <span>Ready for Distribution at Kitchen Pass</span>
                                            <span className="rounded-full bg-emerald-50 text-[#429B50] border border-emerald-200 px-2 py-0.5 text-[10px] font-extrabold">
                                                {readyItemsToDistribute.length} Ready Item(s)
                                            </span>
                                        </h3>
                                        <p className="text-[11px] text-[#6B7280]">
                                            Food & drinks ready to pick up and serve to guest tables
                                        </p>
                                    </div>
                                </div>
                                <span className="text-[10px] font-mono font-bold text-[#429B50] bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                                    Live Pass
                                </span>
                            </div>

                            <div className="divide-y divide-slate-200/80">
                                {readyItemsToDistribute.map((item) => (
                                    <div
                                        key={item.key}
                                        className="py-2 px-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70 transition"
                                    >
                                        <div className="min-w-0 flex-1 space-y-0.5">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="text-xs font-black px-2 py-0.5 rounded bg-orange-500 text-white">
                                                    Table {item.tableNo}
                                                </span>
                                                <span className="text-[11px] font-mono text-[#429B50] font-bold" title="Authoritative KOTItem ID">
                                                    Item #{item.kotItemId || item.id}
                                                </span>
                                                {(item.kotNo || item.orderNo) && (
                                                    <span className="text-[11px] font-mono text-[#6B7280] font-semibold">
                                                        #{item.kotNo || item.orderNo}
                                                    </span>
                                                )}
                                                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-50 text-[#429B50] border border-emerald-200">
                                                    {item.stationName}
                                                </span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                                                {item.itemsList.map((food, fIdx) => (
                                                    <span key={fIdx} className="font-bold text-[#1F2937]">
                                                        <span className="text-orange-600 font-black mr-1">{food.qty}x</span>
                                                        {food.name}
                                                        {food.notes && <span className="text-[11px] italic text-amber-700 ml-1">({food.notes})</span>}
                                                    </span>
                                                ))}
                                                {item.waiterName && (
                                                    <span className="text-[11px] text-[#6B7280]">
                                                        Assigned: <strong className="text-[#1F2937]">{item.waiterName}</strong>
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => handleMarkItemServed(item)}
                                            disabled={Boolean(distributingItemIds[item.kotItemId || item.id])}
                                            className={`px-3 py-1.5 rounded-lg bg-[#429B50] hover:bg-emerald-700 text-white font-black text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 ${distributingItemIds[item.kotItemId || item.id] ? "opacity-60 cursor-not-allowed" : ""}`}
                                        >
                                            <Check className="h-3.5 w-3.5 stroke-[3]" /> {distributingItemIds[item.kotItemId || item.id] ? "Serving..." : "Served / Distributed"}
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Section / Table Selection & Status Summary Bar (Paper Style) */}
                    <div className="flex flex-col gap-2.5 pb-3 border-b border-slate-200/80 text-xs">
                        <div className="flex flex-col lg:flex-row items-stretch lg:items-end justify-between gap-2.5">
                            {/* Side-by-side Section & Table Dropdowns (2-column 50/50 grid on mobile, flexible on tablet, side-by-side on desktop) */}
                            <div className="grid grid-cols-2 md:flex md:flex-wrap lg:flex-nowrap md:items-end gap-2 sm:gap-2.5 flex-1 min-w-0">
                                <div className="flex flex-col gap-1 min-w-0 w-full md:w-auto md:min-w-[180px]">
                                    <label
                                        htmlFor="server-select-section"
                                        className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#6B7280] truncate"
                                    >
                                        Select Section
                                    </label>
                                    <select
                                        id="server-select-section"
                                        data-testid="server-select-section"
                                        value={activeSectionFilter}
                                        onChange={(e) => handleSectionFilterChange(e.target.value)}
                                        className="w-full min-w-0 truncate rounded-lg border border-slate-200 bg-white px-2 sm:px-3 py-1.5 text-xs font-semibold text-[#1F2937] outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 cursor-pointer"
                                    >
                                        <option value="ALL">All Sections</option>
                                        {restaurantSections.length === 0 ? (
                                            <option value="" disabled>
                                                No sections available
                                            </option>
                                        ) : (
                                            restaurantSections.map((sec) => (
                                                <option key={sec} value={sec}>
                                                    {sec}
                                                </option>
                                            ))
                                        )}
                                    </select>
                                </div>

                                <div className="flex flex-col gap-1 min-w-0 w-full md:w-auto md:min-w-[200px]">
                                    <label
                                        htmlFor="server-select-table"
                                        className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#6B7280] truncate"
                                    >
                                        Select Table
                                    </label>
                                    <select
                                        id="server-select-table"
                                        data-testid="server-select-table"
                                        value={selectedTableFilter}
                                        onChange={(e) => setSelectedTableFilter(e.target.value)}
                                        className="w-full min-w-0 truncate rounded-lg border border-slate-200 bg-white px-2 sm:px-3 py-1.5 text-xs font-semibold text-[#1F2937] outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 cursor-pointer"
                                    >
                                        <option value="ALL">All Tables</option>
                                        {tablesForSelectedSection.length === 0 ? (
                                            <option value="" disabled>
                                                No tables in this section
                                            </option>
                                        ) : (
                                            tablesForSelectedSection.map((t) => {
                                                const info = getTableAvailabilityInfo(t);
                                                return (
                                                    <option key={t.id} value={String(t.id)}>
                                                        Table {t.tableNo} — {info.label}
                                                    </option>
                                                );
                                            })
                                        )}
                                    </select>
                                </div>

                                {selectedFilterTableObj && (
                                    <div
                                        data-testid="selected-table-status-badge"
                                        className="col-span-2 md:col-span-1 flex items-center gap-1.5 pb-0.5 md:pb-1 shrink-0"
                                    >
                                        <span
                                            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-bold ${getTableAvailabilityInfo(selectedFilterTableObj).badgeClass
                                                }`}
                                        >
                                            <span>Table {selectedFilterTableObj.tableNo}:</span>
                                            <span>{getTableAvailabilityInfo(selectedFilterTableObj).label}</span>
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* Search Input */}
                            <div className="relative w-full lg:w-64 shrink-0">
                                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[#6B7280]" />
                                <input
                                    id="server-table-search"
                                    name="serverTableSearch"
                                    aria-label="Search tables, waiters, guests"
                                    type="text"
                                    placeholder="Search table #, waiter, guest..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="w-full border-b border-slate-300 focus:border-orange-500 bg-transparent pl-8 pr-3 py-1.5 text-xs text-[#1F2937] placeholder:text-[#6B7280] outline-none transition"
                                />
                            </div>
                        </div>

                        {/* Table Status Legend Badges & Column Visibility Control */}
                        <div
                            data-testid="server-status-legend-row"
                            className="flex items-center justify-between gap-2 pt-1"
                        >
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] min-w-0 flex-1">
                                <span className="flex items-center gap-1.5 text-[#1F2937] whitespace-nowrap">
                                    <span className="h-2.5 w-2.5 rounded-full border border-slate-400 bg-white"></span> Available ({statusCounts.available})
                                </span>
                                <span className="flex items-center gap-1.5 text-purple-700 font-medium whitespace-nowrap">
                                    <span className="h-2.5 w-2.5 rounded-full bg-purple-500"></span> Reserved ({statusCounts.reserved})
                                </span>
                                <span className="flex items-center gap-1.5 text-sky-700 font-medium whitespace-nowrap">
                                    <span className="h-2.5 w-2.5 rounded-full bg-sky-500"></span> Occupied ({statusCounts.occupied})
                                </span>
                                {statusCounts.dirty > 0 && (
                                    <span className="flex items-center gap-1.5 text-amber-700 font-bold whitespace-nowrap">
                                        <span className="h-2.5 w-2.5 rounded-full bg-amber-500"></span> Cleaning Needed ({statusCounts.dirty})
                                    </span>
                                )}
                                <span className="flex items-center gap-1.5 text-[#6B7280] font-medium whitespace-nowrap">
                                    <span className="h-2.5 w-2.5 rounded-full bg-slate-500"></span> Blocked ({statusCounts.blocked})
                                </span>
                            </div>

                            <div className="relative shrink-0">
                                <button
                                    ref={columnVisibilityTriggerRef}
                                    type="button"
                                    data-testid="server-column-visibility-trigger"
                                    aria-label="Column Visibility"
                                    aria-expanded={isColumnVisibilityOpen}
                                    aria-controls="server-column-visibility-popover"
                                    title="Column Visibility"
                                    onClick={() => setIsColumnVisibilityOpen((prev) => !prev)}
                                    className={`flex items-center justify-center rounded-lg border w-7 h-7 sm:w-8 sm:h-8 shrink-0 transition cursor-pointer ${
                                        isColumnVisibilityOpen
                                            ? "border-orange-500 bg-orange-500 text-white shadow-xs"
                                            : "border-slate-200 bg-white text-[#6B7280] hover:text-orange-600 hover:border-orange-300"
                                    }`}
                                >
                                    <Columns3 className="h-3.5 w-3.5" />
                                </button>

                                {isColumnVisibilityOpen && (
                                    <div
                                        ref={columnVisibilityPanelRef}
                                        id="server-column-visibility-popover"
                                        data-testid="server-column-visibility-popover"
                                        role="dialog"
                                        aria-label="Column Visibility"
                                        className="absolute right-0 top-9 z-40 w-52 bg-white text-[#1F2937] rounded-xl border border-slate-200 shadow-lg p-2.5 space-y-1.5 animate-in fade-in duration-150"
                                    >
                                        <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                                            <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#6B7280]">
                                                Show Columns
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setVisibleColumns({
                                                        seats: true,
                                                        section: true,
                                                        status: true,
                                                        orderDetails: true,
                                                        server: true,
                                                        actions: true,
                                                    })
                                                }
                                                className="text-[10px] font-bold text-orange-600 hover:text-orange-700 cursor-pointer"
                                            >
                                                Reset
                                            </button>
                                        </div>
                                        <div className="space-y-1">
                                            {TABLE_COLUMN_OPTIONS.map((col) => (
                                                <label
                                                    key={col.key}
                                                    className="flex items-center gap-2 px-1.5 py-1 rounded-md hover:bg-orange-50/70 text-xs font-medium text-[#1F2937] cursor-pointer select-none"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={Boolean(visibleColumns[col.key])}
                                                        onChange={() =>
                                                            setVisibleColumns((prev) => ({
                                                                ...prev,
                                                                [col.key]: !prev[col.key],
                                                            }))
                                                        }
                                                        className="h-3.5 w-3.5 rounded border-slate-300 accent-orange-500 cursor-pointer"
                                                    />
                                                    <span>{col.label}</span>
                                                </label>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Continuous Structured Table List (Paper Style) */}
                    {tablesLoading ? (
                        <div className="flex justify-center py-10">
                            <LoaderCircle className="h-7 w-7 animate-spin text-orange-500" />
                        </div>
                    ) : filteredTables.length === 0 ? (
                        <div className="py-10 text-center text-[#6B7280] space-y-2">
                            <LayoutGrid className="h-7 w-7 mx-auto opacity-50 text-orange-500" />
                            <p className="font-bold text-xs text-[#1F2937]">No dining tables match selected section or search filter.</p>
                        </div>
                    ) : (
                        <div
                            data-testid="server-table-list"
                            className="divide-y divide-slate-200/80 border-b border-slate-200/80"
                        >
                            {filteredTables.map((table) => {
                                const isBlocked = Boolean(table.isBlocked);
                                const isDirty = table.cleaningStatus === "DIRTY" || table.status === "DIRTY";
                                const hasActiveOrders = Array.isArray(table.activeOrders) && table.activeOrders.length > 0;
                                const hasActiveSession = Boolean(
                                    (table.activeSession && !["CLOSED", "CANCELLED"].includes(String(table.activeSession.status).toUpperCase())) ||
                                    (table.session && !["CLOSED", "CANCELLED"].includes(String(table.session.status).toUpperCase()))
                                );
                                const isExplicitlyFree = !hasActiveOrders && !hasActiveSession && !isDirty && (
                                    table.status === "AVAILABLE" ||
                                    table.isOccupied === false ||
                                    table.session?.status === "CLOSED" ||
                                    table.activeSession?.status === "CLOSED"
                                );
                                const hasPendingPayment = !isBlocked && !isDirty && isTablePaymentPending(table);
                                const isOccupied = !isBlocked && !isDirty && (hasActiveOrders || hasActiveSession || (!isExplicitlyFree && Boolean(table.isOccupied || hasPendingPayment || table.status === "OCCUPIED")));
                                const isReserved = !isBlocked && !isOccupied && !isDirty && Boolean(table.isReserved || table.activeReservation);
                                const rawNo = String(table.tableNo || "").trim();
                                const readyCount = (table.id && readyItemsByTable.get(Number(table.id))) || readyItemsByTable.get(rawNo) || readyItemsByTable.get(rawNo.toLowerCase()) || 0;
                                const assignedServerLabel = table.assignedWaiterName || (!isExplicitlyFree ? table.activeSession?.waiterName : null);
                                const tableActiveItems = activeItemsByTable.get(Number(table.id)) || [];
                                const isExpanded = expandedTableId === table.id;
                                const activeOrdersCountForRow = Array.isArray(table.activeOrders) && table.activeOrders.length > 0
                                    ? table.activeOrders.length
                                    : (isOccupied ? (table.activeOrderCount || 1) : 0);

                                return (
                                    <div key={table.id}>
                                    <div
                                        data-testid={`table-card-${table.id}`}
                                        onClick={() => handleSelectTableForOrder(table)}
                                        className={`group py-2.5 sm:py-3 px-1 flex flex-col md:flex-row md:items-center justify-between gap-2.5 cursor-pointer transition hover:bg-slate-50/70 ${
                                            isBlocked ? "opacity-75" : ""
                                        }`}
                                    >
                                        {/* Col 1: Table #, Capacity, Section, Ready Alert */}
                                        <div className="min-w-0 flex-1 space-y-0.5">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <h3 className="text-sm sm:text-base font-black tracking-tight text-[#1F2937]">
                                                    {table.tableNo}
                                                </h3>
                                                {(visibleColumns.seats || visibleColumns.section) && (
                                                    <span className="text-xs text-[#6B7280]">
                                                        {[
                                                            visibleColumns.seats ? `${table.seats} Seats` : null,
                                                            visibleColumns.section ? (table.section || "Location not configured") : null,
                                                        ]
                                                            .filter(Boolean)
                                                            .join(" · ")}
                                                    </span>
                                                )}

                                                {visibleColumns.status && (isBlocked ? (
                                                    <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300">
                                                        <Lock className="h-2.5 w-2.5" /> BLOCKED
                                                    </span>
                                                ) : isDirty ? (
                                                    <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                                        <Sparkles className="h-2.5 w-2.5" /> CLEANING
                                                    </span>
                                                ) : isOccupied ? (
                                                    <span className="rounded px-2 py-0.5 text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                                                        OCCUPIED
                                                    </span>
                                                ) : isReserved ? (
                                                    <span className="rounded px-2 py-0.5 text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                                                        RESERVED
                                                    </span>
                                                ) : (
                                                    <span className="rounded px-2 py-0.5 text-[10px] font-bold bg-emerald-50 text-[#429B50] border border-emerald-200">
                                                        AVAILABLE
                                                    </span>
                                                ))}

                                                {visibleColumns.status && readyCount > 0 && (
                                                    <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] text-[#429B50] font-extrabold animate-pulse">
                                                        <Bell className="h-3 w-3" />
                                                        Ready to Distribute! ({readyCount})
                                                    </span>
                                                )}
                                            </div>

                                            {/* Operational Details Line */}
                                            {(visibleColumns.orderDetails || visibleColumns.server) && (
                                            <div className="flex items-center gap-x-3 gap-y-0.5 flex-wrap text-xs text-[#6B7280]">
                                                {visibleColumns.orderDetails && (isBlocked ? (
                                                    <span className="italic">Reason: {table.blockReason || "Maintenance"}</span>
                                                ) : isOccupied ? (
                                                    <>
                                                        <span className="font-semibold text-sky-700">
                                                            {activeOrdersCountForRow} Active Order{activeOrdersCountForRow === 1 ? "" : "s"}
                                                        </span>
                                                        {(tableActiveItems.length > 0 || hasActiveOrders) && (
                                                            <button
                                                                type="button"
                                                                data-testid={`table-items-toggle-${table.id}`}
                                                                aria-expanded={isExpanded}
                                                                aria-controls={`table-items-panel-${table.id}`}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setExpandedTableId((prev) => (prev === table.id ? null : table.id));
                                                                }}
                                                                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold transition cursor-pointer border ${
                                                                    isExpanded
                                                                        ? "bg-orange-500 text-white border-orange-500"
                                                                        : "bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100"
                                                                }`}
                                                                title={isExpanded ? "Hide table items" : "Expand table items"}
                                                            >
                                                                <span>
                                                                    {tableActiveItems.length} {tableActiveItems.length === 1 ? "Item" : "Items"}
                                                                </span>
                                                                <ChevronDown
                                                                    className={`h-3.5 w-3.5 transition-transform duration-150 ${isExpanded ? "rotate-180" : ""}`}
                                                                />
                                                            </button>
                                                        )}
                                                        {(() => {
                                                            const resolvedStatus = resolveTableActiveOrderStatus(table);
                                                            const activeStatus = (resolvedStatus === "DELIVERED" || resolvedStatus === "READY" || resolvedStatus === "PREPARING" || resolvedStatus === "PLACED" || resolvedStatus === "ACCEPTED")
                                                                ? resolvedStatus
                                                                : (hasPendingPayment ? "PAYMENT_PENDING" : resolvedStatus);
                                                            if (!activeStatus) return null;
                                                            const cfg = ORDER_STATUS_CONFIG[activeStatus] || {
                                                                label: activeStatus,
                                                                icon: "📋",
                                                                className: "bg-slate-100 text-slate-700 border-slate-300",
                                                            };
                                                            return (
                                                                <span className="inline-flex items-center gap-1">
                                                                    <span className="text-[#6B7280] text-[10px]">Order Status:</span>
                                                                    <span
                                                                        data-testid={`order-status-${table.id || table.tableNo}`}
                                                                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border ${cfg.className}`}
                                                                    >
                                                                        {cfg.icon && <span className="mr-1">{cfg.icon}</span>}
                                                                        {cfg.label}
                                                                    </span>
                                                                </span>
                                                            );
                                                        })()}
                                                    </>
                                                ) : isReserved ? (
                                                    <>
                                                        <span className="font-semibold text-purple-700">
                                                            {table.activeReservation?.customerName || "Reserved"}
                                                        </span>
                                                        <span className="font-mono text-[11px]">
                                                            {table.activeReservation?.startTime} – {table.activeReservation?.endTime}
                                                        </span>
                                                    </>
                                                ) : isDirty ? (
                                                    <span className="text-amber-700 font-semibold">
                                                        Needs cleaning before seating{hasCleaner ? " · Cleaner alerted" : ""}
                                                    </span>
                                                ) : (
                                                    <span>Click to open table & take order</span>
                                                ))}

                                                {visibleColumns.server && (
                                                <span>
                                                    Server:{" "}
                                                    <strong className={assignedServerLabel ? "text-[#1F2937]" : "text-[#6B7280] font-normal italic"}>
                                                        {assignedServerLabel || (isOccupied ? "No server assigned" : "Unassigned")}
                                                    </strong>
                                                </span>
                                                )}
                                            </div>
                                            )}
                                        </div>

                                        {/* Col 2: Row Actions */}
                                        {visibleColumns.actions && (
                                        <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                                            {hasPendingPayment && (
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setSettlementTable(table);
                                                    }}
                                                    className="px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-bold text-xs flex items-center gap-1 transition cursor-pointer"
                                                    data-testid={`settle-payment-btn-${table.id || table.tableNo}`}
                                                >
                                                    💳 Settle Payment
                                                </button>
                                            )}

                                            {isOccupied && hasSteward && (
                                                <button
                                                    type="button"
                                                    onClick={async (e) => {
                                                        e.stopPropagation();
                                                        try {
                                                            await axios.post(
                                                                `${API}/api/v1/staff/tasks/request`,
                                                                {
                                                                    restaurantId,
                                                                    tableId: table.id,
                                                                    tableNo: table.tableNo,
                                                                    title: `Service Assistance - Table ${table.tableNo}`,
                                                                    description: "Water, cutlery, or guest assistance requested by server",
                                                                    category: "SERVICE",
                                                                    taskType: "SERVICE",
                                                                    roleTarget: "STEWARD",
                                                                    priority: "MEDIUM",
                                                                },
                                                                { headers: { Authorization: `Bearer ${token}` } }
                                                            );
                                                            if (itemId && item.type !== "ORDER" && item.type !== "KOT") {
                setRealtimeItemStatusOverrides((prev) => ({
                    ...prev,
                    [itemId]: { status: "SERVED", deliveryStatus: "DELIVERED" },
                }));
            }

            showToast({
                                                                title: "Steward Called 🛎️",
                                                                message: `Service request dispatched for Table ${table.tableNo}.`,
                                                                variant: "success",
                                                            });
                                                        } catch {
                                                            if (itemId && item.type !== "ORDER" && item.type !== "KOT") {
                setRealtimeItemStatusOverrides((prev) => ({
                    ...prev,
                    [itemId]: { status: "SERVED", deliveryStatus: "DELIVERED" },
                }));
            }

            showToast({ title: "Error", message: "Failed to dispatch steward request", variant: "error" });
                                                        }
                                                    }}
                                                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#1F2937] font-semibold text-xs transition cursor-pointer"
                                                    title="Call floor steward for water, cutlery or table assistance"
                                                >
                                                    Call Steward
                                                </button>
                                            )}

                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setBlockModalTable(table);
                                                }}
                                                className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#1F2937] font-semibold text-xs inline-flex items-center gap-1 transition cursor-pointer"
                                            >
                                                {isBlocked ? <Unlock className="h-3 w-3 text-[#429B50]" /> : <Lock className="h-3 w-3 text-[#6B7280]" />}
                                                <span>{isBlocked ? "Unblock" : "Block"}</span>
                                            </button>

                                            {isOccupied && (
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        if (window.confirm(`Are you sure you want to free Table ${table.tableNo}?`)) {
                                                            handleClearTable(table);
                                                        }
                                                    }}
                                                    className="px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-[#EF4444] font-bold text-xs transition inline-flex items-center gap-1 cursor-pointer"
                                                    title="Free / Clear Table"
                                                >
                                                    <Trash2 className="h-3 w-3" />
                                                    <span>Free</span>
                                                </button>
                                            )}

                                            {!isBlocked && (
                                                <span className="px-2.5 py-1 rounded-lg bg-orange-500 text-white font-bold text-xs group-hover:bg-orange-600 transition">
                                                    Select →
                                                </span>
                                            )}
                                        </div>
                                        )}
                                    </div>
                                    {isExpanded && (
                                        <div
                                            id={`table-items-panel-${table.id}`}
                                            data-testid={`table-items-panel-${table.id}`}
                                            onClick={(e) => e.stopPropagation()}
                                            className="bg-orange-50/30 border-t border-slate-200/80 px-2 sm:px-3 py-2.5 text-xs space-y-2"
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-[#1F2937]">
                                                <span>
                                                    Table {table.tableNo} — {activeOrdersCountForRow} Active Order{activeOrdersCountForRow === 1 ? "" : "s"} — {tableActiveItems.length} {tableActiveItems.length === 1 ? "Item" : "Items"}
                                                </span>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    {assignedServerLabel && (
                                                        <span className="text-[#6B7280] font-semibold">
                                                            Assigned Server: <strong className="text-[#1F2937]">{assignedServerLabel}</strong>
                                                        </span>
                                                    )}
                                                    {isPrintServingMode && (() => {
                                                        const deliveredItemsForBulk = tableActiveItems.filter((it) =>
                                                            Boolean(it.isDelivered || it.prepStatus === "DELIVERED" || it.prepStatus === "SERVED")
                                                        );
                                                        const undeliveredItemsForBulk = tableActiveItems.filter(
                                                            (it) => !deliveredItemsForBulk.includes(it) && Boolean(it.kotItemId || it.id)
                                                        );
                                                        const allDeliveredForBulk =
                                                            tableActiveItems.length === 0 ||
                                                            (tableActiveItems.length > 0 && deliveredItemsForBulk.length === tableActiveItems.length);
                                                        const isPartiallyDeliveredForBulk =
                                                            deliveredItemsForBulk.length > 0 && undeliveredItemsForBulk.length > 0;
                                                        const isBulkDelivering = Boolean(bulkDeliveringTableIds[table.id]);

                                                        return (
                                                            <>
                                                                {isPartiallyDeliveredForBulk && (
                                                                    <span
                                                                        data-testid={`bulk-partially-delivered-${table.id}`}
                                                                        className="inline-flex items-center rounded px-2 py-0.5 text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200"
                                                                    >
                                                                        PARTIALLY DELIVERED
                                                                    </span>
                                                                )}
                                                                {allDeliveredForBulk ? (
                                                                    <span
                                                                        data-testid={`bulk-all-delivered-${table.id}`}
                                                                        className="inline-flex items-center rounded px-2.5 py-1 text-[10px] font-bold bg-emerald-50 text-[#429B50] border border-emerald-200"
                                                                    >
                                                                        ALL DELIVERED
                                                                    </span>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        data-testid={`bulk-mark-delivered-${table.id}`}
                                                                        disabled={isBulkDelivering || undeliveredItemsForBulk.length === 0}
                                                                        onClick={() => handleBulkMarkAllDelivered(table, undeliveredItemsForBulk)}
                                                                        className="inline-flex items-center justify-center rounded-md bg-orange-500 hover:bg-orange-600 disabled:opacity-50 px-3 py-1 text-[11px] font-bold text-white shadow-2xs transition cursor-pointer whitespace-nowrap"
                                                                    >
                                                                        {isBulkDelivering ? "Delivering..." : "Mark All Delivered"}
                                                                    </button>
                                                                )}
                                                            </>
                                                        );
                                                    })()}
                                                </div>
                                            </div>
                                            {tableActiveItems.length === 0 ? (
                                                <p className="text-[11px] text-[#6B7280] py-1">
                                                    All items for this table have been delivered.
                                                </p>
                                            ) : (
                                                <div className="overflow-x-auto">
                                                    <table className="w-full text-left border-collapse text-[11px]">
                                                        <thead>
                                                            <tr className="border-b border-slate-200 text-[#6B7280] uppercase text-[10px] tracking-wider">
                                                                <th className="py-1.5 pr-3 font-bold">Item</th>
                                                                <th className="py-1.5 px-2 text-right font-bold">Qty</th>
                                                                <th className="py-1.5 px-2 font-bold">Order</th>
                                                                <th className="py-1.5 px-2 font-bold">KOT</th>
                                                                <th className="py-1.5 px-2 font-bold">Kitchen Status</th>
                                                                <th className="py-1.5 px-2 font-bold">Service</th>
                                                                <th className="py-1.5 px-2 font-bold">Server</th>
                                                                {isPrintServingMode && (
                                                                    <th className="py-1.5 pl-2 text-right font-bold">Action</th>
                                                                )}
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-slate-200/70">
                                                            {tableActiveItems.map((it) => {
                                                                const isDelivered = Boolean(it.isDelivered || it.prepStatus === "DELIVERED" || it.prepStatus === "SERVED");
                                                                const isEligibleToDeliver =
                                                                    !isDelivered &&
                                                                    it.prepStatus !== "CANCELLED" &&
                                                                    Boolean(it.kotItemId);
                                                                const isDelivering = Boolean(it.kotItemId && distributingItemIds[it.kotItemId]);
                                                                const canDeliver = isEligibleToDeliver && !isDelivering;
                                                                const serviceLabel = isDelivered
                                                                    ? "Delivered"
                                                                    : it.deliveryStatus === "READY_TO_SERVE"
                                                                        ? "Ready to Serve"
                                                                        : it.deliveryStatus === "OUT_FOR_SERVICE"
                                                                            ? "Out for Service"
                                                                            : "In Kitchen";
                                                                return (
                                                                    <tr key={it.key} data-testid={`expanded-table-item-${table.id}-${it.key}`}>
                                                                        <td className="py-1.5 pr-3 font-semibold text-[#1F2937]">
                                                                            <span>{it.itemName}</span>
                                                                            {it.variantName && (
                                                                                <span className="ml-1 text-[10px] text-[#6B7280] font-normal">({it.variantName})</span>
                                                                            )}
                                                                        </td>
                                                                        <td className="py-1.5 px-2 text-right font-bold text-[#1F2937]">{it.qty}</td>
                                                                        <td className="py-1.5 px-2 font-mono text-[#6B7280]">{it.orderNo}</td>
                                                                        <td className="py-1.5 px-2 font-mono text-[#1F2937]">{it.kotNo}</td>
                                                                        <td className="py-1.5 px-2">
                                                                            <div className="flex items-center gap-1 flex-wrap">
                                                                                <span
                                                                                    className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold border ${
                                                                                        isDelivered || it.prepStatus === "READY"
                                                                                            ? "bg-emerald-50 text-[#429B50] border-emerald-200"
                                                                                            : it.prepStatus === "PREPARING"
                                                                                                ? "bg-orange-50 text-orange-700 border-orange-200"
                                                                                                : "bg-slate-100 text-slate-700 border-slate-200"
                                                                                    }`}
                                                                                >
                                                                                    {it.prepStatus}
                                                                                </span>
                                                                                {it.printStatus && (
                                                                                    <span
                                                                                        className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold border ${
                                                                                            it.printStatus === "FAILED" || it.printStatus === "PRINT_FAILED"
                                                                                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                                                                                : it.printStatus === "PRINTED"
                                                                                                    ? "bg-emerald-50 text-[#429B50] border-emerald-200"
                                                                                                    : "bg-amber-50 text-amber-700 border-amber-200"
                                                                                        }`}
                                                                                    >
                                                                                        {it.printStatus}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        </td>
                                                                        <td className="py-1.5 px-2 text-[#6B7280] font-medium">{serviceLabel}</td>
                                                                        <td className="py-1.5 px-2 text-[#6B7280]">{it.assignedServer || "—"}</td>
                                                                        {isPrintServingMode && (
                                                                            <td className="py-1.5 pl-2 text-right">
                                                                                {isDelivered ? (
                                                                                    <span
                                                                                        data-testid={`expanded-item-delivered-${it.kotItemId || it.key}`}
                                                                                        className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold bg-emerald-50 text-[#429B50] border border-emerald-200"
                                                                                    >
                                                                                        DELIVERED
                                                                                    </span>
                                                                                ) : (
                                                                                    <button
                                                                                        type="button"
                                                                                        data-testid={`expanded-item-mark-delivered-${it.kotItemId || it.key}`}
                                                                                        disabled={!canDeliver}
                                                                                        title={
                                                                                            isDelivering
                                                                                                ? "Updating delivery status..."
                                                                                                : isEligibleToDeliver
                                                                                                  ? "Mark item delivered"
                                                                                                  : "Unavailable for delivery"
                                                                                        }
                                                                                        onClick={() => canDeliver && handleMarkItemServed(it)}
                                                                                        className={`inline-flex items-center justify-center rounded-md px-2.5 py-1 text-[10px] font-bold shadow-2xs transition whitespace-nowrap ${
                                                                                            canDeliver
                                                                                                ? "bg-orange-500 hover:bg-orange-600 text-white cursor-pointer"
                                                                                                : "bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed"
                                                                                        }`}
                                                                                    >
                                                                                        {isDelivering ? "Delivering..." : "Mark Delivered"}
                                                                                    </button>
                                                                                )}
                                                                            </td>
                                                                        )}
                                                                    </tr>
                                                                );
                                                            })}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            ) : (
                /* Ordering View Mode (Active Table Order / Cart) */
                <div className="flex-1 p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-3 gap-4 max-w-7xl mx-auto w-full pb-20 lg:pb-4">
                    {/* Menu Studio Items Column */}
                    <div className="lg:col-span-2 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--app-border)]/40 pb-2">
                            <div>
                                <h2 className="text-sm sm:text-base font-bold flex items-center gap-2">
                                    <span>Ordering for Table {selectedTable?.tableNo}</span>
                                    <span className="text-xs theme-muted">({selectedTable?.seats} Seats)</span>
                                </h2>
                                <div className="flex items-center gap-2 mt-1">
                                    {(selectedTable?.assignedWaiterName || selectedTable?.activeSession?.waiterName) ? (
                                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2.5 py-0.5 rounded-full shadow-xs">
                                            <span>👤 Assigned Server:</span>
                                            <strong className="font-extrabold">{selectedTable.assignedWaiterName || selectedTable.activeSession?.waiterName}</strong>
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 rounded-full border border-slate-200 dark:border-slate-700">
                                            <span>No server assigned</span>
                                        </span>
                                    )}
                                    <span className="text-[11px] theme-muted">• Section: {selectedTable?.section || "Location not configured"}</span>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                                {isTablePaymentPending(selectedTable) && (
                                    <button
                                        type="button"
                                        onClick={() => setSettlementTable(selectedTable)}
                                        className="rounded-xl border border-orange-500 bg-orange-500 hover:bg-orange-600 px-3 py-1 text-xs font-bold text-white shadow-sm shadow-orange-500/25 transition flex items-center gap-1 cursor-pointer"
                                        data-testid={`settle-payment-selected-btn-${selectedTable?.id || selectedTable?.tableNo}`}
                                    >
                                        💳 Settle Payment
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (window.confirm(`Are you sure you want to free Table ${selectedTable?.tableNo}?`)) {
                                            handleClearTable(selectedTable);
                                        }
                                    }}
                                    className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-2.5 sm:px-3 py-1 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition flex items-center gap-1"
                                >
                                    <Trash2 className="h-3 w-3" /> Free Table
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedTable(null);
                                        setViewMode("FLOOR_PLAN");
                                        setSearchParams({}, { replace: true });
                                    }}
                                    className="rounded-xl border border-[color:var(--app-border)]/40 px-2.5 sm:px-3 py-1 text-xs font-bold theme-muted hover:bg-black/5"
                                >
                                    ← Floor Plan
                                </button>
                            </div>
                        </div>

                        {/* Ready Food Alert Banner for Selected Table */}
                        {(() => {
                            if (!selectedTable) return null;
                            const tId = Number(selectedTable.id);
                            const tRaw = String(selectedTable.tableNo || "").trim();
                            const tNorm = normalizeTableKey(tRaw);
                            const tableReadyItems = readyItemsToDistribute.filter((it) => {
                                // 1. Canonical tableId match first
                                const itTid = Number(it.tableId || it.order?.tableId || it.kot?.tableId || 0);
                                if (tId && itTid) {
                                    return itTid === tId;
                                }
                                // 2. Fallback only if no tableId exists on item: match tableNo scoped to same section
                                const itRaw = String(it.tableNo || "").trim();
                                const itNorm = normalizeTableKey(itRaw);
                                const sameNo = itRaw === tRaw || (tNorm && itNorm === tNorm);
                                if (!sameNo) return false;
                                if (it.section && selectedTable.section) {
                                    return String(it.section).trim().toLowerCase() === String(selectedTable.section).trim().toLowerCase();
                                }
                                return true;
                            });
                            if (tableReadyItems.length === 0) return null;
                            return (
                                <div className="rounded-2xl border-2 border-emerald-500/50 bg-gradient-to-r from-emerald-500/15 via-emerald-500/10 to-teal-500/15 p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-xs animate-in fade-in">
                                    <div className="flex items-center gap-2.5">
                                        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500 text-white shadow-xs">
                                            <Bell className="h-4 w-4 animate-bounce" />
                                        </span>
                                        <div>
                                            <h4 className="font-black text-xs sm:text-sm text-emerald-900 dark:text-emerald-100 flex items-center gap-2">
                                                <span>Food / Drinks Ready at Kitchen Pass for Table {selectedTable.tableNo}!</span>
                                                <span className="rounded-full bg-emerald-500 text-white px-2 py-0.2 text-[10px] font-black">
                                                    {tableReadyItems.length} Ticket(s)
                                                </span>
                                            </h4>
                                            <p className="text-[11px] text-emerald-800 dark:text-emerald-300 font-semibold mt-0.5">
                                                {tableReadyItems
                                                    .map((it) =>
                                                        it.itemsList.map((f) => `${f.qty}x ${f.name}`).join(", ")
                                                    )
                                                    .join(" • ")}
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={tableReadyItems.some((it) => distributingItemIds[it.kotItemId || it.id])}
                                        onClick={async () => {
                                            for (const it of tableReadyItems) {
                                                const itId = Number(it.kotItemId || it.id);
                                                if (itId && distributingItemIds[itId]) continue;
                                                try {
                                                    await handleMarkItemServed(it);
                                                } catch (err) {
                                                    console.warn("[Server] Batch distribute error:", err);
                                                }
                                            }
                                        }}
                                        className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95 transition disabled:opacity-60 disabled:cursor-not-allowed"
                                    >
                                        <Check className="h-3.5 w-3.5 stroke-[3]" /> Served / Distributed
                                    </button>
                                </div>
                            );
                        })()}

                        {/* Menu Categories */}
                        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-1">
                            {["ALL", "Coffee", "Breakfast", "Burgers", "Pizza", "Salads", "Desserts"].map((cat) => (
                                <button
                                    key={cat}
                                    type="button"
                                    onClick={() => setActiveCategory(cat)}
                                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition whitespace-nowrap ${activeCategory === cat ? "bg-orange-500 text-white" : "theme-muted bg-black/5 dark:bg-white/5"
                                        }`}
                                >
                                    {cat}
                                </button>
                            ))}
                        </div>

                        {/* Menu Items Grid */}
                        <div className="grid grid-cols-2 min-[480px]:grid-cols-3 sm:grid-cols-4 gap-2.5 sm:gap-3 pt-1">
                            {menuItems
                                .filter((i) => activeCategory === "ALL" || i.category === activeCategory)
                                .map((item) => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => handleAddToCart(item)}
                                        className="flex flex-col justify-between rounded-xl border border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 text-left hover:border-orange-500 transition shadow-xs cursor-pointer active:scale-98"
                                    >
                                        <div>
                                            <p className="font-bold text-xs text-[color:var(--app-text)] line-clamp-2">{item.name}</p>
                                            <p className="text-[10px] theme-muted mt-0.5">{item.category}</p>
                                        </div>
                                        <div className="flex justify-between items-center mt-3 pt-1 border-t border-gray-100 dark:border-slate-800">
                                            <span className="font-extrabold text-xs text-orange-500">{formatMoney(item.price)}</span>
                                            <span className="rounded-lg bg-orange-500 text-white px-2 py-0.5 text-[10px] font-bold">
                                                + Add
                                            </span>
                                        </div>
                                    </button>
                                ))}
                        </div>
                    </div>

                    {/* Cart & KOT Summary Column */}
                    <div id="kot-cart-section" className="rounded-2xl border border-[color:var(--app-border)]/40 bg-white dark:bg-slate-900 p-3.5 sm:p-4 space-y-4 shadow-xs flex flex-col justify-between">
                        <div className="space-y-3">
                            <div className="border-b border-[color:var(--app-border)]/40 pb-2">
                                <div className="flex justify-between items-center">
                                    <h3 className="font-bold text-sm">Table {selectedTable?.tableNo} Cart</h3>
                                    <span className="text-xs font-mono font-bold text-orange-500">{Object.keys(cart).length} Items</span>
                                </div>
                                {(selectedTable?.assignedWaiterName || selectedTable?.activeSession?.waiterName) && (
                                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-1 flex items-center gap-1">
                                        <span>👤</span> Assigned Server: <strong>{selectedTable.assignedWaiterName || selectedTable.activeSession?.waiterName}</strong>
                                    </p>
                                )}
                            </div>

                            {activePlacedOrders.length > 0 && (
                                <div className="rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/20 p-2.5 space-y-2">
                                    <div className="flex justify-between items-center text-xs font-bold text-sky-800 dark:text-sky-300">
                                        <span>Active Placed Order(s)</span>
                                        <div className="flex items-center gap-2">
                                            <span className="text-[10px] font-mono font-bold text-sky-700 dark:text-sky-300">
                                                {formatMoney(placedOrdersSubtotal)}
                                            </span>
                                            <span className="text-[10px] bg-sky-200/80 dark:bg-sky-800 text-sky-900 dark:text-sky-100 px-1.5 py-0.2 rounded-full font-mono">
                                                {activePlacedOrders.length}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="space-y-1.5 max-h-[25vh] overflow-y-auto">
                                        {activePlacedOrders.map((ord) => (
                                            <div key={ord.id || ord.orderNo} className="text-xs bg-white dark:bg-slate-800/80 p-2 rounded-lg border border-sky-100 dark:border-sky-900/40">
                                                <div className="flex justify-between items-center gap-2 font-bold text-[11px]">
                                                    <span className="text-slate-900 dark:text-white truncate">#{ord.orderNo || ord.id}</span>
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        <span className="text-sky-600 dark:text-sky-400 font-extrabold">{ord.status}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenCancelOrder(ord)}
                                                            disabled={cancellingOrder}
                                                            className="inline-flex items-center gap-1 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-2 py-0.5 text-[10px] font-bold text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/50 transition cursor-pointer disabled:opacity-50"
                                                            aria-label={`Cancel Order #${ord.orderNo || ord.id}`}
                                                        >
                                                            <XCircle className="h-3 w-3" />
                                                            Cancel Order
                                                        </button>
                                                    </div>
                                                </div>
                                                {Array.isArray(ord.items) && ord.items.length > 0 && (
                                                    <ul className="mt-1 space-y-0.5 text-[10px] text-slate-600 dark:text-slate-300">
                                                        {ord.items.map((it) => (
                                                            <li key={it.id} className="flex justify-between items-center">
                                                                <span>{it.qty || 1}× {it.itemName}</span>
                                                                {it.preparedByName && (
                                                                    <span className="text-emerald-600 dark:text-emerald-400 text-[9px]">Chef: {it.preparedByName}</span>
                                                                )}
                                                            </li>
                                                        ))}
                                                    </ul>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {tableCancelledOrders.length > 0 && (
                                <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/40 dark:bg-red-950/15 p-2.5 space-y-1.5">
                                    <div className="flex justify-between items-center text-[11px] font-bold text-red-700 dark:text-red-400">
                                        <span>Cancelled Order(s)</span>
                                        <span className="text-[10px] font-mono">{tableCancelledOrders.length}</span>
                                    </div>
                                    <div className="space-y-1 max-h-[15vh] overflow-y-auto">
                                        {tableCancelledOrders.map((ord) => (
                                            <div key={`cancelled-${ord.id || ord.orderNo}`} className="text-[11px] bg-white/80 dark:bg-slate-800/60 p-2 rounded-lg border border-red-100 dark:border-red-900/40 flex justify-between items-start gap-2">
                                                <div className="min-w-0">
                                                    <p className="font-bold text-slate-700 dark:text-slate-200 line-through">#{ord.orderNo || ord.id}</p>
                                                    {ord.cancellationReason && (
                                                        <p className="text-[10px] text-red-600 dark:text-red-400 truncate">Reason: {ord.cancellationReason}</p>
                                                    )}
                                                </div>
                                                <span className="shrink-0 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 px-2 py-0.5 text-[9px] font-extrabold">
                                                    CANCELLED
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div className="space-y-2 max-h-[40vh] sm:max-h-[50vh] overflow-y-auto">
                                {Object.values(cart).length === 0 ? (
                                    <p className="text-xs theme-muted text-center py-8">Select menu items on the left to build order.</p>
                                ) : (
                                    Object.values(cart).map((item) => (
                                        <div key={item.id} className="flex justify-between items-center rounded-xl bg-slate-50 dark:bg-slate-800/50 p-2 text-xs">
                                            <div className="min-w-0 flex-1 pr-2">
                                                <p className="font-bold text-slate-900 dark:text-white truncate">{item.name}</p>
                                                <p className="text-[10px] theme-muted">{formatMoney(item.price)} each</p>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <span className="font-mono font-bold">x{item.qty}</span>
                                                <span className="font-bold text-orange-500">{formatMoney(item.price * item.qty)}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveFromCart(item.id)}
                                                    className="text-red-400 hover:text-red-500 p-1"
                                                    title={`Remove ${item.name}`}
                                                    aria-label={`Remove ${item.name} from cart`}
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>

                        {/* Cart Footer */}
                        <div className="space-y-3 pt-3 border-t border-[color:var(--app-border)]/40">
                            {activePlacedOrders.length > 0 && (
                                <div className="flex justify-between items-center text-xs text-slate-600 dark:text-slate-300">
                                    <span>Active Placed Orders Subtotal:</span>
                                    <span className="font-mono font-bold text-slate-900 dark:text-white">{formatMoney(placedOrdersSubtotal)}</span>
                                </div>
                            )}
                            <div className="flex justify-between items-center text-sm font-bold">
                                <span>Subtotal:</span>
                                <span className="text-orange-500 font-mono text-base">{formatMoney(cartTotal)}</span>
                            </div>

                            <button
                                type="button"
                                onClick={handleSendKOT}
                                disabled={placingOrder || Object.keys(cart).length === 0}
                                className="w-full rounded-xl bg-orange-500 py-3 text-xs font-bold text-white hover:bg-orange-600 disabled:opacity-50 transition shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                            >
                                {placingOrder ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ChefHat className="h-4 w-4" />}
                                Send KOT to Kitchen
                            </button>
                        </div>
                    </div>

                    {/* Mobile Floating Cart Action Bar (< lg) */}
                    {Object.keys(cart).length > 0 && (
                        <div className="lg:hidden fixed bottom-3 left-3 right-3 z-40 bg-slate-900/95 dark:bg-slate-800/95 text-white backdrop-blur-md p-3 rounded-2xl shadow-2xl border border-slate-700 flex items-center justify-between gap-3 animate-in slide-in-from-bottom duration-200">
                            <div>
                                <p className="text-xs font-bold flex items-center gap-1.5">
                                    <ShoppingBag className="h-4 w-4 text-orange-400" />
                                    <span>{Object.values(cart).reduce((a, b) => a + b.qty, 0)} Items Selected</span>
                                </p>
                                <p className="text-[11px] font-mono font-bold text-orange-400">{formatMoney(cartTotal)}</p>
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        document.getElementById("kot-cart-section")?.scrollIntoView({ behavior: "smooth" });
                                    }}
                                    className="px-3 py-2 rounded-xl bg-slate-800 border border-slate-600 text-xs font-bold hover:bg-slate-700"
                                >
                                    View Cart
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSendKOT}
                                    disabled={placingOrder || Object.keys(cart).length === 0}
                                    className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600 shadow-md flex items-center gap-1.5 disabled:opacity-50"
                                >
                                    {placingOrder ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <ChefHat className="h-3.5 w-3.5" />}
                                    Send KOT
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Cancel Order Confirmation Dialog */}
            {cancelOrderTarget && (
                <div
                    className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
                    onClick={() => !cancellingOrder && setCancelOrderTarget(null)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="cancel-order-dialog-title"
                        className="w-full max-w-md rounded-2xl border border-[color:var(--app-border)] bg-white dark:bg-slate-900 p-5 shadow-2xl text-slate-900 dark:text-white space-y-4"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <p className="text-[11px] font-bold uppercase tracking-wider text-red-500">Cancel Order</p>
                                <h3 id="cancel-order-dialog-title" className="text-base font-bold mt-0.5">
                                    Order #{cancelOrderTarget.orderNo || cancelOrderTarget.id}
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    Table {selectedTable?.tableNo || cancelOrderTarget.tableNo || "-"} • {Array.isArray(cancelOrderTarget.items) ? cancelOrderTarget.items.length : 0} item(s)
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => !cancellingOrder && setCancelOrderTarget(null)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                aria-label="Close cancel dialog"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {["PREPARING", "READY", "PARTIALLY_DELIVERED"].includes(String(cancelOrderTarget.status || "").toUpperCase()) && (
                            <div className="rounded-xl border border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/40 p-3 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
                                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                                <div>
                                    <p className="font-bold">Kitchen preparation has already started ({cancelOrderTarget.status})</p>
                                    <p className="mt-0.5 text-[11px]">
                                        Confirming will immediately alert the kitchen and remove this order from active chef queues.
                                    </p>
                                </div>
                            </div>
                        )}

                        {cancelError && (
                            <div role="alert" className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300 font-medium">
                                {cancelError}
                            </div>
                        )}

                        <div className="space-y-2">
                            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Select Cancellation Reason</p>
                            <div className="grid grid-cols-2 gap-2">
                                {["Mistakenly placed", "Customer changed order", "Duplicate order", "Other"].map((reasonOption) => {
                                    const active = cancelReasonPreset === reasonOption;
                                    return (
                                        <button
                                            key={reasonOption}
                                            type="button"
                                            onClick={() => setCancelReasonPreset(reasonOption)}
                                            className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition cursor-pointer ${
                                                active
                                                    ? "border-red-500 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300"
                                                    : "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                                            }`}
                                        >
                                            {reasonOption}
                                        </button>
                                    );
                                })}
                            </div>
                            {cancelReasonPreset === "Other" && (
                                <input
                                    type="text"
                                    value={cancelCustomReason}
                                    onChange={(e) => setCancelCustomReason(e.target.value)}
                                    placeholder="Enter cancellation reason..."
                                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs outline-none focus:border-red-500"
                                />
                            )}
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                            <button
                                type="button"
                                onClick={() => setCancelOrderTarget(null)}
                                disabled={cancellingOrder}
                                className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
                            >
                                Go Back
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmCancelOrder}
                                disabled={cancellingOrder || (cancelReasonPreset === "Other" && !cancelCustomReason.trim())}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 transition cursor-pointer disabled:opacity-50"
                            >
                                {cancellingOrder ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                                Confirm Cancellation
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Integrated Modals & Drawers */}
            <WaitlistDrawer
                isOpen={isWaitlistOpen}
                onClose={() => setIsWaitlistOpen(false)}
                restaurantId={restaurantId}
                tables={tables}
                onWaitlistUpdated={() => refreshTables()}
            />

            <TableBlockModal
                isOpen={Boolean(blockModalTable)}
                onClose={() => setBlockModalTable(null)}
                table={blockModalTable}
                restaurantId={restaurantId}
                onSuccess={() => refreshTables()}
            />

            <MealShiftConfigModal
                isOpen={isShiftConfigOpen}
                onClose={() => setIsShiftConfigOpen(false)}
                restaurantId={restaurantId}
                initialShifts={shiftConfig}
                onSaved={(newShifts) => setShiftConfig(newShifts)}
            />

            <ReservationModal
                isOpen={isReservationModalOpen}
                onClose={() => {
                    setIsReservationModalOpen(false);
                    setEditingReservation(null);
                }}
                restaurantId={restaurantId}
                reservationToEdit={editingReservation}
                tables={tables}
                onSaved={() => {
                    refreshTables();
                    refreshReservations();
                }}
            />

            <TablePaymentSettlementModal
                isOpen={Boolean(settlementTable)}
                onClose={() => setSettlementTable(null)}
                table={settlementTable}
                restaurantId={restaurantId}
                serverName={user?.name || user?.email || "Staff"}
                restaurantInfo={user?.restaurant || null}
                onSettled={async () => {
                    applyTableRelease(settlementTable);
                    await refreshTables?.({ force: true });
                    await refreshLiveOrders?.({ force: true });
                }}
            />
        </div>
    );
}
