import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Package,
  Search,
  MapPin,
  ShoppingCart,
  Store,
  ShieldCheck,
  ArrowRight,
  UserCircle2,
} from "lucide-react";
import { api } from "../../utils/apiClient";
import { getActiveStaffSession } from "../../utils/staffSessionStorage";
import BrandLogo from "../../components/BrandLogo";

const OWNER_ALLOWED_ROLES = new Set(["OWNER", "MANAGER", "SUPER_ADMIN"]);

export default function SuppliesMarketplace() {
  const navigate = useNavigate();
  const { categoryId: routeCategoryId } = useParams();

  const staffSession = getActiveStaffSession();
  const staffRole = String(staffSession?.user?.role || "").toUpperCase();
  const isRestaurantBuyer = Boolean(staffSession?.token && OWNER_ALLOWED_ROLES.has(staffRole));

  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState(routeCategoryId || "");
  const [search, setSearch] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [sortBy, setSortBy] = useState("newest");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [products, setProducts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [addingId, setAddingId] = useState(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setSelectedCategory(routeCategoryId || "");
  }, [routeCategoryId]);

  useEffect(() => {
    api
      .get("/api/supplies/categories")
      .then((res) => setCategories(res.data?.categories || []))
      .catch(() => {});
  }, []);

  const loadMarketplace = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [prodRes, supRes] = await Promise.all([
        api.get("/api/supplies/products", {
          params: {
            search: search.trim() || undefined,
            categoryId: selectedCategory || undefined,
            city: cityFilter.trim() || undefined,
            sortBy: sortBy !== "newest" ? sortBy : undefined,
            inStockOnly: inStockOnly ? "true" : undefined,
            page,
            limit: 16,
          },
        }),
        api.get("/api/supplies/suppliers", {
          params: {
            search: search.trim() || undefined,
            city: cityFilter.trim() || undefined,
          },
        }),
      ]);
      setProducts(prodRes.data?.products || []);
      setSuppliers(supRes.data?.suppliers || []);
    } catch (err) {
      setError(err?.response?.data?.message || err?.response?.data?.error || "Failed to load Supplies Marketplace");
    } finally {
      setLoading(false);
    }
  }, [search, selectedCategory, cityFilter, sortBy, inStockOnly, page]);

  useEffect(() => {
    loadMarketplace();
  }, [loadMarketplace]);

  const handleProtectedAction = async (product) => {
    if (!isRestaurantBuyer) {
      const dest = encodeURIComponent("/owner/supply");
      navigate(`/login?redirect=${dest}`);
      return;
    }
    setAddingId(product.id);
    setError("");
    try {
      await api.post("/api/supply-cart/items", {
        productId: product.id,
        quantity: Number(product.moq || 1),
      });
      setNotice(`Added ${product.name} (MOQ ${product.moq} ${product.unit}) to your restaurant supply cart.`);
    } catch (err) {
      setError(err?.response?.data?.error || err?.response?.data?.message || "Failed to add to supply cart");
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link to="/" className="inline-flex items-center gap-2">
              <BrandLogo className="h-8 w-8 object-contain" title="Tiffzy Home" />
              <div>
                <div className="text-lg font-black text-[#fe5102] leading-tight flex items-center gap-1.5">
                  <Package size={18} />
                  Tiffzy Supplies Marketplace
                </div>
                <p className="text-[11px] text-slate-500">
                  Everything your restaurant needs, from trusted suppliers.
                </p>
              </div>
            </Link>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isRestaurantBuyer ? (
              <>
                <Link
                  to="/owner/supply"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#fe5102] text-white text-xs font-bold hover:bg-[#e14702]"
                >
                  <ShoppingCart size={14} />
                  Supply Cart & Orders
                </Link>
                <Link
                  to="/owner"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                >
                  <UserCircle2 size={14} />
                  {staffSession?.user?.name || "Owner Panel"}
                </Link>
              </>
            ) : (
              <Link
                to="/login?redirect=%2Fsupplies"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#fe5102] text-white text-xs font-bold hover:bg-[#e14702]"
              >
                <UserCircle2 size={14} />
                Restaurant Owner Login
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-8">
        {/* Search & Filters */}
        <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="relative md:col-span-2">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search wholesale products or suppliers..."
                className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs outline-none focus:border-[#fe5102]"
              />
            </div>

            <div className="relative">
              <MapPin size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={cityFilter}
                onChange={(e) => {
                  setCityFilter(e.target.value);
                  setPage(1);
                }}
                placeholder="Filter by city / location..."
                className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs outline-none focus:border-[#fe5102]"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Sort wholesale products"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none"
              >
                <option value="newest">Newest</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={inStockOnly}
                  onChange={(e) => setInStockOnly(e.target.checked)}
                />
                In Stock
              </label>
            </div>
          </div>

          {/* Wholesale Categories */}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setSelectedCategory("");
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border ${
                selectedCategory === ""
                  ? "bg-[#fe5102] text-white border-[#fe5102]"
                  : "bg-white border-slate-200 text-slate-700"
              }`}
            >
              All Supplies
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setSelectedCategory(String(cat.id));
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border ${
                  String(selectedCategory) === String(cat.id)
                    ? "bg-[#fe5102] text-white border-[#fe5102]"
                    : "bg-white border-slate-200 text-slate-700"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </section>

        {notice && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-700 flex items-center justify-between">
            <span>{notice}</span>
            <Link to="/owner/supply" className="font-bold underline">
              Go to Supply Cart
            </Link>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-700 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={loadMarketplace} className="font-bold underline">
              Retry
            </button>
          </div>
        )}

        {/* Featured Wholesale Products */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold">Wholesale Products</h2>
            <span className="text-xs text-slate-500">{products.length} items shown</span>
          </div>

          {loading ? (
            <div className="rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Loading wholesale products...
            </div>
          ) : products.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 p-8 text-center space-y-2">
              <Package size={28} className="mx-auto text-[#fe5102]" />
              <div className="font-bold text-sm">No wholesale products match your filters</div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {products.map((product) => (
                <div
                  key={product.id}
                  className="rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col justify-between hover:border-[#fe5102] transition"
                >
                  <Link to={`/supplies/product/${product.id}`} className="block">
                    <div className="h-36 bg-slate-100 flex items-center justify-center overflow-hidden">
                      {product.primaryImage ? (
                        <img src={product.primaryImage} alt={product.name} className="w-full h-full object-cover" />
                      ) : (
                        <Package size={28} className="text-slate-400" />
                      )}
                    </div>
                  </Link>

                  <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>{product.category}</span>
                        {product.discountPercent > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold">
                            {product.discountPercent}% OFF
                          </span>
                        )}
                      </div>
                      <Link to={`/supplies/product/${product.id}`} className="font-bold text-sm hover:text-[#fe5102] block">
                        {product.name}
                      </Link>
                      <Link
                        to={`/supplies/supplier/${product.supplierId}`}
                        className="text-xs text-slate-600 hover:underline block"
                      >
                        {product.supplierName} • {product.supplierCity}
                      </Link>
                    </div>

                    <div className="space-y-2 pt-2">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-lg font-black">₹{product.finalPrice}</span>
                        <span className="text-xs text-slate-500">/ {product.unit}</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>MOQ: {product.moq} {product.unit}</span>
                        <span>Stock: {product.availableStock}</span>
                      </div>
                      <div className="flex gap-2 pt-1">
                        <Link
                          to={`/supplies/product/${product.id}`}
                          className="flex-1 text-center px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold hover:bg-slate-50"
                        >
                          View
                        </Link>
                        <button
                          type="button"
                          disabled={addingId === product.id}
                          onClick={() => handleProtectedAction(product)}
                          className="flex-1 px-2.5 py-2 rounded-xl bg-[#fe5102] text-white text-xs font-bold hover:bg-[#e14702] disabled:opacity-50"
                        >
                          {isRestaurantBuyer ? (addingId === product.id ? "Adding..." : "Add to Order") : "Order (Login)"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Verified Suppliers */}
        {suppliers.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-lg font-extrabold">Verified Wholesale Suppliers</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {suppliers.map((sup) => (
                <Link
                  key={sup.id}
                  to={`/supplies/supplier/${sup.id}`}
                  className="rounded-2xl border border-slate-200 bg-white p-4 hover:border-[#fe5102] transition flex items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-sm">
                      <Store size={15} className="text-[#fe5102]" />
                      <span>{sup.businessName}</span>
                      {sup.isVerified && <ShieldCheck size={14} className="text-emerald-600" />}
                    </div>
                    <div className="text-xs text-slate-500">
                      {sup.businessType} • {sup.city}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-600">
                      {sup.activeProductCount} wholesale products • ★ {sup.rating}
                    </div>
                  </div>
                  <ArrowRight size={16} className="text-[#fe5102] shrink-0" />
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
