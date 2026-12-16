import { AlertCircle, ChefHat, Flame, UserPlus } from "lucide-react";

export default function ChefWorkforcePanel({
    chefs = [],
    stations = [],
    kots = [],
    historyItems = [],
    onOpenAssignDrawer,
    onSelectChefKds,
}) {
    const stationNameById = new Map(stations.map((s) => [Number(s.id), s.name]));

    // Derive completed count & urgent item count per chef from real fetched data
    const completedByChef = new Map();
    for (const hi of historyItems) {
        const cid = Number(hi.assignedChefId || 0);
        if (cid) completedByChef.set(cid, (completedByChef.get(cid) || 0) + 1);
    }

    const urgentByChef = new Map();
    const stationByChef = new Map();
    for (const kot of kots) {
        const isUrgent = String(kot.priority || "").toUpperCase() === "URGENT";
        for (const it of kot.items || []) {
            const cid = Number(it.assignedChefId || 0);
            if (!cid) continue;
            if (isUrgent && !["SERVED", "CANCELLED"].includes(String(it.status || "").toUpperCase())) {
                urgentByChef.set(cid, (urgentByChef.get(cid) || 0) + 1);
            }
            if (!stationByChef.has(cid) && kot.stationName) {
                stationByChef.set(cid, kot.stationName);
            }
        }
    }

    return (
        <section
            aria-label="Chef Workforce Management"
            data-testid="dashboard-chef-workforce"
            className="w-full space-y-3 pb-4 border-b border-slate-200/80"
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h2 className="text-sm font-black text-[#1F2937] flex items-center gap-2">
                        <ChefHat size={15} className="text-orange-500" aria-hidden="true" />
                        Chef Workforce Management
                    </h2>
                    <p className="text-xs text-[#6B7280]">
                        Live workload, capacity utilization, and station distribution across active chefs
                    </p>
                </div>

                {onOpenAssignDrawer && (
                    <button
                        type="button"
                        data-testid="workforce-assign-btn"
                        onClick={onOpenAssignDrawer}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white px-3 py-1.5 text-xs font-bold transition cursor-pointer"
                    >
                        <UserPlus size={14} aria-hidden="true" />
                        Assign Work
                    </button>
                )}
            </div>

            {chefs.length === 0 ? (
                <div className="py-3 text-xs text-[#6B7280]">
                    No active chefs found for this restaurant.
                </div>
            ) : (
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead>
                            <tr className="border-b border-slate-200/80 text-[10px] uppercase tracking-wider text-[#6B7280]">
                                <th className="py-1.5 pr-4 font-bold">Chef</th>
                                <th className="py-1.5 pr-4 font-bold">Status</th>
                                <th className="py-1.5 pr-4 font-bold">Active</th>
                                <th className="py-1.5 pr-4 font-bold">Prep</th>
                                <th className="py-1.5 pr-4 font-bold">Ready</th>
                                <th className="py-1.5 pr-4 font-bold">Done</th>
                                <th className="py-1.5 font-bold min-w-[140px]">Workload</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/70">
                            {chefs.map((chef) => {
                                const cap = Math.max(1, Number(chef.capacity || 10));
                                const assigned = Number(chef.assigned || 0);
                                const utilPct = Math.min(100, Math.round((assigned / cap) * 100));
                                const isOverloaded = utilPct >= 80;
                                const isIdle = assigned === 0;
                                const isUnderutilized = assigned > 0 && utilPct < 30;
                                const urgentCount = urgentByChef.get(Number(chef.chefId)) || 0;
                                const completedCount = completedByChef.get(Number(chef.chefId)) || 0;
                                const stationLabel =
                                    stationNameById.get(Number(chef.assignedStationId)) ||
                                    stationByChef.get(Number(chef.chefId)) ||
                                    "All Stations";

                                return (
                                    <tr key={chef.chefId} className="hover:bg-orange-50/30 transition">
                                        <td className="py-2 pr-4">
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <span className="h-7 w-7 rounded-full bg-orange-50 text-orange-700 flex items-center justify-center text-[11px] font-black shrink-0">
                                                    {String(chef.chefName || "C").charAt(0).toUpperCase()}
                                                </span>
                                                <div className="min-w-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => onSelectChefKds && onSelectChefKds(chef.chefId)}
                                                        className="text-xs font-bold text-[#1F2937] hover:text-orange-600 truncate block cursor-pointer"
                                                    >
                                                        {chef.chefName}
                                                    </button>
                                                    <div className="text-[11px] text-[#6B7280] truncate">
                                                        {chef.designation || "Chef"} · {stationLabel}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="py-2 pr-4">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {isOverloaded && (
                                                    <span className="text-[#EF4444] text-[11px] font-bold flex items-center gap-1">
                                                        <AlertCircle size={11} /> Overloaded
                                                    </span>
                                                )}
                                                {isIdle && (
                                                    <span className="text-[#6B7280] text-[11px] font-medium">
                                                        No Assigned Work
                                                    </span>
                                                )}
                                                {isUnderutilized && (
                                                    <span className="text-orange-600 text-[11px] font-semibold">
                                                        Underutilized
                                                    </span>
                                                )}
                                                {!isOverloaded && !isIdle && !isUnderutilized && (
                                                    <span className="text-[#429B50] text-[11px] font-semibold">
                                                        Balanced
                                                    </span>
                                                )}
                                                {urgentCount > 0 && (
                                                    <span className="text-amber-700 text-[11px] font-bold flex items-center gap-0.5">
                                                        <Flame size={10} /> {urgentCount} Urgent
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="py-2 pr-4 font-black text-[#1F2937]">{assigned}</td>
                                        <td className="py-2 pr-4 font-black text-amber-600">{chef.preparing || 0}</td>
                                        <td className="py-2 pr-4 font-black text-[#429B50]">{chef.ready || 0}</td>
                                        <td className="py-2 pr-4 font-black text-orange-600">{completedCount}</td>
                                        <td className="py-2">
                                            <div className="flex items-center gap-2">
                                                <div className="h-1.5 flex-1 rounded-full bg-slate-100 overflow-hidden">
                                                    <div
                                                        className={`h-full rounded-full transition-all ${
                                                            isOverloaded
                                                                ? "bg-[#EF4444]"
                                                                : utilPct >= 50
                                                                    ? "bg-orange-500"
                                                                    : "bg-[#429B50]"
                                                        }`}
                                                        style={{ width: `${utilPct}%` }}
                                                    />
                                                </div>
                                                <span className="text-[11px] font-bold text-[#1F2937] shrink-0">
                                                    {assigned}/{cap} ({utilPct}%)
                                                </span>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}
