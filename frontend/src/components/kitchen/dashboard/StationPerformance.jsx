import { AlertTriangle, Layers } from "lucide-react";

export default function StationPerformance({
    stations = [],
    kots = [],
    getSlaStatus,
    onSelectStation,
}) {
    const stationStats = stations.map((st) => {
        const stationKots = kots.filter((k) => Number(k.stationId) === Number(st.id));
        const pending = stationKots.filter((k) => ["PENDING", "ACCEPTED", "PRINTED", "PRINT_FAILED"].includes(k.status)).length;
        const preparing = stationKots.filter((k) => k.status === "PREPARING").length;
        const ready = stationKots.filter((k) => ["READY", "READY_ESTIMATED"].includes(k.status)).length;
        const delayed = stationKots.filter((k) => {
            if (["READY", "READY_ESTIMATED", "SERVED", "CANCELLED"].includes(k.status)) return false;
            return getSlaStatus(k.createdAt, k.estimatedPrepTimeMinutes).label === "OVERDUE";
        }).length;

        const chefSet = new Set();
        stationKots.forEach((k) => {
            (k.items || []).forEach((it) => {
                if (it.assignedChefName) chefSet.add(it.assignedChefName);
            });
        });

        return {
            id: st.id,
            name: st.name,
            active: pending + preparing + ready,
            pending,
            preparing,
            ready,
            delayed,
            assignedChefsCount: chefSet.size,
        };
    });

    return (
        <section
            aria-label="Kitchen Station Performance"
            data-testid="dashboard-station-performance"
            className="w-full space-y-3 pb-4 border-b border-slate-200/80"
        >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
                <div>
                    <h2 className="text-sm font-black text-[#1F2937] flex items-center gap-2">
                        <Layers size={15} className="text-orange-500" aria-hidden="true" />
                        Kitchen Station Overview
                    </h2>
                    <p className="text-xs text-[#6B7280]">
                        Click any station to open Kitchen (KDS) filtered to that station
                    </p>
                </div>
            </div>

            {stationStats.length === 0 ? (
                <div className="py-3 text-xs text-[#6B7280]">
                    No kitchen stations configured yet.
                </div>
            ) : (
                <div className="flex flex-wrap gap-x-8 gap-y-4">
                    {stationStats.map((st) => (
                        <button
                            key={st.id}
                            type="button"
                            data-testid={`station-card-${st.id}`}
                            onClick={() => onSelectStation && onSelectStation(st.id)}
                            className={`text-left py-1.5 pl-3 border-l-2 transition cursor-pointer space-y-1.5 min-w-[220px] ${
                                st.delayed > 0
                                    ? "border-[#EF4444] hover:bg-red-50/30"
                                    : "border-orange-400 hover:border-orange-600"
                            }`}
                        >
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-xs font-black text-[#1F2937] truncate">{st.name}</span>
                                <span className="text-[11px] font-bold text-orange-600 shrink-0">
                                    {st.active} active
                                </span>
                            </div>

                            <div className="flex items-center gap-4 text-[11px]">
                                <div>
                                    <span className="font-black text-[#1F2937]">{st.pending}</span>{" "}
                                    <span className="text-[#6B7280]">Pending</span>
                                </div>
                                <div>
                                    <span className="font-black text-amber-600">{st.preparing}</span>{" "}
                                    <span className="text-[#6B7280]">Prep</span>
                                </div>
                                <div>
                                    <span className="font-black text-[#429B50]">{st.ready}</span>{" "}
                                    <span className="text-[#6B7280]">Ready</span>
                                </div>
                            </div>

                            <div className="flex items-center gap-3 text-[11px] text-[#6B7280]">
                                <span>{st.assignedChefsCount} chef(s) active</span>
                                {st.delayed > 0 ? (
                                    <span className="text-[#EF4444] font-bold flex items-center gap-1">
                                        <AlertTriangle size={11} /> {st.delayed} delayed
                                    </span>
                                ) : (
                                    <span className="text-[#429B50] font-semibold">On schedule</span>
                                )}
                            </div>
                        </button>
                    ))}
                </div>
            )}
        </section>
    );
}
