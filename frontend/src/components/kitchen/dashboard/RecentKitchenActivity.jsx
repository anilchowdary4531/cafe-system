import { Activity } from "lucide-react";

export default function RecentKitchenActivity({ kots = [], historyItems = [] }) {
    const events = [];

    for (const k of kots) {
        if (k.createdAt) {
            events.push({
                id: `kot-created-${k.id}`,
                ts: new Date(k.createdAt).getTime(),
                title: `${k.kotNo} received`,
                meta: `${k.stationName || "Main Kitchen"} · ${k.tableNo ? `Table ${k.tableNo}` : "Takeaway"}`,
                actor: k.waiterName || "POS",
            });
        }
        for (const ev of k.order?.statusEvents || []) {
            events.push({
                id: `ev-${k.id}-${ev.id}`,
                ts: new Date(ev.createdAt).getTime(),
                title: `${k.kotNo} moved to ${ev.status}`,
                meta: ev.notes || k.stationName || "Kitchen",
                actor: ev.changedByName || ev.source || "System",
            });
        }
    }

    for (const h of historyItems.slice(0, 10)) {
        const ts = h.readyAt || h.completedAt || h.createdAt;
        if (ts) {
            events.push({
                id: `hist-${h.id}`,
                ts: new Date(ts).getTime(),
                title: `${h.kotNumber || h.kotNo || "KOT"} · ${h.itemName || h.name} (${h.status})`,
                meta: h.completedTime || "",
                actor: h.assignedChefName || "Chef",
            });
        }
    }

    const sorted = events
        .filter((e) => Number.isFinite(e.ts))
        .sort((a, b) => b.ts - a.ts)
        .slice(0, 10);

    return (
        <section
            aria-label="Recent Kitchen Activity"
            data-testid="dashboard-recent-activity"
            className="w-full space-y-2.5"
        >
            <div>
                <h2 className="text-sm font-black text-[#1F2937] flex items-center gap-2">
                    <Activity size={15} className="text-[#429B50]" aria-hidden="true" />
                    Recent Kitchen Activity
                </h2>
                <p className="text-xs text-[#6B7280]">Latest ticket, assignment, and preparation events</p>
            </div>

            {sorted.length === 0 ? (
                <div className="py-2 text-xs text-[#6B7280]">
                    No recent kitchen activity recorded yet.
                </div>
            ) : (
                <ul className="space-y-2">
                    {sorted.map((ev) => (
                        <li key={ev.id} className="py-1 flex items-start justify-between gap-2 text-xs">
                            <div className="min-w-0">
                                <div className="font-semibold text-[#1F2937] truncate">{ev.title}</div>
                                <div className="text-[11px] text-[#6B7280] truncate">
                                    {ev.actor}{ev.meta ? ` · ${ev.meta}` : ""}
                                </div>
                            </div>
                            <span className="text-[10px] font-semibold text-[#6B7280] shrink-0">
                                {new Date(ev.ts).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true })}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
