import {
    AlertTriangle,
    CheckCircle2,
    Clock3,
    Flame,
    RefreshCw,
    Search,
    ShieldAlert,
    UserCheck,
    Users,
    X,
    Zap,
} from "lucide-react";

/**
 * Kitchen workspace header, search bar, 4 primary KDS summary cards,
 * and 8-metric operational telemetry strip.
 */
export default function KdsSummaryBar({
    metrics,
    isPrintServingMode = false,
    unassignedItemsCount = 0,
    autoRoutedCount = 0,
    routingFailuresCount = 0,
    chefsCount = 0,
    totalAssignedItems = 0,
    totalCapacity = 0,
    kitchenUtilizationPercent = 0,
    refreshing = false,
    onRefresh,
    searchQuery = "",
    onSearchChange,
}) {
    return (
        <div className="bg-white border-b border-[#E5E7EB] px-4 sm:px-5 py-3 space-y-3 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                    <h2 className="text-lg font-black tracking-tight text-[#1F2937]">Kitchen</h2>
                    <button
                        type="button"
                        data-testid="kitchen-workspace-refresh-btn"
                        aria-label="Refresh kitchen orders"
                        title="Refresh kitchen orders"
                        onClick={onRefresh}
                        disabled={refreshing}
                        className="inline-flex items-center justify-center rounded-lg border border-[#E5E7EB] bg-white p-1.5 text-[#6B7280] hover:bg-[#F7F8FA] hover:text-[#1F2937] disabled:opacity-50 transition cursor-pointer"
                    >
                        <RefreshCw size={15} className={refreshing ? "animate-spin text-orange-500" : ""} aria-hidden="true" />
                    </button>
                </div>

                <div className="flex items-center gap-2 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-1.5 w-full sm:w-72 focus-within:bg-white focus-within:border-orange-500 focus-within:ring-1 focus-within:ring-orange-500">
                    <Search size={14} className="text-[#6B7280] shrink-0" aria-hidden="true" />
                    <input
                        type="text"
                        data-testid="kitchen-header-search-input"
                        value={searchQuery}
                        onChange={(e) => onSearchChange && onSearchChange(e.target.value)}
                        placeholder="Search KOT#, Table#, Customer, Chef..."
                        className="w-full bg-transparent text-xs text-[#1F2937] placeholder-[#6B7280] outline-none"
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => onSearchChange && onSearchChange("")}
                            className="text-[#6B7280] hover:text-[#1F2937]"
                            aria-label="Clear search"
                        >
                            <X size={14} />
                        </button>
                    )}
                </div>
            </div>

            {/* 4 Primary KDS Summary Metrics (Paper-style) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 py-1" data-testid="kds-primary-summary-cards">
                <div className="border-l-2 border-orange-500 pl-3 flex items-center justify-between gap-2">
                    <div>
                        <div className="text-[11px] font-semibold text-[#6B7280]">New Order</div>
                        <div className="text-2xl font-black text-[#1F2937] leading-tight mt-0.5">{metrics.newCount}</div>
                    </div>
                    <Clock3 size={18} className="text-orange-500 shrink-0" aria-hidden="true" />
                </div>

                <div
                    data-testid="kds-in-kitchen-card"
                    className="border-l-2 border-amber-500 pl-3 flex items-center justify-between gap-2"
                >
                    <div>
                        <div className="text-[11px] font-semibold text-[#6B7280]">In Kitchen</div>
                        <div
                            data-testid="kds-in-kitchen-count"
                            className="text-2xl font-black text-[#1F2937] leading-tight mt-0.5"
                        >
                            {isPrintServingMode ? (metrics.inKitchenCount ?? 0) : metrics.prepCount}
                        </div>
                    </div>
                    <Flame size={18} className="text-amber-600 shrink-0" aria-hidden="true" />
                </div>

                <div className="border-l-2 border-[#EF4444] pl-3 flex items-center justify-between gap-2">
                    <div>
                        <div className="text-[11px] font-semibold text-[#6B7280]">Delayed</div>
                        <div className={`text-2xl font-black leading-tight mt-0.5 ${metrics.overdueCount > 0 ? "text-[#EF4444]" : "text-[#1F2937]"}`}>
                            {metrics.overdueCount}
                        </div>
                    </div>
                    <AlertTriangle size={18} className="text-[#EF4444] shrink-0" aria-hidden="true" />
                </div>

                <div className="border-l-2 border-[#429B50] pl-3 flex items-center justify-between gap-2">
                    <div>
                        <div className="text-[11px] font-semibold text-[#6B7280]">Completed</div>
                        <div className="text-2xl font-black text-[#1F2937] leading-tight mt-0.5">
                            {isPrintServingMode ? (metrics.readyItemsCount ?? 0) : metrics.readyCount}
                        </div>
                    </div>
                    <CheckCircle2 size={18} className="text-[#429B50] shrink-0" aria-hidden="true" />
                </div>
            </div>

            {/* Compact 8-metric Operational Telemetry Strip */}
            <div
                data-testid="command-center-summary-cards"
                className="flex items-stretch gap-1.5 overflow-x-auto pb-0.5 lg:pb-0 lg:justify-between min-w-0"
            >
                <div className="shrink-0 min-w-[88px] xl:min-w-0 xl:flex-1 xl:max-w-[126px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 shadow-xs">
                    <div className="flex items-center justify-between gap-1 text-slate-500 mb-0.5">
                        <span className="text-[9px] font-bold uppercase tracking-wide truncate">New Orders</span>
                        <Clock3 size={12} className="text-orange-500 shrink-0" />
                    </div>
                    <div className="text-sm font-black leading-tight text-slate-900">{metrics.newCount}</div>
                    <div className="text-[9px] text-slate-400 font-medium truncate leading-tight">
                        {metrics.pendingItemsCount} pending items
                    </div>
                </div>

                {isPrintServingMode ? (
                    <>
                        <div
                            data-testid="summary-auto-routed-card"
                            className={`shrink-0 min-w-[88px] xl:min-w-0 xl:flex-1 xl:max-w-[126px] rounded-lg border px-2 py-1.5 shadow-xs transition-all ${
                                autoRoutedCount > 0
                                    ? "border-emerald-200 bg-emerald-50/50"
                                    : "border-slate-200 bg-white"
                            }`}
                        >
                            <div className="flex items-center justify-between gap-1 text-slate-500 mb-0.5">
                                <span className={`text-[9px] font-bold uppercase tracking-wide truncate ${autoRoutedCount > 0 ? "text-emerald-800" : "text-slate-500"}`}>
                                    Auto-Routed
                                </span>
                                <UserCheck size={12} className={`shrink-0 ${autoRoutedCount > 0 ? "text-emerald-600" : "text-slate-400"}`} />
                            </div>
                            <div
                                data-testid="summary-auto-routed-count"
                                className={`text-sm font-black leading-tight ${autoRoutedCount > 0 ? "text-emerald-900" : "text-slate-900"}`}
                            >
                                {autoRoutedCount}
                            </div>
                            <div
                                data-testid="summary-auto-routed-desc"
                                className="text-[9px] text-slate-500 font-medium truncate leading-tight"
                            >
                                Automatically Routed
                            </div>
                        </div>

                        {routingFailuresCount > 0 && (
                            <div
                                data-testid="summary-routing-failed-card"
                                className="shrink-0 min-w-[88px] xl:min-w-0 xl:flex-1 xl:max-w-[126px] rounded-lg border border-rose-300 bg-rose-50/70 ring-1 ring-rose-300/50 px-2 py-1.5 shadow-xs transition-all"
                            >
                                <div className="flex items-center justify-between gap-1 text-rose-800 mb-0.5">
                                    <span className="text-[9px] font-bold uppercase tracking-wide truncate">
                                        Routing Failed
                                    </span>
                                    <AlertTriangle size={12} className="text-rose-600 shrink-0" />
                                </div>
                                <div
                                    data-testid="summary-routing-failed-count"
                                    className="text-sm font-black leading-tight text-rose-900"
                                >
                                    {routingFailuresCount}
                                </div>
                                <div className="text-[9px] text-rose-600 font-medium truncate leading-tight">
                                    Routing Failure
                                </div>
                            </div>
                        )}
                    </>
                ) : (
                    <div
                        data-testid="summary-unassigned-card"
                        className={`shrink-0 min-w-[88px] xl:min-w-0 xl:flex-1 xl:max-w-[126px] rounded-lg border px-2 py-1.5 shadow-xs transition-all ${
                            unassignedItemsCount > 0
                                ? "border-amber-300 bg-amber-50/60 ring-1 ring-amber-300/50"
                                : "border-slate-200 bg-white"
                        }`}
                    >
                        <div className="flex items-center justify-between gap-1 text-slate-500 mb-0.5">
                            <span className={`text-[9px] font-bold uppercase tracking-wide truncate ${unassignedItemsCount > 0 ? "text-amber-800" : "text-slate-500"}`}>
                                Unassigned
                            </span>
                            <UserCheck size={12} className={`shrink-0 ${unassignedItemsCount > 0 ? "text-amber-600" : "text-slate-400"}`} />
                        </div>
                        <div
                            data-testid="summary-unassigned-count"
                            className={`text-sm font-black leading-tight ${unassignedItemsCount > 0 ? "text-amber-900" : "text-slate-900"}`}
                        >
                            {unassignedItemsCount}
                        </div>
                        <div className="text-[9px] text-slate-500 font-medium truncate leading-tight">
                            {unassignedItemsCount > 0 ? "Needs Dispatch" : "All Assigned"}
                        </div>
                    </div>
                )}

                <div
                    data-testid="summary-preparing-card"
                    className="shrink-0 min-w-[88px] xl:min-w-0 xl:flex-1 xl:max-w-[126px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 shadow-xs"
                >
                    <div className="flex items-center justify-between gap-1 text-slate-500 mb-0.5">
                        <span className="text-[9px] font-bold uppercase tracking-wide truncate">Preparing</span>
                        <Flame size={12} className="text-orange-500 shrink-0" />
                    </div>
                    <div
                        data-testid="summary-preparing-count"
                        className="text-sm font-black leading-tight text-slate-900"
                    >
                        {isPrintServingMode ? (metrics.preparingItemsCount ?? 0) : metrics.prepCount}
                    </div>
                    <div className="text-[9px] text-slate-400 font-medium truncate leading-tight">Active on line</div>
                </div>

                <div className="shrink-0 min-w-[88px] xl:min-w-0 xl:flex-1 xl:max-w-[126px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 shadow-xs">
                    <div className="flex items-center justify-between gap-1 text-slate-500 mb-0.5">
                        <span className="text-[9px] font-bold uppercase tracking-wide truncate">Ready</span>
                        <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />
                    </div>
                    <div
                        data-testid="summary-ready-count"
                        className="text-sm font-black leading-tight text-slate-900"
                    >
                        {isPrintServingMode ? (metrics.readyItemsCount ?? 0) : metrics.readyCount}
                    </div>
                    <div className="text-[9px] text-slate-400 font-medium truncate leading-tight">Awaiting pickup</div>
                </div>

                <div
                    className={`shrink-0 min-w-[88px] xl:min-w-0 xl:flex-1 xl:max-w-[126px] rounded-lg border px-2 py-1.5 shadow-xs transition-all ${
                        metrics.overdueCount > 0
                            ? "border-red-300 bg-red-50/70 ring-1 ring-red-300/50"
                            : "border-slate-200 bg-white"
                    }`}
                >
                    <div className="flex items-center justify-between gap-1 text-slate-500 mb-0.5">
                        <span className={`text-[9px] font-bold uppercase tracking-wide truncate ${metrics.overdueCount > 0 ? "text-red-800" : "text-slate-500"}`}>
                            Overdue
                        </span>
                        <AlertTriangle size={12} className={`shrink-0 ${metrics.overdueCount > 0 ? "text-red-600" : "text-slate-400"}`} />
                    </div>
                    <div className={`text-sm font-black leading-tight ${metrics.overdueCount > 0 ? "text-red-900" : "text-slate-900"}`}>
                        {metrics.overdueCount}
                    </div>
                    <div className="text-[9px] text-slate-500 font-medium truncate leading-tight">
                        {metrics.overdueCount > 0 ? "Exceeded SLA" : "Within target"}
                    </div>
                </div>

                <div className="shrink-0 min-w-[88px] xl:min-w-0 xl:flex-1 xl:max-w-[126px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 shadow-xs">
                    <div className="flex items-center justify-between gap-1 text-slate-500 mb-0.5">
                        <span className="text-[9px] font-bold uppercase tracking-wide truncate">Active Chefs</span>
                        <Users size={12} className="text-orange-500 shrink-0" />
                    </div>
                    <div className="text-sm font-black leading-tight text-slate-900">{chefsCount}</div>
                    <div className="text-[9px] text-slate-400 font-medium truncate leading-tight">
                        {metrics.activeChefsCount} cooking now
                    </div>
                </div>

                <div className="shrink-0 min-w-[88px] xl:min-w-0 xl:flex-1 xl:max-w-[126px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 shadow-xs">
                    <div className="flex items-center justify-between gap-1 text-slate-500 mb-0.5">
                        <span className="text-[9px] font-bold uppercase tracking-wide truncate">Capacity</span>
                        <Zap size={12} className="text-purple-500 shrink-0" />
                    </div>
                    <div className="text-sm font-black leading-tight text-slate-900">
                        {totalAssignedItems}/{totalCapacity}
                    </div>
                    <div className="mt-1 w-full bg-slate-100 rounded-full h-1 overflow-hidden">
                        <div
                            className={`h-full rounded-full transition-all duration-300 ${
                                kitchenUtilizationPercent >= 90
                                    ? "bg-rose-500"
                                    : kitchenUtilizationPercent >= 70
                                        ? "bg-amber-500"
                                        : "bg-emerald-500"
                            }`}
                            style={{ width: `${Math.min(100, kitchenUtilizationPercent)}%` }}
                        />
                    </div>
                </div>

                <div className="shrink-0 min-w-[88px] xl:min-w-0 xl:flex-1 xl:max-w-[126px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 shadow-xs">
                    <div className="flex items-center justify-between gap-1 text-slate-500 mb-0.5">
                        <span className="text-[9px] font-bold uppercase tracking-wide truncate">SLA Delays</span>
                        <ShieldAlert size={12} className={`shrink-0 ${metrics.delayedItemsCount > 0 ? "text-amber-500" : "text-emerald-500"}`} />
                    </div>
                    <div className="text-sm font-black leading-tight text-slate-900">{metrics.delayedItemsCount}</div>
                    <div className="text-[9px] text-slate-400 font-medium truncate leading-tight">
                        {metrics.urgentCount} urgent tickets
                    </div>
                </div>
            </div>
        </div>
    );
}
