import { useMemo } from "react";
import {
    AlertTriangle,
    ArrowLeft,
    CheckCircle2,
    Clock3,
    LoaderCircle,
    Printer,
    RefreshCw,
} from "lucide-react";
import {
    groupKotsByTable,
    formatElapsedTime,
} from "../../utils/kitchenTableGrouping";

const formatKotCreationTime = (kot) => {
    const raw = kot?.createdAt || kot?.order?.createdAt || kot?.updatedAt;
    if (!raw) return "--";
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return "--";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

const resolveKotStationLabel = (kot) => {
    const direct = String(kot?.station?.name || kot?.stationName || "").trim();
    if (direct) return direct.toUpperCase();
    const items = Array.isArray(kot?.items) ? kot.items : [];
    for (const item of items) {
        const st = String(item?.station?.name || item?.stationName || "").trim();
        if (st) return st.toUpperCase();
    }
    return "MAIN KITCHEN";
};

const formatKotItemsSummary = (kot) => {
    const items = Array.isArray(kot?.items) ? kot.items : [];
    if (items.length === 0) return "No items listed";
    return items
        .map((item) => {
            const qty = item?.qty ?? item?.quantity ?? 1;
            const name = item?.itemName || item?.name || "Item";
            const variant = item?.variantName ? ` (${item.variantName})` : "";
            return `${qty}x ${name}${variant}`;
        })
        .join(", ");
};

export default function PrintFailuresView({
    failedKots = [],
    restaurantId,
    reprintingKotId = null,
    retryErrors = {},
    nowMs = Date.now(),
    refreshing = false,
    onRetryPrint,
    onRefresh,
    onBack,
}) {
    const groupedTables = useMemo(
        () => groupKotsByTable(failedKots, restaurantId),
        [failedKots, restaurantId]
    );

    const totalFailed = useMemo(() => {
        const seen = new Set();
        for (const k of failedKots) {
            if (k?.id) seen.add(Number(k.id));
        }
        return seen.size;
    }, [failedKots]);

    return (
        <div
            className="flex-1 p-4 sm:p-6 max-w-7xl mx-auto w-full min-w-0 space-y-5"
            data-testid="print-failures-page"
        >
            {/* Header Bar */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <button
                        type="button"
                        data-testid="print-failures-back-btn"
                        onClick={onBack}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 hover:border-orange-300 hover:text-orange-700 transition shadow-xs cursor-pointer shrink-0"
                    >
                        <ArrowLeft size={14} aria-hidden="true" />
                        <span>Back</span>
                    </button>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center justify-center h-7 w-7 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 shrink-0">
                                <AlertTriangle size={15} aria-hidden="true" />
                            </span>
                            <h1 className="text-lg sm:text-xl font-black tracking-tight text-slate-900">
                                Print Failures
                            </h1>
                            <span
                                data-testid="print-failures-total-count"
                                className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold border ${
                                    totalFailed > 0
                                        ? "bg-rose-50 text-rose-700 border-rose-200"
                                        : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                }`}
                            >
                                {totalFailed} {totalFailed === 1 ? "Failed KOT" : "Failed KOTs"}
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 font-medium mt-1">
                            Kitchen tickets whose printer dispatch failed. Retry printing to clear resolved tickets.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                    <button
                        type="button"
                        data-testid="print-failures-refresh-btn"
                        onClick={onRefresh}
                        disabled={refreshing}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition shadow-xs cursor-pointer"
                    >
                        <RefreshCw
                            size={14}
                            className={refreshing ? "animate-spin text-orange-500" : "text-slate-500"}
                            aria-hidden="true"
                        />
                        <span>Refresh</span>
                    </button>
                </div>
            </div>

            {/* Empty State when all print failures are resolved */}
            {groupedTables.length === 0 ? (
                <div
                    data-testid="print-failures-empty"
                    className="bg-white rounded-2xl border border-slate-200 p-10 text-center shadow-xs space-y-3"
                >
                    <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
                        <CheckCircle2 size={24} aria-hidden="true" />
                    </div>
                    <h2 className="text-base font-black text-slate-900">
                        All Kitchen Prints Resolved
                    </h2>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                        There are no failed KOT print jobs right now. Return to the Senior Chef Command Center to monitor live kitchen operations.
                    </p>
                    <button
                        type="button"
                        onClick={onBack}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white px-4 py-2 text-xs font-extrabold transition shadow-xs cursor-pointer"
                    >
                        <ArrowLeft size={14} aria-hidden="true" />
                        <span>Back to Command Center</span>
                    </button>
                </div>
            ) : (
                <div className="space-y-4">
                    {groupedTables.map((group) => (
                        <section
                            key={group.key}
                            data-testid={`print-failure-table-group-${group.tableNo}`}
                            className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
                        >
                            {/* Table Group Header */}
                            <div className="px-4 py-3 bg-orange-50/70 border-b border-orange-100 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
                                    <h2 className="text-sm font-black tracking-wide text-slate-900 uppercase">
                                        {group.displayLabel}
                                    </h2>
                                    {group.section && (
                                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-white border border-orange-200 text-orange-700">
                                            {group.section}
                                        </span>
                                    )}
                                </div>
                                <span className="rounded-full bg-rose-100 border border-rose-200 px-2.5 py-0.5 text-[11px] font-extrabold text-rose-700">
                                    {group.kots.length} {group.kots.length === 1 ? "failure" : "failures"}
                                </span>
                            </div>

                            {/* Structured Table / Rows */}
                            <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className="border-b border-slate-100 bg-slate-50/70 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                                            <th className="py-2.5 px-4">Table</th>
                                            <th className="py-2.5 px-4">KOT</th>
                                            <th className="py-2.5 px-4">Items</th>
                                            <th className="py-2.5 px-4">Station</th>
                                            <th className="py-2.5 px-4">Time</th>
                                            <th className="py-2.5 px-4">Status</th>
                                            <th className="py-2.5 px-4 text-right">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 text-xs">
                                        {group.kots.map((kot) => {
                                            const kotLabel = kot.kotNo || `KOT-${kot.id}`;
                                            const stationLabel = resolveKotStationLabel(kot);
                                            const itemsSummary = formatKotItemsSummary(kot);
                                            const timeLabel = formatKotCreationTime(kot);
                                            const elapsed = formatElapsedTime(
                                                kot.createdAt || kot.order?.createdAt,
                                                nowMs
                                            );
                                            const isRetrying = Number(reprintingKotId) === Number(kot.id);
                                            const rowError = retryErrors?.[kot.id] || kot.printError || "";

                                            return (
                                                <tr
                                                    key={kot.id}
                                                    data-testid={`print-failure-row-${kot.id}`}
                                                    className="hover:bg-slate-50/80 transition-colors"
                                                >
                                                    <td className="py-3 px-4 font-bold text-slate-800 whitespace-nowrap">
                                                        {group.tableNo}
                                                    </td>
                                                    <td className="py-3 px-4 font-mono font-black text-slate-900 whitespace-nowrap">
                                                        {kotLabel}
                                                    </td>
                                                    <td className="py-3 px-4 text-slate-800 font-semibold max-w-xs">
                                                        <div>{itemsSummary}</div>
                                                        {rowError && (
                                                            <div
                                                                data-testid={`print-failure-error-${kot.id}`}
                                                                className="mt-1 text-[11px] font-bold text-rose-600"
                                                            >
                                                                Error: {rowError}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-4 whitespace-nowrap">
                                                        <span className="inline-flex items-center rounded-md bg-orange-50 border border-orange-200 px-2 py-0.5 text-[11px] font-extrabold text-orange-700 uppercase">
                                                            {stationLabel}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 text-slate-600 font-semibold whitespace-nowrap tabular-nums">
                                                        <div className="inline-flex items-center gap-1">
                                                            <Clock3 size={12} className="text-slate-400" aria-hidden="true" />
                                                            <span>{timeLabel}</span>
                                                            <span className="text-[10px] text-slate-400">({elapsed})</span>
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-4 whitespace-nowrap">
                                                        <span
                                                            data-testid={`print-failure-status-${kot.id}`}
                                                            className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-[11px] font-extrabold text-rose-700"
                                                        >
                                                            <AlertTriangle size={11} aria-hidden="true" />
                                                            <span>Print Failed</span>
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 text-right whitespace-nowrap">
                                                        <button
                                                            type="button"
                                                            data-testid={`retry-print-btn-${kot.id}`}
                                                            disabled={isRetrying}
                                                            onClick={() => onRetryPrint?.(kot.id)}
                                                            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white px-3 py-1.5 text-xs font-extrabold transition shadow-xs cursor-pointer"
                                                        >
                                                            {isRetrying ? (
                                                                <>
                                                                    <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
                                                                    <span>Retrying...</span>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <Printer size={13} aria-hidden="true" />
                                                                    <span>Retry Print</span>
                                                                </>
                                                            )}
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </section>
                    ))}
                </div>
            )}
        </div>
    );
}
