import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Clock, Store, RefreshCw } from "lucide-react";
import { api } from "../../utils/apiClient";

export default function ShopPendingApproval() {
  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadShops = async () => {
    setLoading(true);
    try {
      const res = await api.get("/api/shop/my-shops");
      setShops(res.data?.shops || []);
    } catch {
      setShops([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadShops();
  }, []);

  const pendingShops = shops.filter((s) => s.approvalStatus === "PENDING_APPROVAL" || s.approvalStatus === "DRAFT");

  return (
    <div className="theme-page min-h-screen flex items-center justify-center p-4">
      <div className="theme-surface max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-center">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
          <Clock size={24} />
        </div>
        <h1 className="text-xl font-extrabold">Shop Application Under Review</h1>
        <p className="theme-muted text-sm">
          Your retail shop registration and KYC documents have been submitted to the Tiffzy Super Admin team. You will
          gain Retail Shop mode access once approved.
        </p>

        {loading ? (
          <div className="text-xs theme-muted py-2">Checking application status...</div>
        ) : pendingShops.length > 0 ? (
          <div className="space-y-2 text-left">
            {pendingShops.map((shop) => (
              <div
                key={shop.id}
                className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-2">
                  <Store size={16} className="text-orange-500" />
                  <div>
                    <div className="font-bold">{shop.shopName}</div>
                    <div className="theme-muted">{shop.category?.name || "Retail Shop"}</div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 font-bold text-[11px]">
                  {shop.approvalStatus}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          <button
            type="button"
            onClick={loadShops}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
          >
            <RefreshCw size={13} />
            Refresh Status
          </button>
          <Link
            to="/shop/profile"
            className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600"
          >
            View Shop Profile
          </Link>
        </div>
      </div>
    </div>
  );
}
