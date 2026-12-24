import { useCallback, useEffect, useState } from "react";
import {
  Menu,
  Plus,
  Edit3,
  Trash2,
  Eye,
  Upload,
  CheckCircle2,
  XCircle,
  Megaphone,
} from "lucide-react";
import SuperAdminSidebar from "../../components/super-admin/SuperAdminSidebar";
import { api } from "../../utils/apiClient";
import { API_BASE_URL } from "../../config";

const EMPTY_FORM = {
  title: "",
  subtitle: "",
  description: "",
  desktopImageKey: "",
  desktopImageUrl: "",
  mobileImageKey: "",
  mobileImageUrl: "",
  imageAltText: "",
  bannerType: "GENERAL",
  linkedProductId: "",
  linkedCategoryId: "",
  linkedSupplierId: "",
  ctaLabel: "Shop Now",
  ctaUrl: "/supplies",
  displayOrder: 0,
  isActive: true,
  startsAt: "",
  endsAt: "",
};

function resolveUrl(url) {
  if (!url) return "";
  if (/^https?:\/\//i.test(url) || url.startsWith("data:")) return url;
  return `${API_BASE_URL || ""}${url}`;
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read selected image file"));
    reader.readAsDataURL(file);
  });
}

export default function SuppliesBannerManagement() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [banners, setBanners] = useState([]);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [suppliers, setSuppliers] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [showForm, setShowForm] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [uploadingVariant, setUploadingVariant] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [banRes, prodRes, catRes, supRes] = await Promise.all([
        api.get("/api/super-admin/supplies-banners"),
        api.get("/api/super-admin/supply/products").catch(() => ({ data: { products: [] } })),
        api.get("/api/super-admin/supply/categories").catch(() => ({ data: { categories: [] } })),
        api.get("/api/super-admin/supply/suppliers").catch(() => ({ data: { suppliers: [] } })),
      ]);
      setBanners(banRes.data?.banners || []);
      setProducts(
        (prodRes.data?.products || []).filter((p) => p.status === "APPROVED" && p.availability && !p.isDeleted)
      );
      setCategories((catRes.data?.categories || []).filter((c) => c.isActive));
      setSuppliers((supRes.data?.suppliers || []).filter((s) => s.status === "ACTIVE"));
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load supplies advertisement banners");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleImageUpload = async (file, variant) => {
    if (!file) return;
    if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type)) {
      setError("Only JPEG, PNG, and WebP images are supported.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Image file size must be 5 MB or less.");
      return;
    }
    setUploadingVariant(variant);
    setError("");
    try {
      const base64Data = await readFileAsBase64(file);
      const res = await api.post("/api/super-admin/supplies-banners/upload-image", {
        base64Data,
        variant,
      });
      if (variant === "mobile") {
        setForm((prev) => ({
          ...prev,
          mobileImageKey: res.data.key,
          mobileImageUrl: res.data.url,
        }));
      } else {
        setForm((prev) => ({
          ...prev,
          desktopImageKey: res.data.key,
          desktopImageUrl: res.data.url,
        }));
      }
    } catch (err) {
      setError(err?.response?.data?.message || "Image upload failed");
    } finally {
      setUploadingVariant("");
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
    setShowPreview(false);
    setError("");
    setNotice("");
  };

  const openEdit = (b) => {
    setEditingId(b.id);
    setForm({
      title: b.title || "",
      subtitle: b.subtitle || "",
      description: b.description || "",
      desktopImageKey: b.desktopImageKey || "",
      desktopImageUrl: b.desktopImageUrl || "",
      mobileImageKey: b.mobileImageKey || "",
      mobileImageUrl: b.mobileImageUrl || "",
      imageAltText: b.imageAltText || "",
      bannerType: b.bannerType || "GENERAL",
      linkedProductId: b.linkedProductId ? String(b.linkedProductId) : "",
      linkedCategoryId: b.linkedCategoryId ? String(b.linkedCategoryId) : "",
      linkedSupplierId: b.linkedSupplierId ? String(b.linkedSupplierId) : "",
      ctaLabel: b.ctaLabel || "Shop Now",
      ctaUrl: b.ctaUrl || "/supplies",
      displayOrder: Number(b.displayOrder || 0),
      isActive: Boolean(b.isActive),
      startsAt: b.startsAt ? String(b.startsAt).slice(0, 16) : "",
      endsAt: b.endsAt ? String(b.endsAt).slice(0, 16) : "",
    });
    setShowForm(true);
    setShowPreview(false);
    setError("");
    setNotice("");
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        title: form.title,
        subtitle: form.subtitle,
        description: form.description,
        desktopImageKey: form.desktopImageKey,
        mobileImageKey: form.mobileImageKey || null,
        imageAltText: form.imageAltText || form.title,
        bannerType: form.bannerType,
        linkedProductId: form.bannerType === "PRODUCT" ? Number(form.linkedProductId || 0) : null,
        linkedCategoryId: form.bannerType === "CATEGORY" ? Number(form.linkedCategoryId || 0) : null,
        linkedSupplierId: form.bannerType === "SUPPLIER" ? Number(form.linkedSupplierId || 0) : null,
        ctaLabel: form.ctaLabel || "Shop Now",
        ctaUrl: form.bannerType === "GENERAL" ? form.ctaUrl || "/supplies" : null,
        displayOrder: Number(form.displayOrder || 0),
        isActive: Boolean(form.isActive),
        startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
        endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
      };

      if (editingId) {
        await api.patch(`/api/super-admin/supplies-banners/${editingId}`, payload);
        setNotice("Supplies advertisement banner updated.");
      } else {
        await api.post("/api/super-admin/supplies-banners", payload);
        setNotice("Supplies advertisement banner created.");
      }
      setShowForm(false);
      await loadData();
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to save banner");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (b) => {
    setError("");
    try {
      await api.patch(`/api/super-admin/supplies-banners/${b.id}`, { isActive: !b.isActive });
      setNotice(`Banner "${b.title}" ${!b.isActive ? "activated" : "deactivated"}.`);
      await loadData();
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to update banner status");
    }
  };

  const handleDelete = async (id) => {
    setError("");
    try {
      await api.delete(`/api/super-admin/supplies-banners/${id}`);
      setConfirmDeleteId(null);
      setNotice("Banner deleted.");
      await loadData();
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to delete banner");
    }
  };

  return (
    <div className="theme-page min-h-screen">
      <SuperAdminSidebar open={sidebarOpen} setOpen={setSidebarOpen} currentKey="supplies-banners" />

      <header className="sticky top-0 z-30 border-b border-[var(--app-border)] bg-[color:var(--app-surface)]/95 backdrop-blur px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              className="theme-soft-button p-2 rounded-xl"
            >
              <Menu size={18} />
            </button>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#fe5102]">
                Supplies Management
              </p>
              <h1 className="text-lg sm:text-xl font-extrabold flex items-center gap-2">
                <Megaphone size={18} className="text-[#fe5102]" />
                Advertisement Banners
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#fe5102] text-white text-xs font-bold hover:bg-[#e14702] transition cursor-pointer"
          >
            <Plus size={15} />
            New Banner
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {notice && (
          <div role="status" className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-semibold text-emerald-700">
            {notice}
          </div>
        )}
        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}

        {showForm && (
          <section className="theme-surface rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-extrabold">
                {editingId ? "Edit Advertisement Banner" : "Create Advertisement Banner"}
              </h2>
              <button
                type="button"
                onClick={() => setShowPreview((p) => !p)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold"
              >
                <Eye size={14} />
                {showPreview ? "Hide Preview" : "Preview Banner"}
              </button>
            </div>

            {showPreview && (
              <div className="rounded-xl border border-orange-200 bg-gradient-to-r from-[#fff9f4] via-white to-[#fffaf6] p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                <div className="md:col-span-6 space-y-2">
                  {form.subtitle && (
                    <p className="text-xs font-extrabold uppercase tracking-wider text-[#fe5102]">
                      {form.subtitle}
                    </p>
                  )}
                  <h3 className="text-2xl font-black text-slate-900">
                    {form.title || "Banner Headline Preview"}
                  </h3>
                  <p className="text-xs text-slate-600">{form.description}</p>
                  <span className="inline-block px-4 py-2 rounded-lg bg-[#fe5102] text-white text-xs font-bold">
                    {form.ctaLabel || "Shop Now"}
                  </span>
                </div>
                <div className="md:col-span-6">
                  {form.desktopImageUrl ? (
                    <img
                      src={resolveUrl(form.desktopImageUrl)}
                      alt={form.imageAltText || form.title}
                      className="w-full aspect-[16/9] object-cover rounded-xl"
                    />
                  ) : (
                    <div className="w-full aspect-[16/9] rounded-xl bg-slate-100 flex items-center justify-center text-xs text-slate-400">
                      Upload desktop image to preview
                    </div>
                  )}
                </div>
              </div>
            )}

            <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-bold mb-1">Headline *</label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="e.g. Bulk Savings on Cooking Oils"
                  className="theme-input w-full rounded-xl px-3 py-2 outline-none"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Offer / Eyebrow Label</label>
                <input
                  type="text"
                  value={form.subtitle}
                  onChange={(e) => setForm((f) => ({ ...f, subtitle: e.target.value }))}
                  placeholder="e.g. LIMITED WHOLESALE OFFER"
                  className="theme-input w-full rounded-xl px-3 py-2 outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block font-bold mb-1">Description</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Short promotional copy for restaurant buyers..."
                  className="theme-input w-full rounded-xl px-3 py-2 outline-none"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Advertisement Type *</label>
                <select
                  aria-label="Advertisement Type"
                  value={form.bannerType}
                  onChange={(e) => setForm((f) => ({ ...f, bannerType: e.target.value }))}
                  className="theme-input w-full rounded-xl px-3 py-2 outline-none"
                >
                  <option value="GENERAL">General Campaign</option>
                  <option value="PRODUCT">Wholesale Product</option>
                  <option value="CATEGORY">Wholesale Category</option>
                  <option value="SUPPLIER">Verified Supplier</option>
                </select>
              </div>

              {form.bannerType === "PRODUCT" && (
                <div>
                  <label className="block font-bold mb-1">Linked Wholesale Product *</label>
                  <select
                    required
                    aria-label="Linked Wholesale Product"
                    value={form.linkedProductId}
                    onChange={(e) => setForm((f) => ({ ...f, linkedProductId: e.target.value }))}
                    className="theme-input w-full rounded-xl px-3 py-2 outline-none"
                  >
                    <option value="">Select approved product...</option>
                    {products.map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.name} ({p.supplier?.profile?.businessName || `Supplier #${p.supplierId}`})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {form.bannerType === "CATEGORY" && (
                <div>
                  <label className="block font-bold mb-1">Linked Wholesale Category *</label>
                  <select
                    required
                    aria-label="Linked Wholesale Category"
                    value={form.linkedCategoryId}
                    onChange={(e) => setForm((f) => ({ ...f, linkedCategoryId: e.target.value }))}
                    className="theme-input w-full rounded-xl px-3 py-2 outline-none"
                  >
                    <option value="">Select active category...</option>
                    {categories.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {form.bannerType === "SUPPLIER" && (
                <div>
                  <label className="block font-bold mb-1">Linked Supplier *</label>
                  <select
                    required
                    aria-label="Linked Supplier"
                    value={form.linkedSupplierId}
                    onChange={(e) => setForm((f) => ({ ...f, linkedSupplierId: e.target.value }))}
                    className="theme-input w-full rounded-xl px-3 py-2 outline-none"
                  >
                    <option value="">Select active supplier...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.profile?.businessName || s.email}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {form.bannerType === "GENERAL" && (
                <div>
                  <label className="block font-bold mb-1">CTA Destination (Internal Path)</label>
                  <input
                    type="text"
                    value={form.ctaUrl}
                    onChange={(e) => setForm((f) => ({ ...f, ctaUrl: e.target.value }))}
                    placeholder="/supplies"
                    className="theme-input w-full rounded-xl px-3 py-2 outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block font-bold mb-1">CTA Button Text</label>
                <input
                  type="text"
                  value={form.ctaLabel}
                  onChange={(e) => setForm((f) => ({ ...f, ctaLabel: e.target.value }))}
                  placeholder="Shop Now"
                  className="theme-input w-full rounded-xl px-3 py-2 outline-none"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Display Order</label>
                <input
                  type="number"
                  value={form.displayOrder}
                  onChange={(e) => setForm((f) => ({ ...f, displayOrder: Number(e.target.value) }))}
                  className="theme-input w-full rounded-xl px-3 py-2 outline-none"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Start Date (optional)</label>
                <input
                  type="datetime-local"
                  value={form.startsAt}
                  onChange={(e) => setForm((f) => ({ ...f, startsAt: e.target.value }))}
                  className="theme-input w-full rounded-xl px-3 py-2 outline-none"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">End Date (optional)</label>
                <input
                  type="datetime-local"
                  value={form.endsAt}
                  onChange={(e) => setForm((f) => ({ ...f, endsAt: e.target.value }))}
                  className="theme-input w-full rounded-xl px-3 py-2 outline-none"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Desktop Image * (JPEG, PNG, WebP)</label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 cursor-pointer font-semibold">
                    <Upload size={14} />
                    {uploadingVariant === "desktop" ? "Uploading..." : "Upload Desktop Image"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => handleImageUpload(e.target.files?.[0], "desktop")}
                    />
                  </label>
                  {form.desktopImageKey && <span className="text-emerald-700 font-semibold">Uploaded</span>}
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">Mobile Image (optional)</label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 cursor-pointer font-semibold">
                    <Upload size={14} />
                    {uploadingVariant === "mobile" ? "Uploading..." : "Upload Mobile Image"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => handleImageUpload(e.target.files?.[0], "mobile")}
                    />
                  </label>
                  {form.mobileImageKey && <span className="text-emerald-700 font-semibold">Uploaded</span>}
                </div>
              </div>

              <div className="md:col-span-2 flex items-center justify-between pt-2 border-t border-slate-200">
                <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                  />
                  Active on Supplies Homepage
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowForm(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving || !form.desktopImageKey}
                    className="px-5 py-2 rounded-xl bg-[#fe5102] text-white font-bold hover:bg-[#e14702] disabled:opacity-50 cursor-pointer"
                  >
                    {saving ? "Saving..." : editingId ? "Update Banner" : "Publish Banner"}
                  </button>
                </div>
              </div>
            </form>
          </section>
        )}

        {/* Banners List */}
        {loading ? (
          <div className="theme-surface rounded-2xl p-8 text-center text-sm theme-muted">
            Loading advertisement banners...
          </div>
        ) : banners.length === 0 ? (
          <div className="theme-surface rounded-2xl border border-slate-200 p-10 text-center space-y-2">
            <Megaphone size={28} className="mx-auto text-[#fe5102]" />
            <div className="font-bold text-sm">No Supplies Advertisement Banners Yet</div>
            <p className="text-xs theme-muted">
              Create your first promotional banner to highlight wholesale products, categories, or suppliers on /supplies.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {banners.map((b) => (
              <div
                key={b.id}
                className="theme-surface rounded-2xl border border-slate-200 overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <div className="aspect-[16/9] bg-slate-100 overflow-hidden relative">
                    <img
                      src={resolveUrl(b.desktopImageUrl)}
                      alt={b.imageAltText || b.title}
                      className="w-full h-full object-cover"
                    />
                    <span
                      className={`absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        b.isActive ? "bg-emerald-600 text-white" : "bg-slate-700 text-white"
                      }`}
                    >
                      {b.isActive ? "Active" : "Inactive"}
                    </span>
                  </div>

                  <div className="p-4 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between text-[11px] font-bold text-[#fe5102]">
                      <span>{b.bannerType}</span>
                      <span className="text-slate-500">Order #{b.displayOrder}</span>
                    </div>
                    <h3 className="font-extrabold text-sm line-clamp-1">{b.title}</h3>
                    {b.description && <p className="theme-muted line-clamp-2">{b.description}</p>}
                    <div className="text-[11px] text-slate-500 pt-1">
                      CTA: <span className="font-semibold">{b.ctaLabel}</span> → {b.ctaUrl}
                    </div>
                  </div>
                </div>

                <div className="p-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => handleToggleActive(b)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 font-semibold"
                  >
                    {b.isActive ? <XCircle size={13} /> : <CheckCircle2 size={13} />}
                    {b.isActive ? "Deactivate" : "Activate"}
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(b)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 font-semibold"
                    >
                      <Edit3 size={13} />
                      Edit
                    </button>

                    {confirmDeleteId === b.id ? (
                      <button
                        type="button"
                        onClick={() => handleDelete(b.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white font-bold"
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete ${b.title}`}
                        onClick={() => setConfirmDeleteId(b.id)}
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
