import { useEffect, useState } from "react";
import { X } from "lucide-react";

const ADJUSTMENT_TYPES = [
  { value: "STOCK_ADDED", label: "Add Stock (+)" },
  { value: "STOCK_REMOVED", label: "Remove Stock (-)" },
  { value: "DAMAGED", label: "Damaged Stock (-)" },
  { value: "EXPIRED", label: "Expired Stock (-)" },
  { value: "MANUAL_CORRECTION", label: "Manual Correction (Set Exact)" },
];

const generateRequestId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `inv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export default function ShopStockAdjustmentModal({
  open,
  item,
  onClose,
  onSubmitOpeningStock,
  onSubmitAdjustment,
  saving = false,
}) {
  const isOpening = !item?.inventoryId;
  const [transactionType, setTransactionType] = useState("STOCK_ADDED");
  const [quantity, setQuantity] = useState("");
  const [newQuantity, setNewQuantity] = useState("");
  const [lowStockThreshold, setLowStockThreshold] = useState("5");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [clientRequestId, setClientRequestId] = useState(generateRequestId);

  useEffect(() => {
    if (!open || !item) return;
    setError("");
    setTransactionType("STOCK_ADDED");
    setQuantity("");
    setNewQuantity(String(item.quantityOnHand ?? 0));
    setLowStockThreshold(String(item.lowStockThreshold ?? 5));
    setReason(isOpening ? "Initial opening stock" : "");
    setNotes("");
    setClientRequestId(generateRequestId());
  }, [open, item, isOpening]);

  if (!open || !item) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      setError("Reason must be at least 3 characters");
      return;
    }

    const thresholdVal = Number(lowStockThreshold);
    if (!Number.isFinite(thresholdVal) || thresholdVal < 0) {
      setError("Low-stock threshold must be 0 or greater");
      return;
    }

    try {
      if (isOpening) {
        const qtyVal = Number(quantity);
        if (!Number.isFinite(qtyVal) || qtyVal < 0) {
          setError("Opening stock must be 0 or greater");
          return;
        }
        await onSubmitOpeningStock(item.productId, {
          quantity: qtyVal,
          lowStockThreshold: thresholdVal,
          reason: cleanReason,
          notes: notes.trim() || undefined,
          clientRequestId,
        });
        return;
      }

      if (transactionType === "MANUAL_CORRECTION") {
        const target = Number(newQuantity);
        if (!Number.isFinite(target) || target < 0) {
          setError("Corrected stock quantity must be 0 or greater");
          return;
        }
        if (target < Number(item.reservedQuantity || 0)) {
          setError(`Cannot set stock below reserved quantity (${item.reservedQuantity})`);
          return;
        }
        await onSubmitAdjustment(item.productId, {
          transactionType,
          newQuantity: target,
          lowStockThreshold: thresholdVal,
          reason: cleanReason,
          notes: notes.trim() || undefined,
          clientRequestId,
        });
      } else {
        const qtyVal = Number(quantity);
        if (!Number.isFinite(qtyVal) || qtyVal <= 0) {
          setError("Quantity must be greater than 0");
          return;
        }
        if (transactionType !== "STOCK_ADDED" && Number(item.quantityOnHand) - qtyVal < 0) {
          setError("Insufficient stock: stock cannot become negative");
          return;
        }
        await onSubmitAdjustment(item.productId, {
          transactionType,
          quantity: qtyVal,
          lowStockThreshold: thresholdVal,
          reason: cleanReason,
          notes: notes.trim() || undefined,
          clientRequestId,
        });
      }
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || "Failed to update stock");
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="theme-surface max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-lg font-extrabold">
              {isOpening ? "Set Opening Stock" : "Adjust Stock"}
            </h2>
            <p className="text-xs theme-muted">
              {item.productName} ({item.sku}) • Current: {item.quantityOnHand} {item.unit}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
          >
            <X size={16} />
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-600 dark:text-red-300 font-semibold">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {!isOpening && (
            <div>
              <label className="block font-semibold mb-1">Adjustment Type *</label>
              <select
                aria-label="Adjustment Type"
                value={transactionType}
                onChange={(e) => setTransactionType(e.target.value)}
                className="theme-input w-full rounded-xl px-3 py-2 outline-none"
              >
                {ADJUSTMENT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!isOpening && transactionType === "MANUAL_CORRECTION" ? (
            <div>
              <label className="block font-semibold mb-1">New Exact Quantity ({item.unit}) *</label>
              <input
                type="number"
                step="0.001"
                min="0"
                required
                value={newQuantity}
                onChange={(e) => setNewQuantity(e.target.value)}
                className="theme-input w-full rounded-xl px-3 py-2 outline-none"
              />
            </div>
          ) : (
            <div>
              <label className="block font-semibold mb-1">
                {isOpening ? `Opening Quantity (${item.unit}) *` : `Quantity (${item.unit}) *`}
              </label>
              <input
                type="number"
                step="0.001"
                min={isOpening ? "0" : "0.001"}
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="e.g. 25"
                className="theme-input w-full rounded-xl px-3 py-2 outline-none"
              />
            </div>
          )}

          <div>
            <label className="block font-semibold mb-1">Low-Stock Alert Threshold ({item.unit})</label>
            <input
              type="number"
              step="0.001"
              min="0"
              value={lowStockThreshold}
              onChange={(e) => setLowStockThreshold(e.target.value)}
              className="theme-input w-full rounded-xl px-3 py-2 outline-none"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1">Reason *</label>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Supplier restock / Damaged in transit"
              className="theme-input w-full rounded-xl px-3 py-2 outline-none"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1">Notes (optional)</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Additional audit notes..."
              className="theme-input w-full rounded-xl px-3 py-2 outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-orange-500 text-white font-bold hover:bg-orange-600 disabled:opacity-50"
            >
              {saving ? "Saving..." : isOpening ? "Save Opening Stock" : "Apply Adjustment"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
