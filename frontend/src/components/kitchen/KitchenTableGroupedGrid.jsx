import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Flame,
  Info,
  LoaderCircle,
  Play,
  Printer,
  UserPlus,
} from "lucide-react";
import {
  extractItemModifiers,
  formatElapsedTime,
  groupKotsByTable,
  resolveKdsStage,
  resolvePrintState,
} from "../../utils/kitchenTableGrouping";
import ChefAssignmentActions from "../ChefAssignmentActions";

const STAGE_BADGES = {
  NEW: { label: "New", className: "bg-amber-50 text-amber-700 border border-amber-200" },
  COOKING: { label: "Cooking", className: "bg-sky-50 text-sky-700 border border-sky-200" },
  DONE: { label: "Done", className: "bg-emerald-50 text-[#429B50] border border-emerald-200" },
  ARCHIVED: { label: "Archived", className: "bg-slate-100 text-slate-600 border border-slate-200" },
};

export default function KitchenTableGroupedGrid({
  restaurantId = 0,
  kots = [],
  nowMs = Date.now(),
  getSlaStatus,
  updatingKotId = null,
  reprintingKotId = null,
  isPrintServingMode = false,
  onUpdateKotStatus,
  onReprintKot,
  onOpenAssignDrawer,
  onOpenReassignModal,
  onOpenDetailsModal,
  onOpenUnassignModal,
}) {
  const [collapsedGroups, setCollapsedGroups] = useState({});

  const tableGroups = useMemo(() => {
    return groupKotsByTable(kots, restaurantId);
  }, [kots, restaurantId]);

  return (
    <div
      data-testid="kds-orders-grid"
      className="grid gap-4 grid-cols-1 md:grid-cols-2 lg:grid-cols-3 items-start"
    >
      {tableGroups.map((group) => {
        const isCollapsed = Boolean(collapsedGroups[group.key]);

        return (
          <section
            key={group.key}
            data-testid={`senior-table-group-${group.key}`}
            className="rounded-xl bg-white border border-[#E5E7EB] shadow-2xs overflow-hidden min-w-0"
          >
            {/* Table Group Header */}
            <button
              type="button"
              data-testid={`senior-table-group-toggle-${group.key}`}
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
                  data-testid={`senior-table-group-label-${group.key}`}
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
                    data-testid={`senior-table-group-station-${group.key}`}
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

            {/* Independent KOT Rows inside Table Group */}
            {!isCollapsed && (
              <div className="py-2 space-y-2">
                {group.stationSubgroups.map((subgroup) => (
                  <React.Fragment key={subgroup.key}>
                    {!group.singleStationName && subgroup.stationName && (
                      <div
                        data-testid={`senior-station-subgroup-${group.key}-${subgroup.key}`}
                        className="px-3.5 py-1.5 bg-slate-50/70 text-[10px] font-extrabold uppercase tracking-wider text-[#6B7280]"
                      >
                        {subgroup.stationName}
                      </div>
                    )}

                    {subgroup.kots.map((kot) => {
                      const stage = resolveKdsStage(kot);
                      const stageBadge = STAGE_BADGES[stage] || STAGE_BADGES.NEW;
                      const printState = resolvePrintState(kot);
                      const elapsed = formatElapsedTime(kot.createdAt, nowMs);
                      const sla = getSlaStatus
                        ? getSlaStatus(kot.createdAt, kot.estimatedPrepTimeMinutes, nowMs)
                        : { label: "ON_TIME" };
                      const isOverdue = sla.label === "OVERDUE" && stage !== "DONE" && stage !== "ARCHIVED";
                      const rawItems = Array.isArray(kot.items) ? kot.items : [];
                      const items = stage === "ARCHIVED"
                        ? rawItems
                        : rawItems.filter((it) => String(it?.status || "").toUpperCase() !== "CANCELLED");
                      const isUpdating = Number(updatingKotId) === Number(kot.id);
                      const isReprinting = Number(reprintingKotId) === Number(kot.id);
                      const priorityUpper = String(kot.priority || "NORMAL").toUpperCase();
                      const assignedCount = items.filter((it) => it.assignedChefId).length;
                      const allAssigned = items.length > 0 && assignedCount === items.length;

                      return (
                        <article
                          key={kot.id}
                          data-testid={`senior-kot-row-${kot.id}`}
                          className="px-3.5 py-2 bg-white space-y-2"
                        >
                          {/* KOT Row Header */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                              <span
                                data-testid={`senior-kot-no-${kot.id}`}
                                className="text-sm font-black font-mono text-[#1F2937]"
                              >
                                {kot.kotNo || `KOT-${kot.id}`}
                              </span>
                              <span
                                data-testid={`senior-kot-stage-${kot.id}`}
                                className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${stageBadge.className}`}
                              >
                                {stageBadge.label}
                              </span>

                              {priorityUpper !== "NORMAL" && (
                                <span
                                  className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded ${
                                    priorityUpper === "URGENT"
                                      ? "bg-red-50 text-red-700 border border-red-200"
                                      : "bg-orange-50 text-orange-700 border border-orange-200"
                                  }`}
                                >
                                  {priorityUpper}
                                </span>
                              )}

                              {/* Print Status Pill */}
                              <span
                                data-testid={`kot-print-status-${kot.id}`}
                                className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded ${
                                  printState === "FAILED"
                                    ? "bg-red-50 text-red-700 border border-red-200"
                                    : printState === "PRINTED"
                                      ? "bg-emerald-50 text-[#429B50] border border-emerald-200"
                                      : "bg-slate-100 text-[#6B7280] border border-slate-200"
                                }`}
                                title={kot.printError || undefined}
                              >
                                {printState === "FAILED" ? (
                                  <AlertTriangle size={10} />
                                ) : (
                                  <Printer size={10} />
                                )}
                                {printState === "FAILED"
                                  ? "Print Failed"
                                  : printState === "PRINTED"
                                    ? "Printed"
                                    : "Not Printed"}
                              </span>

                              {!isPrintServingMode && items.length > 0 && (
                                <span
                                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                    allAssigned
                                      ? "bg-emerald-50 text-[#429B50] border border-emerald-200"
                                      : "bg-slate-100 text-[#6B7280] border border-slate-200"
                                  }`}
                                >
                                  {assignedCount}/{items.length} Assigned
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {isOverdue && (
                                <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded bg-red-50 text-red-700 border border-red-200">
                                  Overdue
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#6B7280] tabular-nums">
                                <Clock3 size={12} />
                                {elapsed}
                              </span>
                            </div>
                          </div>

                          {/* Compact Item List */}
                          <ul className="space-y-1">
                            {items.map((item, idx) => {
                              const qty = item.qty ?? item.quantity ?? 1;
                              const name = item.itemName || item.name || "Item";
                              const modifiers = extractItemModifiers(
                                item.selectedModifiers || item.modifiers
                              );
                              return (
                                <li key={item.id || idx} className="text-xs">
                                  <div className="flex items-baseline justify-between gap-2">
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
                                    {!isPrintServingMode && (
                                      <ChefAssignmentActions
                                        item={item}
                                        kot={kot}
                                        onOpenAssignDrawer={onOpenAssignDrawer}
                                        onOpenReassignModal={onOpenReassignModal}
                                        onOpenDetailsModal={onOpenDetailsModal}
                                        onOpenUnassignModal={onOpenUnassignModal}
                                        disabled={String(item.status || "").toUpperCase() === "CANCELLED"}
                                      />
                                    )}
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

                          {/* Compact Action Controls (Traditional Mode Only — hidden in Print-Based Mode) */}
                          {!isPrintServingMode && (
                            <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {stage === "NEW" && onUpdateKotStatus && (
                                  <button
                                    type="button"
                                    disabled={isUpdating}
                                    onClick={() => onUpdateKotStatus(kot.id, "PREPARING")}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                                  >
                                    {isUpdating ? (
                                      <LoaderCircle size={12} className="animate-spin" />
                                    ) : (
                                      <Play size={11} />
                                    )}
                                    Start Preparing
                                  </button>
                                )}

                                {stage === "COOKING" && onUpdateKotStatus && (
                                  <button
                                    type="button"
                                    disabled={isUpdating}
                                    onClick={() => onUpdateKotStatus(kot.id, "READY")}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#429B50] hover:bg-emerald-700 text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                                  >
                                    {isUpdating ? (
                                      <LoaderCircle size={12} className="animate-spin" />
                                    ) : (
                                      <CheckCircle2 size={12} />
                                    )}
                                    Mark Done
                                  </button>
                                )}

                                {stage === "DONE" && onUpdateKotStatus && (
                                  <button
                                    type="button"
                                    disabled={isUpdating}
                                    onClick={() => onUpdateKotStatus(kot.id, "ARCHIVED")}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                                  >
                                    <Archive size={11} />
                                    Archive
                                  </button>
                                )}

                                {!allAssigned && onOpenAssignDrawer && stage !== "ARCHIVED" && (
                                  <button
                                    type="button"
                                    data-testid={`kot-header-assign-btn-${kot.id}`}
                                    onClick={() => onOpenAssignDrawer(kot)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E5E7EB] bg-white hover:bg-slate-50 text-[#1F2937] text-[11px] font-semibold transition cursor-pointer"
                                  >
                                    <UserPlus size={11} />
                                    Assign
                                  </button>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                {onReprintKot && (
                                  <button
                                    type="button"
                                    data-testid={`senior-reprint-kot-${kot.id}`}
                                    disabled={isReprinting}
                                    onClick={() => onReprintKot(kot.id)}
                                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold transition cursor-pointer disabled:opacity-50 ${
                                      printState === "FAILED"
                                        ? "bg-red-600 hover:bg-red-700 text-white"
                                        : "border border-[#E5E7EB] bg-white hover:bg-slate-50 text-[#1F2937]"
                                    }`}
                                    title={printState === "FAILED" ? "Retry Print" : "Reprint KOT"}
                                  >
                                    {isReprinting ? (
                                      <LoaderCircle size={11} className="animate-spin" />
                                    ) : (
                                      <Printer size={11} />
                                    )}
                                    {printState === "FAILED" ? "Retry Print" : "Print"}
                                  </button>
                                )}

                                {onOpenDetailsModal && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenDetailsModal(kot)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E5E7EB] bg-white hover:bg-slate-50 text-[#6B7280] text-[11px] font-semibold transition cursor-pointer"
                                    title="View KOT details"
                                  >
                                    <Info size={11} />
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </article>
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
  );
}
