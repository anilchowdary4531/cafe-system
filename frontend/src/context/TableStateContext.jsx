import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { API } from "../config";
import axios from "axios";
import { useAuth } from "./AuthContext";
import { useStaffSocket } from "./StaffSocketContext";
import { setCacheEntry } from "../utils/localCache";
import {
    resolveTableGroup,
    getStoredTableGroups,
    getStoredGroupCatalog,
    toTitleCase,
    TABLE_GROUPS_SYNC_EVENT,
} from "../utils/tableGrouping";

export const TableStateContext = createContext(null);

/**
 * Resolves the authoritative canonical section/location string for any table.
 * Adheres strictly to zero fake location fallbacks: never defaults to "Main Floor" or "Main Hall".
 * Uses Owner Panel grouping reference logic. If unconfigured, returns "Location not configured".
 */
export function resolveCanonicalSection(raw, tableGroups = {}, catalog = []) {
    if (!raw) return "Location not configured";
    const resolvedGroup = resolveTableGroup(raw, tableGroups, catalog);
    if (resolvedGroup && resolvedGroup !== "Ungrouped") {
        return resolvedGroup;
    }
    const rawSection = String(raw.section || "").trim();
    if (rawSection && rawSection.toLowerCase() !== "main floor") {
        return toTitleCase(rawSection);
    }
    return "Location not configured";
}

/**
 * Canonical Table Identity helper (Step 3)
 * Primary identity: `${restaurantId}:table:${tableId}`
 */
export function getCanonicalTableKey({ restaurantId, tableId, id }) {
    const tid = tableId || id;
    if (!tid) return null;
    return `${restaurantId || "default"}:table:${tid}`;
}

/**
 * Normalizes any incoming table record into the strict canonical schema (Step 2)
 */
export function normalizeCanonicalTable(raw, defaultRestaurantId = null, tableGroups = null, groupCatalog = null) {
    if (!raw || typeof raw !== "object") return null;

    const tid = Number(raw.id || raw.tableId || 0);
    const rid = Number(raw.restaurantId || defaultRestaurantId || 0);
    const tableNo = String(raw.tableNo || raw.label || "").trim();

    const resolvedTableGroups = tableGroups || (rid ? getStoredTableGroups(rid) : {});
    const resolvedCatalog = groupCatalog || (rid ? getStoredGroupCatalog(rid) : []);
    const resolvedSection = resolveCanonicalSection(raw, resolvedTableGroups, resolvedCatalog);

    const hasStatus = raw.status !== undefined && raw.status !== null;
    const hasOccupancy = raw.isOccupied !== undefined && raw.isOccupied !== null;

    const isDirty = raw.cleaningStatus === "DIRTY" || raw.status === "DIRTY";
    const cleaningStatus = isDirty ? "DIRTY" : (raw.cleaningStatus || "CLEAN");
    const isBlocked = Boolean(raw.isBlocked);

    // Active in-flight orders are ALWAYS authoritative
    const hasActiveOrders = Array.isArray(raw.activeOrders) && raw.activeOrders.length > 0;
    const hasActiveSession = Boolean(
        (raw.activeSession && !["CLOSED", "CANCELLED"].includes(String(raw.activeSession.status).toUpperCase())) ||
        (raw.session && !["CLOSED", "CANCELLED"].includes(String(raw.session.status).toUpperCase()))
    );

    // Canonical Occupancy Rule:
    // If table has active in-flight orders or an active session, it is strictly OCCUPIED.
    const isOccupied = !isBlocked && !isDirty && (hasActiveOrders || hasActiveSession || (raw.isOccupied === true && !String(raw.status || "").includes("AVAILABLE")));

    // A table is ONLY explicitly free if it has NO active orders, NO active session, and is not dirty/blocked
    const isExplicitlyFree = !isBlocked && !isDirty && !hasActiveOrders && !hasActiveSession && (
        raw.status === "AVAILABLE" ||
        raw.isOccupied === false ||
        raw.session?.status === "CLOSED" ||
        raw.activeSession?.status === "CLOSED" ||
        raw.sessionStatus === "CLOSED"
    );

    const isReserved = !isBlocked && !isOccupied && !isDirty && Boolean(raw.activeReservation || raw.isReserved);

    let canonicalStatus = "AVAILABLE";
    if (isBlocked) {
        canonicalStatus = "BLOCKED";
    } else if (isDirty) {
        canonicalStatus = "DIRTY";
    } else if (isOccupied) {
        canonicalStatus = raw.activeOrderStatus === "PAYMENT_PENDING"
            ? "PAYMENT_PENDING"
            : (raw.activeSession?.status === "BILLING" || raw.session?.status === "BILLING")
            ? "BILLING"
            : (hasStatus && raw.status !== "AVAILABLE" && raw.status !== "DIRTY" ? String(raw.status).toUpperCase() : "OCCUPIED");
    } else if (isReserved) {
        canonicalStatus = "RESERVED";
    }

    // Canonical Server Assignment
    let assignedWaiterId = raw.assignedWaiterId !== undefined
        ? (raw.assignedWaiterId ? Number(raw.assignedWaiterId) : null)
        : (raw.assignedServerId ? Number(raw.assignedServerId) : (raw.activeSession?.waiterId ? Number(raw.activeSession.waiterId) : undefined));

    let assignedWaiterName = raw.assignedWaiterName !== undefined
        ? raw.assignedWaiterName
        : (raw.assignedServer !== undefined ? raw.assignedServer : (raw.assignedServerName !== undefined ? raw.assignedServerName : (raw.activeSession?.waiterName || undefined)));

    const activeOrders = hasActiveOrders ? raw.activeOrders : (isExplicitlyFree ? [] : (Array.isArray(raw.activeOrders) ? raw.activeOrders : []));
    const activeOrderCount = hasActiveOrders ? raw.activeOrders.length : (isExplicitlyFree ? 0 : (raw.activeOrderCount !== undefined ? Number(raw.activeOrderCount) : (activeOrders ? activeOrders.length : 0)));
    const activeItemCount = raw.activeItemCount !== undefined ? Number(raw.activeItemCount) : (isExplicitlyFree ? 0 : undefined);
    const activeOrderStatus = hasActiveOrders ? (raw.activeOrderStatus || raw.activeOrders[0]?.status || null) : (isExplicitlyFree ? null : (raw.activeOrderStatus || null));
    const paymentStatus = isExplicitlyFree ? null : (activeOrderStatus === "PAYMENT_PENDING" ? "PENDING" : raw.paymentStatus);

    const version = Number(raw.version || (raw.updatedAt ? new Date(raw.updatedAt).getTime() : Date.now()));
    const updatedAt = raw.updatedAt ? new Date(raw.updatedAt).toISOString() : new Date(version).toISOString();

    const normalized = {
        ...raw,
        id: tid,
        tableId: tid,
        restaurantId: rid,
        tableNo,
        displayName: raw.displayName || (tableNo ? `Table ${tableNo}` : `Table ${tid}`),
        isBlocked,
        isReserved,
        cleaningStatus,
        blockReason: raw.blockReason || null,
        blockedAt: raw.blockedAt || null,
        blockedByName: raw.blockedByName || null,
        total: Number(raw.total || raw.payableAmount || 0),
        payableAmount: Number(raw.payableAmount || raw.total || 0),
        section: resolvedSection,
        floor: raw.floor !== undefined ? raw.floor : null,
        area: raw.area !== undefined ? raw.area : null,
        seats: Number(raw.seats || raw.capacity || 4),
        capacity: Number(raw.seats || raw.capacity || 4),
        version,
        updatedAt,
    };

    if (canonicalStatus !== undefined) normalized.status = canonicalStatus;
    if (isOccupied !== undefined) normalized.isOccupied = isOccupied;
    if (assignedWaiterId !== undefined) {
        normalized.assignedWaiterId = assignedWaiterId;
        normalized.assignedServerId = assignedWaiterId;
    }
    if (assignedWaiterName !== undefined) {
        normalized.assignedWaiterName = assignedWaiterName;
        normalized.assignedServer = assignedWaiterName;
        normalized.assignedServerName = assignedWaiterName;
    }
    if (activeOrders !== undefined) normalized.activeOrders = activeOrders;
    if (activeOrderCount !== undefined) normalized.activeOrderCount = activeOrderCount;
    if (activeItemCount !== undefined) normalized.activeItemCount = activeItemCount;
    if (activeOrderStatus !== undefined) normalized.activeOrderStatus = activeOrderStatus;
    if (paymentStatus !== undefined) normalized.paymentStatus = paymentStatus;

    if (isExplicitlyFree) {
        normalized.sessionId = null;
        normalized.sessionStatus = "CLOSED";
        normalized.session = { status: "CLOSED" };
        normalized.activeSession = null;
        normalized.occupiedSince = null;
    } else if (raw.sessionId || raw.session || raw.activeSession || hasActiveOrders) {
        normalized.sessionId = raw.sessionId || raw.session?.id || raw.activeSession?.id || null;
        normalized.sessionStatus = raw.session?.status || raw.activeSession?.status || raw.sessionStatus || (isOccupied ? "OPEN" : "CLOSED");
        normalized.session = raw.session || raw.activeSession || (isOccupied ? { status: "OPEN" } : null);
        normalized.activeSession = raw.activeSession || raw.session || (isOccupied ? { status: "OPEN" } : null);
        normalized.occupiedSince = raw.occupiedSince || raw.activeSession?.openedAt || (hasActiveOrders ? raw.activeOrders[0]?.createdAt : null);
    }

    return normalized;
}

/**
 * Reconciles current canonical table with an incoming table or patch (Step 10: Race Protection)
 */
export function reconcileTable(current, incoming) {
    if (!current) return incoming;
    if (!incoming) return current;

    const currentVer = Number(current.version || (current.updatedAt ? new Date(current.updatedAt).getTime() : 0));
    const incomingVer = Number(incoming.version || (incoming.updatedAt ? new Date(incoming.updatedAt).getTime() : 0));

    const incomingHasOrders = Array.isArray(incoming.activeOrders) && incoming.activeOrders.length > 0;
    const currentHasOrders = Array.isArray(current.activeOrders) && current.activeOrders.length > 0;

    // Stale HTTP/Socket Response Rejection:
    // If incoming is strictly older than current, and incoming does NOT carry active orders:
    // A stale response cannot overwrite a newer state that has active in-flight orders or newer timestamps.
    if (incomingVer > 0 && currentVer > 0 && incomingVer < currentVer && !incomingHasOrders) {
        return current;
    }

    const hasIncomingAssignment = incoming.assignedWaiterId !== undefined || incoming.assignedWaiterName !== undefined || incoming.assignedServer !== undefined;
    const isExplicitRelease =
        !hasIncomingAssignment &&
        !incomingHasOrders &&
        Boolean(
            incoming.cleared === true ||
            incoming.orderCancelled === true ||
            (!currentHasOrders && (
                (incoming.status === "AVAILABLE" && incoming.isOccupied === false) ||
                incoming.session?.status === "CLOSED" ||
                incoming.activeSession?.status === "CLOSED" ||
                incoming.sessionStatus === "CLOSED"
            )) ||
            (incomingVer >= currentVer && !incoming.session && incoming.isOccupied === false && incoming.status === "AVAILABLE")
        );

    // Preserve authoritative metadata from current when incoming lacks it
    const resolvedTableNo = incoming.tableNo || current.tableNo;
    const resolvedDisplayName = incoming.displayName || current.displayName || (resolvedTableNo ? `Table ${resolvedTableNo}` : null);
    const resolvedSection = (incoming.section && incoming.section !== "Location not configured")
        ? incoming.section
        : (current.section || incoming.section || "Location not configured");
    const resolvedSeats = incoming.seats !== undefined && incoming.seats !== null
        ? Number(incoming.seats)
        : (current.seats !== undefined ? Number(current.seats) : 4);
    const resolvedCapacity = incoming.capacity !== undefined && incoming.capacity !== null
        ? Number(incoming.capacity)
        : (current.capacity !== undefined ? Number(current.capacity) : resolvedSeats);
    const resolvedFloor = incoming.floor !== undefined ? incoming.floor : current.floor;
    const resolvedArea = incoming.area !== undefined ? incoming.area : current.area;

    if (isExplicitRelease) {
        return {
            ...current,
            ...incoming,
            tableNo: resolvedTableNo,
            displayName: resolvedDisplayName,
            section: resolvedSection,
            seats: resolvedSeats,
            capacity: resolvedCapacity,
            floor: resolvedFloor,
            area: resolvedArea,
            status: "AVAILABLE",
            isOccupied: false,
            isReserved: Boolean(incoming.isReserved),
            activeOrders: [],
            activeOrderCount: 0,
            activeItemCount: 0,
            activeOrderStatus: null,
            paymentStatus: null,
            occupiedSince: null,
            assignedServer: null,
            assignedServerId: null,
            assignedServerName: null,
            assignedWaiterId: null,
            assignedWaiterName: null,
            session: { status: "CLOSED" },
            activeSession: null,
            sessionId: null,
            sessionStatus: "CLOSED",
            version: Math.max(currentVer, incomingVer, Date.now()),
            updatedAt: incoming.updatedAt || new Date().toISOString(),
        };
    }

    const resolvedWaiterId = incoming.assignedWaiterId !== undefined ? incoming.assignedWaiterId : current.assignedWaiterId;
    const resolvedWaiterName = incoming.assignedWaiterName !== undefined ? incoming.assignedWaiterName : current.assignedWaiterName;
    const resolvedServer = incoming.assignedServer !== undefined ? incoming.assignedServer : (incoming.assignedWaiterName !== undefined ? incoming.assignedWaiterName : current.assignedServer);

    let resolvedActiveOrders;
    if (incomingHasOrders) {
        resolvedActiveOrders = incoming.activeOrders;
    } else if (Array.isArray(incoming.activeOrders)) {
        if (incoming.cleared || incoming.orderCancelled || (incomingVer >= currentVer && !incoming.session && (incoming.isOccupied === false || incoming.status === "AVAILABLE" || incoming.status === "DIRTY"))) {
            resolvedActiveOrders = [];
        } else if (currentHasOrders) {
            resolvedActiveOrders = current.activeOrders;
        } else {
            resolvedActiveOrders = [];
        }
    } else {
        resolvedActiveOrders = current.activeOrders || [];
    }
    const finalHasOrders = Array.isArray(resolvedActiveOrders) && resolvedActiveOrders.length > 0;
    const resolvedIsOccupied = finalHasOrders
        ? true
        : (incoming.isOccupied !== undefined ? incoming.isOccupied : current.isOccupied);
    const resolvedStatus = finalHasOrders
        ? (incoming.status && incoming.status !== "AVAILABLE" && incoming.status !== "DIRTY" ? incoming.status : (current.status && current.status !== "AVAILABLE" && current.status !== "DIRTY" ? current.status : "OCCUPIED"))
        : (incoming.status !== undefined ? incoming.status : current.status);
    const resolvedActiveOrderCount = finalHasOrders
        ? resolvedActiveOrders.length
        : (incoming.activeOrderCount !== undefined ? incoming.activeOrderCount : current.activeOrderCount);

    return {
        ...current,
        ...incoming,
        tableNo: resolvedTableNo,
        displayName: resolvedDisplayName,
        section: resolvedSection,
        seats: resolvedSeats,
        capacity: resolvedCapacity,
        floor: resolvedFloor,
        area: resolvedArea,
        activeOrders: resolvedActiveOrders,
        activeOrderCount: resolvedActiveOrderCount,
        status: resolvedStatus,
        isOccupied: resolvedIsOccupied,
        assignedWaiterId: resolvedWaiterId,
        assignedWaiterName: resolvedWaiterName,
        assignedServer: resolvedServer,
        assignedServerId: incoming.assignedServerId !== undefined ? incoming.assignedServerId : resolvedWaiterId,
        assignedServerName: incoming.assignedServerName !== undefined ? incoming.assignedServerName : resolvedServer,
        version: Math.max(currentVer, incomingVer, Date.now()),
        updatedAt: incoming.updatedAt || new Date().toISOString(),
    };
}

export function TableStateProvider({ children }) {
    const { user } = useAuth();
    const { socket, connected } = useStaffSocket();

    const restaurantId = useMemo(() => {
        return Number(user?.restaurantId || user?.restaurant?.id || 0) || null;
    }, [user]);

    // Authoritative table groups and catalog state synchronized with Owner Panel
    const [tableGroups, setTableGroups] = useState(() => getStoredTableGroups(restaurantId));
    const [groupCatalog, setGroupCatalog] = useState(() => getStoredGroupCatalog(restaurantId));

    useEffect(() => {
        setTableGroups(getStoredTableGroups(restaurantId));
        setGroupCatalog(getStoredGroupCatalog(restaurantId));
    }, [restaurantId]);

    useEffect(() => {
        const handleSync = () => {
            if (restaurantId) {
                setTableGroups(getStoredTableGroups(restaurantId));
                setGroupCatalog(getStoredGroupCatalog(restaurantId));
            }
        };
        window.addEventListener(TABLE_GROUPS_SYNC_EVENT, handleSync);
        window.addEventListener("storage", handleSync);
        return () => {
            window.removeEventListener(TABLE_GROUPS_SYNC_EVENT, handleSync);
            window.removeEventListener("storage", handleSync);
        };
    }, [restaurantId]);

    // Canonical Map: tableId -> canonical Table object
    const [tablesMap, setTablesMap] = useState(() => new Map());
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    // Dynamic section re-evaluation when groups change
    useEffect(() => {
        setTablesMap((prev) => {
            if (!prev.size) return prev;
            let changed = false;
            const next = new Map(prev);
            for (const [tid, tbl] of prev.entries()) {
                const newSection = resolveCanonicalSection(tbl, tableGroups, groupCatalog);
                if (tbl.section !== newSection) {
                    changed = true;
                    next.set(tid, { ...tbl, section: newSection });
                }
            }
            return changed ? next : prev;
        });
    }, [tableGroups, groupCatalog]);

    // Track active fetch request IDs to prevent out-of-order race conditions
    const fetchSeqRef = useRef(0);
    const tablesMapRef = useRef(tablesMap);
    tablesMapRef.current = tablesMap;

    const tables = useMemo(() => {
        return Array.from(tablesMap.values()).sort((a, b) => {
            const na = Number(a.tableNo);
            const nb = Number(b.tableNo);
            if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
            return String(a.tableNo || "").localeCompare(String(b.tableNo || ""));
        });
    }, [tablesMap]);

    const tablesById = useMemo(() => {
        const map = new Map();
        tables.forEach((t) => {
            if (t?.id) map.set(Number(t.id), t);
        });
        return map;
    }, [tables]);

    const occupiedCount = useMemo(() => {
        return tables.filter((t) => t.isOccupied).length;
    }, [tables]);

    const totalCount = tables.length;
    const freeCount = Math.max(0, totalCount - occupiedCount);

    const getTable = useCallback((tableId) => {
        if (!tableId) return null;
        return tablesById.get(Number(tableId)) || null;
    }, [tablesById]);

    const getTableByNo = useCallback((tableNo) => {
        if (!tableNo) return null;
        const norm = String(tableNo).trim().toLowerCase();
        return tables.find((t) => String(t.tableNo).trim().toLowerCase() === norm) || null;
    }, [tables]);

    // Upsert or patch a table into canonical state with race protection
    const upsertTable = useCallback((tableOrPatch) => {
        if (!tableOrPatch || typeof tableOrPatch !== "object") return;
        const tid = Number(tableOrPatch.id || tableOrPatch.tableId || 0);
        if (!tid) return;

        setTablesMap((prev) => {
            const next = new Map(prev);
            const existing = next.get(tid);
            const normalized = normalizeCanonicalTable(tableOrPatch, restaurantId, tableGroups, groupCatalog);
            const reconciled = reconcileTable(existing, normalized);
            next.set(tid, reconciled);
            return next;
        });
    }, [restaurantId, tableGroups, groupCatalog]);

    // Bulk reconcile an array of tables from HTTP response (Step 10: Race Protection)
    const reconcileIncomingTables = useCallback((incomingList, responseTimestamp = Date.now()) => {
        if (!Array.isArray(incomingList)) return;

        setTablesMap((prev) => {
            const next = new Map(prev);
            incomingList.forEach((raw) => {
                const effectiveVer = Math.max(Number(raw.version || 0), responseTimestamp);
                const normalized = normalizeCanonicalTable(
                    { ...raw, version: effectiveVer },
                    restaurantId,
                    tableGroups,
                    groupCatalog
                );
                if (!normalized || !normalized.id) return;
                const existing = next.get(normalized.id);
                const reconciled = reconcileTable(existing, normalized);
                next.set(normalized.id, reconciled);
            });
            return next;
        });
    }, [restaurantId, tableGroups, groupCatalog]);

    // Authoritative Fetch / Rehydrate from Backend (Step 11)
    const refreshTables = useCallback(async ({ force = false } = {}) => {
        if (!restaurantId) return [];
        const seq = ++fetchSeqRef.current;
        const reqTimestamp = Date.now();

        try {
            if (force || tablesMapRef.current.size === 0) {
                setLoading(true);
            }
            setError(null);

            const res = await axios.get(`${API}/owner/${restaurantId}/tables`);
            if (seq !== fetchSeqRef.current) {
                return Array.from(tablesMapRef.current.values()); // Discard superseded request
            }

            const rawList = Array.isArray(res.data?.tables)
                ? res.data.tables
                : Array.isArray(res.data)
                ? res.data
                : [];

            reconcileIncomingTables(rawList, reqTimestamp);

            // Also keep localCache synchronized for legacy useCachedGet consumers
            try {
                setCacheEntry(
                    `api:${API}/owner/${restaurantId}/tables:public:[]`,
                    { tables: rawList },
                    { ttlMs: 15000, staleMs: 60000 }
                );
            } catch (_) {}

            return rawList;
        } catch (err) {
            if (seq === fetchSeqRef.current) {
                setError(err?.response?.data?.message || err.message || "Failed to load tables");
            }
            return [];
        } finally {
            if (seq === fetchSeqRef.current) {
                setLoading(false);
            }
        }
    }, [restaurantId, reconcileIncomingTables]);

    // Initial fetch on mount or restaurantId change
    useEffect(() => {
        if (!restaurantId) {
            setTablesMap(new Map());
            return;
        }
        refreshTables({ force: true });
    }, [restaurantId, refreshTables]);

    // Rehydrate on socket connect / reconnect (Step 11)
    useEffect(() => {
        if (connected && restaurantId) {
            refreshTables({ force: true });
        }
    }, [connected, restaurantId, refreshTables]);

    // Real-time Socket.IO Listeners (Step 5, 6, 7)
    useEffect(() => {
        if (!socket || !restaurantId) return undefined;

        const handleTableUpdated = (payload) => {
            if (!payload || typeof payload !== "object") return;
            const rid = Number(payload.restaurantId || restaurantId);
            if (rid && rid !== restaurantId) return; // Strict Restaurant Isolation

            const tid = Number(payload.tableId || payload.id || 0);
            if (tid) {
                upsertTable({ ...payload, version: payload.version || Date.now() });
            } else {
                refreshTables();
            }
        };

        const handleSessionUpdated = (payload) => {
            if (!payload) return;
            const rid = Number(payload.restaurantId || restaurantId);
            if (rid && rid !== restaurantId) return;

            const isClosed = payload.status === "CLOSED" || payload.status === "CANCELLED";
            const tid = Number(payload.tableId || payload.id || 0);

            if (tid) {
                if (isClosed) {
                    const existing = tablesMapRef.current.get(tid);
                    const hasActiveOrders = Array.isArray(existing?.activeOrders) && existing.activeOrders.length > 0;
                    if (!hasActiveOrders) {
                        upsertTable({
                            tableId: tid,
                            id: tid,
                            status: "AVAILABLE",
                            isOccupied: false,
                            session: { status: "CLOSED" },
                            activeSession: null,
                            sessionStatus: "CLOSED",
                            activeOrders: [],
                            activeOrderCount: 0,
                            activeOrderStatus: null,
                            paymentStatus: null,
                            assignedServer: null,
                            assignedServerId: null,
                            assignedServerName: null,
                            assignedWaiterId: null,
                            assignedWaiterName: null,
                            version: Date.now(),
                        });
                    }
                } else {
                    upsertTable({
                        tableId: tid,
                        id: tid,
                        isOccupied: true,
                        status: "OCCUPIED",
                        session: payload,
                        activeSession: payload,
                        sessionId: payload.sessionId || payload.id || null,
                        sessionStatus: payload.status || "OPEN",
                        version: Date.now(),
                    });
                }
            }
        };

        const handleWaiterAssigned = (payload) => {
            if (!payload) return;
            const rid = Number(payload.restaurantId || restaurantId);
            if (rid && rid !== restaurantId) return;

            const tid = Number(payload.tableId || payload.id || 0);
            if (tid) {
                upsertTable({
                    tableId: tid,
                    id: tid,
                    assignedWaiterId: payload.assignedWaiterId ? Number(payload.assignedWaiterId) : null,
                    assignedWaiterName: payload.assignedWaiterName || null,
                    assignedServer: payload.assignedWaiterName || null,
                    assignedServerId: payload.assignedWaiterId ? Number(payload.assignedWaiterId) : null,
                    assignedServerName: payload.assignedWaiterName || null,
                    version: payload.version || Date.now(),
                });
            }
        };

        const handleOrderOrPayment = (order) => {
            if (!order) return;
            const rid = Number(order.restaurantId || restaurantId);
            if (rid && rid !== restaurantId) return;
            refreshTables();
        };

        socket.on("table:updated", handleTableUpdated);
        socket.on("table.status.updated", handleTableUpdated);
        socket.on("table:session_updated", handleSessionUpdated);
        socket.on("table:waiter_assigned", handleWaiterAssigned);
        socket.on("table:layout_updated", refreshTables);
        socket.on("cleaner:table_dirty", refreshTables);
        socket.on("cleaner:table_cleaned", refreshTables);
        socket.on("cleaner:task_created", refreshTables);
        socket.on("cleaner:task_completed", refreshTables);
        const handleNotificationNew = (payload) => {
            if (!payload) return;
            const rid = Number(payload.restaurantId || restaurantId);
            if (rid && rid !== restaurantId) return;
            const typeUpper = String(payload.notificationType || payload.type || "").toUpperCase();
            if (typeUpper.includes("DELIVER") || typeUpper.includes("ORDER") || typeUpper.includes("TABLE")) {
                refreshTables({ force: true });
            }
        };

        socket.on("order:created", handleOrderOrPayment);
        socket.on("order:updated", handleOrderOrPayment);
        socket.on("order:status_updated", handleOrderOrPayment);
        socket.on("order.status.updated", handleOrderOrPayment);
        socket.on("payment:updated", handleOrderOrPayment);
        socket.on("food:delivered", handleOrderOrPayment);
        socket.on("kitchen:item_served", handleOrderOrPayment);
        socket.on("kitchen.item.ready", handleOrderOrPayment);
        socket.on("server.item.picked_up", handleOrderOrPayment);
        socket.on("server.item.delivered", handleOrderOrPayment);
        socket.on("notification:new", handleNotificationNew);

        return () => {
            socket.off("table:updated", handleTableUpdated);
            socket.off("table.status.updated", handleTableUpdated);
            socket.off("table:session_updated", handleSessionUpdated);
            socket.off("table:waiter_assigned", handleWaiterAssigned);
            socket.off("table:layout_updated", refreshTables);
            socket.off("cleaner:table_dirty", refreshTables);
            socket.off("cleaner:table_cleaned", refreshTables);
            socket.off("cleaner:task_created", refreshTables);
            socket.off("cleaner:task_completed", refreshTables);
            socket.off("order:created", handleOrderOrPayment);
            socket.off("order:updated", handleOrderOrPayment);
            socket.off("order:status_updated", handleOrderOrPayment);
            socket.off("order.status.updated", handleOrderOrPayment);
            socket.off("payment:updated", handleOrderOrPayment);
            socket.off("food:delivered", handleOrderOrPayment);
            socket.off("kitchen:item_served", handleOrderOrPayment);
            socket.off("kitchen.item.ready", handleOrderOrPayment);
            socket.off("server.item.picked_up", handleOrderOrPayment);
            socket.off("server.item.delivered", handleOrderOrPayment);
            socket.off("notification:new", handleNotificationNew);
        };
    }, [socket, restaurantId, upsertTable, refreshTables]);

    const value = useMemo(
        () => ({
            tables,
            tablesById,
            occupiedCount,
            freeCount,
            totalCount,
            loading,
            error,
            getTable,
            getTableByNo,
            refreshTables,
            upsertTable,
            reconcileIncomingTables,
            restaurantId,
        }),
        [
            tables,
            tablesById,
            occupiedCount,
            freeCount,
            totalCount,
            loading,
            error,
            getTable,
            getTableByNo,
            refreshTables,
            upsertTable,
            reconcileIncomingTables,
            restaurantId,
        ]
    );

    return <TableStateContext.Provider value={value}>{children}</TableStateContext.Provider>;
}

// Fallback when component is mounted without TableStateProvider in isolated unit tests
const fallbackTableState = {
    tables: [],
    tablesById: new Map(),
    occupiedCount: 0,
    freeCount: 0,
    totalCount: 0,
    loading: false,
    error: null,
    getTable: () => null,
    getTableByNo: () => null,
    refreshTables: () => Promise.resolve([]),
    upsertTable: () => {},
    reconcileIncomingTables: () => {},
    restaurantId: null,
};

export function useCanonicalTables() {
    const ctx = useContext(TableStateContext);
    return ctx || fallbackTableState;
}
