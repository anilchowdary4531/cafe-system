import { AlertTriangle, Bell, ChefHat, Flame, ShieldAlert, WifiOff } from "lucide-react";

export default function SeniorChefActionCenter({
    unassignedCount = 0,
    delayedKots = [],
    urgentKots = [],
    estimatedReadyKots = [],
    overloadedChefs = [],
    utilizationPercent = 0,
    connected = true,
    onAssignChef,
    onOpenKitchen,
    onOpenNotifications,
}) {
    const alerts = [];

    if (!connected) {
        alerts.push({
            id: "socket-offline",
            severity: "red",
            icon: WifiOff,
            title: "Kitchen Real-Time Connection Lost",
            description: "Socket.IO is reconnecting. Refresh manually if updates stall.",
            actionLabel: "Open Kitchen",
            onAction: onOpenKitchen,
        });
    }

    if (unassignedCount > 0) {
        alerts.push({
            id: "unassigned-items",
            severity: "amber",
            icon: ChefHat,
            title: `${unassignedCount} Unassigned Kitchen Item${unassignedCount > 1 ? "s" : ""}`,
            description: "Items are waiting in the queue for chef dispatch.",
            actionLabel: "Assign Chef",
            onAction: onAssignChef,
        });
    }

    if (delayedKots.length > 0) {
        alerts.push({
            id: "delayed-kots",
            severity: "red",
            icon: AlertTriangle,
            title: `${delayedKots.length} Delayed Ticket${delayedKots.length > 1 ? "s" : ""} Exceeding SLA`,
            description: `Latest: ${delayedKots.slice(0, 3).map((k) => k.kotNo).join(", ")}`,
            actionLabel: "View Order",
            onAction: onOpenKitchen,
        });
    }

    if (urgentKots.length > 0) {
        alerts.push({
            id: "urgent-kots",
            severity: "amber",
            icon: Flame,
            title: `${urgentKots.length} Urgent Priority Ticket${urgentKots.length > 1 ? "s" : ""}`,
            description: `Priority attention needed on ${urgentKots.slice(0, 3).map((k) => k.kotNo).join(", ")}`,
            actionLabel: "Open Kitchen",
            onAction: () => onOpenKitchen("/kitchen?priority=URGENT"),
        });
    }

    if (estimatedReadyKots.length > 0) {
        alerts.push({
            id: "estimated-ready",
            severity: "amber",
            icon: Bell,
            title: `${estimatedReadyKots.length} Ticket${estimatedReadyKots.length > 1 ? "s" : ""} Awaiting Readiness Confirmation`,
            description: "Hands-Free prep timers expired; confirm physical READY status.",
            actionLabel: "Open Kitchen",
            onAction: onOpenKitchen,
        });
    }

    if (overloadedChefs.length > 0 || utilizationPercent >= 85) {
        alerts.push({
            id: "capacity-warning",
            severity: "red",
            icon: ShieldAlert,
            title: overloadedChefs.length > 0
                ? `${overloadedChefs.length} Chef${overloadedChefs.length > 1 ? "s" : ""} Overloaded`
                : `High Kitchen Capacity (${utilizationPercent}%)`,
            description: overloadedChefs.length > 0
                ? `${overloadedChefs.map((c) => c.chefName).join(", ")} at >=80% capacity.`
                : "Overall kitchen slot utilization is nearing maximum capacity.",
            actionLabel: "Review Workload",
            onAction: () => onOpenKitchen("/kitchen?showWorkload=1"),
        });
    }

    return (
        <section
            aria-label="Senior Chef Action Center"
            data-testid="dashboard-action-center"
            className="w-full space-y-2.5"
        >
            <div className="flex items-center justify-between gap-2">
                <div>
                    <h2 className="text-sm font-black text-[#1F2937] flex items-center gap-2">
                        <ShieldAlert size={15} className="text-[#EF4444]" aria-hidden="true" />
                        Senior Chef Action Center
                    </h2>
                    <p className="text-xs text-[#6B7280]">Operational alerts requiring immediate attention</p>
                </div>
                <button
                    type="button"
                    onClick={onOpenNotifications}
                    className="text-xs font-bold text-orange-600 hover:text-orange-700 cursor-pointer"
                >
                    View Notifications
                </button>
            </div>

            {alerts.length === 0 ? (
                <div className="py-2 text-xs font-semibold text-[#429B50]">
                    All kitchen operations are healthy. No urgent alerts or SLA breaches right now.
                </div>
            ) : (
                <div className="space-y-2.5">
                    {alerts.map((al) => {
                        const Icon = al.icon;
                        const isRed = al.severity === "red";
                        return (
                            <div
                                key={al.id}
                                className={`border-l-2 pl-3 py-1 flex flex-wrap items-center justify-between gap-2.5 ${
                                    isRed ? "border-[#EF4444]" : "border-amber-500"
                                }`}
                            >
                                <div className="flex items-start gap-2 min-w-0">
                                    <Icon
                                        size={14}
                                        className={`mt-0.5 shrink-0 ${isRed ? "text-[#EF4444]" : "text-amber-600"}`}
                                        aria-hidden="true"
                                    />
                                    <div className="min-w-0">
                                        <div className="text-xs font-bold text-[#1F2937]">{al.title}</div>
                                        <div className="text-[11px] text-[#6B7280]">{al.description}</div>
                                    </div>
                                </div>

                                <button
                                    type="button"
                                    onClick={al.onAction}
                                    className={`rounded-lg px-2.5 py-1 text-xs font-bold text-white transition cursor-pointer shrink-0 ${
                                        isRed ? "bg-[#EF4444] hover:bg-red-600" : "bg-orange-500 hover:bg-orange-600"
                                    }`}
                                >
                                    {al.actionLabel}
                                </button>
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
