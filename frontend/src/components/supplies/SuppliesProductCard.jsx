import { useState } from "react";
import { Link } from "react-router-dom";
import { Package } from "lucide-react";

export default function SuppliesProductCard({
  product,
  isAuthenticated,
  addingId,
  onOrderAction,
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(product.primaryImage) && !imgFailed;

  return (
    <article className="group h-full flex flex-col justify-between gap-2 bg-[var(--supplies-white)] rounded-lg border border-[var(--supplies-border)] p-2.5">
      <div className="space-y-1.5">
        <Link
          to={`/supplies/product/${product.id}`}
          className="block relative aspect-[16/10] rounded-md bg-[var(--supplies-cream)] overflow-hidden"
        >
          {showImage ? (
            <img
              src={product.primaryImage}
              alt={product.name}
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition duration-300"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-[var(--supplies-cream)]">
              <Package size={24} className="text-[var(--supplies-text-secondary)]" />
            </div>
          )}
          {product.discountPercent > 0 && (
            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[var(--supplies-muted-orange)] text-white text-[10px] font-bold leading-none">
              {product.discountPercent}% OFF
            </span>
          )}
        </Link>

        <div className="space-y-0.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--supplies-text-secondary)] truncate">
            {product.category}
          </div>
          <Link
            to={`/supplies/product/${product.id}`}
            className="font-bold text-[13px] text-[var(--supplies-text)] hover:text-[var(--supplies-primary-hover)] line-clamp-2 block leading-snug min-h-[2.25rem]"
          >
            {product.name}
          </Link>
          <Link
            to={`/supplies/supplier/${product.supplierId}`}
            className="text-[11px] text-[var(--supplies-text-secondary)] hover:text-[var(--supplies-text)] hover:underline block truncate"
          >
            {product.supplierName} • {product.supplierCity}
          </Link>
        </div>
      </div>

      <div className="space-y-1.5 pt-0.5">
        <div className="flex items-baseline gap-1">
          <span className="text-[17px] font-black text-[var(--supplies-text)] leading-none">₹{product.finalPrice}</span>
          <span className="text-[11px] text-[var(--supplies-text-secondary)]">/ {product.unit}</span>
        </div>

        <div className="flex items-center justify-between text-[11px] text-[var(--supplies-text-secondary)]">
          <span className="font-semibold truncate">
            MOQ: {product.moq} {product.unit}
          </span>
          <span className={Number(product.availableStock) > 0 ? "text-[var(--supplies-stock-success)] font-semibold shrink-0" : "text-red-600 font-semibold shrink-0"}>
            Stock: {product.availableStock}
          </span>
        </div>

        <div className="flex items-center gap-1.5 pt-0.5">
          <Link
            to={`/supplies/product/${product.id}`}
            className="flex-1 text-center px-2 py-1.5 rounded-md border border-[var(--supplies-border)] text-[12px] font-bold text-[var(--supplies-text)] hover:bg-[var(--supplies-cream)] transition whitespace-nowrap"
          >
            View Product
          </Link>
          <button
            type="button"
            disabled={addingId === product.id}
            onClick={() => onOrderAction(product)}
            className="flex-1 px-2 py-1.5 rounded-md bg-[var(--supplies-primary)] text-white text-[12px] font-bold hover:bg-[var(--supplies-primary-hover)] disabled:opacity-50 transition cursor-pointer whitespace-nowrap"
          >
            {isAuthenticated
              ? addingId === product.id
                ? "Adding..."
                : "Add to Cart"
              : "Add to Cart (Login)"}
          </button>
        </div>
      </div>
    </article>
  );
}
