import { Lock } from "lucide-react";

export default function PartnerNavigation({
  navTabs = [],
  activeTab,
  onSelectTab,
  onLockedTabClick,
}) {
  return (
    <nav className="space-y-1 overflow-y-auto flex-1 pr-1">
      {navTabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              if (tab.locked) {
                if (onLockedTabClick) onLockedTabClick(tab);
                return;
              }
              if (onSelectTab) onSelectTab(tab.id);
            }}
            className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl transition text-sm font-medium cursor-pointer ${
              tab.locked
                ? "opacity-50 cursor-not-allowed text-slate-400 dark:text-slate-600"
                : isActive
                ? "bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 font-bold border-l-4 border-orange-500 shadow-2xs"
                : "text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            <div className="flex items-center gap-3">
              <Icon size={18} className={isActive ? "text-orange-500" : "text-slate-500 dark:text-slate-400"} />
              <span>{tab.label}</span>
            </div>
            {tab.locked ? (
              <Lock size={13} className="text-slate-400" />
            ) : tab.count !== undefined ? (
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  isActive
                    ? "bg-orange-500 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                }`}
              >
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
