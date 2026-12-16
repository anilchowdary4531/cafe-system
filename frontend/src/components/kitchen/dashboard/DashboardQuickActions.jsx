import { Bell, ChefHat, History, Layers, UtensilsCrossed, Zap } from "lucide-react";

export default function DashboardQuickActions({ onNavigate }) {
    const actions = [
        { id: "open-kds", label: "Open Kitchen KDS", icon: Zap, path: "/kitchen", primary: true },
        { id: "all-orders", label: "View All Orders", icon: UtensilsCrossed, path: "/kitchen" },
        { id: "chef-workload", label: "View Chef Workload", icon: ChefHat, path: "/kitchen?showWorkload=1" },
        { id: "stations", label: "Manage Kitchen Stations", icon: Layers, path: "/kitchen?showWorkload=1" },
        { id: "history", label: "View Kitchen History", icon: History, path: "/kitchen/history" },
        { id: "notifications", label: "Open Notifications", icon: Bell, path: "/kitchen/notifications" },
    ];

    return (
        <section
            aria-label="Quick Actions"
            data-testid="dashboard-quick-actions"
            className="flex flex-wrap items-center gap-x-5 gap-y-2 pb-4 border-b border-slate-200/80"
        >
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">Quick Actions</span>
            {actions.map((act) => {
                const Icon = act.icon;
                return (
                    <button
                        key={act.id}
                        type="button"
                        data-testid={`quick-action-${act.id}`}
                        onClick={() => onNavigate && onNavigate(act.path)}
                        className={`inline-flex items-center gap-1.5 text-xs transition cursor-pointer ${
                            act.primary
                                ? "rounded-lg bg-orange-500 px-3 py-1.5 font-bold text-white hover:bg-orange-600"
                                : "py-1 font-semibold text-[#4B5563] hover:text-orange-600"
                        }`}
                    >
                        <Icon size={14} className={act.primary ? "text-white" : "text-orange-500"} aria-hidden="true" />
                        <span>{act.label}</span>
                    </button>
                );
            })}
        </section>
    );
}
