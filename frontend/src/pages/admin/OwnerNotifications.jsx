import { useCallback, useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import {
    AlertTriangle,
    Bell,
    Check,
    CheckCheck,
    Clock,
    Filter,
    RefreshCw,
    Search,
} from "lucide-react";
import axios from "axios";
import { API } from "../../config";
import { api } from "../../utils/apiClient";
import { getActiveStaffToken } from "../../utils/staffSessionStorage";
import { useStaffSocket } from "../../context/StaffSocketContext";
import { useAuth } from "../../context/AuthContext";
import { playNotificationSound } from "../../utils/soundPlayer";
import {
    getOwnerNotifications,
    markAllOwnerNotificationsRead,
    markOwnerNotificationRead,
    subscribeOwnerNotifications,
    appendOwnerNotification,
} from "../../utils/ownerNotifications";
import { showToast } from "../../utils/toast";
import OwnerMenuButton from "../../components/OwnerMenuButton";

const formatTime = (value) => {
    const dt = new Date(value);
    if (Number.isNaN(dt.getTime())) return "Just now";
    return dt.toLocaleString("en-IN", {
        day: "2-digit",
        month: "2-digit",
        year: "2-digit",
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
        hour12: true,
    });
};

export default function OwnerNotifications() {
    const [notifications, setNotifications] = useState([]);
    const [loading, setLoading] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [fetchError, setFetchError] = useState("");
    const [filterType, setFilterType] = useState("ALL"); // ALL | UNREAD | UNRESOLVED_KITCHEN | ORDERS | TABLES | SUCCESS | INFO
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedItemsByNotif, setSelectedItemsByNotif] = useState({});
    const [resolvingNotifId, setResolvingNotifId] = useState(null);
    const [confirmRemovalState, setConfirmRemovalState] = useState(null); // { notificationId, itemIds, tableNo }
    const [expandedNotifIds, setExpandedNotifIds] = useState({});
    const { socket } = useStaffSocket?.() || {};
    const outletCtx = typeof useOutletContext === "function" ? useOutletContext() : null;
    const { user } = useAuth?.() || {};
    const restaurantId = Number(outletCtx?.restaurantId || user?.restaurantId || user?.restaurant?.id || 0) || null;

    const unreadCount = useMemo(
        () => notifications.reduce((sum, item) => sum + (item.read ? 0 : 1), 0),
        [notifications]
    );

    const fetchBackendNotifications = useCallback(async (isRefresh = false) => {
        const token = getActiveStaffToken() || localStorage.getItem("token") || localStorage.getItem("staffToken") || sessionStorage.getItem("token");
        if (!token) {
            setNotifications([]);
            return;
        }

        setFetchError("");
        if (isRefresh) setRefreshing(true);
        else setLoading(true);

        try {
            const res = await api.get("/api/notifications", {
                params: { page: 1, limit: 100, ...(restaurantId ? { restaurantId } : {}) },
                headers: token ? { Authorization: `Bearer ${token}` } : {},
            });
            const list = res.data?.notifications || res.data?.data || [];
            if (Array.isArray(list)) {
                const seen = new Set();
                const mapped = [];
                for (const item of list) {
                    const idKey = String(item.id);
                    if (seen.has(idKey)) continue;
                    seen.add(idKey);
                    mapped.push({
                        id: item.id,
                        title: item.title || item.data?.title || item.notificationType || "Notification",
                        message: item.message || item.data?.message || "",
                        type: item.notificationType || item.type || "INFO",
                        createdAt: item.createdAt,
                        read: Boolean(item.isRead || item.read),
                        data: item.data,
                    });
                }
                setNotifications(mapped);
            }
        } catch (err) {
            const errMsg = err?.response?.data?.message || err?.message || "Failed to load notifications";
            console.warn("[OwnerNotifications] Backend fetch error:", errMsg);
            setFetchError(errMsg);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [restaurantId]);

    useEffect(() => {
        fetchBackendNotifications();
    }, [fetchBackendNotifications]);

    // Cross-component state sync: refresh when background updates arrive
    useEffect(() => {
        const handleSync = (e) => {
            if (e?.detail?.source !== "OwnerNotifications") {
                fetchBackendNotifications(true);
            }
        };
        window.addEventListener("notifications:updated", handleSync);
        return () => {
            window.removeEventListener("notifications:updated", handleSync);
        };
    }, [fetchBackendNotifications]);

    // Realtime notification socket listener
    useEffect(() => {
        if (!socket) return;

        const handleNewNotification = (notif) => {
            if (!notif) return;
            const mapped = {
                id: notif.id || `notif_${Date.now()}`,
                title: notif.title || notif.data?.title || notif.notificationType || "Notification",
                message: notif.message || notif.data?.message || "",
                type: notif.notificationType || notif.type || "INFO",
                createdAt: notif.createdAt || new Date().toISOString(),
                read: false,
                data: notif.data,
            };

            let wasAdded = false;
            setNotifications((prev) => {
                if (prev.some((p) => String(p.id) === String(mapped.id))) return prev;
                wasAdded = true;
                return [mapped, ...prev];
            });

            if (wasAdded || !notif.id) {
                appendOwnerNotification(notif);
                Promise.resolve(playNotificationSound?.("default")).catch(() => {});
                window.dispatchEvent(new CustomEvent("notifications:updated", { detail: { source: "OwnerNotifications" } }));
            }
        };

        const handleRefetch = () => {
            fetchBackendNotifications(true);
        };

        socket.on("notification:new", handleNewNotification);
        socket.on("notification:updated", handleRefetch);
        socket.on("kitchen:unfinished_items_alert", handleRefetch);
        socket.on("table:session_updated", handleRefetch);
        socket.on("food:delivered", handleRefetch);
        socket.on("order:updated", handleRefetch);
        socket.on("order:cancelled", handleRefetch);
        socket.on("order:status_updated", handleRefetch);
        socket.on("kot:status_updated", handleRefetch);

        return () => {
            socket.off("notification:new", handleNewNotification);
            socket.off("notification:updated", handleRefetch);
            socket.off("kitchen:unfinished_items_alert", handleRefetch);
            socket.off("table:session_updated", handleRefetch);
            socket.off("food:delivered", handleRefetch);
            socket.off("order:updated", handleRefetch);
            socket.off("order:cancelled", handleRefetch);
            socket.off("order:status_updated", handleRefetch);
            socket.off("kot:status_updated", handleRefetch);
        };
    }, [socket, fetchBackendNotifications]);

    const onMarkAllRead = async () => {
        setNotifications((prev) => prev.map((item) => ({ ...item, read: true })));
        markAllOwnerNotificationsRead();
        window.dispatchEvent(new CustomEvent("notifications:updated"));

        try {
            await api.patch("/api/notifications/read-all", {}, {
                params: { ...(restaurantId ? { restaurantId } : {}) },
            });
        } catch {
            try {
                await api.put("/api/notifications/read-all", {}, {
                    params: { ...(restaurantId ? { restaurantId } : {}) },
                });
            } catch (_) {}
        }
    };

    const onMarkOneRead = async (id) => {
        setNotifications((prev) =>
            prev.map((item) => (item.id === id ? { ...item, read: true } : item))
        );
        markOwnerNotificationRead(id);
        window.dispatchEvent(new CustomEvent("notifications:updated"));

        if (id && !String(id).startsWith("seed_")) {
            try {
                await api.patch(`/api/notifications/${id}/read`, {});
            } catch {
                try {
                    await api.put(`/api/notifications/${id}/read`, {});
                } catch (_) {}
            }
        }
    };

    const unresolvedKitchenNotifs = useMemo(
        () =>
            notifications.filter((n) => {
                const isAlert =
                    String(n.type || "").toUpperCase() === "UNFINISHED_KITCHEN_ITEMS_ALERT" ||
                    n.data?.alertType === "UNFINISHED_KITCHEN_ITEMS";
                if (!isAlert) return false;
                const items = Array.isArray(n.data?.items) ? n.data.items : [];
                return (
                    String(n.data?.resolutionStatus || "").toUpperCase() !== "RESOLVED" &&
                    items.some((it) => !it.resolutionState || it.resolutionState === "UNRESOLVED")
                );
            }),
        [notifications]
    );

    const toggleItemSelection = (notifId, kotItemId) => {
        setSelectedItemsByNotif((prev) => {
            const current = new Set(prev[notifId] || []);
            if (current.has(kotItemId)) current.delete(kotItemId);
            else current.add(kotItemId);
            return { ...prev, [notifId]: Array.from(current) };
        });
    };

    const handleResolveUnfinishedItems = async ({ notificationId, itemIds, action, reason = null }) => {
        if (!restaurantId || !Array.isArray(itemIds) || itemIds.length === 0) return;
        setResolvingNotifId(notificationId);
        try {
            const res = await api.post(`/owner/${restaurantId}/kitchen/unfinished-items/resolve`, {
                notificationId,
                itemIds,
                action,
                reason,
            });
            if (res.data?.ok) {
                showToast?.({
                    title: action === "REMOVE_FROM_KITCHEN" ? "Removed from Kitchen" : "Kept in Kitchen",
                    message:
                        action === "REMOVE_FROM_KITCHEN"
                            ? `${itemIds.length} item(s) cancelled and removed from active kitchen queues.`
                            : `${itemIds.length} item(s) kept in kitchen workflow.`,
                    variant: "success",
                });
                setSelectedItemsByNotif((prev) => ({ ...prev, [notificationId]: [] }));
                setConfirmRemovalState(null);
                await fetchBackendNotifications(true);
                window.dispatchEvent(new CustomEvent("notifications:updated", { detail: { source: "OwnerNotifications" } }));
            }
        } catch (err) {
            showToast?.({
                title: "Resolution Failed",
                message: err?.response?.data?.message || err?.message || "Could not resolve kitchen items",
                variant: "error",
            });
        } finally {
            setResolvingNotifId(null);
        }
    };

    // Filter & Search Notifications
    const filteredNotifications = useMemo(() => {
        return notifications.filter((item) => {
            const isUnread = !item.read;
            const typeUpper = String(item.type || "").toUpperCase();

            // Type / Unread filter
            if (filterType === "UNREAD" && !isUnread) return false;
            if (
                filterType === "UNRESOLVED_KITCHEN" &&
                !(
                    typeUpper === "UNFINISHED_KITCHEN_ITEMS_ALERT" ||
                    item.data?.alertType === "UNFINISHED_KITCHEN_ITEMS"
                )
            ) {
                return false;
            }
            if (filterType === "ORDERS" && !typeUpper.includes("ORDER") && !typeUpper.includes("DELIVER") && !typeUpper.includes("FOOD") && !typeUpper.includes("KOT")) return false;
            if (filterType === "TABLES" && !typeUpper.includes("TABLE") && !typeUpper.includes("WAITER") && !typeUpper.includes("BILL")) return false;
            if (filterType === "SUCCESS" && !["SUCCESS", "PAYMENT", "DELIVERED", "SERVED", "CLEANED", "ACCEPTED", "COMPLETED"].some((t) => typeUpper.includes(t))) return false;
            if (filterType === "INFO" && !["INFO", "SYSTEM", "TASK", "ALERT", "STOCK", "EXPIRY", "BATCH", "GRN", "BARGAIN", "WASTAGE", "SECURITY"].some((t) => typeUpper.includes(t)) && (typeUpper.includes("ORDER") || typeUpper.includes("TABLE") || typeUpper.includes("WAITER") || typeUpper.includes("BILL") || typeUpper.includes("FOOD") || typeUpper.includes("KOT"))) return false;

            // Search query
            if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase();
                const titleMatch = String(item.title || "").toLowerCase().includes(q);
                const msgMatch = String(item.message || "").toLowerCase().includes(q);
                const typeMatch = String(item.type || "").toLowerCase().includes(q);
                return titleMatch || msgMatch || typeMatch;
            }

            return true;
        });
    }, [notifications, filterType, searchQuery]);

    return (
        <div className="min-h-screen bg-[color:var(--app-bg,#f8fafc)] text-[color:var(--app-text,#0f172a)] p-3 space-y-3">
            {/* Header Bar - Compact */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[color:var(--app-border)]/40 pb-2.5">
                <div className="flex items-center gap-2">
                    <OwnerMenuButton />
                    <div className="rounded-xl bg-orange-500/10 p-1.5 text-orange-500 border border-orange-500/20">
                        <Bell className="h-4 w-4" />
                    </div>
                    <div>
                        <h1 className="text-lg font-bold tracking-tight text-[color:var(--app-text)] flex items-center gap-2">
                            Notifications Log
                            <span className="rounded-full bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-500/20 px-2 py-0.2 text-[10px] font-extrabold">
                                {unreadCount} UNREAD
                            </span>
                        </h1>
                        <p className="text-[11px] theme-muted">
                            Real-time operational activity alerts and system updates.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => fetchBackendNotifications(true)}
                        disabled={refreshing}
                        className="rounded-lg border border-[color:var(--app-border)]/60 bg-black/5 dark:bg-white/5 p-1.5 text-xs text-[color:var(--app-text)] hover:bg-black/10 dark:hover:bg-white/10 transition"
                        title="Refresh notifications"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin text-orange-500" : ""}`} />
                    </button>
                    <button
                        type="button"
                        onClick={onMarkAllRead}
                        disabled={unreadCount === 0}
                        className="rounded-lg bg-orange-500 px-3 py-1 text-xs font-bold text-white shadow-sm hover:bg-orange-600 transition disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        Mark all as read
                    </button>
                </div>
            </div>

            {/* Filter & Search Bar - Borderless "Words on Paper" */}
            <div className="flex flex-wrap items-center justify-between gap-2 py-1 text-xs">
                {/* Filter Quick Tabs */}
                <div className="flex items-center gap-1 overflow-x-auto py-0.5 text-[11px]">
                    {["ALL", "UNREAD", "UNRESOLVED_KITCHEN", "ORDERS", "TABLES", "SUCCESS", "INFO"].map((tab) => (
                        <button
                            key={tab}
                            onClick={() => setFilterType(tab)}
                            data-testid={`notif-filter-${tab}`}
                            className={`rounded-lg px-3 py-1 font-bold transition whitespace-nowrap ${
                                filterType === tab
                                    ? "bg-orange-500 text-white shadow-sm"
                                    : "theme-muted hover:text-[color:var(--app-text)] hover:bg-black/5 dark:hover:bg-white/5"
                            }`}
                        >
                            {tab === "UNRESOLVED_KITCHEN"
                                ? `UNRESOLVED KITCHEN (${unresolvedKitchenNotifs.length})`
                                : tab}
                        </button>
                    ))}
                </div>

                {/* Search Bar */}
                <div className="relative w-full md:w-56">
                    <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 theme-muted" />
                    <input
                        type="text"
                        placeholder="Search notifications..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full rounded-lg border-0 bg-black/5 dark:bg-white/5 pl-8 pr-3 py-1.5 text-xs text-[color:var(--app-text)] outline-none focus:ring-1 focus:ring-orange-500 transition"
                    />
                </div>
            </div>

            {/* Notifications List - Borderless "Words on Paper" */}
            {loading && notifications.length === 0 ? (
                <div className="py-16 text-center space-y-3">
                    <RefreshCw className="h-8 w-8 mx-auto animate-spin text-orange-500" />
                    <p className="text-xs font-semibold theme-muted">Loading notifications...</p>
                </div>
            ) : fetchError && notifications.length === 0 ? (
                <div className="py-12 text-center space-y-3 p-6 rounded-2xl bg-red-500/10 border border-red-500/20 max-w-md mx-auto">
                    <AlertTriangle className="h-8 w-8 mx-auto text-red-500" />
                    <div className="space-y-1">
                        <p className="text-xs font-bold text-red-600 dark:text-red-400">Failed to load notifications</p>
                        <p className="text-[11px] theme-muted">{fetchError}</p>
                    </div>
                    <button
                        type="button"
                        onClick={() => fetchBackendNotifications()}
                        className="rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-orange-600 transition"
                    >
                        Retry
                    </button>
                </div>
            ) : filteredNotifications.length === 0 ? (
                <div className="py-12 text-center theme-muted space-y-1.5">
                    <Bell className="h-6 w-6 mx-auto opacity-40" />
                    <p className="font-bold text-xs">
                        {filterType !== "ALL" || searchQuery.trim()
                            ? "No notifications matching your filter."
                            : "No notifications found."}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {filterType !== "ALL" || searchQuery.trim()
                            ? "Try adjusting or clearing your filters."
                            : "Operational activity alerts and system events will appear here in real-time."}
                    </p>
                </div>
            ) : (
                <div className="space-y-0.5">
                    {filteredNotifications.map((item) => {
                        const isUnread = !item.read;
                        const typeUpper = String(item.type || "INFO").toUpperCase();
                        const isSuccess = typeUpper.includes("SUCCESS") || typeUpper.includes("CLEANED") || typeUpper.includes("DELIVER") || typeUpper.includes("SERVED");
                        const isOrder = (typeUpper.includes("ORDER") || typeUpper.includes("BILL")) && !isSuccess;
                        const isTable = typeUpper.includes("TABLE") || typeUpper.includes("CLEAN");
                        const tableNo = item.data?.tableNo || item.data?.table_number || item.metadata?.tableNo;

                        return (
                            <div
                                key={item.id}
                                className={`flex items-start justify-between gap-3 px-3 py-2.5 rounded-xl transition hover:bg-black/5 dark:hover:bg-white/5 ${
                                    isUnread ? "bg-orange-500/5 dark:bg-orange-950/20" : ""
                                }`}
                            >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                    {/* Line 1: Title, Type Badge, New Indicator */}
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {isUnread && (
                                            <span className="h-1.5 w-1.5 rounded-full bg-orange-500 flex-shrink-0" title="Unread" />
                                        )}
                                        <h4 className={`text-xs ${isUnread ? "font-extrabold text-[color:var(--app-text)]" : "font-semibold text-[color:var(--app-text)]/90"}`}>
                                            {item.title}
                                        </h4>
                                        <span className={`text-[9px] font-extrabold px-2 py-0.5 rounded-full uppercase tracking-wider ${
                                            isSuccess ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" :
                                            isOrder ? "bg-amber-500/15 text-amber-600 dark:text-amber-400" :
                                            isTable ? "bg-purple-500/15 text-purple-600 dark:text-purple-400" :
                                            "bg-sky-500/15 text-sky-600 dark:text-sky-400"
                                        }`}>
                                            {item.type}
                                        </span>
                                        {tableNo && (
                                            <span className="text-[9px] font-extrabold px-2 py-0.5 rounded-md bg-orange-500/10 text-orange-600 dark:text-orange-400">
                                                Table {tableNo}
                                            </span>
                                        )}
                                    </div>

                                    {/* Line 2: Message Content */}
                                    <p className="text-[11px] theme-muted leading-relaxed">
                                        {item.message}
                                    </p>

                                    {/* Unfinished Kitchen Items Interactive Resolution Panel */}
                                    {(typeUpper === "UNFINISHED_KITCHEN_ITEMS_ALERT" ||
                                        item.data?.alertType === "UNFINISHED_KITCHEN_ITEMS") &&
                                        Array.isArray(item.data?.items) &&
                                        item.data.items.length > 0 && (() => {
                                            const alertItems = item.data.items;
                                            const unresolvedItems = alertItems.filter(
                                                (it) => !it.resolutionState || it.resolutionState === "UNRESOLVED"
                                            );
                                            const isExpanded = expandedNotifIds[item.id] ?? unresolvedItems.length > 0;
                                            const selectedIds = (selectedItemsByNotif[item.id] || []).length > 0
                                                ? selectedItemsByNotif[item.id]
                                                : unresolvedItems.map((it) => Number(it.kotItemId)).filter(Boolean);
                                            const isBusy = resolvingNotifId === item.id;

                                            return (
                                                <div
                                                    data-testid={`unfinished-kitchen-panel-${item.id}`}
                                                    className="mt-2 rounded-xl border border-amber-200 bg-amber-50/50 p-2.5 space-y-2"
                                                >
                                                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-extrabold text-amber-900">
                                                                {unresolvedItems.length > 0
                                                                    ? `${unresolvedItems.length} Unresolved of ${alertItems.length} Item(s)`
                                                                    : `All ${alertItems.length} Item(s) Resolved`}
                                                            </span>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setExpandedNotifIds((prev) => ({
                                                                        ...prev,
                                                                        [item.id]: !isExpanded,
                                                                    }))
                                                                }
                                                                className="text-orange-600 font-bold hover:underline cursor-pointer"
                                                            >
                                                                {isExpanded ? "Hide details" : "View details"}
                                                            </button>
                                                        </div>
                                                        {unresolvedItems.length > 0 && (
                                                            <div className="flex items-center gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    data-testid={`keep-in-kitchen-${item.id}`}
                                                                    disabled={isBusy || selectedIds.length === 0}
                                                                    onClick={() =>
                                                                        handleResolveUnfinishedItems({
                                                                            notificationId: item.id,
                                                                            itemIds: selectedIds,
                                                                            action: "KEEP_IN_KITCHEN",
                                                                        })
                                                                    }
                                                                    className="rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 px-2.5 py-1 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                                                                >
                                                                    Keep in Kitchen
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    data-testid={`remove-from-kitchen-${item.id}`}
                                                                    disabled={isBusy || selectedIds.length === 0}
                                                                    onClick={() =>
                                                                        setConfirmRemovalState({
                                                                            notificationId: item.id,
                                                                            itemIds: selectedIds,
                                                                            tableNo: tableNo || item.data?.tableNo || "",
                                                                        })
                                                                    }
                                                                    className="rounded-lg bg-red-600 hover:bg-red-700 text-white px-2.5 py-1 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                                                                >
                                                                    Remove from Kitchen
                                                                </button>
                                                            </div>
                                                        )}
                                                    </div>

                                                    {isExpanded && (
                                                        <div className="space-y-1">
                                                            {alertItems.map((it) => {
                                                                const kotItemId = Number(it.kotItemId);
                                                                const isUnresolved = !it.resolutionState || it.resolutionState === "UNRESOLVED";
                                                                const isChecked = selectedIds.includes(kotItemId);
                                                                return (
                                                                    <div
                                                                        key={kotItemId}
                                                                        data-testid={`unfinished-item-row-${kotItemId}`}
                                                                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white border border-amber-200/80 px-2.5 py-1.5 text-[11px]"
                                                                    >
                                                                        <div className="flex items-center gap-2 min-w-0">
                                                                            {isUnresolved && (
                                                                                <input
                                                                                    type="checkbox"
                                                                                    checked={isChecked}
                                                                                    onChange={() => toggleItemSelection(item.id, kotItemId)}
                                                                                    aria-label={`Select ${it.itemName}`}
                                                                                    className="rounded border-slate-300 text-orange-500 focus:ring-orange-500"
                                                                                />
                                                                            )}
                                                                            <span className="font-bold text-slate-900">
                                                                                {it.qty}x {it.itemName}
                                                                            </span>
                                                                            <span className="font-mono text-slate-500">
                                                                                {it.kotNo}
                                                                            </span>
                                                                            {it.orderNo && (
                                                                                <span className="font-mono text-slate-400">
                                                                                    ({it.orderNo})
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <div className="flex items-center gap-2">
                                                                            <span className="text-slate-500">
                                                                                Pending {it.pendingMinutes ?? 0}m
                                                                            </span>
                                                                            <span
                                                                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                                                                    it.resolutionState === "CANCELLED"
                                                                                        ? "bg-red-50 text-red-700 border border-red-200"
                                                                                        : it.resolutionState === "KEPT_IN_KITCHEN"
                                                                                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                                                          : "bg-amber-50 text-amber-800 border border-amber-200"
                                                                                }`}
                                                                            >
                                                                                {it.resolutionState && it.resolutionState !== "UNRESOLVED"
                                                                                    ? it.resolutionState
                                                                                    : it.status}
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })()}
                                </div>

                                {/* Right Column: Time & Mark Read Action */}
                                <div className="flex items-center gap-2 flex-shrink-0 text-[10px] theme-muted pt-0.5">
                                    <span className="flex items-center gap-1 whitespace-nowrap">
                                        <Clock className="h-3 w-3 opacity-60" />
                                        {formatTime(item.createdAt)}
                                    </span>

                                    {isUnread ? (
                                        <button
                                            type="button"
                                            onClick={() => onMarkOneRead(item.id)}
                                            className="rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400 px-2 py-0.5 font-bold hover:bg-orange-500 hover:text-white transition flex items-center gap-0.5"
                                            title="Mark Read"
                                        >
                                            <Check className="h-3 w-3" />
                                            Read
                                        </button>
                                    ) : (
                                        <span className="text-emerald-500 flex items-center gap-0.5 font-medium">
                                            <CheckCheck className="h-3 w-3" />
                                            Read
                                        </span>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
            {/* Confirmation Modal for Removing Unfinished Items from Kitchen */}
            {confirmRemovalState && (
                <div
                    data-testid="confirm-remove-kitchen-modal"
                    className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
                    onClick={() => setConfirmRemovalState(null)}
                >
                    <div
                        className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-4 space-y-3 shadow-xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h3 className="text-sm font-extrabold text-slate-900">
                            Confirm Remove from Kitchen
                        </h3>
                        <p className="text-xs text-slate-600">
                            Are you sure you want to cancel {confirmRemovalState.itemIds.length} unfinished item(s)
                            {confirmRemovalState.tableNo ? ` for Table ${confirmRemovalState.tableNo}` : ""}? Cancelled items will be removed from active kitchen queues and preserved in audit history.
                        </p>
                        <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => setConfirmRemovalState(null)}
                                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                data-testid="confirm-remove-kitchen-btn"
                                disabled={resolvingNotifId === confirmRemovalState.notificationId}
                                onClick={() =>
                                    handleResolveUnfinishedItems({
                                        notificationId: confirmRemovalState.notificationId,
                                        itemIds: confirmRemovalState.itemIds,
                                        action: "REMOVE_FROM_KITCHEN",
                                        reason: `Owner removed unfinished items after Table ${confirmRemovalState.tableNo || ""} was marked free`.trim(),
                                    })
                                }
                                className="rounded-lg bg-red-600 hover:bg-red-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                            >
                                {resolvingNotifId === confirmRemovalState.notificationId
                                    ? "Removing..."
                                    : "Confirm Cancellation"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
