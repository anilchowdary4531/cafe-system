import { useState } from "react";
import {
    ChefHat,
    LayoutDashboard,
    ClipboardList,
    CalendarCheck,
    Grid3X3,
    Package,
    Settings,
    LogOut,
    Menu,
    X,
} from "lucide-react";

const SIDEBAR_COLLAPSE_STORAGE_KEY = "kds_sidebar_collapsed";

const readInitialCollapsed = () => {
    try {
        return localStorage.getItem(SIDEBAR_COLLAPSE_STORAGE_KEY) === "true";
    } catch {
        return false;
    }
};

const DEFAULT_SIDEBAR_ITEMS = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, path: "/kitchen/dashboard" },
    { id: "orders", label: "Orders", icon: ClipboardList, path: "/kitchen/orders" },
    { id: "kitchen", label: "Kitchen (KDS)", icon: ChefHat, path: "/kitchen" },
    { id: "reservations", label: "Reservations", icon: CalendarCheck, path: "/kitchen/reservations" },
    { id: "tables", label: "Tables", icon: Grid3X3, path: "/kitchen/tables" },
    { id: "inventory", label: "Inventory", icon: Package, path: "/kitchen/inventory" },
    { id: "settings", label: "Settings", icon: Settings, path: "/kitchen/settings" },
];

/**
 * Fixed left vertical navigation sidebar for the Senior Chef Command Center (KDS & Dashboard).
 */
export default function KdsSidebar({
    restaurantName = "Bean House",
    user = null,
    activeItem = "kitchen",
    isOpen = false,
    onClose,
    onNavigate,
    onOpenProfile,
    onLogout,
}) {
    const displayRestaurant = restaurantName === "Restaurant" ? "Bean House" : restaurantName;
    const [isCollapsed, setIsCollapsed] = useState(readInitialCollapsed);

    const toggleCollapsed = () => {
        setIsCollapsed((prev) => {
            const next = !prev;
            try {
                localStorage.setItem(SIDEBAR_COLLAPSE_STORAGE_KEY, String(next));
            } catch {
                // ignore storage errors
            }
            return next;
        });
    };

    return (
        <>
            {isOpen && (
                <div
                    className="fixed inset-0 z-40 bg-black/30 lg:hidden"
                    onClick={onClose}
                    aria-hidden="true"
                />
            )}

            <aside
                aria-label="Primary Kitchen Sidebar"
                data-testid="kds-left-sidebar"
                data-collapsed={isCollapsed ? "true" : "false"}
                className={`fixed inset-y-0 left-0 z-50 ${
                    isCollapsed ? "w-[72px]" : "w-[224px]"
                } shrink-0 bg-white border-r border-[#E5E7EB] flex flex-col justify-between transition-all duration-200 lg:static lg:translate-x-0 ${
                    isOpen ? "translate-x-0" : "-translate-x-full"
                }`}
            >
                <div className="flex flex-col min-h-0 flex-1">
                    <div
                        className={`flex border-b border-[#E5E7EB] ${
                            isCollapsed
                                ? "flex-col items-center gap-2 px-2 py-3"
                                : "items-center justify-between gap-2 px-4 py-3.5"
                        }`}
                    >
                        <div className={`flex items-center gap-2.5 min-w-0 ${isCollapsed ? "justify-center" : ""}`}>
                            <div
                                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-500 border border-orange-200"
                                title={isCollapsed ? `${displayRestaurant} · Kitchen KDS` : undefined}
                            >
                                <ChefHat size={20} />
                            </div>
                            {!isCollapsed && (
                                <div className="min-w-0">
                                    <div className="text-sm font-black tracking-tight text-[#1F2937] truncate">
                                        {displayRestaurant}
                                    </div>
                                    <div className="text-[10px] font-semibold text-[#6B7280] uppercase tracking-wider">
                                        Kitchen KDS
                                    </div>
                                </div>
                            )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                            <button
                                type="button"
                                data-testid="kds-sidebar-collapse-toggle"
                                onClick={toggleCollapsed}
                                aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                                aria-expanded={!isCollapsed}
                                title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                                className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F7F8FA] hover:text-[#1F2937] transition cursor-pointer"
                            >
                                <Menu size={16} aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                onClick={onClose}
                                className="lg:hidden rounded-lg p-1 text-[#6B7280] hover:bg-slate-100"
                                aria-label="Close sidebar"
                            >
                                <X size={16} />
                            </button>
                        </div>
                    </div>

                    <nav
                        className={`flex-1 overflow-y-auto py-3 space-y-1 ${isCollapsed ? "px-2" : "px-2.5"}`}
                        aria-label="Workspace modules"
                    >
                        {DEFAULT_SIDEBAR_ITEMS.map((item) => {
                            const Icon = item.icon;
                            const isActive = item.id === activeItem;
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    aria-label={item.label}
                                    aria-current={isActive ? "page" : undefined}
                                    title={isCollapsed ? item.label : undefined}
                                    onClick={() => onNavigate && onNavigate(item)}
                                    className={`w-full flex items-center rounded-xl py-2 text-xs font-semibold transition cursor-pointer ${
                                        isCollapsed ? "justify-center px-2" : "gap-2.5 px-3"
                                    } ${
                                        isActive
                                            ? "bg-orange-50 text-orange-700 border border-orange-200 font-bold shadow-2xs"
                                            : "text-[#6B7280] hover:bg-[#F7F8FA] hover:text-[#1F2937]"
                                    }`}
                                >
                                    <Icon
                                        size={16}
                                        className={isActive ? "text-orange-500 shrink-0" : "text-[#6B7280] shrink-0"}
                                        aria-hidden="true"
                                    />
                                    {!isCollapsed && <span className="truncate">{item.label}</span>}
                                </button>
                            );
                        })}
                    </nav>
                </div>

                <div className={`border-t border-[#E5E7EB] space-y-2 ${isCollapsed ? "p-2" : "p-3"}`}>
                    <button
                        type="button"
                        onClick={onOpenProfile}
                        aria-label={user?.name || user?.username || "Senior Chef"}
                        title={isCollapsed ? user?.name || user?.username || "Senior Chef" : undefined}
                        className={`w-full flex items-center rounded-xl p-2 text-left hover:bg-[#F7F8FA] transition cursor-pointer ${
                            isCollapsed ? "justify-center" : "gap-2.5"
                        }`}
                    >
                        <div className="h-8 w-8 rounded-full bg-orange-500 text-white flex items-center justify-center text-xs font-black shrink-0">
                            {(user?.name || user?.username || "S").charAt(0).toUpperCase()}
                        </div>
                        {!isCollapsed && (
                            <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-[#1F2937] truncate">
                                    {user?.name || user?.username || "Senior Chef"}
                                </div>
                                <div className="text-[10px] text-[#6B7280] truncate">
                                    {user?.designation || "Senior Chef"}
                                </div>
                            </div>
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={onLogout}
                        aria-label="Sign Out"
                        title={isCollapsed ? "Sign Out" : undefined}
                        className={`w-full flex items-center rounded-lg py-1.5 text-xs font-semibold text-[#6B7280] hover:bg-red-50 hover:text-[#EF4444] transition cursor-pointer ${
                            isCollapsed ? "justify-center px-2" : "gap-2 px-2.5"
                        }`}
                    >
                        <LogOut size={14} aria-hidden="true" />
                        {!isCollapsed && <span>Sign Out</span>}
                    </button>
                </div>
            </aside>
        </>
    );
}
