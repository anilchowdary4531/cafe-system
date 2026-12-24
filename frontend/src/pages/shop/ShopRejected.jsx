import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { XCircle } from "lucide-react";
import { api } from "../../utils/apiClient";

export default function ShopRejected() {
  const [rejectedShops, setRejectedShops] = useState([]);

  useEffect(() => {
    api
      .get("/api/shop/my-shops")
      .then((res) => {
        const list = (res.data?.shops || []).filter((s) => s.approvalStatus === "REJECTED");
        setRejectedShops(list);
      })
      .catch(() => setRejectedShops([]));
  }, []);

  return (
    <div className="theme-page min-h-screen flex items-center justify-center p-4">
      <div className="theme-surface max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-center">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-red-500/15 text-red-500 flex items-center justify-center">
          <XCircle size={24} />
        </div>
        <h1 className="text-xl font-extrabold">Shop Application Rejected</h1>
        <p className="theme-muted text-sm">
          Your retail shop application was not approved. Please review the rejection reason below and submit an updated
          application.
        </p>

        {rejectedShops.map((shop) => (
          <div
            key={shop.id}
            className="rounded-xl border border-red-300 dark:border-red-800 bg-red-500/5 p-3 text-left text-xs space-y-1"
          >
            <div className="font-bold">{shop.shopName}</div>
            <div className="text-red-600 dark:text-red-400">
              Reason: {shop.rejectionReason || "No specific reason provided."}
            </div>
          </div>
        ))}

        <div className="flex items-center justify-center gap-2 pt-2">
          <Link
            to="/shop/register"
            className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600"
          >
            Submit New Application
          </Link>
          <Link
            to="/shop/profile"
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
          >
            Shop Profile
          </Link>
        </div>
      </div>
    </div>
  );
}
