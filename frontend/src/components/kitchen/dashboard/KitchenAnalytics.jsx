import { BarChart3 } from "lucide-react";

export default function KitchenAnalytics({
    historySummary,
    kots = [],
    chefs = [],
    stations = [],
}) {
    const completedItems = Number(historySummary?.completedItems || 0);
    const avgPrep = Number(historySummary?.avgPrepTimeMinutes || 0);
    const overdueCompletions = Number(historySummary?.overdueCompletions || 0);
    const onTimePercent = completedItems > 0
        ? Math.max(0, Math.round(((completedItems - overdueCompletions) / completedItems) * 100))
        : null;
    const delayedPercent = completedItems > 0
        ? Math.min(100, Math.round((overdueCompletions / completedItems) * 100))
        : null;

    // Status distribution across live KOTs
    const statusBuckets = [
        { label: "New / Pending", count: kots.filter((k) => ["PENDING", "ACCEPTED", "PRINTED", "PRINT_FAILED"].includes(k.status)).length, color: "bg-orange-500" },
        { label: "Preparing", count: kots.filter((k) => k.status === "PREPARING").length, color: "bg-amber-500" },
        { label: "Ready", count: kots.filter((k) => ["READY", "READY_ESTIMATED"].includes(k.status)).length, color: "bg-[#429B50]" },
        { label: "Served", count: kots.filter((k) => k.status === "SERVED").length, color: "bg-slate-400" },
    ];
    const maxStatus = Math.max(1, ...statusBuckets.map((b) => b.count));

    // Station workload distribution
    const stationBars = stations.map((st) => ({
        name: st.name,
        count: kots.filter((k) => Number(k.stationId) === Number(st.id)).length,
    }));
    const maxStation = Math.max(1, ...stationBars.map((s) => s.count));

    // Chef workload distribution
    const maxChefAssigned = Math.max(1, ...chefs.map((c) => Number(c.assigned || 0)));

    // Hourly order volume from real KOT timestamps
    const hourlyMap = new Map();
    for (const k of kots) {
        if (!k.createdAt) continue;
        const dt = new Date(k.createdAt);
        if (Number.isNaN(dt.getTime())) continue;
        const hr = dt.getHours();
        hourlyMap.set(hr, (hourlyMap.get(hr) || 0) + 1);
    }
    const hourlyEntries = [...hourlyMap.entries()].sort((a, b) => a[0] - b[0]);
    const maxHourly = Math.max(1, ...hourlyEntries.map(([, c]) => c));

    return (
        <section
            aria-label="Kitchen Performance Analytics"
            data-testid="dashboard-analytics"
            className="w-full space-y-4"
        >
            <div>
                <h2 className="text-sm font-black text-[#1F2937] flex items-center gap-2">
                    <BarChart3 size={15} className="text-orange-500" aria-hidden="true" />
                    Kitchen Performance Analytics
                </h2>
                <p className="text-xs text-[#6B7280]">
                    Real-time preparation, SLA, station, and chef workload analytics
                </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
                <div>
                    <div className="text-[11px] font-semibold text-[#6B7280]">Completed in Period</div>
                    <div className="text-xl font-black text-[#1F2937] mt-0.5">{completedItems}</div>
                </div>
                <div>
                    <div className="text-[11px] font-semibold text-[#6B7280]">Avg Prep Time</div>
                    <div className="text-xl font-black text-[#1F2937] mt-0.5">{avgPrep}m</div>
                </div>
                <div>
                    <div className="text-[11px] font-semibold text-[#6B7280]">On-Time Completion</div>
                    <div className="text-xl font-black text-[#429B50] mt-0.5">
                        {onTimePercent !== null ? `${onTimePercent}%` : "N/A"}
                    </div>
                </div>
                <div>
                    <div className="text-[11px] font-semibold text-[#6B7280]">Delayed Rate</div>
                    <div className="text-xl font-black text-[#EF4444] mt-0.5">
                        {delayedPercent !== null ? `${delayedPercent}%` : "N/A"}
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
                {/* Order Status Distribution */}
                <div className="space-y-2">
                    <div className="text-xs font-bold text-[#1F2937]">Order Status Distribution</div>
                    <div className="space-y-1.5">
                        {statusBuckets.map((b) => (
                            <div key={b.label} className="space-y-1">
                                <div className="flex justify-between text-[11px]">
                                    <span className="text-[#6B7280]">{b.label}</span>
                                    <span className="font-bold text-[#1F2937]">{b.count}</span>
                                </div>
                                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                    <div className={`h-full rounded-full ${b.color}`} style={{ width: `${(b.count / maxStatus) * 100}%` }} />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Station Workload Distribution */}
                <div className="space-y-2">
                    <div className="text-xs font-bold text-[#1F2937]">Station Workload Distribution</div>
                    {stationBars.length === 0 ? (
                        <div className="text-xs text-[#6B7280] py-2">No station data available.</div>
                    ) : (
                        <div className="space-y-1.5">
                            {stationBars.map((s) => (
                                <div key={s.name} className="space-y-1">
                                    <div className="flex justify-between text-[11px]">
                                        <span className="text-[#6B7280] truncate">{s.name}</span>
                                        <span className="font-bold text-[#1F2937]">{s.count}</span>
                                    </div>
                                    <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                        <div className="h-full rounded-full bg-orange-500" style={{ width: `${(s.count / maxStation) * 100}%` }} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Chef Workload Distribution */}
                <div className="space-y-2">
                    <div className="text-xs font-bold text-[#1F2937]">Chef Workload Distribution</div>
                    {chefs.length === 0 ? (
                        <div className="text-xs text-[#6B7280] py-2">No active chefs on roster.</div>
                    ) : (
                        <div className="space-y-1.5">
                            {chefs.slice(0, 6).map((c) => (
                                <div key={c.chefId} className="space-y-1">
                                    <div className="flex justify-between text-[11px]">
                                        <span className="text-[#6B7280] truncate">{c.chefName}</span>
                                        <span className="font-bold text-[#1F2937]">{c.assigned || 0} items</span>
                                    </div>
                                    <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                        <div className="h-full rounded-full bg-orange-400" style={{ width: `${((c.assigned || 0) / maxChefAssigned) * 100}%` }} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Hourly Order Volume */}
                <div className="space-y-2">
                    <div className="text-xs font-bold text-[#1F2937]">Hourly Order Volume</div>
                    {hourlyEntries.length === 0 ? (
                        <div className="text-xs text-[#6B7280] py-2">No order timestamps in current view.</div>
                    ) : (
                        <div className="flex items-end gap-2 h-24 pt-2">
                            {hourlyEntries.map(([hr, count]) => {
                                const label = `${hr % 12 || 12}${hr < 12 ? "a" : "p"}`;
                                const heightPct = Math.max(12, Math.round((count / maxHourly) * 100));
                                return (
                                    <div key={hr} className="flex-1 flex flex-col items-center gap-1 min-w-[24px]">
                                        <span className="text-[10px] font-bold text-[#1F2937]">{count}</span>
                                        <div className="w-full bg-slate-100 rounded-t-md h-14 flex items-end overflow-hidden">
                                            <div className="w-full bg-[#429B50] rounded-t-md" style={{ height: `${heightPct}%` }} />
                                        </div>
                                        <span className="text-[10px] text-[#6B7280]">{label}</span>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
