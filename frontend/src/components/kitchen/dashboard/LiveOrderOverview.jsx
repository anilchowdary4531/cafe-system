import { useState } from "react";
import { ArrowRight, Clock3, UtensilsCrossed } from "lucide-react";

const TABS = [
    { id: "LATEST", label: "Latest" },
    { id: "PREPARING", label: "Preparing" },
    { id: "READY", label: "Ready" },
    { id: "URGENT", label: "Urgent" },
    { id: "DELAYED", label: "Delayed" },
];

export default function LiveOrderOverview({ kots = [], getSlaStatus, onViewAllOrders }) {
    const [tab, setTab] = useState("LATEST");

    const filtered = kots.filter((k) => {
        const st = String(k.status || "").toUpperCase();
        if (st === "SERVED" || st === "CANCELLED") return false;
        if (tab === "PREPARING") return st === "PREPARING";
        if (tab === "READY") return st === "READY" || st === "READY_ESTIMATED";
        if (tab === "URGENT") return String(k.priority || "").toUpperCase() === "URGENT";
        if (tab === "DELAYED") {
            if (st === "READY" || st === "READY_ESTIMATED") return false;
            return getSlaStatus(k.createdAt, k.estimatedPrepTimeMinutes).label === "OVERDUE";
        }
        return true;
    }).slice(0, 8);

    return (
        <section
            aria-label="Live Order Overview"
            data-testid="dashboard-live-orders"
            className="w-full space-y-2.5 pb-4 border-b border-slate-200/80"
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h2 className="text-sm font-black text-[#1F2937] flex items-center gap-2">
                        <UtensilsCrossed size={15} className="text-orange-500" aria-hidden="true" />
                        Live Order Monitoring
                    </h2>
                    <p className="text-xs text-[#6B7280]">Compact live queue overview across kitchen tickets</p>
                </div>

                <button
                    type="button"
                    data-testid="live-overview-view-all-btn"
                    onClick={onViewAllOrders}
                    className="inline-flex items-center gap-1 text-xs font-bold text-orange-600 hover:text-orange-700 transition cursor-pointer"
                >
                    <span>View All Orders</span>
                    <ArrowRight size={13} aria-hidden="true" />
                </button>
            </div>

            <div className="flex flex-wrap items-center gap-4">
                {TABS.map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        onClick={() => setTab(t.id)}
                        className={`pb-1 text-xs transition cursor-pointer ${
                            tab === t.id
                                ? "text-orange-600 font-bold border-b-2 border-orange-500"
                                : "text-[#6B7280] font-semibold hover:text-[#1F2937]"
                        }`}
                    >
                        {t.label}
                    </button>
                ))}
            </div>

            {filtered.length === 0 ? (
                <div className="py-3 text-xs text-[#6B7280]">
                    No active orders match this view.
                </div>
            ) : (
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead>
                            <tr className="border-b border-slate-200/80 text-[10px] uppercase tracking-wider text-[#6B7280]">
                                <th className="py-1.5 pr-3 font-bold">KOT #</th>
                                <th className="py-1.5 pr-3 font-bold">Table / Type</th>
                                <th className="py-1.5 pr-3 font-bold">Time</th>
                                <th className="py-1.5 pr-3 font-bold">Status</th>
                                <th className="py-1.5 pr-3 font-bold">Assigned Chef</th>
                                <th className="py-1.5 pr-3 font-bold">Priority</th>
                                <th className="py-1.5 font-bold">SLA</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/70">
                            {filtered.map((kot) => {
                                const sla = getSlaStatus(kot.createdAt, kot.estimatedPrepTimeMinutes);
                                const chefs = [...new Set((kot.items || []).map((i) => i.assignedChefName).filter(Boolean))];
                                const orderType = kot.tableNo ? `Table ${kot.tableNo}` : (kot.order?.orderSource || "Takeaway");
                                const timeLabel = kot.createdAt
                                    ? new Date(kot.createdAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true })
                                    : "-";

                                return (
                                    <tr key={kot.id} className="hover:bg-orange-50/30 transition">
                                        <td className="py-2 pr-3 font-mono font-bold text-[#1F2937]">{kot.kotNo}</td>
                                        <td className="py-2 pr-3 text-[#1F2937]">{orderType}</td>
                                        <td className="py-2 pr-3 text-[#6B7280]">{timeLabel}</td>
                                        <td className="py-2 pr-3">
                                            <span className="text-[11px] font-bold text-[#1F2937]">
                                                {kot.status}
                                            </span>
                                        </td>
                                        <td className="py-2 pr-3 text-[#6B7280] truncate max-w-[140px]">
                                            {chefs.length ? chefs.join(", ") : "Unassigned"}
                                        </td>
                                        <td className="py-2 pr-3">
                                            <span
                                                className={`text-[11px] font-bold ${
                                                    kot.priority === "URGENT"
                                                        ? "text-[#EF4444]"
                                                        : kot.priority === "HIGH"
                                                            ? "text-amber-700"
                                                            : "text-[#6B7280]"
                                                }`}
                                            >
                                                {kot.priority || "NORMAL"}
                                            </span>
                                        </td>
                                        <td className="py-2">
                                            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${sla.badgeClass}`}>
                                                <Clock3 size={10} />
                                                {sla.elapsed}m ({sla.label})
                                            </span>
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
