import { AlertTriangle, LoaderCircle, X, XCircle } from "lucide-react";

const CANCELLATION_REASONS = [
    "Mistakenly placed",
    "Customer changed order",
    "Duplicate order",
    "Other",
];

/**
 * Shared Cancel Order confirmation modal used by Server Panel and Owner Panel Order Food modal.
 */
export default function CancelOrderDialog({
    order,
    tableNo,
    cancelling = false,
    error = "",
    reasonPreset = "Mistakenly placed",
    customReason = "",
    onReasonPresetChange,
    onCustomReasonChange,
    onClose,
    onConfirm,
}) {
    if (!order) return null;

    const status = String(order.status || "").toUpperCase();
    const prepStarted = ["PREPARING", "READY", "PARTIALLY_DELIVERED"].includes(status);

    return (
        <div
            className="fixed inset-0 z-[140] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
            onClick={() => !cancelling && onClose?.()}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="cancel-order-dialog-title"
                className="w-full max-w-md rounded-2xl border border-[color:var(--app-border)] bg-white dark:bg-slate-900 p-5 shadow-2xl text-slate-900 dark:text-white space-y-4"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-red-500">
                            Cancel Order
                        </p>
                        <h3 id="cancel-order-dialog-title" className="text-base font-bold mt-0.5">
                            Order #{order.orderNo || order.id}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Table {tableNo || order.tableNo || "-"} •{" "}
                            {Array.isArray(order.items) ? order.items.length : 0} item(s)
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => !cancelling && onClose?.()}
                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        aria-label="Close cancel dialog"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {prepStarted && (
                    <div className="rounded-xl border border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/40 p-3 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                        <div>
                            <p className="font-bold">
                                Kitchen preparation has already started ({order.status})
                            </p>
                            <p className="mt-0.5 text-[11px]">
                                Confirming will immediately alert the kitchen and remove this order from active chef queues.
                            </p>
                        </div>
                    </div>
                )}

                {error && (
                    <div
                        role="alert"
                        className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300 font-medium"
                    >
                        {error}
                    </div>
                )}

                <div className="space-y-2">
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        Select Cancellation Reason
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                        {CANCELLATION_REASONS.map((reasonOption) => {
                            const active = reasonPreset === reasonOption;
                            return (
                                <button
                                    key={reasonOption}
                                    type="button"
                                    onClick={() => onReasonPresetChange?.(reasonOption)}
                                    className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition cursor-pointer ${
                                        active
                                            ? "border-red-500 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300"
                                            : "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                                    }`}
                                >
                                    {reasonOption}
                                </button>
                            );
                        })}
                    </div>
                    {reasonPreset === "Other" && (
                        <input
                            type="text"
                            value={customReason}
                            onChange={(e) => onCustomReasonChange?.(e.target.value)}
                            placeholder="Enter cancellation reason..."
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs outline-none focus:border-red-500"
                        />
                    )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <button
                        type="button"
                        onClick={() => onClose?.()}
                        disabled={cancelling}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
                    >
                        Go Back
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={cancelling || (reasonPreset === "Other" && !customReason.trim())}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 transition cursor-pointer disabled:opacity-50"
                    >
                        {cancelling ? (
                            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <XCircle className="h-3.5 w-3.5" />
                        )}
                        Confirm Cancellation
                    </button>
                </div>
            </div>
        </div>
    );
}
