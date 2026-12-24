import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, Package, X, Tag } from "lucide-react";
import {
  computeSupplyPricing,
  getSupplyStep,
  validateSupplyQuantity,
} from "../../utils/supplyQuantity";

export default function SupplyQuickAddModal({
  product,
  existingCartQty = 0,
  isOpen,
  onClose,
  onConfirm,
}) {
  const minQty = 1;
  const step = getSupplyStep(product);
  const availableStock = Number(product?.availableStock ?? 0);

  const [rawQty, setRawQty] = useState(String(minQty));
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  useEffect(() => {
    if (isOpen && product) {
      setRawQty("1");
      setSubmitError("");
      setSubmitting(false);
    }
  }, [isOpen, product]);

  const validation = useMemo(
    () => (product ? validateSupplyQuantity(product, rawQty, { minQty }) : { valid: false, quantity: 0, error: "" }),
    [product, rawQty]
  );

  const numericQty = Number.isFinite(Number(rawQty)) && Number(rawQty) > 0 ? Number(rawQty) : minQty;
  const pricing = useMemo(
    () => (product ? computeSupplyPricing(product, numericQty) : null),
    [product, numericQty]
  );

  if (!isOpen || !product) return null;

  const handleStep = (delta) => {
    const current = Number.isFinite(Number(rawQty)) ? Number(rawQty) : minQty;
    const next = Number((current + delta).toFixed(3));
    if (next < minQty) {
      setRawQty(String(minQty));
      return;
    }
    if (next > availableStock) {
      setRawQty(String(availableStock));
      return;
    }
    setRawQty(String(next));
    setSubmitError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validation.valid || submitting) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      await onConfirm(product, validation.quantity);
      onClose();
    } catch (err) {
      setSubmitError(err?.response?.data?.message || err?.message || "Failed to add product to cart");
    } finally {
      setSubmitting(false);
    }
  };

  const remainingAllowed = Math.max(0, Number((availableStock - Number(existingCartQty || 0)).toFixed(3)));
  const exceedsWithExisting =
    Number(existingCartQty || 0) > 0 && validation.valid && validation.quantity > remainingAllowed;

  const activeError =
    submitError ||
    validation.error ||
    (exceedsWithExisting
      ? `You already have ${existingCartQty} ${product.unit} in cart. Only ${remainingAllowed} more available.`
      : "");

  const canSubmit = validation.valid && !exceedsWithExisting && !submitting;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-add-title"
    >
      <div className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-white p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-14 h-14 rounded-lg bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
              {product.primaryImage ? (
                <img
                  src={product.primaryImage}
                  alt={product.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Package size={24} className="text-slate-400" />
              )}
            </div>
            <div className="min-w-0">
              <h2 id="quick-add-title" className="text-base font-extrabold text-slate-900 truncate">
                {product.name}
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {product.supplierName}
                {product.supplierCity ? ` • ${product.supplierCity}` : ""}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close quantity modal"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 transition shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Price, MOQ & Stock summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-baseline gap-1.5">
            <span className="text-xl font-black text-slate-900">₹{pricing.unitPrice}</span>
            <span className="text-slate-500">/ {product.unit}</span>
            {pricing.originalUnitPrice > pricing.unitPrice && (
              <span className="text-slate-400 line-through">₹{pricing.originalUnitPrice}</span>
            )}
          </div>
          <div className="flex items-center gap-3 text-slate-600 font-semibold">
            <span>Min Qty: 1 {product.unit}</span>
            <span className={availableStock > 0 ? "text-emerald-700" : "text-red-600"}>
              Stock: {availableStock} {product.unit}
            </span>
          </div>
        </div>

        {existingCartQty > 0 && (
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 font-medium">
            Currently in cart: <span className="font-bold">{existingCartQty} {product.unit}</span>
          </div>
        )}

        {/* Bulk Pricing Tiers (only rendered when supplier configured tiers exist) */}
        {pricing.tiers.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-slate-700 flex items-center gap-1">
              <Tag size={13} className="text-[var(--supplies-primary)]" />
              Bulk Pricing Tiers
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {pricing.tiers.map((tier) => {
                const isActive =
                  pricing.appliedTier &&
                  Number(pricing.appliedTier.minQuantity) === Number(tier.minQuantity);
                return (
                  <button
                    key={tier.minQuantity}
                    type="button"
                    onClick={() => setRawQty(String(tier.minQuantity))}
                    className={`rounded-lg border px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                      isActive
                        ? "border-[var(--supplies-primary)] bg-[var(--supplies-peach)] text-[var(--supplies-text)] font-bold"
                        : "border-slate-200 text-slate-700 hover:border-slate-300"
                    }`}
                  >
                    <div>{tier.minQuantity}+ {product.unit}</div>
                    <div className="font-extrabold">₹{tier.unitPrice} / {product.unit}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Quantity Selector Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="quick-add-qty" className="block text-xs font-bold text-slate-700">
              Select Quantity ({product.unit})
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => handleStep(-step)}
                disabled={numericQty <= minQty}
                className="w-10 h-10 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <Minus size={16} />
              </button>

              <div className="flex-1 flex items-center rounded-lg border border-[var(--supplies-border)] bg-[var(--supplies-cream)] px-3 h-10 focus-within:border-[var(--supplies-primary)] focus-within:bg-white">
                <input
                  id="quick-add-qty"
                  aria-label="Quantity"
                  type="number"
                  step="any"
                  value={rawQty}
                  onChange={(e) => {
                    setRawQty(e.target.value);
                    setSubmitError("");
                  }}
                  className="w-full bg-transparent text-sm font-bold text-slate-900 outline-none text-center"
                />
                <span className="text-xs font-bold text-slate-500 ml-2 shrink-0">{product.unit}</span>
              </div>

              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => handleStep(step)}
                disabled={numericQty >= availableStock}
                className="w-10 h-10 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <Plus size={16} />
              </button>
            </div>
          </div>

          {activeError && (
            <div role="alert" className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">
              {activeError}
            </div>
          )}

          {/* Subtotal & Savings */}
          <div className="rounded-xl bg-slate-50 px-4 py-3 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500 font-medium">Estimated Subtotal</div>
              {pricing.totalSavings > 0 && (
                <div className="text-[11px] font-bold text-emerald-700">
                  You save ₹{pricing.totalSavings}
                </div>
              )}
            </div>
            <div className="text-xl font-black text-slate-900">
              ₹{validation.valid ? pricing.subtotal : 0}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="flex-1 py-2.5 px-4 rounded-lg bg-[var(--supplies-primary)] text-white text-sm font-bold hover:bg-[var(--supplies-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
            >
              {submitting ? "Adding to Cart..." : `Add to Cart (${product.unit})`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
