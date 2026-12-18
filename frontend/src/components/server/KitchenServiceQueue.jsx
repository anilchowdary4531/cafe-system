import { useMemo, useState } from "react";
import { Bell, Calendar, Check, Clock, History, PackageCheck, Truck, UtensilsCrossed, X } from "lucide-react";
import {
  DEFAULT_DELIVERED_DATE_FILTER,
  DEFAULT_DELIVERY_TIMEZONE,
  DELIVERY_DATE_FILTER_OPTIONS,
  formatDeliveredDateTime,
  getDateKeyInTimezone,
  getDeliveredFilterLabel,
  matchesDeliveredDateFilter,
} from "../../utils/deliveryDateFilter";

const QUEUE_TABS = [
  { id: "READY", label: "Ready to Serve" },
  { id: "OUT_FOR_SERVICE", label: "Out for Service" },
  { id: "DELIVERED", label: "Recently Delivered" },
  { id: "ALL", label: "All Kitchen Items" },
];

const isItemReadyToServe = (item) => {
  if (!item) return false;
  const status = String(item.kitchenStatus || item.status || "").toUpperCase();
  const deliveryStatus = String(item.deliveryStatus || "").toUpperCase();
  const orderStatus = String(item?.kot?.order?.status || "").toUpperCase();
  if (["DELIVERED", "COMPLETED", "CANCELLED"].includes(orderStatus)) return false;
  if (["SERVED", "DELIVERED", "CANCELLED", "OUT_FOR_SERVICE"].includes(deliveryStatus)) return false;
  return status === "READY";
};

const formatTime = (iso) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
  } catch {
    return "—";
  }
};

export default function KitchenServiceQueue({
  serviceQueueData = null,
  readyItemsFallback = [],
  distributingItemIds = {},
  onPickUpItem,
  onMarkServed,
  onViewHistory,
  floating = false,
  onClose = null,
  activeTab: controlledTab = null,
  onTabChange = null,
  deliveredDateFilter: controlledDeliveredFilter = null,
  onDeliveredDateFilterChange = null,
  realtimeRemovedItemIds = null,
  realtimeItemStatusOverrides = null,
}) {
  const [internalTab, setInternalTab] = useState("READY");
  const activeTab = controlledTab || internalTab;
  const setActiveTab = (tabId) => {
    if (onTabChange) onTabChange(tabId);
    else setInternalTab(tabId);
  };

  const [internalDeliveredFilter, setInternalDeliveredFilter] = useState(DEFAULT_DELIVERED_DATE_FILTER);
  const deliveredDateFilter = controlledDeliveredFilter || internalDeliveredFilter;
  const setDeliveredDateFilter = (nextFilter) => {
    if (onDeliveredDateFilterChange) onDeliveredDateFilterChange(nextFilter);
    else setInternalDeliveredFilter(nextFilter);
  };
  const timezone = serviceQueueData?.timezone || DEFAULT_DELIVERY_TIMEZONE;
  const activeDeliveredFilterLabel = useMemo(
    () => getDeliveredFilterLabel(deliveredDateFilter, timezone),
    [deliveredDateFilter, timezone]
  );

  const handleSelectDeliveredRange = (rangeId) => {
    const todayKey = getDateKeyInTimezone(new Date(), timezone) || "";
    if (rangeId === "specific") {
      setDeliveredDateFilter({
        range: "specific",
        date: deliveredDateFilter?.date || todayKey,
        from: "",
        to: "",
      });
      return;
    }
    if (rangeId === "custom") {
      setDeliveredDateFilter({
        range: "custom",
        date: "",
        from: deliveredDateFilter?.from || todayKey,
        to: deliveredDateFilter?.to || todayKey,
      });
      return;
    }
    setDeliveredDateFilter({ range: rangeId, date: "", from: "", to: "" });
  };

  const lists = useMemo(() => {
    const removedSet =
      realtimeRemovedItemIds instanceof Set
        ? realtimeRemovedItemIds
        : Array.isArray(realtimeRemovedItemIds)
          ? new Set(realtimeRemovedItemIds.map(Number))
          : null;
    const overrides = realtimeItemStatusOverrides && typeof realtimeItemStatusOverrides === "object"
      ? realtimeItemStatusOverrides
      : {};

    const applyRealtimeOverride = (it) => {
      if (!it) return it;
      const itemId = Number(it.kotItemId || it.id);
      if (!itemId) return it;
      const ov = overrides[itemId];
      if (!ov) return it;
      return {
        ...it,
        status: ov.status || it.status,
        kitchenStatus: ov.status || it.kitchenStatus,
        deliveryStatus: ov.deliveryStatus || it.deliveryStatus,
      };
    };

    const notRemoved = (it) => {
      if (!removedSet) return true;
      const itemId = Number(it?.kotItemId || it?.id);
      return !itemId || !removedSet.has(itemId);
    };

    const allFromQueueRaw = Array.isArray(serviceQueueData?.allItems) ? serviceQueueData.allItems : null;
    const allFromQueueOverridden = allFromQueueRaw ? allFromQueueRaw.map(applyRealtimeOverride) : null;
    const nonReadyIdsInQueue = new Set(
      (allFromQueueOverridden || [])
        .filter((it) => {
          const st = String(it?.status || "").toUpperCase();
          return ["SERVED", "DELIVERED", "OUT_FOR_SERVICE", "CANCELLED"].includes(st);
        })
        .map((it) => Number(it.kotItemId || it.id))
        .filter(Boolean)
    );

    const readyFromQueue = Array.isArray(serviceQueueData?.readyItems)
      ? serviceQueueData.readyItems.map(applyRealtimeOverride).filter((it) => notRemoved(it) && isItemReadyToServe(it))
      : [];
    const readyFromAllOverridden = (allFromQueueOverridden || [])
      .filter((it) => notRemoved(it) && isItemReadyToServe(it));
    const readyFallbackFiltered = (readyItemsFallback || [])
      .map(applyRealtimeOverride)
      .filter((it) => {
        const itemId = Number(it?.kotItemId || it?.id);
        if (itemId && nonReadyIdsInQueue.has(itemId)) return false;
        return notRemoved(it) && isItemReadyToServe(it);
      });

    const mergedReadyMap = new Map();
    readyFromQueue.forEach((it) => {
      const itemId = Number(it.kotItemId || it.id);
      const k = itemId ? `id-${itemId}` : `${it.kotId || ""}-${it.itemName || it.name || ""}`;
      mergedReadyMap.set(k, it);
    });
    readyFromAllOverridden.forEach((it) => {
      const itemId = Number(it.kotItemId || it.id);
      const k = itemId ? `id-${itemId}` : `${it.kotId || ""}-${it.itemName || it.name || ""}`;
      if (!mergedReadyMap.has(k)) {
        mergedReadyMap.set(k, it);
      }
    });
    readyFallbackFiltered.forEach((it) => {
      const itemId = Number(it.kotItemId || it.id);
      const k = itemId ? `id-${itemId}` : `${it.kotId || ""}-${it.itemName || it.name || ""}`;
      if (!mergedReadyMap.has(k)) {
        mergedReadyMap.set(k, it);
      }
    });
    const readyItems = Array.from(mergedReadyMap.values());

    const outForServiceItems = (Array.isArray(serviceQueueData?.outForServiceItems) ? serviceQueueData.outForServiceItems : [])
      .map(applyRealtimeOverride)
      .filter((it) => String(it?.status || "").toUpperCase() === "OUT_FOR_SERVICE" && notRemoved(it));

    const rawDeliveredItems = Array.isArray(serviceQueueData?.recentlyDeliveredItems) ? serviceQueueData.recentlyDeliveredItems : [];
    const extraDeliveredFromOverrides = (allFromQueueOverridden || []).filter((it) => {
      const st = String(it?.status || "").toUpperCase();
      return st === "SERVED" || st === "DELIVERED";
    });
    const deliveredMap = new Map();
    rawDeliveredItems.forEach((it) => {
      const itemId = Number(it.kotItemId || it.id);
      deliveredMap.set(itemId ? `id-${itemId}` : `${it.kotId || ""}-${it.itemName || ""}`, it);
    });
    extraDeliveredFromOverrides.forEach((it) => {
      const itemId = Number(it.kotItemId || it.id);
      const k = itemId ? `id-${itemId}` : `${it.kotId || ""}-${it.itemName || ""}`;
      if (!deliveredMap.has(k)) {
        deliveredMap.set(k, { ...it, deliveredAt: it.deliveredAt || new Date().toISOString() });
      }
    });
    const recentlyDeliveredItems = Array.from(deliveredMap.values()).filter((it) =>
      matchesDeliveredDateFilter(it, deliveredDateFilter, timezone)
    );

    const allMap = new Map();
    (allFromQueueOverridden || []).forEach((it) => {
      const itemId = Number(it.kotItemId || it.id);
      allMap.set(itemId ? `id-${itemId}` : `${it.kotId || ""}-${it.itemName || ""}`, it);
    });
    readyItems.forEach((it) => {
      const itemId = Number(it.kotItemId || it.id);
      const k = itemId ? `id-${itemId}` : `${it.kotId || ""}-${it.itemName || ""}`;
      if (!allMap.has(k)) allMap.set(k, it);
    });
    const allItems = Array.from(allMap.values());

    return {
      READY: readyItems,
      OUT_FOR_SERVICE: outForServiceItems,
      DELIVERED: recentlyDeliveredItems,
      ALL: allItems,
    };
  }, [serviceQueueData, readyItemsFallback, deliveredDateFilter, timezone, realtimeRemovedItemIds, realtimeItemStatusOverrides]);

  const summaryCounts = useMemo(() => {
    const activeItems = (lists.ALL || []).filter(
      (it) =>
        !["SERVED", "DELIVERED", "CANCELLED"].includes(String(it?.status || "").toUpperCase()) &&
        !["DELIVERED", "COMPLETED", "CANCELLED"].includes(String(it?.kot?.order?.status || "").toUpperCase())
    );
    const activeOrderKeys = new Set(activeItems.map((it) => it.orderId || it.orderNo || it.kotId).filter(Boolean));
    const activeTables = new Set(
      activeItems
        .map((it) => it.tableId || (it.tableNo && it.tableNo !== "N/A" ? it.tableNo : null))
        .filter(Boolean)
    );
    const hasAuthoritativeAllItems = Array.isArray(serviceQueueData?.allItems);
    return {
      activeOrderCount: hasAuthoritativeAllItems
        ? activeOrderKeys.size
        : typeof serviceQueueData?.counts?.activeOrderCount === "number"
          ? serviceQueueData.counts.activeOrderCount
          : activeOrderKeys.size,
      activeItemCount: hasAuthoritativeAllItems
        ? activeItems.length
        : typeof serviceQueueData?.counts?.activeItemCount === "number"
          ? serviceQueueData.counts.activeItemCount
          : activeItems.length,
      activeTableCount: hasAuthoritativeAllItems
        ? activeTables.size
        : typeof serviceQueueData?.counts?.activeTableCount === "number"
          ? serviceQueueData.counts.activeTableCount
          : activeTables.size,
    };
  }, [lists.ALL, serviceQueueData?.allItems, serviceQueueData?.counts]);

  const currentItems = lists[activeTab] || [];

  const groupedByTable = useMemo(() => {
    const groups = new Map();
    const seenItemKeys = new Set();

    currentItems.forEach((item) => {
      const itemId = Number(item.kotItemId || item.id);
      const dedupeKey = itemId ? `id-${itemId}` : `${item.kotId || ""}-${item.orderItemId || ""}-${item.itemName || item.name || ""}`;
      if (seenItemKeys.has(dedupeKey)) return;
      seenItemKeys.add(dedupeKey);

      const restKey = item.restaurantId || "r";
      const tableLabel = item.tableNo || "N/A";
      const tableKey = item.tableId ? `tid-${item.tableId}` : `tno-${String(tableLabel).trim().toLowerCase()}`;
      const key = `${restKey}::${tableKey}`;

      if (!groups.has(key)) {
        groups.set(key, {
          key,
          restaurantId: item.restaurantId || null,
          tableId: item.tableId || null,
          tableNo: tableLabel,
          orderKeys: new Set(),
          items: [],
        });
      }
      const grp = groups.get(key);
      const orderRefKey = item.orderId ? `oid-${item.orderId}` : item.orderNo ? `ono-${item.orderNo}` : `kid-${item.kotId || itemId}`;
      grp.orderKeys.add(orderRefKey);
      grp.items.push(item);
    });

    return Array.from(groups.values()).map((grp) => ({
      ...grp,
      orderCount: grp.orderKeys.size,
    }));
  }, [currentItems]);

  return (
    <section
      id={floating ? "kitchen-service-queue-popover" : "ready-distribution-section"}
      data-testid={floating ? "kitchen-service-queue-floating" : "kitchen-service-queue"}
      role={floating ? "dialog" : undefined}
      aria-label="Kitchen Ready and Service Queue"
      className={
        floating
          ? "w-full bg-white text-[#1F2937] rounded-t-2xl sm:rounded-xl border border-slate-200 shadow-xl p-3 sm:p-4 text-xs space-y-2.5 max-h-[80vh] sm:max-h-[75vh] overflow-y-auto"
          : "pb-3 border-b border-slate-200/80 text-xs space-y-2.5"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-[#429B50] shrink-0" />
          <div>
            <h3 className="font-black text-[#1F2937] text-sm flex items-center gap-2">
              <span>KITCHEN READY / SERVICE QUEUE</span>
              <span className="rounded-full bg-emerald-50 text-[#429B50] border border-emerald-200 px-2 py-0.5 text-[10px] font-extrabold">
                {lists.READY.length} Ready
              </span>
            </h3>
            <p className="text-[11px] text-[#6B7280]" data-testid="service-queue-summary-counts">
              {summaryCounts.activeOrderCount} Active Order{summaryCounts.activeOrderCount === 1 ? "" : "s"} •{" "}
              {summaryCounts.activeItemCount} Active Kitchen Item{summaryCounts.activeItemCount === 1 ? "" : "s"} •{" "}
              {summaryCounts.activeTableCount} Table{summaryCounts.activeTableCount === 1 ? "" : "s"}
            </p>
            {lists.DELIVERED.length > 0 && (
              <p className="text-[10px] text-[#6B7280]" data-testid="service-queue-scope-note">
                All Kitchen Items ({lists.ALL.length}) includes {summaryCounts.activeItemCount} active + {lists.DELIVERED.length} recently delivered
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onViewHistory && (
            <button
              type="button"
              onClick={onViewHistory}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F2937] hover:bg-slate-50 transition cursor-pointer"
            >
              <History className="h-3.5 w-3.5 text-orange-500" />
              <span>Delivery History</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              data-testid="close-service-queue-btn"
              onClick={onClose}
              aria-label="Close Kitchen Ready panel"
              title="Close"
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-[#6B7280] hover:text-[#1F2937] hover:bg-slate-50 transition cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Views: Ready to Serve | Out for Service | Recently Delivered | All Kitchen Items */}
      <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-200/80" role="tablist" aria-label="Service Queue Views">
        {QUEUE_TABS.map((tab) => {
          const count = (lists[tab.id] || []).length;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`service-queue-tab-${tab.id.toLowerCase()}`}
              onClick={() => setActiveTab(tab.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                isActive
                  ? "bg-orange-500 text-white"
                  : "bg-slate-100 text-[#1F2937] hover:bg-slate-200/80"
              }`}
            >
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      {activeTab === "DELIVERED" && (
        <div
          data-testid="recently-delivered-date-filter"
          className="rounded-lg border border-orange-200/80 bg-orange-50/40 p-2 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Recently Delivered Date Filter">
              {DELIVERY_DATE_FILTER_OPTIONS.map((opt) => {
                const isSelected = deliveredDateFilter.range === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`delivered-filter-option-${opt.id}`}
                    aria-pressed={isSelected}
                    onClick={() => handleSelectDeliveredRange(opt.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                      isSelected
                        ? "bg-orange-500 text-white shadow-xs"
                        : "bg-white text-[#1F2937] border border-slate-200 hover:border-orange-300 hover:text-orange-600"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <span
              data-testid="delivered-active-filter-label"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-700 bg-white border border-orange-200 rounded-full px-2 py-0.5"
            >
              <Calendar className="h-3 w-3 shrink-0" />
              <span>Showing: {activeDeliveredFilterLabel}</span>
            </span>
          </div>

          {deliveredDateFilter.range === "specific" && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <label htmlFor="delivered-specific-date" className="font-semibold text-[#1F2937]">
                Date:
              </label>
              <input
                id="delivered-specific-date"
                data-testid="delivered-specific-date-input"
                type="date"
                value={deliveredDateFilter.date || ""}
                onChange={(e) =>
                  setDeliveredDateFilter({
                    range: "specific",
                    date: e.target.value,
                    from: "",
                    to: "",
                  })
                }
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-[#1F2937] focus:border-orange-500 focus:outline-none"
              />
            </div>
          )}

          {deliveredDateFilter.range === "custom" && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <label htmlFor="delivered-custom-from" className="font-semibold text-[#1F2937]">
                From:
              </label>
              <input
                id="delivered-custom-from"
                data-testid="delivered-custom-from-input"
                type="date"
                value={deliveredDateFilter.from || ""}
                onChange={(e) =>
                  setDeliveredDateFilter({
                    range: "custom",
                    date: "",
                    from: e.target.value,
                    to: deliveredDateFilter.to || "",
                  })
                }
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-[#1F2937] focus:border-orange-500 focus:outline-none"
              />
              <label htmlFor="delivered-custom-to" className="font-semibold text-[#1F2937]">
                To:
              </label>
              <input
                id="delivered-custom-to"
                data-testid="delivered-custom-to-input"
                type="date"
                value={deliveredDateFilter.to || ""}
                onChange={(e) =>
                  setDeliveredDateFilter({
                    range: "custom",
                    date: "",
                    from: deliveredDateFilter.from || "",
                    to: e.target.value,
                  })
                }
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-[#1F2937] focus:border-orange-500 focus:outline-none"
              />
            </div>
          )}
        </div>
      )}

      {currentItems.length === 0 ? (
        <div className="py-5 text-center text-xs text-[#6B7280] space-y-2">
          <p>
            {activeTab === "READY"
              ? "No items ready to serve."
              : activeTab === "DELIVERED"
                ? `No delivered items found for ${activeDeliveredFilterLabel}.`
                : `No items in ${QUEUE_TABS.find((t) => t.id === activeTab)?.label || "this view"}.`}
          </p>
          {activeTab === "DELIVERED" && deliveredDateFilter.range !== "today" && (
            <button
              type="button"
              data-testid="reset-delivered-filter-today-btn"
              onClick={() => handleSelectDeliveredRange("today")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-bold text-orange-700 hover:bg-orange-100 transition cursor-pointer"
            >
              Show Today&apos;s Deliveries
            </button>
          )}
          {activeTab === "READY" && summaryCounts.activeItemCount > 0 && (
            <button
              type="button"
              data-testid="switch-to-all-kitchen-items-btn"
              onClick={() => setActiveTab("ALL")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-600 transition cursor-pointer"
            >
              <UtensilsCrossed className="h-3.5 w-3.5" />
              View {summaryCounts.activeItemCount} Active Kitchen Item{summaryCounts.activeItemCount === 1 ? "" : "s"}
            </button>
          )}
          {activeTab === "READY" && summaryCounts.activeItemCount === 0 && lists.DELIVERED.length > 0 && (
            <button
              type="button"
              data-testid="switch-to-recently-delivered-btn"
              onClick={() => setActiveTab("DELIVERED")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 transition cursor-pointer"
            >
              <PackageCheck className="h-3.5 w-3.5" />
              View {lists.DELIVERED.length} Recently Delivered Item{lists.DELIVERED.length === 1 ? "" : "s"}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {groupedByTable.map((group) => (
            <div
              key={group.key}
              data-testid={`service-queue-group-${group.key}`}
              className="rounded-xl border border-slate-200/90 bg-white overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50/80 border-b border-slate-200/80 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-orange-500 text-white font-black text-xs uppercase">
                    Table {group.tableNo}
                  </span>
                  <span className="font-bold text-sky-700">
                    {group.orderCount} {activeTab === "DELIVERED" ? "Order" : "Active Order"}{group.orderCount === 1 ? "" : "s"}
                  </span>
                </div>
                <span
                  data-testid={`service-queue-group-count-${group.key}`}
                  className="px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200 text-[11px] font-extrabold shrink-0"
                >
                  {group.items.length} item{group.items.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="divide-y divide-slate-200/70 px-3 max-h-[360px] overflow-y-auto">
                {group.items.map((item) => {
            const itemId = Number(item.kotItemId || item.id);
            const rawStatus = String(item.status || "PENDING").toUpperCase();
            const isDelivered = rawStatus === "SERVED" || rawStatus === "DELIVERED";
            const isOutForService = rawStatus === "OUT_FOR_SERVICE";
            const isReady = rawStatus === "READY";
            const canDeliver = isReady || isOutForService;
            const isBusy = Boolean(distributingItemIds[itemId]);

            const displayDeliveryStatus = isDelivered
              ? "DELIVERED"
              : isOutForService
                ? "OUT_FOR_SERVICE"
                : isReady
                  ? "READY_TO_SERVE"
                  : rawStatus;

            return (
              <div
                key={item.key || `sq-${itemId}-${rawStatus}`}
                data-testid={`service-queue-item-${itemId}`}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      data-testid={`service-queue-kot-token-${itemId}`}
                      className="text-xs font-mono font-extrabold px-1.5 py-0.5 rounded bg-slate-100 text-[#1F2937] border border-slate-200"
                    >
                      {item.kotNo || `KOT-${item.kotId}`}
                    </span>
                    <span className="text-xs font-bold text-[#6B7280] dark:text-slate-300 font-mono">
                      Order #{item.orderNo || item.orderId}
                    </span>
                    <span className="text-sm font-bold text-[#1F2937] dark:text-slate-100">
                      <span className="text-orange-600 font-black mr-1">{item.qty || item.quantity || 1}x</span>
                      {item.itemName || item.name}
                    </span>
                    <span
                      className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${
                        isDelivered
                          ? "bg-emerald-50 text-[#429B50] border border-emerald-200"
                          : isOutForService
                            ? "bg-sky-50 text-sky-700 border border-sky-200"
                            : isReady
                              ? "bg-emerald-50 text-[#429B50] border border-emerald-200"
                              : rawStatus === "PREPARING"
                                ? "bg-amber-50 text-amber-700 border border-amber-200"
                                : "bg-slate-100 text-slate-700 border border-slate-200"
                      }`}
                    >
                      {displayDeliveryStatus}
                    </span>
                    {item.printStatus && item.printStatus !== "NOT_PRINTED" && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                          item.printStatus === "FAILED"
                            ? "bg-rose-50 text-rose-700 border-rose-200"
                            : "bg-emerald-50 text-[#429B50] border-emerald-200"
                        }`}
                      >
                        {item.printStatus === "FAILED" ? "Print Failed" : "Printed"}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-x-3 gap-y-0.5 flex-wrap text-[11px] text-[#6B7280] dark:text-slate-400">
                    <span>Prep: <strong className="text-[#1F2937] dark:text-slate-200">{rawStatus}</strong></span>
                    <span>Station: {item.stationName || "Kitchen"}</span>
                    {item.readyAt && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        Ready: {formatTime(item.readyAt)}
                      </span>
                    )}
                    {item.deliveredAt && (
                      <span className="inline-flex items-center gap-1 text-[#429B50] font-semibold" data-testid={`service-queue-delivered-at-${itemId}`}>
                        <Clock className="h-3 w-3" />
                        Delivered: {formatDeliveredDateTime(item.deliveredAt, timezone)}
                      </span>
                    )}
                    <span>Server: <strong className={item.waiterName ? "text-[#1F2937] dark:text-slate-200" : "text-amber-700"}>{item.waiterName || "Unassigned"}</strong></span>
                    {item.pickedUpByName && <span>Picked up by: {item.pickedUpByName}</span>}
                    {item.deliveredByName && <span>Delivered by: {item.deliveredByName}</span>}
                  </div>

                  {item.notes && (
                    <div className="text-[11px] italic text-amber-700 dark:text-amber-300">
                      Special Instructions: {item.notes}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isReady && onPickUpItem && (
                    <button
                      type="button"
                      data-testid={`pickup-item-btn-${itemId}`}
                      onClick={() => onPickUpItem(item)}
                      disabled={isBusy}
                      className="px-2.5 py-1.5 rounded-lg border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-800 font-bold text-xs transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Truck className="h-3.5 w-3.5" />
                      <span>Pick Up</span>
                    </button>
                  )}

                  {canDeliver ? (
                    <button
                      type="button"
                      data-testid={`mark-served-btn-${itemId}`}
                      onClick={() => onMarkServed(item)}
                      disabled={isBusy}
                      className="px-3 py-1.5 rounded-lg bg-[#429B50] hover:bg-emerald-700 text-white font-black text-xs transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>{isBusy ? "Delivering..." : "Mark Delivered"}</span>
                    </button>
                  ) : isDelivered ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[#429B50]">
                      <PackageCheck className="h-3.5 w-3.5" />
                      Delivered
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6B7280]" data-testid={`in-kitchen-locked-${itemId}`}>
                      <UtensilsCrossed className="h-3 w-3" />
                      {rawStatus === "PREPARING" ? "Preparing (Locked)" : "Pending (Locked)"}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
