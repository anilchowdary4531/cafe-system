import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Store, MapPin, FileText, Plus, Package, Boxes } from "lucide-react";
import { api } from "../../utils/apiClient";
import PartnerPortalLayout from "../../components/partner/PartnerPortalLayout";
import { BUSINESS_MODES } from "../../utils/partnerAccess";
import { clearStaffSession, getActiveStaffSession } from "../../utils/staffSessionStorage";
import { resetAllClientCarts } from "../../utils/cartReset";

export default function ShopProfile() {
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [shops, setShops] = useState([]);
  const [authorizedModes, setAuthorizedModes] = useState([]);
  const [loading, setLoading] = useState(true);

  const staffSession = getActiveStaffSession();
  const hasSupplierToken = typeof window !== "undefined" && Boolean(localStorage.getItem("supplierToken"));

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([api.get("/api/shop/my-shops"), api.get("/partner/capabilities")])
      .then(([shopsRes, capRes]) => {
        if (!active) return;
        setShops(shopsRes.data?.shops || []);
        setAuthorizedModes(capRes.data?.authorizedModes || []);
      })
      .catch(() => {
        if (active) setShops([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = () => {
    if (hasSupplierToken) {
      localStorage.removeItem("supplierToken");
      localStorage.removeItem("supplier");
      navigate("/supplier/login");
      return;
    }
    clearStaffSession();
    resetAllClientCarts("staff");
    navigate("/login");
  };

  const handleSelectMode = (mode) => {
    if (mode === BUSINESS_MODES.WHOLESALE_SUPPLIER && authorizedModes.includes(BUSINESS_MODES.WHOLESALE_SUPPLIER)) {
      navigate("/supplier");
    }
  };

  const approvedCount = shops.filter((s) => s.approvalStatus === "APPROVED" && s.isActive).length;

  return (
    <PartnerPortalLayout
      sidebarOpen={sidebarOpen}
      onToggleSidebar={() => setSidebarOpen((v) => !v)}
      onCloseSidebar={() => setSidebarOpen(false)}
      statusLabel={approvedCount > 0 ? "RETAIL ACTIVE" : "ONBOARDING"}
      isAccountActive={approvedCount > 0}
      unreadNotifCount={0}
      onOpenNotifications={() => {}}
      onLogout={handleLogout}
      navTabs={[
        ...(approvedCount > 0
          ? [
              { key: "products", label: "Retail Catalogue", icon: Package },
              { key: "inventory", label: "Retail Inventory", icon: Boxes },
            ]
          : []),
        { key: "profile", label: "Shop Profile", icon: Store },
      ]}
      activeTab="profile"
      onSelectTab={(key) => {
        if (key === "products") navigate("/shop/products");
        if (key === "inventory") navigate("/shop/inventory");
      }}
      accountName={staffSession?.user?.name || "Retail Partner"}
      accountStatus={approvedCount > 0 ? "APPROVED" : "PENDING"}
      authorizedModes={authorizedModes}
      activeMode={
        authorizedModes.includes(BUSINESS_MODES.RETAIL_SHOP)
          ? BUSINESS_MODES.RETAIL_SHOP
          : authorizedModes[0] || BUSINESS_MODES.RETAIL_SHOP
      }
      onSelectMode={handleSelectMode}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold">My Retail Shops</h1>
            <p className="theme-muted text-xs mt-0.5">
              Manage your registered retail shop applications and approved store profiles.
            </p>
          </div>
          <Link
            to="/shop/register"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600"
          >
            <Plus size={14} />
            Register Another Shop
          </Link>
        </div>

        {loading ? (
          <div className="theme-surface rounded-2xl p-6 text-sm theme-muted">Loading shop profiles...</div>
        ) : shops.length === 0 ? (
          <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3">
            <Store size={28} className="mx-auto text-orange-500" />
            <div className="font-bold">No retail shops registered yet</div>
            <Link
              to="/shop/register"
              className="inline-block px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold"
            >
              Register Your Shop
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {shops.map((shop) => {
              const primaryAddress = shop.addresses?.find((a) => a.isPrimary) || shop.addresses?.[0];
              return (
                <div
                  key={shop.id}
                  className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="font-bold text-base">{shop.shopName}</h2>
                      <div className="text-xs theme-muted">{shop.category?.name || "General Store"}</div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                        shop.approvalStatus === "APPROVED"
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                          : shop.approvalStatus === "REJECTED"
                          ? "bg-red-500/15 text-red-600 dark:text-red-300"
                          : shop.approvalStatus === "SUSPENDED"
                          ? "bg-slate-500/15 text-slate-600 dark:text-slate-300"
                          : "bg-amber-500/15 text-amber-600 dark:text-amber-300"
                      }`}
                    >
                      {shop.approvalStatus}
                    </span>
                  </div>

                  {primaryAddress && (
                    <div className="flex items-start gap-1.5 text-xs theme-muted">
                      <MapPin size={14} className="mt-0.5 shrink-0" />
                      <span>
                        {primaryAddress.addressLine1}, {primaryAddress.city}, {primaryAddress.state} -{" "}
                        {primaryAddress.pincode}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center gap-2 text-xs theme-muted">
                    <FileText size={14} />
                    <span>{shop.documents?.length || 0} KYC documents submitted</span>
                  </div>

                  {shop.rejectionReason && (
                    <div className="rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300">
                      {shop.rejectionReason}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </PartnerPortalLayout>
  );
}
