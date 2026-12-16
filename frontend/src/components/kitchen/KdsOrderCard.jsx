import {
    AlertTriangle,
    CheckCircle2,
    ChefHat,
    Clock3,
    LoaderCircle,
    Play,
    Printer,
} from "lucide-react";
import ChefAssignmentActions from "../ChefAssignmentActions";

/**
 * Reusable KDS Order Card with status-colored header, order metadata,
 * dietary indicators, special notes, live SLA progress bar, and actions.
 */
export default function KdsOrderCard({
    kot,
    nowMs = Date.now(),
    getSlaStatus,
    updatingKotId,
    reprintingKotId,
    isHandsFreeMode = false,
    isPrintServingMode = false,
    isHandsFreeTarget = false,
    confirmHotkey = "F8",
    onSelectHandsFreeTarget,
    onUpdateKotStatus,
    onUpdateItemStatus,
    onUpdatePriority,
    onReprintKot,
    onOpenAssignDrawer,
    onOpenReassignModal,
    onOpenDetailsModal,
    onOpenUnassignModal,
}) {
    const sla = getSlaStatus(kot.createdAt, kot.estimatedPrepTimeMinutes, nowMs);
    const orderSource = kot.order?.orderSource || "POS";
    const items = Array.isArray(kot.items) ? kot.items : [];
    const isUrgent = kot.priority === "URGENT";
    const statusUpper = String(kot.status || "PENDING").toUpperCase();
    const isEstimatedReady = statusUpper === "READY_ESTIMATED";
    const isReadyOrServed = statusUpper === "READY" || statusUpper === "READY_ESTIMATED" || statusUpper === "SERVED";
    const isPreparing = statusUpper === "PREPARING";
    const isDelayed = sla.label === "OVERDUE" && !isReadyOrServed;

    const estPrepMins = Math.max(1, Number(kot.estimatedPrepTimeMinutes || 15));
    const estReadyMs = kot.estimatedReadyAt
        ? new Date(kot.estimatedReadyAt).getTime()
        : kot.startedAt && kot.estimatedPrepTimeMinutes
            ? new Date(kot.startedAt).getTime() + estPrepMins * 60000
            : null;
    const remainingEstMins =
        estReadyMs && Number.isFinite(estReadyMs) ? Math.max(0, Math.ceil((estReadyMs - nowMs) / 60000)) : null;
    const overdueEstMins =
        estReadyMs && Number.isFinite(estReadyMs) && nowMs > estReadyMs
            ? Math.floor((nowMs - estReadyMs) / 60000)
            : 0;

    const assignedCount = items.filter((it) => it.assignedChefId).length;
    const allAssigned = items.length > 0 && assignedCount === items.length;

    const activeItems = items.filter((it) => it.status !== "CANCELLED");
    const completedItemsCount = activeItems.filter((it) =>
        ["READY", "SERVED", "DELIVERED"].includes(String(it.status || "").toUpperCase())
    ).length;
    const progressPercent = isReadyOrServed
        ? 100
        : activeItems.length > 0 && completedItemsCount > 0
            ? Math.round((completedItemsCount / activeItems.length) * 100)
            : Math.min(100, Math.round((sla.elapsed / estPrepMins) * 100));

    const headerStyle = isDelayed
        ? { bg: "bg-[#EF4444]", bar: "bg-[#EF4444]", statusLabel: "DELAYED" }
        : isReadyOrServed
            ? { bg: "bg-[#429B50]", bar: "bg-[#429B50]", statusLabel: isEstimatedReady ? "READY (EST.)" : statusUpper }
            : isPreparing
                ? { bg: "bg-amber-500", bar: "bg-amber-500", statusLabel: "IN KITCHEN" }
                : { bg: "bg-orange-500", bar: "bg-orange-500", statusLabel: statusUpper === "PENDING" ? "NEW ORDER" : statusUpper };

    const customerName = kot.order?.customerName || kot.customerName || "Walk-in Guest";
    const orderTypeLabel = kot.tableNo
        ? "Dine In"
        : String(orderSource).toUpperCase() === "DELIVERY"
            ? "Delivery"
            : "Take Away";
    const tokenNo = kot.order?.tokenNumber || kot.orderId || kot.id;
    const formattedOrderTime = kot.createdAt
        ? new Date(kot.createdAt).toLocaleString("en-IN", {
            day: "2-digit",
            month: "short",
            hour: "numeric",
            minute: "2-digit",
            hour12: true,
        })
        : "-";
    const slaRemainingMins = Math.max(0, estPrepMins - sla.elapsed);

    return (
        <article
            onClick={isHandsFreeMode ? onSelectHandsFreeTarget : undefined}
            className={`relative rounded-[12px] border bg-white flex flex-col justify-between overflow-hidden transition-all shadow-xs ${
                isHandsFreeTarget
                    ? "border-orange-500 ring-2 ring-orange-400/60"
                    : isDelayed || isUrgent
                        ? "border-[#EF4444]/60 ring-1 ring-[#EF4444]/20"
                        : "border-[#E5E7EB] hover:border-slate-300"
            }`}
        >
            <div>
                <div className={`${headerStyle.bg} text-white px-3.5 py-2.5 flex items-start justify-between gap-2`}>
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-black truncate">{customerName}</span>
                            <span className="rounded-md bg-white/20 px-1.5 py-0.5 text-[10px] font-bold">
                                {orderTypeLabel}
                            </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-white/90 flex-wrap">
                            <span className="font-mono font-bold">{kot.kotNo}</span>
                            <span>•</span>
                            <span>{orderSource}</span>
                            {isUrgent && (
                                <span className="rounded bg-white text-[#EF4444] px-1.5 py-0.2 text-[9px] font-black uppercase">
                                    URGENT
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="shrink-0 flex flex-col items-end gap-1">
                        <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide">
                            {headerStyle.statusLabel}
                        </span>
                        {isHandsFreeTarget && (
                            <span
                                data-testid={`kot-pedal-target-badge-${kot.id}`}
                                className="rounded bg-orange-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white"
                            >
                                PEDAL ({confirmHotkey})
                            </span>
                        )}
                    </div>
                </div>

                <div className="border-b border-[#E5E7EB] bg-[#F7F8FA]/70 px-3.5 py-2 text-[11px] text-[#6B7280] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[#1F2937]">Token #{tokenNo}</span>
                        <span>•</span>
                        <span>{formattedOrderTime}</span>
                        {kot.tableNo && (
                            <>
                                <span>•</span>
                                <span className="font-bold text-[#1F2937]">Table {kot.tableNo}</span>
                            </>
                        )}
                        <span>•</span>
                        <span className="font-medium text-[#1F2937]">{kot.stationName || "MAIN KITCHEN"}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                        {(isPrintServingMode || kot.printStatus === "FAILED" || kot.printError) && (
                            <span
                                data-testid={`kot-print-status-${kot.id}`}
                                title={kot.printError || (kot.printed ? "Printed to kitchen printer" : "Print pending")}
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold border ${
                                    kot.printStatus === "FAILED" || kot.printError
                                        ? "bg-rose-50 text-rose-700 border-rose-200"
                                        : kot.printed || kot.printStatus === "PRINTED"
                                            ? "bg-emerald-50 text-[#429B50] border-emerald-200"
                                            : "bg-amber-50 text-amber-700 border-amber-200"
                                }`}
                            >
                                {kot.printStatus === "FAILED" || kot.printError
                                    ? "Print Failed"
                                    : kot.printed || kot.printStatus === "PRINTED"
                                        ? "Printed"
                                        : "Print Pending"}
                            </span>
                        )}
                        {!isHandsFreeMode && !isPrintServingMode && (
                            <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold border ${
                                    allAssigned
                                        ? "bg-emerald-50 text-[#429B50] border-emerald-200"
                                        : assignedCount > 0
                                            ? "bg-amber-50 text-amber-700 border-amber-200"
                                            : "bg-white text-[#6B7280] border-[#E5E7EB]"
                                }`}
                            >
                                {assignedCount}/{items.length} Assigned
                            </span>
                        )}
                        {!isPrintServingMode && !allAssigned && (
                            <button
                                type="button"
                                data-testid={`kot-header-assign-btn-${kot.id}`}
                                onClick={() => onOpenAssignDrawer && onOpenAssignDrawer(kot)}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-orange-700 bg-white hover:bg-orange-50 px-2 py-0.5 rounded transition border border-orange-200 cursor-pointer"
                            >
                                <ChefHat size={12} />
                                Assign
                            </button>
                        )}
                    </div>
                </div>

                {isEstimatedReady && (
                    <div
                        data-testid={`kot-estimated-ready-badge-${kot.id}`}
                        className="mx-3.5 mt-2 rounded border border-dashed border-amber-400 bg-amber-50 px-2 py-1 text-[10px] font-extrabold text-amber-800"
                    >
                        READY — ESTIMATED
                    </div>
                )}

                {kot.reprintCount > 0 && (
                    <div className="mx-3.5 mt-2 text-[10px] font-bold text-amber-700 uppercase tracking-wider">
                        *** REPRINT #{kot.reprintCount} ***
                    </div>
                )}

                <div className="divide-y divide-[#E5E7EB]/70 px-3.5 py-1">
                    {items.map((it) => {
                        const isCancelled = it.status === "CANCELLED";
                        const isReady = it.status === "READY";
                        const isPrep = it.status === "PREPARING";
                        const isServed = it.status === "SERVED" || it.status === "DELIVERED";
                        const dietary = String(it.dietaryType || "").toUpperCase();
                        const isNonVeg = it.isVeg === false || dietary === "NON_VEG";
                        const isEgg = dietary === "EGG";

                        return (
                            <div
                                key={it.id}
                                className={`py-2 transition text-xs flex items-start justify-between gap-2 ${isCancelled ? "opacity-50" : ""}`}
                            >
                                <div className="space-y-1 min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 text-xs sm:text-sm flex-wrap">
                                        <span
                                            title={isNonVeg ? "Non-Veg" : isEgg ? "Egg" : "Veg"}
                                            data-testid={`dietary-indicator-${it.id}`}
                                            className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-xs border shrink-0 ${
                                                isNonVeg ? "border-[#EF4444]" : isEgg ? "border-amber-500" : "border-[#429B50]"
                                            }`}
                                        >
                                            <span
                                                className={`h-1.5 w-1.5 rounded-full ${
                                                    isNonVeg ? "bg-[#EF4444]" : isEgg ? "bg-amber-500" : "bg-[#429B50]"
                                                }`}
                                            />
                                        </span>
                                        <span className="text-[#D97706] font-extrabold">{it.qty || it.quantity || 1}×</span>
                                        <span className={`text-[#1F2937] font-semibold ${isCancelled ? "line-through text-slate-400" : ""}`}>
                                            {it.itemName || it.name}
                                        </span>

                                        {!isHandsFreeMode && !isPrintServingMode && (
                                            <ChefAssignmentActions
                                                item={it}
                                                kot={kot}
                                                onOpenAssignDrawer={onOpenAssignDrawer}
                                                onOpenReassignModal={onOpenReassignModal}
                                                onOpenDetailsModal={onOpenDetailsModal}
                                                onOpenUnassignModal={onOpenUnassignModal}
                                                disabled={isCancelled}
                                            />
                                        )}
                                    </div>

                                    {(it.variantName || it.variant) && (
                                        <div className="text-[11px] text-[#6B7280] pl-5">
                                            Variant: <span className="text-[#1F2937] font-medium">{it.variantName || it.variant}</span>
                                        </div>
                                    )}

                                    {Array.isArray(it.selectedModifiers) && it.selectedModifiers.length > 0 && (
                                        <div className="text-[11px] text-[#6B7280] space-y-0.5 pl-5 border-l border-[#E5E7EB] ml-1.5">
                                            {it.selectedModifiers.map((mod, idx) => (
                                                <div key={idx}>+ {typeof mod === "string" ? mod : mod.name || mod.modifierName}</div>
                                            ))}
                                        </div>
                                    )}

                                    {it.notes && (
                                        <div className="ml-5 inline-block rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] text-amber-800 font-semibold">
                                            Note: {it.notes}
                                        </div>
                                    )}
                                </div>

                                {isHandsFreeMode ? (
                                    <span className="rounded-md px-2 py-0.5 text-[10px] font-bold bg-slate-100 text-[#6B7280] border border-[#E5E7EB] shrink-0">
                                        {isEstimatedReady ? "EST. READY" : isServed ? "DELIVERED" : it.status || "PENDING"}
                                    </span>
                                ) : (
                                    <button
                                        type="button"
                                        disabled={isCancelled || isServed}
                                        onClick={() => {
                                            if (isServed) return;
                                            const next = isPrep ? "READY" : isReady ? "PENDING" : "PREPARING";
                                            onUpdateItemStatus(kot.id, it.id, next);
                                        }}
                                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition shrink-0 cursor-pointer ${
                                            isCancelled
                                                ? "bg-slate-100 text-slate-400 cursor-not-allowed border border-[#E5E7EB]"
                                                : isServed
                                                    ? "bg-blue-50 text-blue-700 border border-blue-200 cursor-default"
                                                    : isReady
                                                        ? "bg-emerald-50 text-[#429B50] hover:bg-emerald-100 border border-emerald-200"
                                                        : isPrep
                                                            ? "bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200"
                                                            : "bg-[#F7F8FA] text-[#6B7280] hover:bg-slate-100 border border-[#E5E7EB]"
                                        }`}
                                    >
                                        {isServed ? "DELIVERED" : it.status || "PENDING"}
                                    </button>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>

            <div className="border-t border-[#E5E7EB] p-3 bg-[#F7F8FA]/80 space-y-2.5">
                <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[#6B7280]">
                            Elapsed <strong className="text-[#1F2937]">{sla.elapsed}m</strong> / Exp <strong className="text-[#1F2937]">{estPrepMins}m</strong>
                        </span>
                        <span
                            className={`font-bold flex items-center gap-1 ${
                                isDelayed ? "text-[#EF4444]" : sla.label === "WARNING" ? "text-[#D97706]" : "text-[#429B50]"
                            }`}
                        >
                            {isDelayed ? (
                                <>
                                    <AlertTriangle size={11} aria-hidden="true" />
                                    +{Math.max(1, sla.elapsed - estPrepMins)}m Delayed
                                </>
                            ) : (
                                <>
                                    <Clock3 size={11} aria-hidden="true" />
                                    {slaRemainingMins}m SLA left
                                </>
                            )}
                        </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                        <div
                            className={`h-full rounded-full transition-all duration-300 ${headerStyle.bar}`}
                            style={{ width: `${Math.max(8, Math.min(100, progressPercent))}%` }}
                        />
                    </div>
                </div>

                {isHandsFreeMode ? (
                    <div className="flex items-center justify-between text-[11px] font-semibold">
                        {isEstimatedReady ? (
                            <span className="text-amber-700 font-bold">
                                Estimated Ready (Timer Expired — Not Confirmed)
                                {overdueEstMins > 0 ? ` • +${overdueEstMins}m overdue` : ""}
                            </span>
                        ) : kot.status === "PREPARING" && remainingEstMins !== null ? (
                            <span className="text-orange-700 font-bold">
                                Est. ready in ~{remainingEstMins} min
                            </span>
                        ) : (
                            <span className="text-[#6B7280]">Hands-Free Auto Tracking</span>
                        )}
                        <span className="text-[#6B7280] font-mono">
                            Prep: {estPrepMins}m
                        </span>
                    </div>
                ) : (
                    <>
                        <div className="flex items-center justify-between gap-2">
                            {kot.status !== "READY" && (
                                <button
                                    type="button"
                                    disabled={updatingKotId === kot.id}
                                    onClick={() => {
                                        const next = kot.status === "PREPARING" ? "READY" : "PREPARING";
                                        onUpdateKotStatus(kot.id, next);
                                    }}
                                    className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white transition shadow-2xs disabled:opacity-50 cursor-pointer ${
                                        kot.status === "PREPARING"
                                            ? "bg-[#429B50] hover:bg-emerald-700"
                                            : "bg-orange-500 hover:bg-orange-600"
                                    }`}
                                >
                                    {updatingKotId === kot.id ? (
                                        <LoaderCircle size={14} className="animate-spin" />
                                    ) : kot.status === "PREPARING" ? (
                                        <>
                                            <CheckCircle2 size={14} /> Mark Done
                                        </>
                                    ) : (
                                        <>
                                            <Play size={13} /> Start
                                        </>
                                    )}
                                </button>
                            )}

                            {kot.status === "READY" && (
                                <button
                                    type="button"
                                    disabled={updatingKotId === kot.id}
                                    onClick={() => onUpdateKotStatus(kot.id, "SERVED")}
                                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#429B50] px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 transition shadow-2xs disabled:opacity-50 cursor-pointer"
                                >
                                    {updatingKotId === kot.id ? <LoaderCircle size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                                    Serve / Pass
                                </button>
                            )}

                            <button
                                type="button"
                                disabled={reprintingKotId === kot.id}
                                onClick={() => onReprintKot(kot.id)}
                                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F2937] hover:bg-slate-50 transition shadow-2xs cursor-pointer"
                                title="Print Order"
                            >
                                {reprintingKotId === kot.id ? <LoaderCircle size={13} className="animate-spin text-orange-500" /> : <Printer size={13} className="text-[#6B7280]" />}
                                Print
                            </button>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-[#6B7280] pt-1 border-t border-[#E5E7EB]/70">
                            <span>Priority:</span>
                            <div className="flex items-center gap-1">
                                {["NORMAL", "HIGH", "URGENT"].map((prio) => (
                                    <button
                                        key={prio}
                                        type="button"
                                        onClick={() => onUpdatePriority(kot.id, prio)}
                                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition cursor-pointer ${
                                            kot.priority === prio
                                                ? "bg-orange-500 text-white shadow-2xs"
                                                : "bg-white text-[#6B7280] hover:bg-slate-100 border border-[#E5E7EB]"
                                        }`}
                                    >
                                        {prio}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </>
                )}
            </div>
        </article>
    );
}
