import { Trash2 } from "lucide-react";

export default function UnifiedCartItem({
  name,
  subtitle,
  price,
  quantity,
  totalPrice,
  badge,
  onDecrement,
  onIncrement,
  onRemove,
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 flex items-center justify-between gap-2 text-xs">
      <div className="min-w-0 space-y-0.5">
        <div className="font-bold text-slate-900 truncate">{name}</div>
        <div className="text-slate-500 truncate">{subtitle}</div>
        <div className="flex items-center gap-2">
          <span className="font-semibold text-slate-800">₹{price}</span>
          {badge && (
            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-bold text-slate-600">
              {badge}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onDecrement}
          aria-label={`Decrease quantity of ${name}`}
          className="px-2 py-1 rounded-lg border border-slate-200 font-bold hover:bg-slate-50"
        >
          -
        </button>
        <span className="font-bold w-6 text-center">{quantity}</span>
        <button
          type="button"
          onClick={onIncrement}
          aria-label={`Increase quantity of ${name}`}
          className="px-2 py-1 rounded-lg border border-slate-200 font-bold hover:bg-slate-50"
        >
          +
        </button>
        <span className="font-extrabold text-slate-900 ml-1 min-w-[48px] text-right">₹{totalPrice}</span>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${name}`}
          className="p-1 text-red-600 hover:bg-red-50 rounded"
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  );
}
