import { Package, CheckCircle2, AlertTriangle, XCircle } from "lucide-react";

export default function ShopInventorySummary({ summary = {}, lowStockAlerts = [], onSelectReplenish }) {
  const cards = [
    {
      label: "Total Active SKUs",
      value: summary.totalProducts ?? 0,
      icon: Package,
      tone: "text-slate-700 dark:text-slate-200",
    },
    {
      label: "In Stock",
      value: summary.inStockCount ?? 0,
      icon: CheckCircle2,
      tone: "text-emerald-600 dark:text-emerald-400",
    },
    {
      label: "Low Stock",
      value: summary.lowStockCount ?? 0,
      icon: AlertTriangle,
      tone: "text-amber-600 dark:text-amber-400",
    },
    {
      label: "Out of Stock",
      value: summary.outOfStockCount ?? 0,
      icon: XCircle,
      tone: "text-red-600 dark:text-red-400",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between"
            >
              <div>
                <div className="text-[11px] font-semibold theme-muted">{card.label}</div>
                <div className={`text-2xl font-extrabold mt-0.5 ${card.tone}`}>{card.value}</div>
              </div>
              <Icon size={22} className={card.tone} />
            </div>
          );
        })}
      </div>

      {lowStockAlerts.length > 0 && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-700 dark:text-amber-300">
              <AlertTriangle size={15} />
              Replenishment Alerts ({lowStockAlerts.length})
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {lowStockAlerts.slice(0, 8).map((item) => (
              <button
                key={item.productId}
                type="button"
                onClick={() => onSelectReplenish && onSelectReplenish(item)}
                className="inline-flex items-center gap-2 rounded-xl border border-amber-400/40 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs hover:border-orange-500 transition cursor-pointer"
              >
                <span className="font-bold">{item.productName}</span>
                <span
                  className={`font-mono text-[11px] font-bold ${
                    item.stockStatus === "OUT_OF_STOCK"
                      ? "text-red-600 dark:text-red-400"
                      : "text-amber-600 dark:text-amber-400"
                  }`}
                >
                  {item.availableQuantity} {item.unit}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
