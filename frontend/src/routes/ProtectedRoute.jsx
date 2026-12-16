import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { resolveEffectiveStaffRole, isSeniorChef } from "../utils/staffRole";
import {
    getActiveStaffSession,
    isStaffOfflineGracePeriodExpired,
    clearStaffSession,
} from "../utils/staffSessionStorage";

export default function ProtectedRoute({ children, role, roles, requireSeniorChef = false }) {
    const { user, staffToken } = useAuth();
    const location = useLocation();

    // Check authoritative 72-hour offline grace period
    if (isStaffOfflineGracePeriodExpired()) {
        clearStaffSession();
        return <Navigate to="/login?mode=staff" replace state={{ from: location }} />;
    }

    const activeStaffSession = getActiveStaffSession();
    const token = staffToken || activeStaffSession?.token || localStorage.getItem("supplierToken") || null;
    const storedUser = user || activeStaffSession?.user || (() => {
        try {
            return JSON.parse(localStorage.getItem("supplier")) || null;
        } catch {
            return null;
        }
    })();

    const activeUser = storedUser || (token ? { role: "OWNER", access: { supply: true } } : null);
    const hasSession = Boolean(token);

    // Not logged in
    if (!hasSession) return <Navigate to="/login?mode=staff" replace state={{ from: location }} />;

    // Role-based authorization check
    const allowedRoles = Array.isArray(roles)
        ? roles.map((r) => String(r).toUpperCase())
        : role
        ? [String(role).toUpperCase()]
        : null;

    if (allowedRoles && allowedRoles.length > 0) {
        const userRole = resolveEffectiveStaffRole(activeUser?.role, activeUser?.designation);
        const isAllowed = allowedRoles.some(
            (r) => r === userRole || (r === "WAITER" && userRole === "SERVER") || (r === "SERVER" && userRole === "WAITER")
        );
        if (!isAllowed) {
            return <Navigate to="/" replace state={{ from: location }} />;
        }
    }

    if (requireSeniorChef && !isSeniorChef(activeUser?.role, activeUser?.designation)) {
        const userRole = resolveEffectiveStaffRole(activeUser?.role, activeUser?.designation);
        if (userRole === "CHEF" && activeUser?.id) {
            return <Navigate to={`/kitchen/chef/${activeUser.id}`} replace state={{ from: location }} />;
        }
        return <Navigate to="/" replace state={{ from: location }} />;
    }

    return children;
}
