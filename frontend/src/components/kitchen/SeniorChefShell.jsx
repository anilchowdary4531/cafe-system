import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Menu, ShieldAlert } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useStaffSocket } from "../../context/StaffSocketContext";
import { resolveEffectiveStaffRole, isSeniorChef as isSeniorChefCheck } from "../../utils/staffRole";
import KdsSidebar from "./KdsSidebar";

/**
 * Shared full-viewport Senior Chef layout shell with KdsSidebar,
 * active restaurant resolution, role guard, and responsive top bar.
 */
export default function SeniorChefShell({
    activeItem,
    title,
    subtitle,
    headerActions = null,
    children,
}) {
    const { user, logout } = useAuth();
    const { connected } = useStaffSocket();
    const navigate = useNavigate();
    const [sidebarOpen, setSidebarOpen] = useState(false);

    const effectiveRole = resolveEffectiveStaffRole(user?.role, user?.designation);
    const isSeniorChefUser = isSeniorChefCheck(user?.role, user?.designation);

    if (user && effectiveRole === "CHEF" && !isSeniorChefUser) {
        const targetId = user?.id || user?.userId;
        return <Navigate to={targetId ? `/kitchen/chef/${targetId}` : "/"} replace />;
    }

    const isPrivileged = !user || ["SUPER_ADMIN", "OWNER", "MANAGER"].includes(effectiveRole) || isSeniorChefUser;
    if (!isPrivileged) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA] p-4">
                <div className="max-w-md w-full rounded-2xl border border-[#E5E7EB] bg-white p-6 text-center space-y-3 shadow-sm" role="alert">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-[#EF4444]">
                        <ShieldAlert size={22} />
                    </div>
                    <h1 className="text-base font-black text-[#1F2937]">Access Denied</h1>
                    <p className="text-xs text-[#6B7280]">
                        This workspace is restricted to Senior Chef, Manager, or Owner roles.
                    </p>
                    <button
                        type="button"
                        onClick={() => navigate("/")}
                        className="rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white hover:bg-orange-600 transition cursor-pointer"
                    >
                        Go Back
                    </button>
                </div>
            </div>
        );
    }

    const restaurantId = Number(
        user?.restaurantId ||
        user?.restaurant?.id ||
        user?.restaurant_id ||
        localStorage.getItem("restaurantId") ||
        localStorage.getItem("selectedRestaurantId") ||
        0
    );
    const restaurantName = String(user?.restaurant?.name || "Bean House").trim() || "Bean House";

    return (
        <div
            data-testid="senior-chef-shell"
            className="min-h-screen lg:h-screen w-screen flex bg-[#F7F8FA] text-[#1F2937] font-sans overflow-x-hidden lg:overflow-hidden"
        >
            <KdsSidebar
                restaurantName={restaurantName}
                user={user}
                activeItem={activeItem}
                isOpen={sidebarOpen}
                onClose={() => setSidebarOpen(false)}
                onNavigate={(item) => {
                    setSidebarOpen(false);
                    navigate(item.path);
                }}
                onOpenProfile={() => {
                    setSidebarOpen(false);
                    navigate("/kitchen/profile");
                }}
                onLogout={() => logout && logout()}
            />

            <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
                <header className="border-b border-[#E5E7EB] bg-white px-4 py-3 sm:px-6 shrink-0">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <button
                                type="button"
                                onClick={() => setSidebarOpen(true)}
                                className="lg:hidden inline-flex items-center justify-center rounded-lg border border-[#E5E7EB] bg-white p-1.5 text-[#1F2937] hover:bg-[#F7F8FA]"
                                aria-label="Open sidebar"
                            >
                                <Menu size={18} />
                            </button>

                            <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h1 className="text-lg sm:text-xl font-black tracking-tight text-[#1F2937]">
                                        {title}
                                    </h1>
                                    <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-orange-700 border border-orange-200">
                                        {restaurantName === "Restaurant" ? "Bean House" : restaurantName}
                                    </span>
                                    <span
                                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold border flex items-center gap-1 ${
                                            connected
                                                ? "bg-emerald-50 text-[#429B50] border-emerald-200"
                                                : "bg-red-50 text-[#EF4444] border-red-200"
                                        }`}
                                    >
                                        <span className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-[#429B50]" : "bg-[#EF4444]"}`} />
                                        {connected ? "LIVE OPERATIONS" : "RECONNECTING"}
                                    </span>
                                </div>
                                {subtitle && <p className="mt-0.5 text-xs text-[#6B7280]">{subtitle}</p>}
                            </div>
                        </div>

                        {headerActions && <div className="flex flex-wrap items-center gap-2">{headerActions}</div>}
                    </div>
                </header>

                <main className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-5">
                    {typeof children === "function" ? children({ restaurantId, restaurantName, user }) : children}
                </main>
            </div>
        </div>
    );
}
