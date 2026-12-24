import { useEffect, useState } from "react";
import { Store, Search, CheckCircle2, XCircle, Ban, RotateCcw, Eye, MapPin, FileText } from "lucide-react";
import { api } from "../../utils/apiClient";
import SuperAdminSidebar from "../../components/super-admin/SuperAdminSidebar";

const STATUS_TABS = [
  { key: "PENDING_APPROVAL", label: "Pending" },
  { key: "APPROVED", label: "Approved" },
  { key: "REJECTED", label: "Rejected" },
  { key: "SUSPENDED", label: "Suspended" },
  { key: "", label: "All" },
];

export default function SuperAdminShopApplications() {
  const [statusFilter, setStatusFilter] = useState("PENDING_APPROVAL");
  const [search, setSearch] = useState("");
  const [shops, setShops] = useState([]);
  const [statusCounts, setStatusCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [selectedShop, setSelectedShop] = useState(null);
  const [reason, setReason] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState({ type: "", text: "" });
  const toast = {
    error: (text) => setFeedback({ type: "error", text }),
    success: (text) => setFeedback({ type: "success", text }),
  };

  const loadShops = async () => {
    setLoading(true);
    try {
      const res = await api.get("/super-admin/shops", {
        params: {
          status: statusFilter || undefined,
          search: search.trim() || undefined,
        },
      });
      setShops(res.data?.shops || []);
      setStatusCounts(res.data?.statusCounts || {});
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load shop applications");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadShops();
  }, [statusFilter]);

  const openDetails = async (shopId) => {
    try {
      const res = await api.get(`/super-admin/shops/${shopId}`);
      setSelectedShop(res.data?.shop || null);
      setReason("");
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load shop details");
    }
  };

  const handleReview = async (action) => {
    if (!selectedShop) return;
    if ((action === "REJECT" || action === "SUSPEND") && !reason.trim()) {
      toast.error("Please provide a reason");
      return;
    }
    setActionLoading(true);
    try {
      await api.post(`/super-admin/shops/${selectedShop.id}/review`, {
        action,
        reason: reason.trim() || undefined,
      });
      toast.success(`Shop ${action.toLowerCase()}ed`);
      setSelectedShop(null);
      await loadShops();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Review action failed");
    } finally {
      setActionLoading(false);
    }
  };

  const handleViewDocument = async (doc) => {
    try {
      const res = await api.get(`/api/shop/documents/${doc.id}`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      toast.error("Failed to open document");
    }
  };

  return (
    <div className="theme-page min-h-screen flex">
      <SuperAdminSidebar activeKey="shop-applications" />

      <main className="flex-1 p-6 space-y-6 overflow-x-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-orange-500 text-white flex items-center justify-center">
              <Store size={20} />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold">Retail Shop Applications</h1>
              <p className="theme-muted text-xs">Review KYC documents, verify locations, and approve retail shops.</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 theme-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && loadShops()}
                placeholder="Search shop name or phone..."
                className="theme-input pl-8 pr-3 py-2 rounded-xl text-xs outline-none w-64"
              />
            </div>
            <button
              type="button"
              onClick={loadShops}
              className="px-3 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold"
            >
              Search
            </button>
          </div>
        </div>

        {/* Status Tabs */}
        {feedback.text && (
          <div
            role="alert"
            className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold ${
              feedback.type === "error"
                ? "bg-red-500/10 text-red-600 dark:text-red-300 border border-red-500/30"
                : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30"
            }`}
          >
            {feedback.text}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.key;
            const count = tab.key ? statusCounts[tab.key] || 0 : Object.values(statusCounts).reduce((a, b) => a + b, 0);
            return (
              <button
                key={tab.key || "all"}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                  active
                    ? "bg-orange-500 text-white border-orange-500"
                    : "theme-surface border-slate-200 dark:border-slate-700"
                }`}
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </div>

        {/* Applications Table */}
        <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          {loading ? (
            <div className="p-6 text-sm theme-muted">Loading shop applications...</div>
          ) : shops.length === 0 ? (
            <div className="p-8 text-center text-sm theme-muted">No shop applications found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 theme-muted uppercase">
                  <tr>
                    <th className="p-3.5">Shop Name</th>
                    <th className="p-3.5">Category</th>
                    <th className="p-3.5">Owner</th>
                    <th className="p-3.5">Submitted</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {shops.map((shop) => (
                    <tr key={shop.id}>
                      <td className="p-3.5 font-bold">{shop.shopName}</td>
                      <td className="p-3.5">{shop.category?.name || "—"}</td>
                      <td className="p-3.5">
                        {shop.ownerSupplier?.name || shop.ownerUser?.name || "—"}
                        <div className="theme-muted text-[11px]">{shop.contactPhone}</div>
                      </td>
                      <td className="p-3.5">{new Date(shop.createdAt).toLocaleDateString()}</td>
                      <td className="p-3.5">
                        <span className="px-2 py-0.5 rounded-full font-bold text-[11px] bg-slate-500/10">
                          {shop.approvalStatus}
                        </span>
                      </td>
                      <td className="p-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => openDetails(shop.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400 font-bold"
                        >
                          <Eye size={13} />
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Detail Modal */}
        {selectedShop && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="theme-surface max-w-2xl w-full max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-extrabold">{selectedShop.shopName}</h2>
                  <p className="text-xs theme-muted">
                    {selectedShop.category?.name} • Status: {selectedShop.approvalStatus}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedShop(null)}
                  className="text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Close
                </button>
              </div>

              {selectedShop.addresses?.[0] && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <MapPin size={14} className="text-orange-500" /> Location
                  </div>
                  <div>
                    {selectedShop.addresses[0].addressLine1}, {selectedShop.addresses[0].city},{" "}
                    {selectedShop.addresses[0].state} - {selectedShop.addresses[0].pincode}
                  </div>
                  <div className="theme-muted font-mono">
                    GPS: {selectedShop.addresses[0].latitude}, {selectedShop.addresses[0].longitude}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-2">
                <div className="font-bold flex items-center gap-1.5">
                  <FileText size={14} className="text-orange-500" /> KYC Documents ({selectedShop.documents?.length || 0})
                </div>
                {(selectedShop.documents || []).map((doc) => (
                  <div key={doc.id} className="flex items-center justify-between py-1">
                    <span>
                      {doc.docType} — {doc.fileName}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleViewDocument(doc)}
                      className="text-orange-500 font-bold hover:underline"
                    >
                      View Securely
                    </button>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Review Reason / Note (required for Reject/Suspend)</label>
                <textarea
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Enter approval note or rejection/suspension reason..."
                  className="theme-input w-full rounded-xl px-3 py-2 text-xs outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                {selectedShop.approvalStatus !== "APPROVED" && (
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleReview("APPROVE")}
                    className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                  >
                    <CheckCircle2 size={14} /> Approve Shop
                  </button>
                )}
                {selectedShop.approvalStatus !== "REJECTED" && (
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleReview("REJECT")}
                    className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold"
                  >
                    <XCircle size={14} /> Reject
                  </button>
                )}
                {selectedShop.approvalStatus === "APPROVED" && (
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleReview("SUSPEND")}
                    className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-slate-700 text-white text-xs font-bold"
                  >
                    <Ban size={14} /> Suspend
                  </button>
                )}
                {selectedShop.approvalStatus === "SUSPENDED" && (
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleReview("REACTIVATE")}
                    className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold"
                  >
                    <RotateCcw size={14} /> Reactivate
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
