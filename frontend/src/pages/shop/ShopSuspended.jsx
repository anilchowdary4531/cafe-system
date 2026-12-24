import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Ban } from "lucide-react";
import { api } from "../../utils/apiClient";

export default function ShopSuspended() {
  const [suspendedShops, setSuspendedShops] = useState([]);

  useEffect(() => {
    api
      .get("/api/shop/my-shops")
      .then((res) => {
        const list = (res.data?.shops || []).filter((s) => s.approvalStatus === "SUSPENDED");
        setSuspendedShops(list);
      })
      .catch(() => setSuspendedShops([]));
  }, []);

  return (
    <div className="theme-page min-h-screen flex items-center justify-center p-4">
      <div className="theme-surface max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-center">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-500/15 text-slate-500 flex items-center justify-center">
          <Ban size={24} />
        </div>
        <h1 className="text-xl font-extrabold">Retail Shop Suspended</h1>
        <p className="theme-muted text-sm">
          Your retail shop access is currently suspended. Contact Tiffzy support or Super Admin to restore access.
        </p>

        {suspendedShops.map((shop) => (
          <div
            key={shop.id}
            className="rounded-xl border border-slate-300 dark:border-slate-700 p-3 text-left text-xs space-y-1"
          >
            <div className="font-bold">{shop.shopName}</div>
            {shop.rejectionReason && <div className="theme-muted">Note: {shop.rejectionReason}</div>}
          </div>
        ))}

        <div className="pt-2">
          <Link
            to="/shop/profile"
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
          >
            Back to Shop Profile
          </Link>
        </div>
      </div>
    </div>
  );
}
