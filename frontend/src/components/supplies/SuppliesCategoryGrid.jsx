import { Grid, Package } from "lucide-react";

export default function SuppliesCategoryGrid({
  categories = [],
  selectedCategory = "",
  onSelectCategory,
}) {
  return (
    <section aria-label="Wholesale categories" className="py-5 border-b border-[var(--supplies-border)] space-y-3.5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold text-[var(--supplies-text)] tracking-tight">
          Shop by Wholesale Category
        </h2>
        {selectedCategory && (
          <button
            type="button"
            onClick={() => onSelectCategory("")}
            className="text-xs font-bold text-[var(--supplies-primary-hover)] hover:underline"
          >
            View All Categories
          </button>
        )}
      </div>

      <div className="flex items-start gap-5 sm:gap-7 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => onSelectCategory("")}
          className="group flex flex-col items-center gap-2 shrink-0 w-20 text-center cursor-pointer"
        >
          <div
            className={`w-12 h-12 rounded-full flex items-center justify-center transition ${
              selectedCategory === ""
                ? "bg-[var(--supplies-peach)] text-[var(--supplies-muted-orange)]"
                : "bg-[var(--supplies-beige)] text-[var(--supplies-text-secondary)] group-hover:bg-[var(--supplies-peach)]/60"
            }`}
          >
            <Grid size={19} />
          </div>
          <span
            className={`text-xs font-semibold leading-tight ${
              selectedCategory === ""
                ? "text-[var(--supplies-primary-hover)] font-bold"
                : "text-[var(--supplies-text)] group-hover:text-[var(--supplies-primary-hover)]"
            }`}
          >
            All Supplies
          </span>
        </button>

        {categories.map((cat) => {
          const isSelected = String(selectedCategory) === String(cat.id);
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelectCategory(String(cat.id))}
              className="group flex flex-col items-center gap-2 shrink-0 w-24 text-center cursor-pointer"
            >
              <div
                className={`w-12 h-12 rounded-full overflow-hidden flex items-center justify-center transition ${
                  isSelected
                    ? "bg-[var(--supplies-peach)]"
                    : "bg-[var(--supplies-beige)] group-hover:bg-[var(--supplies-peach)]/60"
                }`}
              >
                {cat.imageUrl ? (
                  <img
                    src={cat.imageUrl}
                    alt={cat.name}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Package size={19} className={isSelected ? "text-[var(--supplies-muted-orange)]" : "text-[var(--supplies-text-secondary)]"} />
                )}
              </div>
              <span
                className={`text-xs font-semibold leading-tight line-clamp-2 ${
                  isSelected
                    ? "text-[var(--supplies-primary-hover)] font-bold"
                    : "text-[var(--supplies-text)] group-hover:text-[var(--supplies-primary-hover)]"
                }`}
              >
                {cat.name}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
