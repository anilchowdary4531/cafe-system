import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, MapPin, Package, Search, ShoppingCart, Store } from "lucide-react";
import { api } from "../../utils/apiClient";
import { API_BASE_URL } from "../../config";
import { useUnifiedCart } from "../../context/UnifiedCartContext";
import UnifiedCartButton from "../../components/cart/UnifiedCartButton";

export default function CustomerShopCatalogue() {
  const { shopId } = useParams();
  const [shop, setShop] = useState(null);
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });

  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [sortBy, setSortBy] = useState("newest");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cartNotice, setCartNotice] = useState("");
  const { addRetailItem } = useUnifiedCart() || {};

  useEffect(() => {
    api
      .get("/api/shop/product-categories")
      .then((res) => setCategories(res.data?.categories || []))
      .catch(() => {});
  }, []);

  const loadCatalogue = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.get(`/api/customer/shops/${shopId}/products`, {
        params: {
          q: search.trim() || undefined,
          categoryId: categoryId || undefined,
          sortBy,
          inStockOnly: inStockOnly ? "true" : undefined,
          page,
          limit: 20,
        },
      });
      setShop(res.data?.shop || null);
      setProducts(res.data?.products || []);
      setPagination(res.data?.pagination || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load shop products");
    } finally {
      setLoading(false);
    }
  }, [shopId, search, categoryId, sortBy, inStockOnly, page]);

  useEffect(() => {
    loadCatalogue();
  }, [loadCatalogue]);

  return (
    <div className="theme-page min-h-screen py-6 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3">
          <Link to="/shops" className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-500 hover:underline">
            <ArrowLeft size={14} />
            Back to Nearby Shops
          </Link>
          <UnifiedCartButton />
        </div>

        {cartNotice && (
          <div role="status" className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {cartNotice}
          </div>
        )}

        {shop && (
          <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-orange-500 text-white flex items-center justify-center">
                  <Store size={20} />
                </div>
                <div>
                  <h1 className="text-xl font-extrabold">{shop.shopName}</h1>
                  <div className="text-xs theme-muted">{shop.category?.name || "Retail Store"}</div>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-xs font-bold">
                Verified Retail Shop
              </span>
            </div>
            {shop.description && <p className="text-xs theme-muted">{shop.description}</p>}
            {shop.address && (
              <div className="flex items-center gap-1.5 text-xs theme-muted">
                <MapPin size={13} />
                <span>
                  {shop.address.addressLine1}, {shop.address.city}, {shop.address.state} - {shop.address.pincode}
                </span>
              </div>
            )}
          </div>
        )}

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
              placeholder="Search products in this shop..."
              className="theme-input w-full pl-8 pr-3 py-2 rounded-xl text-xs outline-none"
            />
          </div>

          <select
            aria-label="Filter by product category"
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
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
            aria-label="Sort products"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="theme-input rounded-xl px-3 py-2 text-xs outline-none"
          >
            <option value="newest">Newest</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="name_asc">Name: A to Z</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) => {
                setInStockOnly(e.target.checked);
                setPage(1);
              }}
            />
            In Stock Only
          </label>
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-600 dark:text-red-300 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={loadCatalogue} className="font-bold underline">
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="theme-surface rounded-2xl p-8 text-center text-sm theme-muted">
            Loading shop products...
          </div>
        ) : products.length === 0 ? (
          <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
            <Package size={28} className="mx-auto text-orange-500" />
            <div className="font-bold text-sm">No products match your filters</div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {products.map((product) => {
              const primaryImg = product.images?.find((i) => i.isPrimary) || product.images?.[0];
              const imgUrl = primaryImg ? `${API_BASE_URL || ""}${primaryImg.url}` : null;
              return (
                <div
                  key={product.id}
                  className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden hover:border-orange-500 transition flex flex-col justify-between"
                >
                  <Link to={`/shops/${shopId}/products/${product.id}`} className="block">
                    <div className="h-40 bg-slate-100 dark:bg-slate-800 flex items-center justify-center overflow-hidden">
                      {imgUrl ? (
                        <img src={imgUrl} alt={product.productName} className="w-full h-full object-cover" />
                      ) : (
                        <Package size={28} className="theme-muted" />
                      )}
                    </div>
                  </Link>
                  <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                    <div className="space-y-2">
                      <div>
                        <div className="text-[11px] font-semibold theme-muted">
                          {product.category?.name || "Retail"} {product.brand ? `• ${product.brand}` : ""}
                        </div>
                        <Link to={`/shops/${shopId}/products/${product.id}`} className="hover:underline">
                          <h2 className="font-bold text-sm line-clamp-2">{product.productName}</h2>
                        </Link>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="font-extrabold text-base">₹{product.sellingPrice}</span>
                        <span className="text-[11px] theme-muted">/ {product.unit}</span>
                        {product.mrp && (
                          <span className="text-xs line-through theme-muted">₹{product.mrp}</span>
                        )}
                      </div>
                      <div>
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            product.isPurchasable
                              ? product.stockStatus === "LOW_STOCK"
                                ? "bg-amber-500/15 text-amber-600 dark:text-amber-300"
                                : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                              : "bg-red-500/15 text-red-600 dark:text-red-300"
                          }`}
                        >
                          {product.isPurchasable
                            ? product.stockStatus === "LOW_STOCK"
                              ? `Only ${product.availableQuantity} left`
                              : "In Stock"
                            : "Out of Stock"}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!product.isPurchasable}
                      onClick={() => {
                        if (!product.isPurchasable || !addRetailItem) return;
                        addRetailItem(product, shop, 1);
                        setCartNotice(`Added ${product.productName} to your Tiffzy cart.`);
                      }}
                      className="w-full mt-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#fe5102] text-white text-xs font-bold hover:bg-[#e14702] disabled:opacity-40 disabled:cursor-not-allowed transition"
                    >
                      <ShoppingCart size={14} />
                      {product.isPurchasable ? "Add to Cart" : "Out of Stock"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-between text-xs">
            <span className="theme-muted">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
