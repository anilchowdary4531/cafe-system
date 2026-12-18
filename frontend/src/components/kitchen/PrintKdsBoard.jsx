import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  Clock,
  Flame,
  History,
  Inbox,
  Printer,
  RefreshCw,
  RotateCcw,
  Settings,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

import {
  resolveKdsStage,
  resolvePrintState,
  resolveKotTableIdentity,
  groupKotsByTable,
  formatElapsedTime,
  extractItemModifiers,
} from "../../utils/kitchenTableGrouping";

export {
  resolveKdsStage,
  resolvePrintState,
  resolveKotTableIdentity,
  groupKotsByTable,
  formatElapsedTime,
  extractItemModifiers,
};

export function formatOrderType(kot) {
  const raw = String(
    kot?.order?.fulfillment || kot?.order?.orderSource || kot?.orderSource || ""
  )
    .trim()
    .toUpperCase();
  if (!raw || raw === "STAFF" || raw === "WAITER") return null;
  if (raw === "DINE_IN" || raw === "DINEIN") return "Dine-In";
  if (raw === "TAKEAWAY" || raw === "TAKE_AWAY" || raw === "PICKUP") return "Takeaway";
  if (raw === "DELIVERY") return "Delivery";
  if (raw === "QR_ORDER" || raw === "QR") return "QR Order";
  if (raw === "POS") return "POS";
  return raw.replace(/_/g, " ");
}

export function formatTableLabel(kot) {
  const raw = String(
    kot?.tableSession?.table?.tableNo ||
      kot?.order?.tableSession?.table?.tableNo ||
      kot?.tableNo ||
      kot?.order?.tableNo ||
      ""
  ).trim();
  if (!raw || raw.toUpperCase() === "N/A") return "TAKEAWAY";
  if (/^table\s+/i.test(raw)) return raw.toUpperCase();
  return `TABLE ${raw.toUpperCase()}`;
}

const STAGE_STYLES = {
  NEW: {
    label: "New",
    badgeClass: "bg-amber-50 text-amber-700 border border-amber-200",
    dotClass: "bg-amber-500",
    modalHeaderClass: "bg-amber-50 text-[#1F2937] border-b border-amber-200",
  },
  COOKING: {
    label: "Cooking",
    badgeClass: "bg-sky-50 text-sky-700 border border-sky-200",
    dotClass: "bg-sky-500",
    modalHeaderClass: "bg-sky-50 text-[#1F2937] border-b border-sky-200",
  },
  DONE: {
    label: "Done",
    badgeClass: "bg-emerald-50 text-[#429B50] border border-emerald-200",
    dotClass: "bg-[#429B50]",
    modalHeaderClass: "bg-emerald-50 text-[#1F2937] border-b border-emerald-200",
  },
  ARCHIVED: {
    label: "Archived",
    badgeClass: "bg-slate-100 text-slate-600 border border-slate-200",
    dotClass: "bg-slate-400",
    modalHeaderClass: "bg-slate-100 text-[#1F2937] border-b border-slate-200",
  },
};

const KDS_FILTERS = [
  { id: "ALL_ACTIVE", label: "All Active" },
  { id: "NEW", label: "New" },
  { id: "COOKING", label: "Cooking" },
  { id: "DONE", label: "Done" },
  { id: "ARCHIVED", label: "Archived" },
];

export default function PrintKdsBoard({
  restaurantId = 0,
  chefId,
  chefInfo,
  stationInfo,
  kots = [],
  loading = false,
  errorMsg = "",
  isPrivileged = false,
  soundMuted = false,
  onToggleSound,
  newOrderAlert = null,
  recentKotIds = [],
  actionInProgress = {},
  onUpdateKotStatus,
  onUpdateKotItemStatus,
  onRetryPrint,
  onRefresh,
  onOpenHistory,
}) {
  const [activeFilter, setActiveFilter] = useState("ALL_ACTIVE");
  const [selectedKotId, setSelectedKotId] = useState(null);
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  // Deduplicate KOTs by ID
  const uniqueKots = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const k of kots || []) {
      const id = Number(k?.id || 0);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      list.push(k);
    }
    return list;
  }, [kots]);

  const counts = useMemo(() => {
    let newCount = 0;
    let cookingCount = 0;
    let doneCount = 0;
    let archivedCount = 0;

    for (const kot of uniqueKots) {
      const stage = resolveKdsStage(kot);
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
  }, [uniqueKots]);

  const filteredKots = useMemo(() => {
    return uniqueKots.filter((kot) => {
      const stage = resolveKdsStage(kot);
      if (activeFilter === "ALL_ACTIVE") {
        return stage !== "ARCHIVED";
      }
      return stage === activeFilter;
    });
  }, [uniqueKots, activeFilter]);

  // Group filtered KOTs by (restaurantId, tableId) — never solely by table name
  const tableGroups = useMemo(() => {
    return groupKotsByTable(filteredKots, restaurantId);
  }, [filteredKots, restaurantId]);

  const selectedKot = useMemo(() => {
    if (!selectedKotId) return null;
    return uniqueKots.find((k) => Number(k.id) === Number(selectedKotId)) || null;
  }, [uniqueKots, selectedKotId]);

  useEffect(() => {
    if (!selectedKot) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setSelectedKotId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedKot]);

  const stationLabel =
    stationInfo?.name ||
    chefInfo?.assignedStation?.name ||
    chefInfo?.designation ||
    "Kitchen Line";

  return (
    <div
      data-testid="print-kds-board"
      className="min-h-screen bg-[#F9FAFB] text-[#1F2937] font-sans overflow-x-hidden flex flex-col"
    >
      {/* Top Tiffzy KDS Header */}
      <header className="sticky top-0 z-40 bg-white border-b border-[#E5E7EB] shadow-2xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 space-y-2.5">
          {/* Identity & Utility Controls */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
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
                <div className="flex items-center gap-2 flex-wrap">
                  <ChefHat className="text-orange-500 shrink-0" size={18} />
                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-orange-500 text-white">
                    CHEF STATION
                  </span>
                  <h1 className="text-sm sm:text-base font-black tracking-tight text-[#1F2937] truncate">
                    {chefInfo?.name || `Chef #${chefId}`}
                  </h1>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-[#1F2937]">
                    Station #{chefId} • {stationLabel}
                  </span>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
                    Print KDS
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onToggleSound}
                data-testid="kds-sound-toggle"
                aria-label={soundMuted ? "Unmute order alerts" : "Mute order alerts"}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  soundMuted
                    ? "border-[#E5E7EB] bg-slate-100 text-[#6B7280] hover:text-[#1F2937]"
                    : "border-emerald-200 bg-emerald-50 text-[#429B50] hover:bg-emerald-100/70"
                }`}
                title={soundMuted ? "Sound Alerts Muted" : "Sound Alerts On"}
              >
                {soundMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                <span className="hidden sm:inline">{soundMuted ? "Muted" : "Sound On"}</span>
              </button>

              <button
                type="button"
                onClick={onOpenHistory}
                data-testid="tab-chef-history"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F2937] hover:bg-slate-50 transition cursor-pointer"
              >
                <History size={14} className="text-[#6B7280]" />
                <span className="hidden sm:inline">History</span>
              </button>

              <Link
                to={`/kitchen/chef/${chefId}/settings`}
                data-testid="chef-settings-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F2937] hover:bg-slate-50 transition"
                title="Chef Settings"
              >
                <Settings size={14} className="text-[#6B7280]" />
                <span className="hidden sm:inline">Settings</span>
              </Link>

              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                data-testid="kds-refresh-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F2937] hover:bg-slate-50 transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={14} className={loading ? "animate-spin text-orange-500" : "text-[#6B7280]"} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            </div>
          </div>

          {/* Horizontal Status Filter Bar + Subtle New Order Alert */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <nav
              aria-label="KDS Order Status Filters"
              className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-0.5 scrollbar-none"
            >
              {KDS_FILTERS.map((tab) => {
                const isActive = activeFilter === tab.id;
                const count = counts[tab.id] ?? 0;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`kds-filter-${tab.id}`}
                    aria-pressed={isActive}
                    onClick={() => setActiveFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                      isActive
                        ? "bg-orange-500 text-white shadow-2xs"
                        : "bg-slate-100 text-[#1F2937] hover:bg-slate-200/80"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      data-testid={`kds-filter-count-${tab.id}`}
                      className={`px-1.5 py-0.5 rounded text-[11px] font-black tabular-nums ${
                        isActive
                          ? "bg-white/25 text-white"
                          : "bg-white text-[#1F2937] border border-slate-200"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </nav>

            {newOrderAlert && (
              <div
                data-testid="kds-new-order-alert"
                role="status"
                className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-orange-50 border border-orange-200 text-orange-800 text-xs font-bold"
              >
                <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse shrink-0" />
                <span>
                  New Ticket: {newOrderAlert.kotNo} ({newOrderAlert.tableLabel})
                </span>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main KDS Table-Grouped Board */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-4">
        {errorMsg && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 flex items-center gap-2">
            <AlertTriangle size={16} className="text-red-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {loading && uniqueKots.length === 0 ? (
          <div className="py-20 text-center text-[#6B7280] text-sm">
            <RefreshCw size={24} className="animate-spin text-orange-500 mx-auto mb-2.5" />
            Loading kitchen tickets...
          </div>
        ) : tableGroups.length === 0 ? (
          <div
            data-testid="kds-empty-state"
            className="py-16 text-center rounded-2xl border border-dashed border-[#E5E7EB] bg-white"
          >
            <Inbox size={28} className="text-[#6B7280] mx-auto mb-2.5" />
            <h2 className="text-sm font-bold text-[#1F2937]">
              No tickets in {KDS_FILTERS.find((f) => f.id === activeFilter)?.label || activeFilter}
            </h2>
            <p className="text-xs text-[#6B7280] mt-1 max-w-md mx-auto">
              New kitchen tickets will appear here automatically as orders are dispatched.
            </p>
          </div>
        ) : (
          <div
            data-testid="kds-table-grid"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-start"
          >
            {tableGroups.map((group) => {
              const isCollapsed = Boolean(collapsedGroups[group.key]);
              const hasRecentKot = group.kots.some((k) => recentKotIds.includes(Number(k.id)));

              return (
                <section
                  key={group.key}
                  data-testid={`kds-table-group-${group.key}`}
                  className={`rounded-xl bg-white border shadow-2xs overflow-hidden min-w-0 transition ${
                    hasRecentKot ? "border-orange-400 ring-2 ring-orange-200" : "border-[#E5E7EB]"
                  }`}
                >
                  {/* Table Group Header */}
                  <button
                    type="button"
                    data-testid={`kds-table-group-toggle-${group.key}`}
                    aria-expanded={!isCollapsed}
                    onClick={() =>
                      setCollapsedGroups((prev) => ({
                        ...prev,
                        [group.key]: !prev[group.key],
                      }))
                    }
                    className="w-full px-3.5 py-2.5 bg-slate-50/90 hover:bg-slate-100/80 border-b border-[#E5E7EB] flex items-center justify-between gap-2 text-left transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <span
                        data-testid={`kds-table-group-label-${group.key}`}
                        className="px-2.5 py-0.5 rounded-md bg-orange-500 text-white font-black text-xs uppercase tracking-wide shrink-0"
                      >
                        {group.displayLabel}
                      </span>
                      {group.section && (
                        <span className="text-[11px] font-semibold text-[#6B7280]">
                          {group.section}
                        </span>
                      )}
                      {group.singleStationName && (
                        <span
                          data-testid={`kds-table-group-station-${group.key}`}
                          className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-200/80 text-[#1F2937]"
                        >
                          {group.singleStationName}
                        </span>
                      )}
                      <span className="text-xs font-bold text-[#1F2937]">
                        {group.kots.length} {group.kots.length === 1 ? "KOT" : "KOTs"}
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="text-xs font-semibold text-[#6B7280]">
                        {group.totalItems} {group.totalItems === 1 ? "Item" : "Items"}
                      </span>

                      {group.newCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                          {group.newCount} New
                        </span>
                      )}
                      {group.cookingCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                          {group.cookingCount} Cooking
                        </span>
                      )}
                      {group.doneCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-[#429B50] border border-emerald-200">
                          {group.doneCount} Done
                        </span>
                      )}
                    </div>

                    <ChevronDown
                      size={16}
                      className={`text-[#6B7280] transition-transform duration-150 shrink-0 ${
                        isCollapsed ? "" : "rotate-180"
                      }`}
                    />
                  </button>

                  {/* Independent KOT Sections inside the Table Group */}
                  {!isCollapsed && (
                    <div className="py-2 space-y-2">
                      {group.stationSubgroups.map((subgroup) => (
                        <React.Fragment key={subgroup.key}>
                          {!group.singleStationName && subgroup.stationName && (
                            <div
                              data-testid={`kds-station-subgroup-${group.key}-${subgroup.key}`}
                              className="px-3.5 py-1.5 bg-slate-50/70 text-[10px] font-extrabold uppercase tracking-wider text-[#6B7280]"
                            >
                              {subgroup.stationName}
                            </div>
                          )}
                          {subgroup.kots.map((kot) => {
                        const stage = resolveKdsStage(kot);
                        const style = STAGE_STYLES[stage] || STAGE_STYLES.NEW;
                        const printState = resolvePrintState(kot);
                        const elapsed = formatElapsedTime(kot.createdAt, nowMs);
                        const rawItems = Array.isArray(kot.items) ? kot.items : [];
                        const items = stage === "ARCHIVED"
                          ? rawItems
                          : rawItems.filter((it) => String(it?.status || "").toUpperCase() !== "CANCELLED");
                        const isRecent = recentKotIds.includes(Number(kot.id));

                        return (
                          <div
                            key={kot.id}
                            data-testid={`kds-ticket-${kot.id}`}
                            role="button"
                            tabIndex={0}
                            onClick={() => setSelectedKotId(kot.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setSelectedKotId(kot.id);
                              }
                            }}
                            className={`px-3.5 py-2 hover:bg-orange-50/30 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 ${
                              isRecent ? "bg-orange-50/40" : "bg-white"
                            }`}
                          >
                            {/* KOT Section Header Row */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                <span
                                  data-testid={`kds-ticket-kotno-${kot.id}`}
                                  className="text-sm font-black font-mono text-[#1F2937]"
                                >
                                  {kot.kotNo || `KOT-${kot.id}`}
                                </span>
                                <span
                                  data-testid={`kds-ticket-stage-${kot.id}`}
                                  className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${style.badgeClass}`}
                                >
                                  {style.label}
                                </span>

                                {/* Separate Print Status Indicator */}
                                {printState === "FAILED" ? (
                                  <span
                                    data-testid={`kds-print-status-${kot.id}`}
                                    className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200"
                                    title={kot.printError || "Print failed"}
                                  >
                                    <AlertTriangle size={10} />
                                    Print Failed
                                  </span>
                                ) : printState === "PRINTED" ? (
                                  <span
                                    data-testid={`kds-print-status-${kot.id}`}
                                    className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-[#429B50] border border-emerald-200"
                                  >
                                    <Printer size={10} />
                                    Printed
                                  </span>
                                ) : (
                                  <span
                                    data-testid={`kds-print-status-${kot.id}`}
                                    className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-[#6B7280] border border-slate-200"
                                  >
                                    <Printer size={10} />
                                    Not Printed
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1 text-[11px] font-bold text-[#6B7280] tabular-nums shrink-0">
                                <Clock size={12} />
                                <span data-testid={`kds-ticket-elapsed-${kot.id}`}>{elapsed}</span>
                              </div>
                            </div>

                            {/* KOT Items List */}
                            <ul className="mt-2 space-y-1.5">
                              {items.map((item, idx) => {
                                const qty = item.qty ?? item.quantity ?? 1;
                                const name = item.itemName || item.name || "Item";
                                const itemStatus = String(item.status || "PENDING").toUpperCase();
                                const isItemBusy = Boolean(actionInProgress[`item_${item.id}`]);
                                const canMarkItemReady =
                                  Boolean(onUpdateKotItemStatus && item.id && stage !== "ARCHIVED") &&
                                  ["PENDING", "ACCEPTED", "PREPARING"].includes(itemStatus);
                                const isItemReady = itemStatus === "READY" || itemStatus === "OUT_FOR_SERVICE";
                                const isItemDelivered = itemStatus === "SERVED" || itemStatus === "DELIVERED";
                                const modifiers = extractItemModifiers(
                                  item.selectedModifiers || item.modifiers
                                );
                                return (
                                  <li key={item.id || idx} className="text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-baseline gap-2 min-w-0">
                                        <span className="font-black text-orange-600 tabular-nums shrink-0">
                                          {qty}x
                                        </span>
                                        <span className="font-bold text-[#1F2937] break-words">
                                          {name}
                                        </span>
                                        {item.variantName && (
                                          <span className="text-[11px] text-[#6B7280]">
                                            ({item.variantName})
                                          </span>
                                        )}
                                      </div>
                                      {canMarkItemReady ? (
                                        <button
                                          type="button"
                                          data-testid={`kds-item-mark-ready-${item.id}`}
                                          disabled={isItemBusy}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onUpdateKotItemStatus(kot, item, "READY");
                                          }}
                                          className="px-2 py-0.5 rounded-md bg-[#429B50] hover:bg-emerald-700 text-white text-[10px] font-black uppercase shrink-0 transition cursor-pointer disabled:opacity-50"
                                        >
                                          {isItemBusy ? "Saving..." : "Mark Ready"}
                                        </button>
                                      ) : isItemReady ? (
                                        <span
                                          data-testid={`kds-item-ready-badge-${item.id}`}
                                          className="px-2 py-0.5 rounded-md bg-emerald-50 text-[#429B50] border border-emerald-200 text-[10px] font-black uppercase shrink-0"
                                        >
                                          Ready
                                        </span>
                                      ) : isItemDelivered ? (
                                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[#6B7280] border border-slate-200 text-[10px] font-bold uppercase shrink-0">
                                          Delivered
                                        </span>
                                      ) : null}
                                    </div>
                                    {(modifiers.length > 0 || item.notes) && (
                                      <div className="pl-6 mt-0.5 space-y-0.5">
                                        {modifiers.map((mod, mIdx) => (
                                          <div key={mIdx} className="text-[11px] text-[#6B7280]">
                                            + {mod}
                                          </div>
                                        ))}
                                        {item.notes && (
                                          <div className="text-[11px] text-amber-700 font-semibold">
                                            Note: {item.notes}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>

                            {kot.notes && (
                              <div className="mt-2 rounded-md bg-amber-50 border border-amber-200 px-2 py-1 text-[11px] text-amber-800 font-medium">
                                Ticket Note: {kot.notes}
                              </div>
                            )}
                          </div>
                        );
                      })}
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </main>

      {/* Ticket Detail & Status Transition Modal */}
      {selectedKot && (
        <TicketDetailModal
          kot={selectedKot}
          nowMs={nowMs}
          actionInProgress={actionInProgress}
          onClose={() => setSelectedKotId(null)}
          onUpdateKotStatus={onUpdateKotStatus}
          onUpdateKotItemStatus={onUpdateKotItemStatus}
          onRetryPrint={onRetryPrint}
        />
      )}
    </div>
  );
}

function TicketDetailModal({
  kot,
  nowMs,
  actionInProgress,
  onClose,
  onUpdateKotStatus,
  onUpdateKotItemStatus,
  onRetryPrint,
}) {
  const stage = resolveKdsStage(kot);
  const style = STAGE_STYLES[stage] || STAGE_STYLES.NEW;
  const printState = resolvePrintState(kot);
  const tableLabel = formatTableLabel(kot);
  const orderType = formatOrderType(kot);
  const orderNo = kot.order?.orderNo || kot.orderNo || `#${kot.orderId || kot.id}`;
  const elapsed = formatElapsedTime(kot.createdAt, nowMs);
  const rawItems = Array.isArray(kot.items) ? kot.items : [];
  const items = stage === "ARCHIVED"
    ? rawItems
    : rawItems.filter((it) => String(it?.status || "").toUpperCase() !== "CANCELLED");
  const isUpdating = Boolean(actionInProgress[`kot_status_${kot.id}`]);
  const isReprinting = Boolean(actionInProgress[`reprint_${kot.id}`]);

  const handleTransition = async (nextStatus) => {
    const ok = await onUpdateKotStatus?.(kot, nextStatus);
    if (ok) {
      onClose();
    }
  };

  return (
    <div
      data-testid="kds-ticket-modal"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="kds-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl overflow-hidden bg-white border border-[#E5E7EB] shadow-xl flex flex-col max-h-[90vh]"
      >
        {/* Modal Header */}
        <div className={`px-4 py-3 flex items-start justify-between gap-3 ${style.modalHeaderClass}`}>
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 id="kds-modal-title" className="text-base font-black font-mono text-[#1F2937]">
                {kot.kotNo || `KOT-${kot.id}`}
              </h2>
              <span className={`text-[11px] font-black uppercase px-2 py-0.5 rounded ${style.badgeClass}`}>
                {style.label}
              </span>
              <span className="text-xs font-black uppercase px-2 py-0.5 rounded bg-orange-500 text-white">
                {tableLabel}
              </span>
            </div>
            <div className="text-xs font-mono font-bold text-[#1F2937] break-all">
              Order: {orderNo}
            </div>
            <div className="text-xs font-semibold text-[#6B7280] flex items-center gap-2 flex-wrap">
              {orderType && <span>{orderType}</span>}
              {kot.stationName && <span>• {kot.stationName}</span>}
              <span>• Elapsed: {elapsed}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close ticket details"
            className="p-1.5 rounded-lg bg-white/80 hover:bg-white border border-slate-200 text-[#1F2937] transition cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Print Status Bar */}
        <div className="px-4 py-2 bg-slate-50 border-b border-[#E5E7EB] flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            {printState === "FAILED" ? (
              <>
                <AlertTriangle size={14} className="text-red-600 shrink-0" />
                <span className="font-bold text-red-700">
                  Print Failed{kot.printError ? `: ${kot.printError}` : ""}
                </span>
              </>
            ) : printState === "PRINTED" ? (
              <>
                <Printer size={14} className="text-[#429B50] shrink-0" />
                <span className="font-semibold text-[#429B50]">Printed</span>
              </>
            ) : (
              <>
                <Printer size={14} className="text-[#6B7280] shrink-0" />
                <span className="font-semibold text-[#6B7280]">Not Printed</span>
              </>
            )}
          </div>

          <button
            type="button"
            data-testid="kds-modal-retry-print"
            disabled={isReprinting}
            onClick={() => onRetryPrint?.(kot)}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer disabled:opacity-50 shrink-0 ${
              printState === "FAILED"
                ? "bg-red-600 hover:bg-red-700 text-white"
                : "bg-white hover:bg-slate-100 text-[#1F2937] border border-[#E5E7EB]"
            }`}
          >
            {isReprinting ? "Printing..." : printState === "FAILED" ? "Retry Print" : "Reprint"}
          </button>
        </div>

        {/* Items List */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
          {items.map((item, idx) => {
            const qty = item.qty ?? item.quantity ?? 1;
            const name = item.itemName || item.name || "Item";
            const modifiers = extractItemModifiers(item.selectedModifiers || item.modifiers);
            const itemStatus = String(item.status || "PENDING").toUpperCase();
            const isItemBusy = Boolean(actionInProgress[`item_${item.id}`]);

            return (
              <div
                key={item.id || idx}
                className="rounded-xl bg-slate-50/70 border border-[#E5E7EB] px-3 py-2.5 flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-black text-orange-600 tabular-nums">
                      {qty}x
                    </span>
                    <span className="text-sm font-bold text-[#1F2937]">{name}</span>
                    {item.variantName && (
                      <span className="text-xs text-[#6B7280]">({item.variantName})</span>
                    )}
                  </div>
                  {modifiers.map((mod, mIdx) => (
                    <div key={mIdx} className="pl-6 text-xs text-[#6B7280]">
                      + {mod}
                    </div>
                  ))}
                  {item.notes && (
                    <div className="pl-6 text-xs text-amber-700 font-semibold">
                      Note: {item.notes}
                    </div>
                  )}
                </div>

                {onUpdateKotItemStatus && item.id && stage !== "ARCHIVED" && ["PENDING", "ACCEPTED", "PREPARING", "READY"].includes(itemStatus) && (
                  <button
                    type="button"
                    data-testid={`kds-modal-item-ready-${item.id}`}
                    disabled={isItemBusy || itemStatus === "READY"}
                    onClick={() => {
                      if (itemStatus !== "READY") {
                        onUpdateKotItemStatus(kot, item, "READY");
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase shrink-0 transition ${
                      itemStatus === "READY"
                        ? "bg-emerald-50 text-[#429B50] border border-emerald-200 cursor-default"
                        : "bg-[#429B50] hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50"
                    }`}
                  >
                    {itemStatus === "READY" ? "Ready" : isItemBusy ? "Saving..." : "Mark Ready"}
                  </button>
                )}
              </div>
            );
          })}

          {kot.notes && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
              Ticket Note: {kot.notes}
            </div>
          )}
        </div>

        {/* Lifecycle Action Footer */}
        <div className="px-4 py-3 bg-slate-50 border-t border-[#E5E7EB] space-y-2">
          {stage === "DONE" && (
            <div className="text-[11px] text-[#429B50] font-semibold text-center">
              Order is Done and ready for Server pickup. Delivery is confirmed by Server.
            </div>
          )}

          <div className="flex items-center justify-end gap-2 flex-wrap">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-[#E5E7EB] bg-white text-[#1F2937] text-xs font-bold hover:bg-slate-100 transition cursor-pointer"
            >
              Close
            </button>

            {stage === "COOKING" && (
              <>
                <button
                  type="button"
                  data-testid="kds-action-back-to-new"
                  disabled={isUpdating}
                  onClick={() => handleTransition("PENDING")}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white hover:bg-slate-100 text-[#1F2937] text-xs font-bold transition cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw size={14} />
                  Move to New
                </button>
                <button
                  type="button"
                  data-testid="kds-action-mark-done"
                  disabled={isUpdating}
                  onClick={() => handleTransition("READY")}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#429B50] hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wide transition cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 size={15} />
                  {isUpdating ? "Updating..." : "Mark Done"}
                </button>
              </>
            )}

            {stage === "DONE" && (
              <>
                <button
                  type="button"
                  data-testid="kds-action-recall-cooking"
                  disabled={isUpdating}
                  onClick={() => handleTransition("PREPARING")}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white hover:bg-slate-100 text-[#1F2937] text-xs font-bold transition cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw size={14} />
                  Recall to Cooking
                </button>
                <button
                  type="button"
                  data-testid="kds-action-archive"
                  disabled={isUpdating}
                  onClick={() => handleTransition("ARCHIVED")}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1F2937] hover:bg-slate-800 text-white text-xs font-black uppercase tracking-wide transition cursor-pointer disabled:opacity-50"
                >
                  <Archive size={15} />
                  {isUpdating ? "Archiving..." : "Archive Ticket"}
                </button>
              </>
            )}

            {stage === "ARCHIVED" && String(kot.status || "").toUpperCase() === "ARCHIVED" && (
              <button
                type="button"
                data-testid="kds-action-restore-done"
                disabled={isUpdating}
                onClick={() => handleTransition("READY")}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E7EB] bg-white hover:bg-slate-100 text-[#1F2937] text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                <RotateCcw size={14} />
                Restore to Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
