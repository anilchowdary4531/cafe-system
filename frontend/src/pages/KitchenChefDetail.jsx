import React, { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { Link, useParams, useNavigate, useLocation } from "react-router-dom";
import {
  ArrowLeft,
  ChefHat,
  ChevronDown,
  Clock,
  Flame,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  UtensilsCrossed,
  Sparkles,
  ShieldAlert,
  Inbox,
  Check,
  Play,
  Layers,
  History,
  Calendar,
  Search,
  X,
  Settings,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useStaffSocket } from "../context/StaffSocketContext";
import { api } from "../utils/apiClient";
import { showToast } from "../utils/toast";
import StaffWorkHistoryTabs from "../components/StaffWorkHistoryTabs";
import NotificationSoundPicker from "../components/NotificationSoundPicker";
import PrintKdsBoard, { formatTableLabel } from "../components/kitchen/PrintKdsBoard";
import { playNotificationSound } from "../utils/soundPlayer";

export default function KitchenChefDetail() {
  const { chefId } = useParams();
  const { user } = useAuth();
  const { socket } = useStaffSocket();
  const navigate = useNavigate();
  const location = useLocation();

  const restaurantId = Number(
    user?.restaurantId ||
    user?.restaurant?.id ||
    user?.restaurant_id ||
    localStorage.getItem("restaurantId") ||
    1
  );

  // Security Check: line chef can only access their own station
  const actorRole = String(user?.role || "").toUpperCase();
  const actorDesignation = String(user?.designation || "").toLowerCase();
  const isPrivileged =
    actorRole === "OWNER" ||
    actorRole === "MANAGER" ||
    actorRole === "SUPER_ADMIN" ||
    actorDesignation.includes("senior chef") ||
    actorDesignation.includes("head chef") ||
    actorDesignation.includes("executive chef");

  const isValidChefId = /^\d+$/.test(String(chefId || "").trim()) && Number(chefId) > 0;
  const isAuthorized = isPrivileged || (isValidChefId && Number(user?.id) === Number(chefId));

  // View Mode: "QUEUE" | "HISTORY" | "SETTINGS"
  const resolveViewModeFromLocation = () => {
    if (location.pathname.endsWith("/settings")) return "SETTINGS";
    if (location.pathname.includes("/history") || new URLSearchParams(location.search).get("tab") === "history") {
      return "HISTORY";
    }
    return "QUEUE";
  };
  const [viewMode, setViewMode] = useState(resolveViewModeFromLocation);
  const [chefNotFound, setChefNotFound] = useState(!isValidChefId);

  // Keep viewMode synced if URL changes
  useEffect(() => {
    setViewMode(resolveViewModeFromLocation());
  }, [location.pathname, location.search]);

  // Queue State
  const [assignedItems, setAssignedItems] = useState([]);
  const [availableWork, setAvailableWork] = useState({ mode: "DISPATCHER", scope: "ITEMS", availableItems: [], availableKots: [] });
  const [kitchenConfig, setKitchenConfig] = useState({
    mode: "DISPATCHER",
    scope: "ITEMS",
    defaultPrepMinutes: 15,
    printServingMode: false,
  });
  const [printKdsKots, setPrintKdsKots] = useState([]);
  const [printKdsStation, setPrintKdsStation] = useState(null);
  const [soundMuted, setSoundMuted] = useState(() => {
    try {
      return localStorage.getItem("tiffzy_kitchen_sound_muted") === "true";
    } catch {
      return false;
    }
  });
  const [newOrderAlert, setNewOrderAlert] = useState(null);
  const [recentKotIds, setRecentKotIds] = useState([]);
  const seenKotIdsRef = useRef(new Set());
  const kdsInitializedRef = useRef(false);
  const newOrderTimerRef = useRef(null);
  const [assignedStation, setAssignedStation] = useState(null);
  const [focusedStationKotId, setFocusedStationKotId] = useState(null);
  const [chefInfo, setChefInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionInProgress, setActionInProgress] = useState({});
  const [collapsedTableGroups, setCollapsedTableGroups] = useState({});
  const [errorMsg, setErrorMsg] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // History State
  const [historyItems, setHistoryItems] = useState([]);
  const [groupedHistory, setGroupedHistory] = useState([]);
  const [historyPagination, setHistoryPagination] = useState({ page: 1, limit: 20, totalCount: 0, totalPages: 1, hasMore: false });
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyDateRange, setHistoryDateRange] = useState("today");
  const [customDate, setCustomDate] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [historySearchInput, setHistorySearchInput] = useState("");
  const searchTimeoutRef = useRef(null);

  const userId = user?.id;
  const userName = user?.name;
  const userDesignation = user?.designation;

  // Fetch Chef Info, Config, Assigned Items and Available Work
  const loadStationData = useCallback(async (silent = false) => {
    if (!isValidChefId) {
      setChefNotFound(true);
      setLoading(false);
      return;
    }
    setChefNotFound(false);
    if (!silent) setLoading(true);
    setErrorMsg("");

    try {
      // 1. Fetch Config
      const configRes = await api.get(`/owner/${restaurantId}/kitchen/config`);
      const cfg = configRes.data?.ok ? configRes.data : { mode: "DISPATCHER", scope: "ITEMS" };
      setKitchenConfig(cfg);

      // 2. Fetch Assigned Items for this Chef
      const assignedRes = await api.get(`/owner/${restaurantId}/kitchen/chef/${chefId}/assigned-items`);
      if (assignedRes.data?.ok) {
        setAssignedItems(assignedRes.data.items || []);
      }

      // 3. Fetch KDS KOTs for Print-Based Mode, or Available Work for SELF_PICK
      if (cfg.printServingMode) {
        const kotsRes = await api.get(`/owner/${restaurantId}/kots`, {
          params: { scope: "today", limit: 100, chefId },
        });
        const fetchedKots = Array.isArray(kotsRes.data?.kots) ? kotsRes.data.kots : [];
        setPrintKdsKots(fetchedKots);
        if (kotsRes.data?.station) {
          setPrintKdsStation(kotsRes.data.station);
        }
        for (const k of fetchedKots) {
          const kid = Number(k?.id || 0);
          if (kid) seenKotIdsRef.current.add(kid);
        }
        kdsInitializedRef.current = true;
      } else if (cfg.mode === "SELF_PICK") {
        const availRes = await api.get(`/owner/${restaurantId}/kitchen/available-work`, {
          params: { chefId },
        });
        if (availRes.data?.ok) {
          setAvailableWork(availRes.data);
        }
      } else {
        setAvailableWork({ mode: "DISPATCHER", scope: cfg.scope, availableItems: [], availableKots: [] });
      }

      // 4. Fetch Chef metadata from staff list or user
      if (Number(userId) === Number(chefId)) {
        setChefInfo({
          id: userId,
          name: userName || "Chef",
          designation: userDesignation || "Chef",
        });
      } else {
        try {
          const staffRes = await api.get(`/owner/${restaurantId}/staff`);
          const staffList = Array.isArray(staffRes.data?.staff) ? staffRes.data.staff : (Array.isArray(staffRes.data) ? staffRes.data : []);
          const target = staffList.find((s) => Number(s.id) === Number(chefId));
          if (target) {
            setChefInfo(target);
          } else {
            setChefInfo({ id: chefId, name: `Chef #${chefId}`, designation: "Chef" });
          }
        } catch {
          setChefInfo({ id: chefId, name: `Chef #${chefId}`, designation: "Chef" });
        }
      }
    } catch (err) {
      console.error("[KitchenChefDetail] Load station error:", err);
      if (err.response?.status === 404) {
        setChefNotFound(true);
        setErrorMsg("Chef not found.");
      } else if (err.response?.status === 403) {
        setErrorMsg("Access denied. You can only access your own station.");
      } else {
        setErrorMsg(err.response?.data?.message || err?.message || "Failed to load chef station.");
      }
    } finally {
      setLoading(false);
    }
  }, [restaurantId, chefId, userId, userName, userDesignation, isValidChefId]);

  // Fetch Chef History Data
  const loadHistoryData = useCallback(async (pageToLoad = 1, silent = false) => {
    if (pageToLoad === 1 && !silent) {
      setLoadingHistory(true);
    } else if (pageToLoad > 1) {
      setLoadingMoreHistory(true);
    }
    if (pageToLoad === 1) {
      setHistoryError("");
    }

    try {
      const params = {
        page: pageToLoad,
        limit: 20,
        range: historyDateRange,
      };

      if (historyDateRange === "custom" && customDate) {
        params.date = customDate;
      }

      if (historySearch.trim()) {
        params.search = historySearch.trim();
      }

      const res = await api.get(`/owner/${restaurantId}/kitchen/chef/${chefId}/history`, { params });
      if (res.data?.ok || res.data?.success) {
        const fetchedItems = res.data.items || res.data.history || [];
        const fetchedGrouped = res.data.groupedByDate || [];
        const pagination = res.data.pagination || {
          page: 1,
          limit: 20,
          totalCount: res.data.total ?? fetchedItems.length,
          totalPages: 1,
          hasMore: false,
        };

        if (pageToLoad === 1) {
          setHistoryItems(fetchedItems);
          setGroupedHistory(fetchedGrouped);
        } else {
          setHistoryItems((prev) => {
            const existingIds = new Set(prev.map((p) => p.orderItemId || p.id));
            const newUnique = fetchedItems.filter((it) => !existingIds.has(it.orderItemId || it.id));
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
              if (!target.items.some((x) => (x.orderItemId || x.id) === (it.orderItemId || it.id))) {
                target.items.push(it);
              }
            }
            return Array.from(groupMap.values());
          });
        }

        setHistoryPagination(pagination);
        setHistoryError("");
      }
    } catch (err) {
      console.error("[KitchenChefDetail] Load history error:", err);
      const errStatus = err.response?.status;
      const errMsg = err.response?.data?.message || err?.message || "Failed to load chef history";
      if (errStatus === 403) {
        setErrorMsg("Access denied. You can only access your own history.");
        setHistoryError("Access denied. You can only access your own history.");
      } else {
        setHistoryError(errMsg);
        if (!silent) {
          showToast(errMsg, "error");
        }
      }
    } finally {
      setLoadingHistory(false);
      setLoadingMoreHistory(false);
    }
  }, [restaurantId, chefId, historyDateRange, customDate, historySearch]);

  // Initial Data Load
  useEffect(() => {
    if (isAuthorized) {
      loadStationData();
      loadHistoryData(1);
    }
  }, [loadStationData, loadHistoryData, isAuthorized]);

  // Realtime Sync via Socket.IO
  useEffect(() => {
    if (!socket || !isAuthorized) return;

    const upsertKotPayload = (payload, { isNewEvent = false } = {}) => {
      const kotId = Number(payload?.id || 0);
      if (kotId) {
        setPrintKdsKots((prev) => {
          const list = Array.isArray(prev) ? prev.slice() : [];
          const idx = list.findIndex((k) => Number(k?.id || 0) === kotId);
          if (idx === -1) {
            return [payload, ...list];
          }
          const existing = list[idx];
          list[idx] = {
            ...existing,
            ...payload,
            order: payload.order || existing.order,
            items: Array.isArray(payload.items) && payload.items.length > 0 ? payload.items : existing.items,
            station: payload.station || existing.station,
          };
          return list;
        });

        if (isNewEvent && kdsInitializedRef.current && !seenKotIdsRef.current.has(kotId)) {
          seenKotIdsRef.current.add(kotId);
          let isMuted = false;
          try {
            isMuted = localStorage.getItem("tiffzy_kitchen_sound_muted") === "true";
          } catch {
            isMuted = false;
          }
          if (!isMuted) {
            Promise.resolve(playNotificationSound?.()).catch(() => { });
          }
          setNewOrderAlert({
            kotNo: payload.kotNo || `KOT-${kotId}`,
            tableLabel: formatTableLabel(payload),
          });
          setRecentKotIds((prev) => (prev.includes(kotId) ? prev : [kotId, ...prev]));
          if (newOrderTimerRef.current) clearTimeout(newOrderTimerRef.current);
          newOrderTimerRef.current = setTimeout(() => {
            setNewOrderAlert(null);
            setRecentKotIds((prev) => prev.filter((id) => id !== kotId));
          }, 7000);
        }
      }
    };

    const handleKitchenUpdate = () => {
      loadStationData(true);
      loadHistoryData(1, true);
    };

    const handleKotCreated = (payload) => {
      upsertKotPayload(payload, { isNewEvent: true });
      loadStationData(true);
      loadHistoryData(1, true);
    };

    const handleKotUpdated = (payload) => {
      upsertKotPayload(payload, { isNewEvent: false });
      loadStationData(true);
      loadHistoryData(1, true);
    };

    const handleOrderCreated = (payload) => {
      const orderObj = payload?.order || payload;
      const orderKots = Array.isArray(orderObj?.kots) ? orderObj.kots : [];
      for (const kot of orderKots) {
        upsertKotPayload(
          {
            ...kot,
            tableId: kot.tableId || orderObj.tableId || orderObj.tableSession?.tableId || null,
            section: kot.section || orderObj.tableSession?.table?.section || null,
            order: kot.order || orderObj,
          },
          { isNewEvent: true }
        );
      }
      loadStationData(true);
      loadHistoryData(1, true);
    };

    const handleOrderCancelled = (payload) => {
      if (payload?.prepStarted || payload?.orderNo || payload?.orderId) {
        const orderLabel = payload?.orderNo ? `#${payload.orderNo}` : `#${payload?.orderId}`;
        const tableLabel = payload?.tableNo ? ` (Table ${payload.tableNo})` : "";
        const reasonLabel = payload?.cancellationReason ? ` — ${payload.cancellationReason}` : "";
        setError(
          payload?.prepStarted
            ? `⚠️ STOP PREP: Order ${orderLabel}${tableLabel} was CANCELLED after preparation started!${reasonLabel}`
            : `Order ${orderLabel}${tableLabel} was CANCELLED and removed from queue.${reasonLabel}`
        );
      }
      loadStationData(true);
      loadHistoryData(1, true);
    };

    socket.on("connect", handleKitchenUpdate);
    socket.on("kitchen:config_updated", handleKitchenUpdate);
    socket.on("kitchen:item_assigned", handleKitchenUpdate);
    socket.on("kitchen:item_reassigned", handleKitchenUpdate);
    socket.on("kitchen:item_self_picked", handleKitchenUpdate);
    socket.on("kitchen:item_status_updated", handleKitchenUpdate);
    socket.on("kot:created", handleKotCreated);
    socket.on("kot_created", handleKotCreated);
    socket.on("order:created", handleOrderCreated);
    socket.on("order_created", handleOrderCreated);
    socket.on("new_order", handleOrderCreated);
    socket.on("order:updated", handleKitchenUpdate);
    socket.on("order:cancelled", handleOrderCancelled);
    socket.on("kot:cancelled", handleOrderCancelled);
    socket.on("order:status_updated", handleKitchenUpdate);
    socket.on("table:session_updated", handleKitchenUpdate);
    socket.on("kot:printed", handleKotUpdated);
    socket.on("kot:print_failed", handleKotUpdated);
    socket.on("kot:updated", handleKotUpdated);
    socket.on("kot:item_updated", handleKitchenUpdate);
    socket.on("kot:status_updated", handleKotUpdated);
    socket.on("kot:priority_updated", handleKotUpdated);
    socket.on("kitchen.item.preparing", handleKitchenUpdate);
    socket.on("kitchen.item.ready", handleKitchenUpdate);
    socket.on("kitchen:item_ready", handleKitchenUpdate);
    socket.on("kitchen:item_served", handleKitchenUpdate);
    socket.on("food:delivered", handleKitchenUpdate);
    socket.on("server.item.picked_up", handleKitchenUpdate);
    socket.on("server.item.delivered", handleKitchenUpdate);

    return () => {
      if (newOrderTimerRef.current) clearTimeout(newOrderTimerRef.current);
      socket.off("connect", handleKitchenUpdate);
      socket.off("kitchen:config_updated", handleKitchenUpdate);
      socket.off("kitchen:item_assigned", handleKitchenUpdate);
      socket.off("kitchen:item_reassigned", handleKitchenUpdate);
      socket.off("kitchen:item_self_picked", handleKitchenUpdate);
      socket.off("kitchen:item_status_updated", handleKitchenUpdate);
      socket.off("kot:created", handleKotCreated);
      socket.off("kot_created", handleKotCreated);
      socket.off("order:created", handleOrderCreated);
      socket.off("order_created", handleOrderCreated);
      socket.off("new_order", handleOrderCreated);
      socket.off("order:updated", handleKitchenUpdate);
      socket.off("order:cancelled", handleOrderCancelled);
      socket.off("kot:cancelled", handleOrderCancelled);
      socket.off("order:status_updated", handleKitchenUpdate);
      socket.off("table:session_updated", handleKitchenUpdate);
      socket.off("kot:printed", handleKotUpdated);
      socket.off("kot:print_failed", handleKotUpdated);
      socket.off("kot:updated", handleKotUpdated);
      socket.off("kot:item_updated", handleKitchenUpdate);
      socket.off("kot:status_updated", handleKotUpdated);
      socket.off("kot:priority_updated", handleKotUpdated);
      socket.off("kitchen.item.preparing", handleKitchenUpdate);
      socket.off("kitchen.item.ready", handleKitchenUpdate);
      socket.off("kitchen:item_ready", handleKitchenUpdate);
      socket.off("kitchen:item_served", handleKitchenUpdate);
      socket.off("food:delivered", handleKitchenUpdate);
      socket.off("server.item.picked_up", handleKitchenUpdate);
      socket.off("server.item.delivered", handleKitchenUpdate);
    };
  }, [socket, isAuthorized, loadStationData, loadHistoryData]);

  // Search input debouncer
  const handleSearchChange = (val) => {
    setHistorySearchInput(val);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    searchTimeoutRef.current = setTimeout(() => {
      setHistorySearch(val);
    }, 350);
  };

  const handleClearSearch = () => {
    setHistorySearchInput("");
    setHistorySearch("");
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
  };

  const handleDateFilterChange = (rangeId) => {
    setHistoryDateRange(rangeId);
  };

  const handleCustomDateChange = (val) => {
    setCustomDate(val);
  };

  const handleLoadMoreHistory = () => {
    if (historyPagination.hasMore && !loadingMoreHistory) {
      loadHistoryData(historyPagination.page + 1);
    }
  };

  // Lifecycle Action: START PREPARING (atomically claims unassigned shared-queue item)
  const handleStartPreparing = async (item) => {
    setActionInProgress((prev) => ({ ...prev, [item.id]: true }));
    try {
      await api.put(`/owner/${restaurantId}/kitchen/items/${item.id}/status`, {
        status: "PREPARING",
        expectedStatus: item.status || "PENDING",
        ...(chefId ? { claimForChefId: Number(chefId) } : {}),
      });
      showToast(`Started preparing: ${item.name}`, "success");
      await loadStationData(true);
    } catch (err) {
      if (err.response?.status === 409) {
        showToast(err.response?.data?.message || "Another chef already started this item.", "warning");
        await loadStationData(true);
      } else {
        showToast(err.response?.data?.message || "Failed to update item", "error");
      }
    } finally {
      setActionInProgress((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  // Lifecycle Action: MARK READY
  const handleMarkReady = async (item) => {
    setActionInProgress((prev) => ({ ...prev, [item.id]: true }));
    try {
      await api.put(`/owner/${restaurantId}/kitchen/items/${item.id}/status`, {
        status: "READY",
      });
      showToast(`Marked ready: ${item.name}`, "success");
      await loadStationData(true);
      await loadHistoryData(1, true);
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to update item", "error");
    } finally {
      setActionInProgress((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  // Self-Pick Action: CLAIM ITEM
  const handleClaimItem = async (item) => {
    setActionInProgress((prev) => ({ ...prev, [`claim_item_${item.id}`]: true }));
    try {
      const res = await api.post(`/owner/${restaurantId}/kitchen/items/${item.id}/self-pick`);
      if (res.data?.ok) {
        showToast(`Claimed: ${item.name}`, "success");
        await loadStationData(true);
      }
    } catch (err) {
      if (err.response?.status === 409) {
        showToast("This item was just claimed by another chef.", "warning");
      } else {
        showToast(err.response?.data?.message || "Failed to claim item", "error");
      }
      await loadStationData(true);
    } finally {
      setActionInProgress((prev) => ({ ...prev, [`claim_item_${item.id}`]: false }));
    }
  };

  // Self-Pick Action: CLAIM KOT
  const handleClaimKot = async (kot) => {
    setActionInProgress((prev) => ({ ...prev, [`claim_kot_${kot.id}`]: true }));
    try {
      const res = await api.post(`/owner/${restaurantId}/kitchen/kots/${kot.id}/self-pick`);
      if (res.data?.ok) {
        showToast(`Claimed KOT #${kot.kotNumber || kot.id} (${res.data.claimedCount} items)`, "success");
        await loadStationData(true);
      }
    } catch (err) {
      if (err.response?.status === 409) {
        showToast("All items in this KOT are already claimed.", "warning");
      } else {
        showToast(err.response?.data?.message || "Failed to claim KOT", "error");
      }
      await loadStationData(true);
    } finally {
      setActionInProgress((prev) => ({ ...prev, [`claim_kot_${kot.id}`]: false }));
    }
  };

  const handleToggleSound = useCallback(() => {
    setSoundMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("tiffzy_kitchen_sound_muted", String(next));
      } catch {
        // ignore storage errors
      }
      if (!next) {
        Promise.resolve(playNotificationSound?.()).catch(() => { });
      }
      return next;
    });
  }, []);

  const handleKdsUpdateKotStatus = useCallback(
    async (kot, nextStatus) => {
      if (!kot?.id) return false;
      const key = `kot_status_${kot.id}`;
      setActionInProgress((prev) => ({ ...prev, [key]: true }));
      try {
        const res = await api.put(`/owner/${restaurantId}/kots/${kot.id}/status`, {
          status: nextStatus,
        });
        const updatedKot = res.data?.kot;
        setPrintKdsKots((prev) =>
          prev.map((k) =>
            Number(k.id) === Number(kot.id)
              ? {
                ...k,
                ...(updatedKot || {}),
                status: updatedKot?.status || nextStatus,
                order: updatedKot?.order || k.order,
                items: Array.isArray(updatedKot?.items) && updatedKot.items.length > 0 ? updatedKot.items : k.items,
              }
              : k
          )
        );
        const label =
          nextStatus === "PREPARING"
            ? "Cooking"
            : nextStatus === "READY"
              ? "Done"
              : nextStatus === "ARCHIVED"
                ? "Archived"
                : nextStatus;
        showToast(`${kot.kotNo || `KOT-${kot.id}`} moved to ${label}`, "success");
        await loadStationData(true);
        await loadHistoryData(1, true);
        return true;
      } catch (err) {
        showToast(err?.response?.data?.message || "Failed to update ticket status", "error");
        return false;
      } finally {
        setActionInProgress((prev) => ({ ...prev, [key]: false }));
      }
    },
    [restaurantId, loadStationData, loadHistoryData]
  );

  const handleKdsUpdateKotItemStatus = useCallback(
    async (kot, item, nextStatus) => {
      if (!item?.id) return;
      const key = `item_${item.id}`;
      setActionInProgress((prev) => ({ ...prev, [key]: true }));
      try {
        const res = await api.put(`/owner/${restaurantId}/kitchen/items/${item.id}/status`, {
          status: nextStatus,
        });
        const updatedKot = res.data?.kot;
        setPrintKdsKots((prev) =>
          prev.map((k) =>
            Number(k.id) === Number(kot?.id)
              ? {
                ...k,
                ...(updatedKot || {}),
                items: Array.isArray(updatedKot?.items) && updatedKot.items.length > 0
                  ? updatedKot.items
                  : (k.items || []).map((it) =>
                      Number(it.id) === Number(item.id)
                        ? { ...it, status: nextStatus }
                        : it
                    ),
              }
              : k
          )
        );
        showToast(`${item.itemName || item.name} updated`, "success");
        await loadStationData(true);
        await loadHistoryData(1, true);
      } catch (err) {
        showToast(err?.response?.data?.message || "Failed to update item status", "error");
      } finally {
        setActionInProgress((prev) => ({ ...prev, [key]: false }));
      }
    },
    [restaurantId, loadStationData, loadHistoryData]
  );

  const handleKdsRetryPrint = useCallback(
    async (kot) => {
      if (!kot?.id) return;
      const key = `reprint_${kot.id}`;
      setActionInProgress((prev) => ({ ...prev, [key]: true }));
      try {
        const res = await api.post(`/owner/${restaurantId}/kots/${kot.id}/reprint`);
        if (res.data?.ok) {
          showToast(`${kot.kotNo || `KOT-${kot.id}`} printed successfully`, "success");
        } else {
          showToast(res.data?.result?.message || "Print retry failed", "warning");
        }
        await loadStationData(true);
      } catch (err) {
        showToast(err?.response?.data?.message || "Failed to retry print", "error");
      } finally {
        setActionInProgress((prev) => ({ ...prev, [key]: false }));
      }
    },
    [restaurantId, loadStationData]
  );

  const isPrintServingMode = Boolean(kitchenConfig.printServingMode);

  // Access Denied screen if line chef attempts to access another chef's station
  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-2xl border border-red-200 dark:border-red-900/60 p-6 shadow-xl text-center">
          <div className="w-14 h-14 bg-red-100 dark:bg-red-950/60 text-red-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <ShieldAlert size={28} />
          </div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-2">
            Access Denied
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mb-6">
            You can only access your own assigned chef station.
          </p>
          <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/40 rounded-xl text-xs text-red-700 dark:text-red-300 font-mono mb-4 text-left">
            <div>Target Station: #{chefId}</div>
            <div>Authenticated User: #{user?.id} ({user?.name || "Staff"})</div>
            <div>Role: {user?.role} • {user?.designation || "Staff"}</div>
          </div>
          <div className="flex gap-2 justify-center">
            {user?.id && (
              <Link
                to={`/kitchen/chef/${user.id}`}
                className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-bold transition shadow-md"
              >
                Go to My Station (#{user.id})
              </Link>
            )}
            <Link
              to="/"
              className="px-4 py-2 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              Back to Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Unified deduplicated preparation queue for Print-Based Serving Mode
  const unifiedQueueItems = useMemo(() => {
    const byId = new Map();
    for (const it of assignedItems || []) {
      const idNum = Number(it.id);
      if (idNum && !byId.has(idNum)) {
        byId.set(idNum, it);
      }
    }
    if (isPrintServingMode) {
      for (const it of availableWork?.availableItems || []) {
        const idNum = Number(it.id);
        if (idNum && !byId.has(idNum)) {
          byId.set(idNum, it);
        }
      }
    }
    return Array.from(byId.values());
  }, [assignedItems, availableWork?.availableItems, isPrintServingMode]);

  const effectiveQueueItems = isPrintServingMode ? unifiedQueueItems : assignedItems;

  // Active metrics
  const activeItems = effectiveQueueItems.filter((it) => it.status !== "READY" && it.status !== "CANCELLED");
  const pendingItems = effectiveQueueItems.filter((it) => it.status === "PENDING" || it.status === "ACCEPTED");
  const prepItems = effectiveQueueItems.filter((it) => it.status === "PREPARING");
  const readyItems = effectiveQueueItems.filter((it) => it.status === "READY");

  const displayedItems = useMemo(() => {
    if (statusFilter === "ALL") return effectiveQueueItems;
    if (statusFilter === "PENDING") {
      return effectiveQueueItems.filter((it) => it.status === "PENDING" || it.status === "ACCEPTED");
    }
    return effectiveQueueItems.filter((it) => it.status === statusFilter);
  }, [effectiveQueueItems, statusFilter]);

  const groupedDisplayedItemsByTable = useMemo(() => {
    const groups = new Map();
    const seenIds = new Set();

    for (const it of displayedItems) {
      const idNum = Number(it.id);
      if (idNum && seenIds.has(idNum)) continue;
      if (idNum) seenIds.add(idNum);

      const restKey = it.restaurantId || restaurantId || "r";
      const tableLabel = String(it.tableNo || "N/A").trim() || "N/A";
      const tableKey = it.tableId ? `tid-${it.tableId}` : `tno-${tableLabel.toLowerCase()}`;
      const key = `${restKey}::${tableKey}`;

      if (!groups.has(key)) {
        groups.set(key, {
          key,
          tableId: it.tableId || null,
          tableNo: tableLabel,
          kotKeys: new Set(),
          items: [],
          pendingCount: 0,
          preparingCount: 0,
          readyCount: 0,
        });
      }
      const grp = groups.get(key);
      const kotRef = it.kotId || it.kotNumber || it.kotNo;
      if (kotRef) grp.kotKeys.add(String(kotRef));
      const st = String(it.status || "").toUpperCase();
      if (st === "PENDING" || st === "ACCEPTED") grp.pendingCount += 1;
      else if (st === "PREPARING") grp.preparingCount += 1;
      else if (st === "READY") grp.readyCount += 1;
      grp.items.push(it);
    }

    return Array.from(groups.values()).map((grp) => ({
      ...grp,
      kotCount: grp.kotKeys.size,
    }));
  }, [displayedItems, restaurantId]);

  if (chefNotFound) {
    return (
      <div
        data-testid="chef-not-found"
        className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4"
      >
        <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm text-center space-y-4">
          <div className="w-12 h-12 bg-orange-50 text-orange-600 rounded-2xl flex items-center justify-center mx-auto">
            <ChefHat size={24} />
          </div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">Chef Not Found</h1>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            No chef station was found for ID &ldquo;{chefId}&rdquo;.
          </p>
          <div className="flex justify-center gap-2">
            <Link
              to={isPrivileged ? "/kitchen" : user?.id ? `/kitchen/chef/${user.id}` : "/"}
              className="px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-xs font-bold transition"
            >
              {isPrivileged ? "Back to Kitchen KDS" : "Go to My Station"}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (isPrintServingMode && viewMode === "QUEUE") {
    return (
      <PrintKdsBoard
        restaurantId={restaurantId}
        chefId={chefId}
        chefInfo={chefInfo}
        stationInfo={printKdsStation}
        kots={printKdsKots}
        loading={loading}
        errorMsg={errorMsg}
        isPrivileged={isPrivileged}
        soundMuted={soundMuted}
        onToggleSound={handleToggleSound}
        newOrderAlert={newOrderAlert}
        recentKotIds={recentKotIds}
        actionInProgress={actionInProgress}
        onUpdateKotStatus={handleKdsUpdateKotStatus}
        onUpdateKotItemStatus={handleKdsUpdateKotItemStatus}
        onRetryPrint={handleKdsRetryPrint}
        onRefresh={() => {
          loadStationData(false);
          loadHistoryData(1, false);
        }}
        onOpenHistory={() => {
          setViewMode("HISTORY");
          navigate(`/kitchen/chef/${chefId}/history`);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#1F2937] font-sans">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 bg-white border-b border-[#E5E7EB] px-4 sm:px-6 py-2 sm:py-2.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {isPrivileged && (
              <Link
                to="/kitchen"
                className="p-1.5 rounded-lg border border-[#E5E7EB] bg-white text-[#1F2937] hover:bg-slate-50 transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                title="Back to Senior Chef Command Center"
              >
                <ArrowLeft size={16} />
              </Link>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <ChefHat className="text-orange-500 shrink-0" size={18} />
                <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-orange-500 text-white">
                  CHEF STATION
                </span>
                <h1 className="text-sm sm:text-base font-black tracking-tight text-[#1F2937] truncate">
                  {chefInfo?.name || "Chef"}
                </h1>
                <span className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 text-[#1F2937]">
                  Station #{chefId}
                </span>
                {kitchenConfig.mode === "SELF_PICK" && (
                  <span className="text-[9px] sm:text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-emerald-50 text-[#429B50] border border-emerald-200">
                    SELF-PICK ({kitchenConfig.scope})
                  </span>
                )}
              </div>
              <div className="text-[10px] sm:text-[11px] text-[#6B7280] mt-0.5 truncate">
                {viewMode === "SETTINGS" ? (
                  <span>Chef Settings • Sound, Alert & Station Preferences • Station #{chefId}</span>
                ) : viewMode === "HISTORY" ? (
                  <span>Chef History • Completed Items • Station #{chefId}</span>
                ) : (
                  <span>My Preparation Queue • {chefInfo?.designation || "Kitchen Line"} • Active Work: <strong className="text-[#1F2937]">{activeItems.length} items</strong></span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to={`/kitchen/chef/${chefId}/settings`}
              data-testid="chef-settings-btn"
              aria-current={viewMode === "SETTINGS" ? "page" : undefined}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${viewMode === "SETTINGS"
                ? "border-orange-500 bg-orange-500 text-white"
                : "border-[#E5E7EB] bg-white text-[#1F2937] hover:bg-slate-50"
                }`}
              title="Chef Settings"
            >
              <Settings size={13} className={viewMode === "SETTINGS" ? "text-white" : "text-[#6B7280]"} />
              <span className="hidden min-[420px]:inline">Settings</span>
            </Link>

            <button
              type="button"
              onClick={() => {
                loadStationData(false);
                loadHistoryData(1, false);
              }}
              disabled={loading || loadingHistory}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[#1F2937] hover:bg-slate-50 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading || loadingHistory ? "animate-spin text-orange-500" : "text-[#6B7280]"} />
              <span className="hidden min-[420px]:inline">Refresh</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 sm:py-3.5 space-y-3 sm:space-y-3.5">
        {/* WORKSPACE NAVIGATION TABS (MY ASSIGNED ITEMS vs HISTORY) */}
        <StaffWorkHistoryTabs
          designation="CHEF"
          activeTab={viewMode}
          onTabChange={(tabId) => {
            if (tabId === "HISTORY") {
              setViewMode("HISTORY");
              navigate(`/kitchen/chef/${chefId}/history`);
            } else {
              setViewMode("QUEUE");
              navigate(`/kitchen/chef/${chefId}`);
            }
          }}
          assignedCount={assignedItems.length}
          historyCount={historyPagination.totalCount}
          assignedLabel={isPrintServingMode ? "MY PREPARATION QUEUE" : "MY ASSIGNED ITEMS"}
          historyLabel="HISTORY"
          assignedIcon={UtensilsCrossed}
          historyIcon={History}
          assignedTestId="tab-assigned-items"
          historyTestId="tab-chef-history"
          className="pb-2"
        />

        {/* ========================================================= */}
        {/* VIEW 1: MY ASSIGNED ITEMS QUEUE */}
        {/* ========================================================= */}
        {viewMode === "QUEUE" && (
          <div className="space-y-3">
            {/* Compact Horizontal Metrics Bar (No Boxed Cards) */}
            <div
              data-testid="chef-metrics-bar"
              className="grid grid-cols-2 sm:grid-cols-4 gap-y-2.5 sm:gap-y-0 sm:divide-x sm:divide-slate-200/80 pb-3 border-b border-slate-200/80"
            >
              <div className="pr-3 sm:pr-4">
                <div className="text-[10px] sm:text-[11px] text-[#6B7280] font-semibold uppercase tracking-wider">
                  {isPrintServingMode ? "Queue Total" : "My Assigned Total"}
                </div>
                <div className="text-lg sm:text-xl font-black text-[#1F2937] leading-tight mt-0.5">{effectiveQueueItems.length}</div>
              </div>

              <div className="pl-3 sm:px-4">
                <div className="text-[10px] sm:text-[11px] text-amber-600 font-semibold uppercase tracking-wider flex items-center gap-1">
                  <Clock size={11} />
                  {isPrintServingMode ? "Pending" : "My Pending"}
                </div>
                <div className="text-lg sm:text-xl font-black text-amber-600 leading-tight mt-0.5">
                  {pendingItems.length}
                </div>
              </div>

              <div className="pr-3 sm:px-4">
                <div className="text-[10px] sm:text-[11px] text-orange-600 font-semibold uppercase tracking-wider flex items-center gap-1">
                  <Flame size={11} />
                  {isPrintServingMode ? "Preparing" : "My Preparing"}
                </div>
                <div className="text-lg sm:text-xl font-black text-orange-600 leading-tight mt-0.5">{prepItems.length}</div>
              </div>

              <div className="pl-3 sm:pl-4">
                <div className="text-[10px] sm:text-[11px] text-[#429B50] font-semibold uppercase tracking-wider flex items-center gap-1">
                  <CheckCircle2 size={11} />
                  {isPrintServingMode ? "Ready" : "My Ready"}
                </div>
                <div className="text-lg sm:text-xl font-black text-[#429B50] leading-tight mt-0.5">{readyItems.length}</div>
              </div>
            </div>

            {/* SECTION 1: UNIFIED MY PREPARATION QUEUE (Print Mode) OR MY ASSIGNED ITEMS (Traditional Mode) */}
            <div className="space-y-2.5" data-testid={isPrintServingMode ? "my-preparation-queue" : "my-assigned-items-section"}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <ChefHat size={15} className="text-orange-500 shrink-0" />
                  <h2 className="text-xs sm:text-sm font-black text-[#1F2937] uppercase tracking-wider">
                    {isPrintServingMode
                      ? `MY PREPARATION QUEUE (${displayedItems.length})`
                      : `My Assigned Items (${displayedItems.length})`}
                  </h2>
                </div>

                {/* Filter Tabs */}
                <div className="inline-flex items-center gap-1 overflow-x-auto max-w-full scrollbar-none">
                  {[
                    { id: "ALL", label: `All (${effectiveQueueItems.length})` },
                    { id: "PENDING", label: `Pending (${pendingItems.length})` },
                    { id: "PREPARING", label: `Preparing (${prepItems.length})` },
                    { id: "READY", label: `Ready (${readyItems.length})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setStatusFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${statusFilter === tab.id
                        ? "bg-orange-500 text-white"
                        : "bg-slate-100 text-[#1F2937] hover:bg-slate-200/80"
                        }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Traditional Assigned Items Grid */}
              {loading && !assignedItems.length ? (
                <div className="py-10 text-center text-xs text-[#6B7280] border-t border-slate-200/80">
                  <RefreshCw size={20} className="animate-spin text-orange-500 mx-auto mb-2" />
                  Loading assigned items...
                </div>
              ) : !displayedItems.length ? (
                <div data-testid="chef-queue-empty" className="py-10 text-center border-t border-slate-200/80">
                  <Inbox size={24} className="text-[#6B7280] mx-auto mb-2" />
                  <h3 className="text-sm font-bold text-[#1F2937] mb-1">
                    No items in this queue
                  </h3>
                  <p className="text-xs text-[#6B7280] max-w-sm mx-auto">
                    {statusFilter === "ALL"
                      ? isPrintServingMode
                        ? "No items in your station preparation queue right now."
                        : "You currently have no items assigned. Pick from the available queue below if self-pick is enabled."
                      : `No items currently matching the ${statusFilter} filter.`}
                  </p>
                </div>
              ) : (
                <div
                  data-testid="chef-assigned-items-list"
                  className="divide-y divide-slate-200/80 space-y-2.5"
                >
                  {groupedDisplayedItemsByTable.map((group) => {
                    const isCollapsed = Boolean(collapsedTableGroups[group.key]);
                    return (
                      <div
                        key={group.key}
                        data-testid={`chef-table-group-${group.key}`}
                        className="rounded-xl border border-slate-200/90 bg-white overflow-hidden"
                      >
                        <button
                          type="button"
                          data-testid={`chef-table-group-toggle-${group.key}`}
                          aria-expanded={!isCollapsed}
                          onClick={() =>
                            setCollapsedTableGroups((prev) => ({
                              ...prev,
                              [group.key]: !prev[group.key],
                            }))
                          }
                          className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50/80 hover:bg-slate-100/70 border-b border-slate-200/80 text-xs transition cursor-pointer text-left"
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2 py-0.5 rounded bg-orange-500 text-white font-black text-xs uppercase">
                              Table {group.tableNo}
                            </span>
                            <span className="font-bold text-[#1F2937]">
                              {group.items.length} {group.items.length === 1 ? "Item" : "Items"}
                            </span>
                            <span className="text-slate-300">|</span>
                            <span className="font-bold text-[#6B7280]">
                              {group.kotCount} {group.kotCount === 1 ? "KOT" : "KOTs"}
                            </span>
                            {group.pendingCount > 0 && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                {group.pendingCount} Pending
                              </span>
                            )}
                            {group.preparingCount > 0 && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-50 text-orange-700 border border-orange-200">
                                {group.preparingCount} Preparing
                              </span>
                            )}
                            {group.readyCount > 0 && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-[#429B50] border border-emerald-200">
                                {group.readyCount} Ready
                              </span>
                            )}
                          </div>
                          <ChevronDown
                            size={15}
                            className={`text-[#6B7280] transition-transform duration-150 shrink-0 ${isCollapsed ? "" : "rotate-180"
                              }`}
                          />
                        </button>

                        {!isCollapsed && (
                          <div className="divide-y divide-slate-200/80 px-3">
                            {group.items.map((item) => (
                              <div
                                key={item.id}
                                data-testid={`assigned-item-row-${item.id}`}
                                className="py-2.5 sm:py-3 px-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 transition"
                              >
                                <div className="min-w-0 flex-1 space-y-1">
                                  {/* Top line: Qty, Item Name, Variant, Priority, Status */}
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-black px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 border border-orange-200/70 shrink-0">
                                      {item.quantity}x
                                    </span>
                                    <span className="text-sm font-bold text-[#1F2937] leading-snug">
                                      {item.name}
                                    </span>
                                    {item.variant && (
                                      <span className="text-xs text-[#6B7280] font-medium">
                                        ({item.variant})
                                      </span>
                                    )}
                                    <span
                                      className={`text-[10px] font-black uppercase px-2 py-0.5 rounded shrink-0 ${item.status === "READY"
                                        ? "bg-emerald-50 text-[#429B50] border border-emerald-200"
                                        : item.status === "PREPARING"
                                          ? "bg-orange-50 text-orange-700 border border-orange-200"
                                          : "bg-amber-50 text-amber-700 border border-amber-200"
                                        }`}
                                    >
                                      {item.status}
                                    </span>
                                    {item.priority === "URGENT" && (
                                      <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-red-50 text-[#EF4444] border border-red-200 uppercase">
                                        URGENT
                                      </span>
                                    )}
                                    {isPrintServingMode && (
                                      <span
                                        data-testid={`prep-item-print-status-${item.id}`}
                                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${item.printStatus === "FAILED" || item.printStatus === "PRINT_FAILED" || item.printError
                                          ? "bg-rose-50 text-rose-700 border-rose-200"
                                          : item.printStatus === "PRINTING"
                                            ? "bg-sky-50 text-sky-700 border-sky-200"
                                            : item.printed || item.printStatus === "PRINTED"
                                              ? "bg-emerald-50 text-[#429B50] border-emerald-200"
                                              : "bg-amber-50 text-amber-700 border-amber-200"
                                          }`}
                                      >
                                        {item.printStatus === "FAILED" || item.printStatus === "PRINT_FAILED" || item.printError
                                          ? "PRINT FAILED"
                                          : item.printStatus === "PRINTING"
                                            ? "PRINTING"
                                            : item.printed || item.printStatus === "PRINTED"
                                              ? "PRINTED"
                                              : "NOT PRINTED"}
                                      </span>
                                    )}
                                  </div>

                                  {/* Metadata line */}
                                  <div className="flex items-center gap-x-3 gap-y-0.5 flex-wrap text-xs text-[#6B7280]">
                                    <span className="font-bold text-[#1F2937]">
                                      #{item.kotNumber || item.kotId}
                                    </span>
                                    {item.orderNo && (
                                      <span className="font-mono text-[11px] text-[#1F2937]">
                                        Order #{item.orderNo}
                                      </span>
                                    )}
                                    <span>Table: {item.tableNo || "N/A"}</span>
                                    {item.stationName && <span>Station: {item.stationName}</span>}
                                    <span className="inline-flex items-center gap-1">
                                      <Clock size={11} className="text-[#6B7280]" />
                                      Waiting: {item.elapsedMinutes || 0}m
                                    </span>
                                    {!isPrintServingMode && (
                                      <span className="uppercase text-[10px] tracking-wider font-semibold">
                                        {item.assignmentSource === "SELF_PICKED" ? "Self-Picked" : "Dispatched"}
                                      </span>
                                    )}
                                  </div>

                                  {item.notes && (
                                    <div className="text-xs italic text-amber-700">
                                      Note: {item.notes}
                                    </div>
                                  )}
                                </div>

                                {/* Lifecycle Action */}
                                {((!isPrintServingMode && (item.status === "PENDING" || item.status === "ACCEPTED")) ||
                                  item.status === "PREPARING" ||
                                  item.status === "READY") && (
                                    <div className="shrink-0 sm:pl-4">
                                      {!isPrintServingMode && (item.status === "PENDING" || item.status === "ACCEPTED") ? (
                                        <button
                                          type="button"
                                          data-testid={`start-prep-item-${item.id}`}
                                          onClick={() => handleStartPreparing(item)}
                                          disabled={Boolean(actionInProgress[item.id])}
                                          className="w-full sm:w-auto px-3.5 py-1.5 bg-orange-500 hover:bg-orange-600 active:scale-[0.98] disabled:opacity-50 text-white rounded-lg text-xs font-black transition inline-flex items-center justify-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                                        >
                                          <Play size={13} />
                                          START PREPARING
                                        </button>
                                      ) : item.status === "PREPARING" ? (
                                        <button
                                          type="button"
                                          data-testid={`mark-ready-item-${item.id}`}
                                          onClick={() => handleMarkReady(item)}
                                          disabled={Boolean(actionInProgress[item.id])}
                                          className="w-full sm:w-auto px-3.5 py-1.5 bg-[#429B50] hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50 text-white rounded-lg text-xs font-black transition inline-flex items-center justify-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#429B50]"
                                        >
                                          <CheckCircle2 size={13} />
                                          MARK READY
                                        </button>
                                      ) : item.status === "READY" ? (
                                        <div className="text-xs font-bold text-[#429B50] inline-flex items-center gap-1.5">
                                          <CheckCircle2 size={14} />
                                          Ready for Waiter Pickup
                                        </div>
                                      ) : null}
                                    </div>
                                  )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* SECTION 2: AVAILABLE WORK TO CLAIM (Self-Pick Mode Only — hidden in Print-Based Serving Mode) */}
            {!isPrintServingMode && kitchenConfig.mode === "SELF_PICK" && (
              <div className="space-y-3 pt-3 border-t border-slate-200/80" data-testid="shared-chef-station-queue">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles size={15} className="text-[#429B50]" />
                    <h2 className="text-xs sm:text-sm font-black text-[#1F2937] uppercase tracking-wider">
                      {isPrintServingMode ? "Shared Station Work Queue (Auto-Routed)" : "Available Work to Claim (Self-Pick)"}
                    </h2>
                  </div>
                  <span className="text-xs text-[#6B7280]">
                    {isPrintServingMode ? (
                      <strong className="text-orange-600">Print-Based Serving Mode</strong>
                    ) : (
                      <>Scope: <strong className="text-[#1F2937]">{kitchenConfig.scope}</strong></>
                    )}
                  </span>
                </div>

                {/* Available KOTs (Self-Pick Mode Only — Print-Based Serving Mode uses direct Start Preparing on items) */}
                {!isPrintServingMode && (kitchenConfig.scope === "KOTS" || kitchenConfig.scope === "BOTH") && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-[#1F2937] flex items-center gap-1.5">
                      <Layers size={13} className="text-[#429B50]" />
                      Available KOTs ({availableWork.availableKots?.length || 0})
                    </h3>

                    {!availableWork.availableKots?.length ? (
                      <div className="py-3 text-xs text-[#6B7280] border-t border-slate-200/80">
                        No unassigned KOTs currently available.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200/80 border-t border-b border-slate-200/80">
                        {availableWork.availableKots.map((k) => (
                          <div
                            key={k.id}
                            className="py-2.5 px-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 transition"
                          >
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-bold text-[#1F2937]">
                                  KOT #{k.kotNumber || k.id}
                                </span>
                                <span className="text-[#6B7280]">Table: {k.tableNo || "N/A"}</span>
                              </div>
                              <div className="text-xs text-[#6B7280] flex items-center gap-3">
                                <span>Unassigned Items: <strong className="text-[#1F2937]">{k.unassignedCount} of {k.totalItems}</strong></span>
                                <span>Waiting: {k.elapsedMinutes || 0}m</span>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleClaimKot(k)}
                              disabled={Boolean(actionInProgress[`claim_kot_${k.id}`])}
                              className="w-full sm:w-auto px-3.5 py-1.5 bg-[#429B50] hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition inline-flex items-center justify-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#429B50]"
                            >
                              <Check size={14} />
                              CLAIM ORDER ({k.unassignedCount} items)
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Available Items */}
                {(isPrintServingMode || kitchenConfig.scope === "ITEMS" || kitchenConfig.scope === "BOTH") && (
                  <div className="space-y-2 pt-1.5">
                    <h3 className="text-xs font-bold text-[#1F2937] flex items-center gap-1.5">
                      <UtensilsCrossed size={13} className="text-[#429B50]" />
                      {isPrintServingMode ? "Eligible Station Items" : "Available Individual Items"} ({availableWork.availableItems?.length || 0})
                    </h3>

                    {!availableWork.availableItems?.length ? (
                      <div className="py-3 text-xs text-[#6B7280] border-t border-slate-200/80">
                        No unassigned items currently available.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200/80 border-t border-b border-slate-200/80">
                        {availableWork.availableItems.map((it) => (
                          <div
                            key={it.id}
                            data-testid={`shared-queue-item-${it.id}`}
                            className="py-2.5 px-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 transition"
                          >
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="px-1.5 py-0.5 bg-emerald-50 text-[#429B50] border border-emerald-200 rounded text-xs font-black">
                                  {it.quantity}x
                                </span>
                                <span className="text-sm font-bold text-[#1F2937]">{it.name}</span>
                                {it.variant && (
                                  <span className="text-xs text-[#6B7280]">({it.variant})</span>
                                )}
                                {isPrintServingMode && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${it.printStatus === "FAILED" || it.printError
                                      ? "bg-rose-50 text-rose-700 border-rose-200"
                                      : it.printed
                                        ? "bg-emerald-50 text-[#429B50] border-emerald-200"
                                        : "bg-amber-50 text-amber-700 border-amber-200"
                                      }`}
                                  >
                                    {it.printStatus === "FAILED" || it.printError
                                      ? "Print Failed"
                                      : it.printed
                                        ? "Printed"
                                        : "Print Pending"}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-[#6B7280] flex items-center gap-3 flex-wrap">
                                <span className="font-semibold text-[#1F2937]">KOT #{it.kotNumber || it.kotId}</span>
                                {it.orderNo && <span>Order #{it.orderNo}</span>}
                                <span>Table: {it.tableNo || "N/A"}</span>
                                {it.stationName && <span>Station: {it.stationName}</span>}
                                <span>Waiting: {it.elapsedMinutes || 0}m</span>
                              </div>
                              {it.notes && (
                                <div className="text-[11px] text-amber-700 font-semibold">
                                  Note: {it.notes}
                                </div>
                              )}
                            </div>

                            {isPrintServingMode ? (
                              <button
                                type="button"
                                data-testid={`start-shared-item-${it.id}`}
                                onClick={() => handleStartPreparing(it)}
                                disabled={Boolean(actionInProgress[it.id])}
                                className="w-full sm:w-auto px-3.5 py-1.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Play size={13} />
                                {actionInProgress[it.id] ? "Starting..." : "Start Preparing"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleClaimItem(it)}
                                disabled={Boolean(actionInProgress[`claim_item_${it.id}`])}
                                className="w-full sm:w-auto px-3.5 py-1.5 bg-[#429B50] hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition inline-flex items-center justify-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#429B50]"
                              >
                                <Check size={14} />
                                CLAIM ITEM
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ========================================================= */}
        {/* VIEW 2: CHEF HISTORY (DATE-WISE COMPLETED ITEMS) */}
        {/* ========================================================= */}
        {viewMode === "HISTORY" && (
          <div className="space-y-3" data-testid="chef-history-container">
            {/* History Header & Compact Statistics */}
            <div className="pb-3 border-b border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 mb-0.5">
                  <History className="text-[#429B50]" size={17} />
                  <h2 className="text-base sm:text-lg font-black tracking-tight text-[#1F2937]">
                    Chef History
                  </h2>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-[#429B50] border border-emerald-200">
                    Completed Items
                  </span>
                </div>
                <p className="text-xs text-[#6B7280]">
                  Authoritative preparation records for <strong className="text-[#1F2937]">{chefInfo?.name || "Chef"}</strong> (Station #{chefId}). Grouped by calendar date with completion timestamps.
                </p>
              </div>

              {/* Compact Inline Statistics */}
              <div className="flex items-center divide-x divide-slate-200/80 shrink-0">
                <div className="pr-4 text-right">
                  <div className="text-[10px] font-semibold text-[#6B7280] uppercase tracking-wider">Total Completed</div>
                  <div className="text-lg font-black text-[#429B50] leading-tight">
                    {historyError ? "—" : historyPagination.totalCount}
                  </div>
                </div>
                <div className="pl-4 text-right">
                  <div className="text-[10px] font-semibold text-[#6B7280] uppercase tracking-wider">Showing</div>
                  <div className="text-lg font-black text-[#1F2937] leading-tight">
                    {historyError ? 0 : historyItems.length}
                  </div>
                </div>
              </div>
            </div>

            {/* Filters Bar: Date Presets, Custom Date, and Simplified Search */}
            <div className="pb-3 border-b border-slate-200/80 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
              {/* Date Filter Buttons */}
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: "today", label: "Today" },
                  { id: "yesterday", label: "Yesterday" },
                  { id: "7d", label: "Last 7 Days" },
                  { id: "all", label: "All Time" },
                  { id: "custom", label: "Custom Date" },
                ].map((filter) => (
                  <button
                    key={filter.id}
                    type="button"
                    data-testid={`filter-${filter.id}`}
                    onClick={() => handleDateFilterChange(filter.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] sm:text-xs font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${historyDateRange === filter.id
                      ? "bg-orange-500 text-white"
                      : "bg-slate-100 text-[#1F2937] hover:bg-slate-200/80"
                      }`}
                  >
                    {filter.label}
                  </button>
                ))}

                {historyDateRange === "custom" && (
                  <input
                    type="date"
                    data-testid="custom-date-input"
                    value={customDate}
                    onChange={(e) => handleCustomDateChange(e.target.value)}
                    className="px-2 py-1 text-xs rounded-md border border-slate-300 bg-white text-[#1F2937] focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                )}
              </div>

              {/* Simplified Search Input */}
              <div className="relative w-full md:w-64">
                <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-[#6B7280]" />
                <input
                  type="text"
                  data-testid="history-search-input"
                  placeholder="Search item, KOT #, or table..."
                  value={historySearchInput}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  className="w-full pl-7 pr-7 py-1.5 text-xs border-b border-slate-300 focus:border-orange-500 bg-transparent text-[#1F2937] placeholder:text-[#6B7280] focus:outline-none transition"
                />
                {historySearchInput && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
                    title="Clear search"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            {/* Date-wise Grouped History Display */}
            {loadingHistory && !historyItems.length ? (
              <div className="py-10 text-center text-xs text-[#6B7280]">
                <RefreshCw size={20} className="animate-spin text-orange-500 mx-auto mb-2" />
                Loading history...
              </div>
            ) : historyError && !historyItems.length ? (
              <div className="py-10 text-center">
                <AlertTriangle size={24} className="text-[#EF4444] mx-auto mb-2" />
                <h3 className="text-sm font-black text-[#1F2937] mb-1">
                  Unable to load history.
                </h3>
                <p className="text-xs text-[#6B7280] max-w-sm mx-auto mb-3">
                  {historyError}
                </p>
                <button
                  type="button"
                  onClick={() => loadHistoryData(1, false)}
                  className="px-3.5 py-1.5 bg-orange-500 hover:bg-orange-600 text-white rounded-lg text-xs font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  Retry
                </button>
              </div>
            ) : groupedHistory.length === 0 ? (
              <div data-testid="chef-history-empty" className="py-10 text-center">
                <Inbox size={24} className="text-[#6B7280] mx-auto mb-2" />
                <h3 className="text-sm font-black text-[#1F2937] mb-1">
                  {historySearch.trim()
                    ? `No completed items found matching "${historySearch}"`
                    : historyDateRange === "today"
                      ? "No completed items for this date."
                      : historyDateRange === "yesterday"
                        ? "No completed items for this date."
                        : historyDateRange === "custom"
                          ? "No completed items for this date."
                          : "No completed items yet."}
                </h3>
                <p className="text-xs text-[#6B7280] max-w-sm mx-auto">
                  {historySearch.trim()
                    ? "Try adjusting your search terms or date filter."
                    : "When you mark assigned preparation items as READY, they will be archived here with exact completion timestamps."}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {groupedHistory.map((group) => (
                  <div key={group.dateKey} className="space-y-1" data-testid={`history-group-${group.dateKey}`}>
                    {/* Group Header */}
                    <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/80">
                      <div className="flex items-center gap-1.5">
                        <Calendar size={13} className="text-[#429B50]" />
                        <span className="text-xs font-black uppercase tracking-wider text-[#1F2937]">
                          {group.dateHeading}
                        </span>
                      </div>
                      <span className="text-[11px] font-bold text-[#6B7280]">
                        {group.items.length} {group.items.length === 1 ? "item" : "items"}
                      </span>
                    </div>

                    {/* Structured History Rows */}
                    <div className="divide-y divide-slate-200/80 border-b border-slate-200/80">
                      {group.items.map((item) => (
                        <div
                          key={item.orderItemId ? `chef-history-orderItem-${item.orderItemId}` : `chef-history-item-${item.id}`}
                          data-testid={`history-item-${item.id}`}
                          data-kot-id={item.kotId}
                          data-order-item-id={item.orderItemId}
                          data-kot-item-id={item.kotItemId || item.id}
                          data-menu-item-id={item.menuItemId}
                          data-order-id={item.orderId}
                          className="py-2.5 px-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70 transition"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-black px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 border border-orange-200/70 shrink-0">
                                {item.quantity}x
                              </span>
                              <span className="text-sm font-bold text-[#1F2937] leading-snug">
                                {item.name}
                              </span>
                              {item.variantName && (
                                <span className="text-xs text-[#6B7280] font-medium">
                                  ({item.variantName})
                                </span>
                              )}
                              {item.priority === "URGENT" || item.priority === "HIGH" ? (
                                <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-red-50 text-[#EF4444] border border-red-200 uppercase">
                                  {item.priority}
                                </span>
                              ) : null}
                            </div>

                            <div className="flex items-center gap-x-3 gap-y-0.5 flex-wrap text-xs text-[#6B7280]">
                              <span className="font-bold text-[#1F2937]">
                                #{item.kotNumber || item.kotId}
                              </span>
                              <span>{item.tableNo}</span>
                              <span className="uppercase text-[10px] tracking-wider font-semibold">
                                {item.assignmentSource === "SELF_PICKED"
                                  ? "Self-Picked"
                                  : item.assignmentSource === "SHARED_QUEUE_CLAIM"
                                    ? "Shared Queue"
                                    : item.assignmentSource === "PRINT_SERVING"
                                      ? "Auto-Routed"
                                      : "Dispatched"}
                              </span>
                            </div>

                            {item.notes && (
                              <div className="text-xs italic text-amber-700">
                                Note: {item.notes}
                              </div>
                            )}
                          </div>

                          {/* Right: Completion Timestamp & Status */}
                          <div className="flex items-center sm:flex-col sm:items-end justify-between gap-1 shrink-0 text-xs">
                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-emerald-50 text-[#429B50] border border-emerald-200 inline-flex items-center gap-1">
                              <CheckCircle2 size={11} />
                              COMPLETED
                            </span>
                            <div className="flex items-center gap-1.5 text-[11px] text-[#6B7280]">
                              <Clock size={11} className="text-[#429B50]" />
                              <span>Completed <strong className="text-[#1F2937]">{item.completedTime}</strong></span>
                              {typeof item.prepTimeMinutes === "number" && (
                                <span>({item.prepTimeMinutes}m prep)</span>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                {/* Pagination: Load More Button */}
                {historyPagination.hasMore && (
                  <div className="flex justify-center pt-3 pb-2">
                    <button
                      type="button"
                      data-testid="load-more-btn"
                      onClick={handleLoadMoreHistory}
                      disabled={loadingMoreHistory}
                      className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-bold text-xs transition disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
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
        )}

        {/* ========================================================= */}
        {/* VIEW 3: CHEF SETTINGS                                     */}
        {/* ========================================================= */}
        {viewMode === "SETTINGS" && (
          <div data-testid="chef-settings-view" className="space-y-4">
            <div className="pb-4 border-b border-slate-200/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80">
                <div>
                  <h2 className="text-sm sm:text-base font-black text-[#1F2937]">
                    Chef Station Profile & Preferences
                  </h2>
                  <p className="text-xs text-[#6B7280]">
                    Station #{chefId} · {chefInfo?.name || "Chef"} ({chefInfo?.designation || "Kitchen Line"})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/kitchen/chef/${chefId}`)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 px-3 py-1.5 text-xs font-bold text-white transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                >
                  <ArrowLeft size={13} />
                  <span>Back to Station Queue</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-0 sm:divide-x sm:divide-slate-200/80 text-xs pt-1">
                <div className="sm:pr-4">
                  <div className="text-[11px] font-semibold text-[#6B7280]">Assignment Mode</div>
                  <div className="font-bold text-[#1F2937] mt-0.5">
                    {kitchenConfig.mode || "DISPATCHER"}
                  </div>
                </div>
                <div className="sm:px-4">
                  <div className="text-[11px] font-semibold text-[#6B7280]">Default Prep SLA</div>
                  <div className="font-bold text-[#1F2937] mt-0.5">
                    {Number(kitchenConfig.defaultPrepMinutes || 15)} minutes
                  </div>
                </div>
                <div className="sm:pl-4">
                  <div className="text-[11px] font-semibold text-[#6B7280]">Assigned Station</div>
                  <div className="font-bold text-[#1F2937] mt-0.5">
                    {assignedStation?.name || `Station #${chefId}`}
                  </div>
                </div>
              </div>
            </div>

            <NotificationSoundPicker variant="paper" />
          </div>
        )}
      </main>
    </div>
  );
}
