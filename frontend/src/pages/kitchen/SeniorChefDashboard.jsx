import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { LoaderCircle } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useStaffSocket } from "../../context/StaffSocketContext";
import { api } from "../../utils/apiClient";
import { resolveEffectiveStaffRole, isSeniorChef as isSeniorChefCheck } from "../../utils/staffRole";
import { showToast } from "../../utils/toast";
import KdsSidebar from "../../components/kitchen/KdsSidebar";
import KitchenAssignmentDrawer from "../../components/KitchenAssignmentDrawer";
import DashboardHeader from "../../components/kitchen/dashboard/DashboardHeader";
import KitchenKpiCards from "../../components/kitchen/dashboard/KitchenKpiCards";
import ChefWorkforcePanel from "../../components/kitchen/dashboard/ChefWorkforcePanel";
import StationPerformance from "../../components/kitchen/dashboard/StationPerformance";
import LiveOrderOverview from "../../components/kitchen/dashboard/LiveOrderOverview";
import SeniorChefActionCenter from "../../components/kitchen/dashboard/SeniorChefActionCenter";
import KitchenAnalytics from "../../components/kitchen/dashboard/KitchenAnalytics";
import RecentKitchenActivity from "../../components/kitchen/dashboard/RecentKitchenActivity";
import DashboardQuickActions from "../../components/kitchen/dashboard/DashboardQuickActions";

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

const ACTIVE_ORDER_STATUSES = new Set(["PLACED", "ACCEPTED", "PREPARING", "READY"]);

const mapOrderStatusToKotStatus = (orderStatus) => {
    const s = String(orderStatus || "").toUpperCase();
    if (s === "PLACED") return "PENDING";
    if (s === "DELIVERED" || s === "SERVED" || s === "COMPLETED") return "SERVED";
    if (["ACCEPTED", "PREPARING", "READY", "CANCELLED"].includes(s)) return s;
    return "PENDING";
};

const isTimestampInDateRange = (createdAtIso, dateRange, nowMs = Date.now()) => {
    if (!createdAtIso) return false;
    const createdMs = new Date(createdAtIso).getTime();
    if (!Number.isFinite(createdMs)) return false;

    const now = new Date(nowMs);
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const dayMs = 86400000;

    if (dateRange === "yesterday") {
        return createdMs >= startOfToday - dayMs && createdMs < startOfToday;
    }
    if (dateRange === "last7days") {
        return createdMs >= startOfToday - 6 * dayMs;
    }
    if (dateRange === "last30days") {
        return createdMs >= startOfToday - 29 * dayMs;
    }
    return createdMs >= startOfToday;
};

const mapOrderToFallbackKot = (order, defaultStation = null) => {
    const mappedStatus = mapOrderStatusToKotStatus(order?.status);
    const items = (Array.isArray(order?.items) ? order.items : []).map((item, idx) => ({
        id: item.id || `ord-${order.id}-item-${idx}`,
        itemName: item.name || item.itemName || "Item",
        qty: Number(item.qty || 1),
        status: item.prepStatus || mappedStatus,
        assignedChefId: item.assignedChefId || null,
        assignedChefName: item.assignedChefName || null,
    }));

    return {
        id: `order-${order.id}`,
        orderId: order.id,
        kotNo: order.orderNo || `ORD-${order.id}`,
        status: mappedStatus,
        priority: String(order.priority || "NORMAL").toUpperCase(),
        tableNo: order.tableNo || null,
        stationId: defaultStation?.id || null,
        stationName: defaultStation?.name || "Main Kitchen",
        estimatedPrepTimeMinutes: 15,
        createdAt: order.createdAt,
        waiterName: order.customerName || order.orderSource || "POS",
        items,
        order,
        isOrderFallback: true,
    };
};

export default function SeniorChefDashboard() {
    const { user, logout } = useAuth();
    const { socket, connected } = useStaffSocket();
    const navigate = useNavigate();

    const restaurantId = Number(
        user?.restaurantId ||
        user?.restaurant?.id ||
        user?.restaurant_id ||
        localStorage.getItem("restaurantId") ||
        localStorage.getItem("selectedRestaurantId") ||
        1
    );
    const restaurantName = String(user?.restaurant?.name || "Bean House").trim() || "Bean House";
    const effectiveRole = resolveEffectiveStaffRole(user?.role, user?.designation);
    const isSeniorChefUser = isSeniorChefCheck(user?.role, user?.designation);

    if (user && effectiveRole === "CHEF" && !isSeniorChefUser) {
        const targetId = user?.id || user?.userId;
        return <Navigate to={targetId ? `/kitchen/chef/${targetId}` : "/"} replace />;
    }

    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [dateRange, setDateRange] = useState("today");
    const [kots, setKots] = useState([]);
    const [stations, setStations] = useState([]);
    const [workload, setWorkload] = useState({ chefs: [] });
    const [historyItems, setHistoryItems] = useState([]);
    const [historySummary, setHistorySummary] = useState({
        completedItems: 0,
        completedKots: 0,
        activeChefs: 0,
        avgPrepTimeMinutes: 0,
        overdueCompletions: 0,
    });
    const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState("");
    const [nowTick, setNowTick] = useState(() => Date.now());

    // Assignment drawer reuse
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [drawerKot, setDrawerKot] = useState(null);
    const [isSubmittingAssignment, setIsSubmittingAssignment] = useState(false);

    useEffect(() => {
        const timer = setInterval(() => setNowTick(Date.now()), 30000);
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
            // ignore
        }
    }, []);

    const loadDashboardData = useCallback(async ({ silent = false } = {}) => {
        if (!restaurantId) return;
        if (!silent) setLoading(true);
        else setRefreshing(true);
        setError("");

        try {
            const kotParams =
                dateRange === "today"
                    ? { limit: 100 }
                    : { scope: "history", preset: dateRange, limit: 100 };

            const [kotsRes, ordersRes, workloadRes, stationsRes, historyRes] = await Promise.all([
                api.get(`/owner/${restaurantId}/kots`, { params: kotParams }).catch((e) => {
                    throw e;
                }),
                api.get(`/owner/${restaurantId}/orders`).catch(() => ({ data: { orders: [] } })),
                api.get(`/owner/${restaurantId}/kitchen/workload`).catch(() => ({ data: { chefs: [] } })),
                api.get(`/owner/${restaurantId}/stations`).catch(() => ({ data: { stations: [] } })),
                api.get(`/owner/${restaurantId}/kitchen/history`, {
                    params: { dateRange, page: 1, limit: 30 },
                }).catch(() => ({ data: {} })),
            ]);

            const rawKots = Array.isArray(kotsRes.data?.kots) ? kotsRes.data.kots : [];
            const rawOrders = Array.isArray(ordersRes.data?.orders) ? ordersRes.data.orders : [];
            const loadedStations = Array.isArray(stationsRes.data?.stations) ? stationsRes.data.stations : [];
            const defaultStation = loadedStations.find((s) => s.isDefault) || loadedStations[0] || null;

            const representedOrderIds = new Set(
                rawKots.map((k) => Number(k.orderId || k.order?.id || 0)).filter(Boolean)
            );
            const nowMs = Date.now();
            const fallbackKots = rawOrders
                .filter((ord) => {
                    if (!ord?.id || representedOrderIds.has(Number(ord.id))) return false;
                    const ordStatus = String(ord.status || "").toUpperCase();
                    if (dateRange === "today") {
                        return isTimestampInDateRange(ord.createdAt, "today", nowMs) || ACTIVE_ORDER_STATUSES.has(ordStatus);
                    }
                    return isTimestampInDateRange(ord.createdAt, dateRange, nowMs);
                })
                .map((ord) => mapOrderToFallbackKot(ord, defaultStation));

            setKots([...rawKots, ...fallbackKots]);
            setWorkload(workloadRes.data && Array.isArray(workloadRes.data.chefs) ? workloadRes.data : { chefs: [] });
            setStations(loadedStations);

            const histData = historyRes.data || {};
            const flatItems = Array.isArray(histData.items)
                ? histData.items
                : Array.isArray(histData.groupedByDate)
                    ? histData.groupedByDate.flatMap((g) => g.items || [])
                    : [];
            setHistoryItems(flatItems);
            if (histData.summary) {
                setHistorySummary(histData.summary);
            }
        } catch (err) {
            setError(err?.response?.data?.message || err?.message || "Failed to load Senior Chef Dashboard");
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [restaurantId, dateRange]);

    useEffect(() => {
        loadDashboardData();
        fetchUnreadCount();
    }, [loadDashboardData, fetchUnreadCount]);

    const hadDisconnectRef = useRef(false);
    useEffect(() => {
        if (!socket) return undefined;

        const sync = () => {
            loadDashboardData({ silent: true });
            fetchUnreadCount();
        };
        const onDisconnect = () => {
            hadDisconnectRef.current = true;
        };
        const onConnect = () => {
            if (!hadDisconnectRef.current) return;
            hadDisconnectRef.current = false;
            sync();
        };

        const events = [
            "kot_created",
            "kot:created",
            "kot:status_updated",
            "kot:item_updated",
            "kot:priority_updated",
            "order:created",
            "order:updated",
            "order:cancelled",
            "kot:cancelled",
            "order:status_updated",
            "kitchen:workload_updated",
            "kitchen:item_assigned",
            "kitchen:item_reassigned",
            "kitchen:item_unassigned",
            "kitchen:item_self_picked",
            "kitchen:item_status_updated",
            "kitchen:item_ready",
            "kitchen.item.ready",
            "kitchen.item.preparing",
            "kitchen:item_served",
            "server.item.picked_up",
            "server.item.delivered",
            "order.status.updated",
            "table.status.updated",
            "food:delivered",
            "notification:new",
        ];

        socket.on("disconnect", onDisconnect);
        socket.on("connect", onConnect);
        events.forEach((ev) => socket.on(ev, sync));

        return () => {
            socket.off("disconnect", onDisconnect);
            socket.off("connect", onConnect);
            events.forEach((ev) => socket.off(ev, sync));
        };
    }, [socket, loadDashboardData, fetchUnreadCount]);

    // Real-data KPI & Alert derivations
    const derived = useMemo(() => {
        const chefs = workload.chefs || [];
        const newKots = kots.filter((k) => ["PENDING", "ACCEPTED", "PRINTED", "PRINT_FAILED"].includes(k.status));
        const preparingKots = kots.filter((k) => k.status === "PREPARING");
        const readyKots = kots.filter((k) => k.status === "READY");
        const estimatedReadyKots = kots.filter((k) => k.status === "READY_ESTIMATED");
        const urgentKots = kots.filter((k) => k.priority === "URGENT" && !["SERVED", "CANCELLED"].includes(k.status));
        const delayedKots = kots.filter((k) => {
            if (["READY", "READY_ESTIMATED", "SERVED", "CANCELLED"].includes(k.status)) return false;
            return getSlaStatus(k.createdAt, k.estimatedPrepTimeMinutes, nowTick).label === "OVERDUE";
        });

        let pendingItemsCount = 0;
        let preparingItemsCount = 0;
        let readyItemsCount = 0;
        let outForServiceItemsCount = 0;
        let deliveredItemsCount = 0;
        let unassignedItems = 0;
        let firstUnassignedKot = null;

        const orderItemSets = new Map();

        for (const k of kots) {
            if (["PENDING", "ACCEPTED", "PRINTED", "PRINT_FAILED"].includes(k.status)) {
                pendingItemsCount += (k.items || []).filter((it) => it.status !== "CANCELLED" && it.status !== "SERVED" && it.status !== "DELIVERED").length;
            }
            for (const it of k.items || []) {
                const itSt = String(it.status || "").toUpperCase();
                if (itSt === "CANCELLED") continue;
                if (itSt === "PREPARING") preparingItemsCount += 1;
                else if (itSt === "READY") readyItemsCount += 1;
                else if (itSt === "OUT_FOR_SERVICE") outForServiceItemsCount += 1;
                else if (itSt === "SERVED" || itSt === "DELIVERED") deliveredItemsCount += 1;

                if (k.orderId) {
                    if (!orderItemSets.has(k.orderId)) orderItemSets.set(k.orderId, []);
                    orderItemSets.get(k.orderId).push(itSt);
                }
            }
            if (!["SERVED", "CANCELLED"].includes(k.status)) {
                const kotUnassigned = (k.items || []).filter(
                    (it) => !it.assignedChefId && !["CANCELLED", "SERVED", "DELIVERED", "READY", "OUT_FOR_SERVICE"].includes(it.status)
                );
                if (kotUnassigned.length > 0) {
                    unassignedItems += kotUnassigned.length;
                    if (!firstUnassignedKot) firstUnassignedKot = k;
                }
            }
        }

        let partiallyDeliveredOrdersCount = 0;
        for (const statuses of orderItemSets.values()) {
            const hasDel = statuses.some((s) => s === "SERVED" || s === "DELIVERED");
            const hasUndel = statuses.some((s) => s !== "SERVED" && s !== "DELIVERED");
            if (hasDel && hasUndel) partiallyDeliveredOrdersCount += 1;
        }
        const pendingDeliveriesCount = readyItemsCount + outForServiceItemsCount;

        const totalCapacity = chefs.reduce((sum, c) => sum + Math.max(1, Number(c.capacity || 10)), 0);
        const totalAssignedItems = chefs.reduce((sum, c) => sum + Number(c.assigned || 0), 0);
        const utilizationPercent = totalCapacity > 0 ? Math.min(100, Math.round((totalAssignedItems / totalCapacity) * 100)) : 0;
        const activeChefs = chefs.filter((c) => Number(c.assigned || 0) > 0 || Number(c.preparing || 0) > 0).length;
        const overloadedChefs = chefs.filter((c) => {
            const cap = Math.max(1, Number(c.capacity || 10));
            return (Number(c.assigned || 0) / cap) * 100 >= 80;
        });

        const completedToday = Number(historySummary?.completedItems || 0);
        const overdueCompletions = Number(historySummary?.overdueCompletions || 0);
        const onTimeCompletions = Math.max(0, completedToday - overdueCompletions);
        const slaCompliancePercent = completedToday > 0 ? Math.round((onTimeCompletions / completedToday) * 100) : null;

        return {
            kpis: {
                totalOrdersToday: kots.length,
                completedToday,
                newOrders: newKots.length,
                pendingItemsCount,
                preparingItemsCount,
                readyItemsCount,
                outForServiceItemsCount,
                deliveredItemsCount,
                pendingDeliveriesCount,
                partiallyDeliveredOrdersCount,
                preparingOrders: preparingKots.length,
                readyOrders: readyKots.length + estimatedReadyKots.length,
                delayedOrders: delayedKots.length,
                unassignedItems,
                activeChefs,
                totalChefs: chefs.length,
                totalAssignedItems,
                totalCapacity,
                utilizationPercent,
                slaCompliancePercent,
                slaSampleSize: completedToday,
                onTimeCompletions,
                avgPrepTimeMinutes: Number(historySummary?.avgPrepTimeMinutes || 0),
            },
            delayedKots,
            urgentKots,
            estimatedReadyKots,
            overloadedChefs,
            firstUnassignedKot,
        };
    }, [kots, workload.chefs, historySummary, nowTick]);

    const handleOpenAssignDrawer = (kot = null) => {
        const realKots = kots.filter((k) => !k.isOrderFallback);
        const target =
            (kot && !kot.isOrderFallback ? kot : null) ||
            (derived.firstUnassignedKot && !derived.firstUnassignedKot.isOrderFallback ? derived.firstUnassignedKot : null) ||
            realKots[0] ||
            null;
        if (!target) {
            showToast({ title: "No Active Tickets", message: "There are no active KOTs to assign.", variant: "info" });
            return;
        }
        setDrawerKot(target);
        setDrawerOpen(true);
    };

    const handleAssignItem = async (itemId, chefId) => {
        setIsSubmittingAssignment(true);
        try {
            const res = await api.post(`/owner/${restaurantId}/kitchen/items/${itemId}/assign`, { chefId });
            if (res.data?.ok) {
                showToast({ title: "Chef Assigned", message: "Item assigned successfully.", variant: "success" });
                await loadDashboardData({ silent: true });
            }
        } catch (err) {
            showToast({ title: "Assignment Failed", message: err?.response?.data?.message || "Unable to assign item", variant: "error" });
        } finally {
            setIsSubmittingAssignment(false);
        }
    };

    const handleAssignEntireKot = async (kotId, chefId) => {
        setIsSubmittingAssignment(true);
        try {
            const res = await api.post(`/owner/${restaurantId}/kitchen/kots/${kotId}/assign`, { chefId });
            if (res.data?.ok) {
                showToast({ title: "KOT Assigned", message: "All unassigned items dispatched.", variant: "success" });
                await loadDashboardData({ silent: true });
                setDrawerOpen(false);
            }
        } catch (err) {
            showToast({ title: "Assignment Failed", message: err?.response?.data?.message || "Unable to assign KOT", variant: "error" });
        } finally {
            setIsSubmittingAssignment(false);
        }
    };

    return (
        <div
            data-testid="senior-chef-dashboard-shell"
            className="min-h-screen lg:h-screen w-screen flex bg-white text-[#1F2937] font-sans overflow-x-hidden lg:overflow-hidden"
        >
            <KdsSidebar
                restaurantName={restaurantName}
                user={user}
                activeItem="dashboard"
                isOpen={sidebarOpen}
                onClose={() => setSidebarOpen(false)}
                onNavigate={(item) => {
                    setSidebarOpen(false);
                    navigate(item.path);
                }}
                onOpenProfile={() => {
                    setSidebarOpen(false);
                    navigate("/kitchen/profile");
                }}
                onLogout={() => logout && logout()}
            />

            <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-white">
                <DashboardHeader
                    chefName={user?.name || user?.username || "Senior Chef"}
                    restaurantName={restaurantName}
                    connected={connected}
                    dateRange={dateRange}
                    onDateRangeChange={setDateRange}
                    refreshing={refreshing}
                    onRefresh={() => {
                        loadDashboardData({ silent: true });
                        fetchUnreadCount();
                    }}
                    unreadNotificationCount={unreadNotificationCount}
                    onOpenNotifications={() => navigate("/kitchen/notifications")}
                    onOpenSidebar={() => setSidebarOpen(true)}
                />

                <main className="flex-1 overflow-y-auto overflow-x-hidden px-5 py-4 sm:px-8 sm:py-5 space-y-6 bg-white">
                    {error && (
                        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-[#EF4444]/40 bg-red-50 p-3 text-xs text-[#EF4444]">
                            <span className="font-semibold">{error}</span>
                            <button
                                type="button"
                                onClick={() => loadDashboardData()}
                                className="rounded-lg border border-red-300 bg-white px-3 py-1 font-bold text-[#EF4444] hover:bg-red-100 cursor-pointer"
                            >
                                Retry
                            </button>
                        </div>
                    )}

                    {loading ? (
                        <div className="flex items-center justify-center gap-2 py-24 text-sm text-[#6B7280]">
                            <LoaderCircle size={20} className="animate-spin text-orange-500" />
                            Loading Senior Chef Dashboard...
                        </div>
                    ) : (
                        <>
                            <DashboardQuickActions onNavigate={(path) => navigate(path)} />

                            <KitchenKpiCards kpis={derived.kpis} onNavigateKds={(path) => navigate(path)} />

                            <StationPerformance
                                stations={stations}
                                kots={kots}
                                getSlaStatus={(c, e) => getSlaStatus(c, e, nowTick)}
                                onSelectStation={(stId) => navigate(`/kitchen?stationId=${stId}`)}
                            />

                            <ChefWorkforcePanel
                                chefs={workload.chefs || []}
                                stations={stations}
                                kots={kots}
                                historyItems={historyItems}
                                onOpenAssignDrawer={() => handleOpenAssignDrawer()}
                                onSelectChefKds={(chefId) => navigate(`/kitchen?chef=${chefId}`)}
                            />

                            <LiveOrderOverview
                                kots={kots}
                                getSlaStatus={(c, e) => getSlaStatus(c, e, nowTick)}
                                onViewAllOrders={() => navigate("/kitchen")}
                            />

                            <KitchenAnalytics
                                historySummary={historySummary}
                                kots={kots}
                                chefs={workload.chefs || []}
                                stations={stations}
                            />

                            <div
                                data-testid="dashboard-bottom-panels"
                                className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start"
                            >
                                <SeniorChefActionCenter
                                    unassignedCount={derived.kpis.unassignedItems}
                                    delayedKots={derived.delayedKots}
                                    urgentKots={derived.urgentKots}
                                    estimatedReadyKots={derived.estimatedReadyKots}
                                    overloadedChefs={derived.overloadedChefs}
                                    utilizationPercent={derived.kpis.utilizationPercent}
                                    connected={connected}
                                    onAssignChef={() => handleOpenAssignDrawer()}
                                    onOpenKitchen={(path) => navigate(typeof path === "string" ? path : "/kitchen")}
                                    onOpenNotifications={() => navigate("/kitchen/notifications")}
                                />

                                <RecentKitchenActivity kots={kots} historyItems={historyItems} />
                            </div>
                        </>
                    )}
                </main>
            </div>

            <KitchenAssignmentDrawer
                isOpen={drawerOpen}
                onClose={() => setDrawerOpen(false)}
                kot={drawerKot}
                chefs={workload.chefs || []}
                onAssignItem={handleAssignItem}
                onAssignKot={handleAssignEntireKot}
                submitting={isSubmittingAssignment}
            />
        </div>
    );
}
