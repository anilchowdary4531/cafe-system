import { XCircle } from "lucide-react";

const defaultFormatMoney = (value) => {
    const amount = Number(value || 0);
    if (!Number.isFinite(amount)) return "₹0.00";
    return `₹${amount.toFixed(2)}`;
};

export const getOrderTotal = (ord) => {
    const ordTotal = Number(ord?.total || 0);
    if (ordTotal > 0) return ordTotal;
    if (!Array.isArray(ord?.items)) return 0;
    return ord.items.reduce(
        (sum, it) => sum + Number(it?.total || Number(it?.price || 0) * Number(it?.qty || 1)),
        0
    );
};

export const canCancelOrder = (ord) => {
    if (!ord) return false;
    const status = String(ord.status || "").toUpperCase();
    const paymentStatus = String(ord.paymentStatus || "").toUpperCase();
    if (status === "CANCELLED") return false;
    if (paymentStatus === "PAID") return false;
    return true;
};

/**
 * Shared Active Placed Orders card list used by both Server Panel and Owner Panel Order Food modal.
 */
export function ActivePlacedOrdersSection({
    activeOrders = [],
    subtotal,
    cancellingOrder = false,
    onCancelOrder,
    formatMoney = defaultFormatMoney,
}) {
    if (!Array.isArray(activeOrders) || activeOrders.length === 0) return null;

    const computedSubtotal =
        typeof subtotal === "number"
            ? subtotal
            : activeOrders.reduce((sum, ord) => sum + getOrderTotal(ord), 0);

    return (
        <div className="rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/20 p-2.5 space-y-2 shrink-0">
            <div className="flex justify-between items-center text-xs font-bold text-sky-800 dark:text-sky-300">
                <span>Active Placed Order(s)</span>
                <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono font-bold text-sky-700 dark:text-sky-300">
                        {formatMoney(computedSubtotal)}
                    </span>
                    <span className="text-[10px] bg-sky-200/80 dark:bg-sky-800 text-sky-900 dark:text-sky-100 px-1.5 py-0.5 rounded-full font-mono">
                        {activeOrders.length}
                    </span>
                </div>
            </div>
            <div className="space-y-1.5 max-h-[28vh] overflow-y-auto pr-0.5">
                {activeOrders.map((ord) => {
                    const orderLabel = ord.orderNo || ord.id;
                    const orderTotal = getOrderTotal(ord);
                    const cancellable = Boolean(onCancelOrder) && canCancelOrder(ord);
                    return (
                        <div
                            key={ord.id || ord.orderNo}
                            className="text-xs bg-white dark:bg-slate-800/80 p-2 rounded-lg border border-sky-100 dark:border-sky-900/40 space-y-1.5"
                            data-testid={`active-order-card-${ord.id || ord.orderNo}`}
                        >
                            <div className="flex flex-wrap justify-between items-center gap-1.5 font-bold text-[11px]">
                                <span className="text-slate-900 dark:text-white truncate">#{orderLabel}</span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                    <span className="text-sky-600 dark:text-sky-400 font-extrabold">
                                        {ord.status}
                                    </span>
                                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                                        {formatMoney(orderTotal)}
                                    </span>
                                    {cancellable && (
                                        <button
                                            type="button"
                                            onClick={() => onCancelOrder(ord)}
                                            disabled={cancellingOrder}
                                            className="inline-flex items-center gap-1 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-2 py-0.5 text-[10px] font-bold text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/50 transition cursor-pointer disabled:opacity-50"
                                            aria-label={`Cancel Order #${orderLabel}`}
                                        >
                                            <XCircle className="h-3 w-3" />
                                            Cancel Order
                                        </button>
                                    )}
                                </div>
                            </div>
                            {Array.isArray(ord.items) && ord.items.length > 0 && (
                                <ul className="space-y-0.5 text-[10px] text-slate-600 dark:text-slate-300">
                                    {ord.items.map((it, idx) => (
                                        <li key={it.id || `${orderLabel}-item-${idx}`} className="flex justify-between items-center gap-2">
                                            <span>
                                                {it.qty || 1}× {it.itemName || it.name}
                                            </span>
                                            {it.preparedByName && (
                                                <span className="text-emerald-600 dark:text-emerald-400 text-[9px] shrink-0">
                                                    Chef: {it.preparedByName}
                                                </span>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

/**
 * Shared Cancelled Orders summary list for the active table session.
 */
export function CancelledOrdersSection({ cancelledOrders = [] }) {
    if (!Array.isArray(cancelledOrders) || cancelledOrders.length === 0) return null;

    return (
        <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/40 dark:bg-red-950/15 p-2.5 space-y-1.5 shrink-0">
            <div className="flex justify-between items-center text-[11px] font-bold text-red-700 dark:text-red-400">
                <span>Cancelled Order(s)</span>
                <span className="text-[10px] font-mono">{cancelledOrders.length}</span>
            </div>
            <div className="space-y-1 max-h-[15vh] overflow-y-auto">
                {cancelledOrders.map((ord) => (
                    <div
                        key={`cancelled-${ord.id || ord.orderNo}`}
                        className="text-[11px] bg-white/80 dark:bg-slate-800/60 p-2 rounded-lg border border-red-100 dark:border-red-900/40 flex justify-between items-start gap-2"
                    >
                        <div className="min-w-0">
                            <p className="font-bold text-slate-700 dark:text-slate-200 line-through">
                                #{ord.orderNo || ord.id}
                            </p>
                            {ord.cancellationReason && (
                                <p className="text-[10px] text-red-600 dark:text-red-400 truncate">
                                    Reason: {ord.cancellationReason}
                                </p>
                            )}
                        </div>
                        <span className="shrink-0 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 px-2 py-0.5 text-[9px] font-extrabold">
                            CANCELLED
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}
