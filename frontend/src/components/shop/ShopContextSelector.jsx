import { Store } from "lucide-react";

export default function ShopContextSelector({
  shops = [],
  selectedShopId,
  onSelectShop,
  loading = false,
}) {
  if (loading) {
    return (
      <div className="theme-surface rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2 text-xs theme-muted">
        Loading authorized shops...
      </div>
    );
  }

  if (!Array.isArray(shops) || shops.length === 0) {
    return null;
  }

  const activeShop = shops.find((s) => String(s.id) === String(selectedShopId)) || shops[0];

  if (shops.length === 1) {
    return (
      <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs">
        <Store size={15} className="text-orange-500 shrink-0" />
        <span className="font-bold">{activeShop.shopName}</span>
        {activeShop.category?.name && (
          <span className="theme-muted">• {activeShop.category.name}</span>
        )}
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs">
      <Store size={15} className="text-orange-500 shrink-0" />
      <label htmlFor="shop-context-select" className="font-semibold theme-muted">
        Shop:
      </label>
      <select
        id="shop-context-select"
        aria-label="Select retail shop"
        value={String(activeShop?.id || "")}
        onChange={(e) => onSelectShop && onSelectShop(Number(e.target.value))}
        className="bg-transparent font-bold outline-none cursor-pointer"
      >
        {shops.map((shop) => (
          <option key={shop.id} value={String(shop.id)}>
            {shop.shopName} {shop.category?.name ? `(${shop.category.name})` : ""}
          </option>
        ))}
      </select>
    </div>
  );
}
