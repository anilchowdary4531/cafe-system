import { useEffect, useState } from "react";
import { X, Upload, Trash2, Image as ImageIcon } from "lucide-react";

const UNITS = ["PIECE", "KG", "GRAM", "LITER", "ML", "PACK", "BOX", "DOZEN"];

export default function ShopProductFormModal({
  open,
  onClose,
  initialProduct,
  categories = [],
  onSave,
  onUploadImage,
  onRemoveImage,
  imageUrls = {},
  saving = false,
}) {
  const [form, setForm] = useState({
    productName: "",
    sku: "",
    categoryId: "",
    brand: "",
    unit: "PIECE",
    sellingPrice: "",
    mrp: "",
    taxRate: "0",
    isTaxInclusive: true,
    description: "",
    isActive: true,
  });
  const [pendingFiles, setPendingFiles] = useState([]);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setPendingFiles([]);
    if (initialProduct) {
      setForm({
        productName: initialProduct.productName || "",
        sku: initialProduct.sku || "",
        categoryId: initialProduct.categoryId ? String(initialProduct.categoryId) : "",
        brand: initialProduct.brand || "",
        unit: initialProduct.unit || "PIECE",
        sellingPrice: initialProduct.sellingPrice != null ? String(initialProduct.sellingPrice) : "",
        mrp: initialProduct.mrp != null ? String(initialProduct.mrp) : "",
        taxRate: initialProduct.taxRate != null ? String(initialProduct.taxRate) : "0",
        isTaxInclusive: initialProduct.isTaxInclusive !== false,
        description: initialProduct.description || "",
        isActive: initialProduct.isActive !== false,
      });
    } else {
      setForm({
        productName: "",
        sku: "",
        categoryId: "",
        brand: "",
        unit: "PIECE",
        sellingPrice: "",
        mrp: "",
        taxRate: "0",
        isTaxInclusive: true,
        description: "",
        isActive: true,
      });
    }
  }, [open, initialProduct]);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    const price = Number(form.sellingPrice);
    const mrp = form.mrp !== "" ? Number(form.mrp) : null;
    if (!form.productName.trim() || !form.sku.trim()) {
      setError("Product name and SKU are required");
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setError("Selling price must be greater than 0");
      return;
    }
    if (mrp !== null && (!Number.isFinite(mrp) || mrp < price)) {
      setError("MRP cannot be less than selling price");
      return;
    }

    try {
      await onSave(
        {
          productName: form.productName.trim(),
          sku: form.sku.trim().toUpperCase(),
          categoryId: form.categoryId ? Number(form.categoryId) : null,
          brand: form.brand.trim() || null,
          unit: form.unit,
          sellingPrice: price,
          mrp,
          taxRate: Number(form.taxRate || 0),
          isTaxInclusive: form.isTaxInclusive,
          description: form.description.trim() || null,
          isActive: form.isActive,
        },
        pendingFiles
      );
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || "Failed to save product");
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (initialProduct?.id && onUploadImage) {
      setUploading(true);
      setError("");
      try {
        await onUploadImage(initialProduct.id, file);
      } catch (err) {
        setError(err?.response?.data?.message || "Failed to upload image");
      } finally {
        setUploading(false);
      }
    } else {
      setPendingFiles((prev) => [...prev, file]);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="theme-surface max-w-xl w-full max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold">
            {initialProduct ? "Edit Retail Product" : "Add Retail Product"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
          >
            <X size={16} />
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-600 dark:text-red-300 font-semibold">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Product Name *</label>
              <input
                type="text"
                required
                value={form.productName}
                onChange={(e) => setForm((p) => ({ ...p, productName: e.target.value }))}
                placeholder="e.g. Organic Toor Dal 1kg"
                className="theme-input w-full rounded-xl px-3 py-2 outline-none"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">SKU *</label>
              <input
                type="text"
                required
                value={form.sku}
                onChange={(e) => setForm((p) => ({ ...p, sku: e.target.value.toUpperCase() }))}
                placeholder="e.g. GRO-TOOR-1KG"
                className="theme-input w-full rounded-xl px-3 py-2 outline-none font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold mb-1">Category</label>
              <select
                value={form.categoryId}
                onChange={(e) => setForm((p) => ({ ...p, categoryId: e.target.value }))}
                className="theme-input w-full rounded-xl px-3 py-2 outline-none"
              >
                <option value="">Uncategorized</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={String(cat.id)}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Brand</label>
              <input
                type="text"
                value={form.brand}
                onChange={(e) => setForm((p) => ({ ...p, brand: e.target.value }))}
                placeholder="e.g. Tata Sampann"
                className="theme-input w-full rounded-xl px-3 py-2 outline-none"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Unit *</label>
              <select
                value={form.unit}
                onChange={(e) => setForm((p) => ({ ...p, unit: e.target.value }))}
                className="theme-input w-full rounded-xl px-3 py-2 outline-none"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold mb-1">Selling Price (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.sellingPrice}
                onChange={(e) => setForm((p) => ({ ...p, sellingPrice: e.target.value }))}
                placeholder="120.00"
                className="theme-input w-full rounded-xl px-3 py-2 outline-none"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">MRP (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={form.mrp}
                onChange={(e) => setForm((p) => ({ ...p, mrp: e.target.value }))}
                placeholder="145.00"
                className="theme-input w-full rounded-xl px-3 py-2 outline-none"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Tax / GST (%)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={form.taxRate}
                onChange={(e) => setForm((p) => ({ ...p, taxRate: e.target.value }))}
                className="theme-input w-full rounded-xl px-3 py-2 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1">Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Short description for customers..."
              className="theme-input w-full rounded-xl px-3 py-2 outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isTaxInclusive}
                onChange={(e) => setForm((p) => ({ ...p, isTaxInclusive: e.target.checked }))}
              />
              <span className="font-semibold">Price is tax-inclusive</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
              />
              <span className="font-semibold">Active in catalogue</span>
            </label>
          </div>

          {/* Product Images */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold flex items-center gap-1.5">
                <ImageIcon size={14} className="text-orange-500" />
                Product Images (JPEG, PNG, WebP • max 5 MB)
              </span>
              <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400 font-bold cursor-pointer">
                <Upload size={13} />
                {uploading ? "Uploading..." : "Add Image"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  disabled={uploading}
                  className="hidden"
                />
              </label>
            </div>

            {initialProduct?.images?.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {initialProduct.images.map((img) => (
                  <div key={img.id} className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
                    {imageUrls[img.id] ? (
                      <img src={imageUrls[img.id]} alt={initialProduct.productName} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-[10px]">
                        Image
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveImage && onRemoveImage(initialProduct.id, img.id)}
                      aria-label="Remove product image"
                      className="absolute top-0.5 right-0.5 p-0.5 rounded bg-black/70 text-white"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {pendingFiles.length > 0 && (
              <div className="space-y-1">
                {pendingFiles.map((file, idx) => (
                  <div key={`${file.name}-${idx}`} className="flex items-center justify-between text-[11px] bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                    <span>Queued: {file.name}</span>
                    <button
                      type="button"
                      onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-red-500 font-bold"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-orange-500 text-white font-bold hover:bg-orange-600 disabled:opacity-50"
            >
              {saving ? "Saving..." : initialProduct ? "Update Product" : "Create Product"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
