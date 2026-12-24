import { LogOut, X } from "lucide-react";
import BrandLogo from "../BrandLogo";
import BusinessModeSwitcher from "./BusinessModeSwitcher";
import PartnerNavigation from "./PartnerNavigation";
import { BUSINESS_MODE_META, BUSINESS_MODES } from "../../utils/partnerAccess";

export default function PartnerSidebar({
  open,
  onClose,
  navTabs = [],
  activeTab,
  onSelectTab,
  onLockedTabClick,
  accountName,
  accountStatus,
  isAccountActive,
  onLogout,
  authorizedModes = [],
  activeMode = BUSINESS_MODES.WHOLESALE_SUPPLIER,
  onSelectMode,
}) {
  if (!open) return null;

  const modeSubtitle = BUSINESS_MODE_META[activeMode]?.subtitle || "SUPPLY";

  return (
    <div className="fixed inset-0 z-50 flex">
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-2xs transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        aria-label="Supply navigation sidebar"
        className="relative z-10 w-64 sm:w-72 h-full bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800 shadow-2xl p-4 flex flex-col justify-between animate-in slide-in-from-left duration-200"
      >
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-200/80 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <BrandLogo className="h-8 w-8" title="Tiffzy logo" />
              <div>
                <h1 className="text-xl font-black tracking-tight text-orange-500 leading-none">
                  Tiffzy
                </h1>
                <span className="text-slate-900 dark:text-slate-100 text-[10px] font-extrabold uppercase tracking-wider block mt-0.5">
                  {modeSubtitle}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl p-2 transition cursor-pointer"
              title="Close navigation menu"
            >
              <X size={18} />
            </button>
          </div>

          {authorizedModes.length > 0 && (
            <div className="mb-3">
              <BusinessModeSwitcher
                authorizedModes={authorizedModes}
                activeMode={activeMode}
                onSelectMode={onSelectMode}
              />
            </div>
          )}

          <PartnerNavigation
            navTabs={navTabs}
            activeTab={activeTab}
            onSelectTab={onSelectTab}
            onLockedTabClick={onLockedTabClick}
          />
        </div>

        <div className="border-t border-slate-200/80 dark:border-slate-800 pt-3 mt-auto space-y-2">
          <div className="flex items-center justify-between px-1">
            <div className="truncate pr-2">
              <p className="font-bold text-xs truncate text-slate-900 dark:text-slate-100">
                {accountName || "Supplier Account"}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                Status:{" "}
                <span className={`font-bold ${isAccountActive ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600"}`}>
                  {accountStatus || "PENDING"}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <LogOut size={14} />
            <span>Logout</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
