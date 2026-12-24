import { useCallback, useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Package, Plus, Search, Edit3, Trash2, Power, Store, Boxes } from "lucide-react";
import { api } from "../../utils/apiClient";
import PartnerPortalLayout from "../../components/partner/PartnerPortalLayout";
import ShopContextSelector from "../../components/shop/ShopContextSelector";
import ShopProductFormModal from "./ShopProductFormModal";
import { BUSINESS_MODES } from "../../utils/partnerAccess";
import { clearStaffSession, getActiveStaffSession } from "../../utils/staffSessionStorage";
import { resetAllClientCarts } from "../../utils/cartReset";

const SELECTED_SHOP_STORAGE_KEY = "tiffzy_selected_shop_id";

export default function ShopProducts() {
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [authorizedModes, setAuthorizedModes] = useState([]);
  const [shops, setShops] = useState([]);
  const [selectedShopId, setSelectedShopId] = useState(null);
  const [loadingContext, setLoadingContext] = useState(true);

  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [imageUrls, setImageUrls] = useState({});

  const staffSession = getActiveStaffSession();
  const hasSupplierToken = typeof window !== "undefined" && Boolean(localStorage.getItem("supplierToken"));

  const loadContext = useCallback(async () => {
    setLoadingContext(true);
    setError("");
    try {
      const [capRes, shopsRes, catRes] = await Promise.all([
        api.get("/partner/capabilities"),
        api.get("/api/shop/context/shops"),
        api.get("/api/shop/product-categories"),
      ]);
      const modes = capRes.data?.authorizedModes || [];
      const ownedShops = shopsRes.data?.shops || [];
      setAuthorizedModes(modes);
      setShops(ownedShops);
      setCategories(catRes.data?.categories || []);

      if (ownedShops.length > 0) {
        const storedId = typeof window !== "undefined" ? Number(localStorage.getItem(SELECTED_SHOP_STORAGE_KEY)) : null;
        const matched = ownedShops.find((s) => s.id === storedId) || ownedShops[0];
        setSelectedShopId(matched.id);
        if (typeof window !== "undefined") {
          localStorage.setItem(SELECTED_SHOP_STORAGE_KEY, String(matched.id));
        }
      } else {
        setSelectedShopId(null);
      }
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load retail shop context");
    } finally {
      setLoadingContext(false);
    }
  }, []);

  useEffect(() => {
    loadContext();
  }, [loadContext]);

  const loadProducts = useCallback(async () => {
    if (!selectedShopId) {
      setProducts([]);
      return;
    }
    setLoadingProducts(true);
    setError("");
    try {
      const res = await api.get(`/api/shop/${selectedShopId}/products`, {
        params: {
          page,
          limit: 20,
          search: search.trim() || undefined,
          categoryId: categoryFilter || undefined,
          isActive: statusFilter || undefined,
        },
      });
      const list = res.data?.products || [];
      setProducts(list);
      setPagination(res.data?.pagination || { page: 1, limit: 20, total: list.length, totalPages: 1 });
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load products");
    } finally {
      setLoadingProducts(false);
    }
  }, [selectedShopId, page, search, categoryFilter, statusFilter]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  // Fetch authenticated product image blobs securely without exposing S3 credentials
  useEffect(() => {
    if (!selectedShopId || products.length === 0) return;
    let cancelled = false;
    const createdUrls = [];

    products.forEach((product) => {
      (product.images || []).forEach((img) => {
        if (imageUrls[img.id]) return;
        api
          .get(`/api/shop/${selectedShopId}/products/${product.id}/images/${img.id}`, {
            responseType: "blob",
          })
          .then((res) => {
            if (cancelled || !(res.data instanceof Blob)) return;
            const objectUrl = URL.createObjectURL(res.data);
            createdUrls.push(objectUrl);
            setImageUrls((prev) => ({ ...prev, [img.id]: objectUrl }));
          })
          .catch(() => {});
      });
    });

    return () => {
      cancelled = true;
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [selectedShopId, products]);

  const handleSelectShop = (nextShopId) => {
    setSelectedShopId(nextShopId);
    setPage(1);
    if (typeof window !== "undefined") {
      localStorage.setItem(SELECTED_SHOP_STORAGE_KEY, String(nextShopId));
    }
  };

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

  const handleUploadImage = async (productId, file) => {
    const formData = new FormData();
    formData.append("file", file);
    const res = await api.post(`/api/shop/${selectedShopId}/products/${productId}/images`, formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    const created = res.data?.image;
    await loadProducts();
    if (editingProduct && editingProduct.id === productId && created) {
      setEditingProduct((prev) =>
        prev ? { ...prev, images: [...(prev.images || []), created] } : prev
      );
    }
  };

  const handleRemoveImage = async (productId, imageId) => {
    await api.delete(`/api/shop/${selectedShopId}/products/${productId}/images/${imageId}`);
    await loadProducts();
    if (editingProduct && editingProduct.id === productId) {
      setEditingProduct((prev) =>
        prev ? { ...prev, images: (prev.images || []).filter((i) => i.id !== imageId) } : prev
      );
    }
  };

  const handleSaveProduct = async (payload, pendingFiles = []) => {
    setSaving(true);
    try {
      let savedProduct;
      if (editingProduct?.id) {
        const res = await api.put(`/api/shop/${selectedShopId}/products/${editingProduct.id}`, payload);
        savedProduct = res.data?.product;
        setNotice("Product updated");
      } else {
        const res = await api.post(`/api/shop/${selectedShopId}/products`, payload);
        savedProduct = res.data?.product;
        for (const file of pendingFiles) {
          await handleUploadImage(savedProduct.id, file);
        }
        setNotice("Product created");
      }
      setModalOpen(false);
      setEditingProduct(null);
      await loadProducts();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (product) => {
    try {
      await api.patch(`/api/shop/${selectedShopId}/products/${product.id}/status`, {
        isActive: !product.isActive,
      });
      setNotice(`${product.productName} ${!product.isActive ? "activated" : "deactivated"}`);
      await loadProducts();
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to update product status");
    }
  };

  const handleDeleteProduct = async () => {
    if (!confirmDelete) return;
    try {
      await api.delete(`/api/shop/${selectedShopId}/products/${confirmDelete.id}`);
      setNotice(`${confirmDelete.productName} archived`);
      setConfirmDelete(null);
      await loadProducts();
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to delete product");
    }
  };

  return (
    <PartnerPortalLayout
      sidebarOpen={sidebarOpen}
      onToggleSidebar={() => setSidebarOpen((v) => !v)}
      onCloseSidebar={() => setSidebarOpen(false)}
      statusLabel={shops.length > 0 ? "RETAIL ACTIVE" : "APPROVAL REQUIRED"}
      isAccountActive={shops.length > 0}
      unreadNotifCount={0}
      onOpenNotifications={() => {}}
      onLogout={handleLogout}
      navTabs={[
        { key: "products", label: "Retail Catalogue", icon: Package },
        { key: "inventory", label: "Retail Inventory", icon: Boxes },
        { key: "profile", label: "My Retail Shops", icon: Store },
      ]}
      activeTab="products"
      onSelectTab={(key) => {
        if (key === "inventory") navigate("/shop/inventory");
        if (key === "profile") navigate("/shop/profile");
      }}
      accountName={staffSession?.user?.name || "Retail Partner"}
      accountStatus={shops.length > 0 ? "APPROVED" : "PENDING"}
      authorizedModes={authorizedModes}
      activeMode={BUSINESS_MODES.RETAIL_SHOP}
      onSelectMode={handleSelectMode}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold">Retail Product Catalogue</h1>
            <p className="theme-muted text-xs mt-0.5">
              Manage retail SKUs, unit pricing, tax rates, and product photos for your selected shop.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <ShopContextSelector
              shops={shops}
              selectedShopId={selectedShopId}
              onSelectShop={handleSelectShop}
              loading={loadingContext}
            />
            {selectedShopId && (
              <button
                type="button"
                onClick={() => {
                  setEditingProduct(null);
                  setModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600"
              >
                <Plus size={14} />
                Add Product
              </button>
            )}
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-600 dark:text-red-300 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={loadProducts} className="font-bold underline">
              Retry
            </button>
          </div>
        )}

        {notice && (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-600 dark:text-emerald-300 flex items-center justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice("")} className="font-bold underline">
              Dismiss
            </button>
          </div>
        )}

        {!loadingContext && shops.length === 0 ? (
          <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3">
            <Store size={30} className="mx-auto text-orange-500" />
            <h2 className="font-bold text-base">No Approved Retail Shop Found</h2>
            <p className="theme-muted text-xs max-w-md mx-auto">
              Only approved and active retail shops can manage a product catalogue. Check your application status or register a new shop.
            </p>
            <div className="flex justify-center gap-2 pt-1">
              <Link to="/shop/profile" className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold">
                View Shop Status
              </Link>
              <Link to="/shop/register" className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold">
                Register Shop
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Filters */}
            <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 theme-muted" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search product name, SKU, or brand..."
                  className="theme-input w-full pl-8 pr-3 py-2 rounded-xl text-xs outline-none"
                />
              </div>

              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                className="theme-input rounded-xl px-3 py-2 text-xs outline-none"
              >
                <option value="">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={String(cat.id)}>
                    {cat.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="theme-input rounded-xl px-3 py-2 text-xs outline-none"
              >
                <option value="">All Statuses</option>
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </select>
            </div>

            {/* Product Table */}
            <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              {loadingProducts ? (
                <div className="p-8 text-center text-xs theme-muted">Loading products...</div>
              ) : products.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <Package size={28} className="mx-auto text-orange-500" />
                  <div className="font-bold text-sm">No retail products yet</div>
                  <p className="theme-muted text-xs">Add your first SKU to start building this shop's catalogue.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 theme-muted uppercase">
                      <tr>
                        <th className="p-3.5">Product</th>
                        <th className="p-3.5">SKU</th>
                        <th className="p-3.5">Category</th>
                        <th className="p-3.5">Price / Unit</th>
                        <th className="p-3.5">Status</th>
                        <th className="p-3.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {products.map((product) => {
                        const primaryImg = product.images?.find((i) => i.isPrimary) || product.images?.[0];
                        return (
                          <tr key={product.id}>
                            <td className="p-3.5">
                              <div className="flex items-center gap-2.5">
                                <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
                                  {primaryImg && imageUrls[primaryImg.id] ? (
                                    <img
                                      src={imageUrls[primaryImg.id]}
                                      alt={product.productName}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <Package size={16} className="theme-muted" />
                                  )}
                                </div>
                                <div>
                                  <div className="font-bold">{product.productName}</div>
                                  {product.brand && <div className="theme-muted text-[11px]">{product.brand}</div>}
                                </div>
                              </div>
                            </td>
                            <td className="p-3.5 font-mono">{product.sku}</td>
                            <td className="p-3.5">{product.category?.name || "—"}</td>
                            <td className="p-3.5">
                              <span className="font-bold">₹{product.sellingPrice}</span> / {product.unit}
                              {product.mrp && (
                                <span className="ml-1.5 line-through theme-muted">₹{product.mrp}</span>
                              )}
                            </td>
                            <td className="p-3.5">
                              <span
                                className={`px-2 py-0.5 rounded-full font-bold text-[11px] ${
                                  product.isActive
                                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                                    : "bg-slate-500/15 text-slate-600 dark:text-slate-300"
                                }`}
                              >
                                {product.isActive ? "Active" : "Inactive"}
                              </span>
                            </td>
                            <td className="p-3.5 text-right space-x-1.5">
                              <button
                                type="button"
                                onClick={() => handleToggleActive(product)}
                                title={product.isActive ? "Deactivate" : "Activate"}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold"
                              >
                                <Power size={12} />
                                {product.isActive ? "Deactivate" : "Activate"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingProduct(product);
                                  setModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400 font-bold"
                              >
                                <Edit3 size={12} />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(product)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 font-bold"
                              >
                                <Trash2 size={12} />
                                Delete
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {pagination.totalPages > 1 && (
                <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                  <span className="theme-muted">
                    Page {pagination.page} of {pagination.totalPages} ({pagination.total} items)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <ShopProductFormModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingProduct(null);
        }}
        initialProduct={editingProduct}
        categories={categories}
        onSave={handleSaveProduct}
        onUploadImage={handleUploadImage}
        onRemoveImage={handleRemoveImage}
        imageUrls={imageUrls}
        saving={saving}
      />

      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="theme-surface max-w-sm w-full rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <h3 className="font-extrabold text-base">Delete Product?</h3>
            <p className="text-xs theme-muted">
              Are you sure you want to archive <span className="font-bold">{confirmDelete.productName}</span> ({confirmDelete.sku})?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteProduct}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </PartnerPortalLayout>
  );
}
