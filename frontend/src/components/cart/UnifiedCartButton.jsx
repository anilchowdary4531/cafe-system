import { ShoppingBag } from "lucide-react";
import { useUnifiedCart } from "../../context/UnifiedCartContext";

export default function UnifiedCartButton({ className = "" }) {
  const { totalItemCount = 0, openDrawer } = useUnifiedCart() || {};

  return (
    <button
      type="button"
      onClick={() => openDrawer && openDrawer()}
      aria-label={`Open Tiffzy Cart (${totalItemCount} items)`}
      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--supplies-primary)] text-white text-xs font-bold hover:bg-[var(--supplies-primary-hover)] transition cursor-pointer shrink-0 ${className}`}
    >
      <ShoppingBag size={15} />
      <span>Cart ({totalItemCount})</span>
    </button>
  );
}
