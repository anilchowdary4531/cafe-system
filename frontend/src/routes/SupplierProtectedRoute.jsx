import { Navigate, useLocation } from "react-router-dom";
import { getActiveStaffSession } from "../utils/staffSessionStorage";

export default function SupplierProtectedRoute({ children, allowMerchant = false }) {
    const location = useLocation();
    const token = typeof window !== "undefined" ? localStorage.getItem("supplierToken") : null;

    if (token) {
        return children;
    }

    if (allowMerchant) {
        const staffSession = getActiveStaffSession();
        const role = String(staffSession?.user?.role || "").toUpperCase();
        if (staffSession?.token && (role === "MERCHANT" || role === "SUPER_ADMIN")) {
            return children;
        }
    }

    return <Navigate to="/supplier/login" replace state={{ from: location }} />;
}
