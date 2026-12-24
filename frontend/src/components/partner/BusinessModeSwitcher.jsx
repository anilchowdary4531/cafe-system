import { Building2, Store } from "lucide-react";
import { BUSINESS_MODES, BUSINESS_MODE_META } from "../../utils/partnerAccess";

export default function BusinessModeSwitcher({
  authorizedModes = [],
  activeMode = BUSINESS_MODES.WHOLESALE_SUPPLIER,
  onSelectMode,
  compact = false,
}) {
  if (!Array.isArray(authorizedModes) || authorizedModes.length === 0) {
    return null;
  }

  return (
    <div
      role="group"
      aria-label="Business mode switcher"
      className={
        compact
          ? "inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700"
          : "grid gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700"
      }
      style={!compact ? { gridTemplateColumns: `repeat(${authorizedModes.length}, minmax(0, 1fr))` } : undefined}
    >
      {authorizedModes.map((modeId) => {
        const meta = BUSINESS_MODE_META[modeId];
        if (!meta) return null;
        const isActive = activeMode === modeId;
        const Icon = modeId === BUSINESS_MODES.RETAIL_SHOP ? Store : Building2;

        return (
          <button
            key={modeId}
            type="button"
            onClick={() => onSelectMode && onSelectMode(modeId)}
            aria-pressed={isActive}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
              isActive
                ? "bg-orange-500 text-white shadow-xs"
                : "text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700/60"
            }`}
          >
            <Icon size={14} />
            <span>{compact ? meta.shortLabel : meta.label}</span>
          </button>
        );
      })}
    </div>
  );
}
