import {
    AlertTriangle,
    CheckCircle2,
    ChefHat,
    Clock3,
    Flame,
    Gauge,
    ShieldCheck,
    Timer,
    UserCheck,
    UtensilsCrossed,
} from "lucide-react";

export default function KitchenKpiCards({ kpis, onNavigateKds }) {
    const cards = [
        {
            id: "total-orders",
            label: "Total Orders Today",
            value: kpis.totalOrdersToday,
            subtext: `${kpis.completedToday} completed in period`,
            icon: UtensilsCrossed,
            iconBg: "bg-slate-100 text-[#1F2937]",
            onClick: () => onNavigateKds("/kitchen"),
        },
        {
            id: "new-orders",
            label: "New Orders",
            value: kpis.newOrders,
            subtext: `${kpis.pendingItemsCount} pending items`,
            icon: Clock3,
            iconBg: "bg-orange-50 text-orange-600",
            onClick: () => onNavigateKds("/kitchen?status=PENDING"),
        },
        {
            id: "preparing-orders",
            label: "Preparing Orders",
            value: kpis.preparingOrders,
            subtext: "Active on kitchen line",
            icon: Flame,
            iconBg: "bg-amber-50 text-amber-600",
            onClick: () => onNavigateKds("/kitchen?status=PREPARING"),
        },
        {
            id: "ready-orders",
            label: "Ready Orders",
            value: kpis.readyOrders,
            subtext: "Awaiting service pickup",
            icon: CheckCircle2,
            iconBg: "bg-[#429B50]/12 text-[#429B50]",
            onClick: () => onNavigateKds("/kitchen?status=READY"),
        },
        {
            id: "delayed-orders",
            label: "Delayed Orders",
            value: kpis.delayedOrders,
            subtext: kpis.delayedOrders > 0 ? "SLA threshold exceeded" : "All tickets on track",
            icon: AlertTriangle,
            iconBg: "bg-[#EF4444]/12 text-[#EF4444]",
            highlight: kpis.delayedOrders > 0 ? "border-[#EF4444]/40 bg-red-50/40" : "",
            valueColor: kpis.delayedOrders > 0 ? "text-[#EF4444]" : "text-[#1F2937]",
            onClick: () => onNavigateKds("/kitchen"),
        },
        {
            id: "unassigned-orders",
            label: "Unassigned Orders",
            value: kpis.unassignedItems,
            subtext: kpis.unassignedItems > 0 ? "Needs chef dispatch" : "All items assigned",
            icon: UserCheck,
            iconBg: "bg-amber-50 text-amber-600",
            highlight: kpis.unassignedItems > 0 ? "border-amber-300 bg-amber-50/40" : "",
            onClick: () => onNavigateKds("/kitchen?chef=UNASSIGNED"),
        },
        {
            id: "active-chefs",
            label: "Active Chefs",
            value: kpis.activeChefs,
            subtext: `${kpis.totalChefs} chefs on roster`,
            icon: ChefHat,
            iconBg: "bg-orange-50 text-orange-600",
            onClick: () => onNavigateKds("/kitchen?showWorkload=1"),
        },
        {
            id: "kitchen-capacity",
            label: "Kitchen Capacity",
            value: `${kpis.utilizationPercent}%`,
            subtext: `${kpis.totalAssignedItems}/${kpis.totalCapacity} active slots`,
            icon: Gauge,
            iconBg: "bg-purple-50 text-purple-600",
            onClick: () => onNavigateKds("/kitchen?showWorkload=1"),
        },
        {
            id: "sla-compliance",
            label: "SLA Compliance",
            value: kpis.slaCompliancePercent !== null ? `${kpis.slaCompliancePercent}%` : "N/A",
            subtext: kpis.slaSampleSize > 0 ? `${kpis.onTimeCompletions}/${kpis.slaSampleSize} on-time` : "No completed data yet",
            icon: ShieldCheck,
            iconBg: "bg-emerald-50 text-[#429B50]",
            onClick: () => onNavigateKds("/kitchen/history"),
        },
        {
            id: "avg-prep-time",
            label: "Average Preparation Time",
            value: kpis.avgPrepTimeMinutes > 0 ? `${kpis.avgPrepTimeMinutes}m` : "0m",
            subtext: "Based on completed items",
            icon: Timer,
            iconBg: "bg-orange-50 text-orange-600",
            onClick: () => onNavigateKds("/kitchen/history"),
        },
    ];

    const firstRow = cards.slice(0, 5);
    const secondRow = cards.slice(5);

    const renderMetricRow = (rowCards, isSecondRow = false) => (
        <div
            className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-y-4 lg:gap-y-0 lg:divide-x lg:divide-slate-200/70 ${
                isSecondRow ? "pt-3.5 border-t border-slate-200/80" : ""
            }`}
        >
            {rowCards.map((card, idx) => {
                const Icon = card.icon;
                return (
                    <button
                        key={card.id}
                        type="button"
                        data-testid={`kpi-card-${card.id}`}
                        onClick={card.onClick}
                        className={`group text-left py-1 transition cursor-pointer flex flex-col justify-between gap-1 border-l-2 border-transparent hover:border-orange-500 pl-2.5 pr-3 ${
                            idx === 0 ? "lg:pl-2" : "lg:pl-4"
                        }`}
                    >
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#6B7280] group-hover:text-orange-600 transition">
                            <Icon size={13} className="text-orange-500 shrink-0" aria-hidden="true" />
                            <span className="truncate">{card.label}</span>
                        </div>
                        <div className={`text-2xl font-black leading-tight ${card.valueColor || "text-[#1F2937]"}`}>
                            {card.value}
                        </div>
                        <div className="text-[11px] text-[#6B7280] truncate">
                            {card.subtext}
                        </div>
                    </button>
                );
            })}
        </div>
    );

    return (
        <section
            aria-label="Kitchen Performance KPIs"
            data-testid="dashboard-kpi-grid"
            className="space-y-3.5 pb-4 border-b border-slate-200/80"
        >
            {renderMetricRow(firstRow, false)}
            {renderMetricRow(secondRow, true)}
        </section>
    );
}
