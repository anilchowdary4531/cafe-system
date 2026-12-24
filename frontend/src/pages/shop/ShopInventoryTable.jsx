import { Package, SlidersHorizontal, History } from "lucide-react";

const STATUS_BADGES = {
  IN_STOCK: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
  LOW_STOCK: "bg-amber-500/15 text-amber-600 dark:text-amber-300",
  OUT_OF_STOCK: "bg-red-500/15 text-red-600 dark:text-red-300",
};

const STATUS_LABELS = {
  IN_STOCK: "In Stock",
  LOW_STOCK: "Low Stock",
  OUT_OF_STOCK: "Out of Stock",
};

export default function ShopInventoryTable({
  items = [],
  loading = false,
  imageUrls = {},
  onAdjustStock,
  onViewHistory,
}) {
  if (loading) {
    return <div className="p-8 text-center text-xs theme-muted">Loading shop inventory...</div>;
  }

  if (items.length === 0) {
    return (
      <div className="p-8 text-center space-y-2">
        <Package size={28} className="mx-auto text-orange-500" />
        <div className="font-bold text-sm">No inventory items match your filters</div>
        <p className="theme-muted text-xs">Add retail products or adjust your search filters.</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-slate-200 dark:border-slate-800 theme-muted uppercase">
          <tr>
            <th className="p-3.5">Product</th>
            <th className="p-3.5">On Hand</th>
            <th className="p-3.5">Reserved</th>
            <th className="p-3.5">Available</th>
            <th className="p-3.5">Threshold</th>
            <th className="p-3.5">Status</th>
            <th className="p-3.5 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
          {items.map((item) => {
            const primaryImg = item.images?.find((i) => i.isPrimary) || item.images?.[0];
            return (
              <tr key={item.productId}>
                <td className="p-3.5">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
                      {primaryImg && imageUrls[primaryImg.id] ? (
                        <img
                          src={imageUrls[primaryImg.id]}
                          alt={item.productName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Package size={15} className="theme-muted" />
                      )}
                    </div>
                    <div>
                      <div className="font-bold">{item.productName}</div>
                      <div className="theme-muted text-[11px] font-mono">
                        {item.sku} • {item.unit}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="p-3.5 font-bold">{item.quantityOnHand}</td>
                <td className="p-3.5 theme-muted">{item.reservedQuantity}</td>
                <td className="p-3.5 font-extrabold">{item.availableQuantity}</td>
                <td className="p-3.5 theme-muted">{item.lowStockThreshold}</td>
                <td className="p-3.5">
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold text-[11px] ${
                      STATUS_BADGES[item.stockStatus] || STATUS_BADGES.OUT_OF_STOCK
                    }`}
                  >
                    {STATUS_LABELS[item.stockStatus] || item.stockStatus}
                  </span>
                </td>
                <td className="p-3.5 text-right space-x-1.5">
                  <button
                    type="button"
                    onClick={() => onAdjustStock && onAdjustStock(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400 font-bold"
                  >
                    <SlidersHorizontal size={12} />
                    {item.inventoryId ? "Adjust Stock" : "Set Opening Stock"}
                  </button>
                  <button
                    type="button"
                    onClick={() => onViewHistory && onViewHistory(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold"
                  >
                    <History size={12} />
                    History
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
