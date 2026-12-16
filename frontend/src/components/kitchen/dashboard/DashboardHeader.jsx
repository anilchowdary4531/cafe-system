import { Bell, Calendar, Menu, RefreshCw } from "lucide-react";

const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good Morning";
    if (hour < 17) return "Good Afternoon";
    return "Good Evening";
};

const DATE_RANGES = [
    { id: "today", label: "Today" },
    { id: "yesterday", label: "Yesterday" },
    { id: "last7days", label: "Last 7 Days" },
    { id: "last30days", label: "Last 30 Days" },
];

export default function DashboardHeader({
    chefName = "Senior Chef",
    restaurantName = "Bean House",
    connected = true,
    dateRange = "today",
    onDateRangeChange,
    refreshing = false,
    onRefresh,
    unreadNotificationCount = 0,
    onOpenNotifications,
    onOpenSidebar,
}) {
    const todayFormatted = new Date().toLocaleDateString("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
    });

    return (
        <header className="bg-white px-5 pt-4 pb-3 sm:px-8 shrink-0" data-testid="senior-chef-dashboard-header">
            <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <button
                        type="button"
                        onClick={onOpenSidebar}
                        className="lg:hidden inline-flex items-center justify-center rounded-lg p-1.5 text-[#1F2937] hover:bg-orange-50"
                        aria-label="Open sidebar"
                    >
                        <Menu size={18} />
                    </button>

                    <div className="min-w-0">
                        <div className="flex items-center gap-2.5 flex-wrap">
                            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-[#1F2937]">
                                {getGreeting()}, {chefName}
                            </h1>
                            <span className="text-xs font-bold text-orange-600">
                                {restaurantName === "Restaurant" ? "Bean House" : restaurantName}
                            </span>
                            <span
                                data-testid="dashboard-live-status"
                                className={`text-[10px] font-bold flex items-center gap-1 ${
                                    connected ? "text-[#429B50]" : "text-[#EF4444]"
                                }`}
                            >
                                <span
                                    className={`h-1.5 w-1.5 rounded-full ${
                                        connected ? "bg-[#429B50]" : "bg-[#EF4444]"
                                    }`}
                                />
                                {connected ? "LIVE OPERATIONS" : "RECONNECTING"}
                            </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#6B7280] flex items-center gap-1.5">
                            <Calendar size={12} aria-hidden="true" />
                            <span>{todayFormatted} · Senior Chef Operations & Performance Control</span>
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <div className="inline-flex items-center gap-3" role="group" aria-label="Date range">
                        {DATE_RANGES.map((dr) => (
                            <button
                                key={dr.id}
                                type="button"
                                data-testid={`dashboard-date-range-${dr.id}`}
                                onClick={() => onDateRangeChange && onDateRangeChange(dr.id)}
                                className={`pb-0.5 text-xs transition cursor-pointer ${
                                    dateRange === dr.id
                                        ? "text-orange-600 font-bold border-b-2 border-orange-500"
                                        : "text-[#6B7280] font-medium hover:text-[#1F2937]"
                                }`}
                            >
                                {dr.label}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        data-testid="dashboard-refresh-btn"
                        aria-label="Refresh dashboard"
                        title="Refresh dashboard"
                        onClick={onRefresh}
                        disabled={refreshing}
                        className="inline-flex items-center justify-center rounded-lg p-1.5 min-w-[32px] min-h-[32px] text-[#6B7280] hover:text-orange-600 hover:bg-orange-50 disabled:opacity-50 transition cursor-pointer"
                    >
                        <RefreshCw size={16} className={refreshing ? "animate-spin text-orange-500" : ""} aria-hidden="true" />
                    </button>

                    <button
                        type="button"
                        data-testid="dashboard-notifications-btn"
                        aria-label={
                            unreadNotificationCount > 0
                                ? `Notifications (${unreadNotificationCount} unread)`
                                : "Notifications"
                        }
                        title="Kitchen Notifications"
                        onClick={onOpenNotifications}
                        className="inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 min-w-[32px] min-h-[32px] text-xs font-bold text-[#6B7280] hover:text-orange-600 hover:bg-orange-50 transition cursor-pointer"
                    >
                        <Bell size={16} aria-hidden="true" />
                        {unreadNotificationCount > 0 && (
                            <span className="rounded-full bg-[#EF4444] text-white px-1.5 py-0.2 text-[10px] font-black">
                                {unreadNotificationCount}
                            </span>
                        )}
                    </button>
                </div>
            </div>
        </header>
    );
}
