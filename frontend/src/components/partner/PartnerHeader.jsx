import { Bell, LogOut, Menu, X } from "lucide-react";
import BrandLogo from "../BrandLogo";
import BusinessModeSwitcher from "./BusinessModeSwitcher";

export default function PartnerHeader({
  sidebarOpen,
  onToggleSidebar,
  statusLabel,
  isAccountActive,
  unreadNotifCount = 0,
  onOpenNotifications,
  onLogout,
  authorizedModes = [],
  activeMode,
  onSelectMode,
}) {
  return (
    <header className="sticky top-0 z-40 px-4 sm:px-6 py-3 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs">
      <div className="w-full flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onToggleSidebar}
            className="flex h-10 w-10 items-center justify-center rounded-2xl bg-orange-500 hover:bg-orange-600 text-white shadow-md transition active:scale-95 cursor-pointer shrink-0"
            title="Toggle navigation menu"
            aria-label="Toggle navigation menu"
          >
            {sidebarOpen ? <X size={22} className="text-white" /> : <Menu size={22} className="text-white stroke-[2.5]" />}
          </button>

          <div className="flex items-center gap-2.5">
            <BrandLogo className="h-7 w-7 shrink-0 object-contain" title="Brand logo" variant="primary" />
            <div>
              <h1 className="text-xl font-black tracking-tight text-orange-500 flex items-center gap-2">
                Tiffzy
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium hidden sm:block">
                Status:{" "}
                <span className={`font-bold ${isAccountActive ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
                  {statusLabel || "PENDING VERIFICATION"}
                </span>
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden md:block">
            <BusinessModeSwitcher
              authorizedModes={authorizedModes}
              activeMode={activeMode}
              onSelectMode={onSelectMode}
              compact
            />
          </div>

          <button
            type="button"
            onClick={onOpenNotifications}
            className="relative flex h-10 w-10 items-center justify-center rounded-2xl bg-orange-50 hover:bg-orange-100 text-orange-600 dark:bg-orange-950/40 dark:hover:bg-orange-900/50 dark:text-orange-400 border border-orange-200/80 dark:border-orange-800/60 shadow-2xs transition active:scale-95 cursor-pointer"
            title="Notifications"
            aria-label="Notifications"
          >
            <Bell size={20} className="stroke-[2.2]" />
            {unreadNotifCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-5 min-w-[20px] px-1.5 items-center justify-center rounded-full bg-red-600 text-[10px] font-black text-white border-2 border-white dark:border-slate-900 shadow-xs animate-pulse">
                {unreadNotifCount > 99 ? "99+" : unreadNotifCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <LogOut size={14} />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </div>
    </header>
  );
}
