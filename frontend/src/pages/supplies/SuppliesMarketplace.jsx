import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Package, MapPin, X, Trash2 } from "lucide-react";
import { api } from "../../utils/apiClient";
import { useAuth } from "../../context/AuthContext";
import { getActiveStaffSession } from "../../utils/staffSessionStorage";
import SuppliesHeader from "../../components/supplies/SuppliesHeader";
import { useUnifiedCart } from "../../context/UnifiedCartContext";
import SupplyQuickAddModal from "../../components/supplies/SupplyQuickAddModal";
import SuppliesHeroBanner from "../../components/supplies/SuppliesHeroBanner";
import SuppliesValueProps from "../../components/supplies/SuppliesValueProps";
import SuppliesCategoryGrid from "../../components/supplies/SuppliesCategoryGrid";
import SuppliesProductCard from "../../components/supplies/SuppliesProductCard";
import SuppliesSupplierCard from "../../components/supplies/SuppliesSupplierCard";

const OWNER_ALLOWED_ROLES = new Set(["OWNER", "MANAGER", "SUPER_ADMIN"]);
const PAGE_LIMIT = 16;

export default function SuppliesMarketplace() {
  const navigate = useNavigate();
  const { categoryId: routeCategoryId } = useParams();

  const { user, staffToken, customer, customerToken } = useAuth();
  const activeStaff = getActiveStaffSession();
  const effectiveUser = user || activeStaff?.user || null;
  const effectiveStaffToken = staffToken || activeStaff?.token || null;
  const effectiveCustomerToken =
    customerToken || (typeof window !== "undefined" ? localStorage.getItem("customerToken") : null);
  const effectiveCustomer =
    customer ||
    (() => {
      try {
        return typeof window !== "undefined" ? JSON.parse(localStorage.getItem("customer")) : null;
      } catch {
        return null;
      }
    })();
  const staffRole = String(effectiveUser?.role || "").toUpperCase();
  const hasStaffBuyerRole = Boolean(effectiveStaffToken && OWNER_ALLOWED_ROLES.has(staffRole));
  const isAuthenticated = Boolean(effectiveStaffToken || effectiveCustomerToken || effectiveUser || effectiveCustomer);

  const [buyerCapabilities, setBuyerCapabilities] = useState(null);
  const canPurchaseWholesale =
    buyerCapabilities !== null ? Boolean(buyerCapabilities.canPurchaseWholesale) : hasStaffBuyerRole;

  const [categories, setCategories] = useState([]);
  const [banners, setBanners] = useState([]);
  const [bannersLoading, setBannersLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState(routeCategoryId || "");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [debouncedCity, setDebouncedCity] = useState("");
  const [sortBy, setSortBy] = useState("newest");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [products, setProducts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [addingId, setAddingId] = useState(null);
  const [notice, setNotice] = useState("");
  const [quickAddProduct, setQuickAddProduct] = useState(null);
  const { addSupplyItem, suppliesItems = [] } = useUnifiedCart() || {};

  useEffect(() => {
    setSelectedCategory(routeCategoryId || "");
    setPage(1);
  }, [routeCategoryId]);

  // 300ms search & city debounce
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setDebouncedCity(cityFilter);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, cityFilter]);

  useEffect(() => {
    if (!isAuthenticated) {
      setBuyerCapabilities(null);
      return;
    }
    let active = true;
    api
      .get("/api/supplies/buyer-capabilities")
      .then((res) => {
        if (active && res?.data && typeof res.data.canPurchaseWholesale === "boolean") {
          setBuyerCapabilities(res.data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated, effectiveStaffToken, effectiveCustomerToken]);

  useEffect(() => {
    api
      .get("/api/supplies/categories")
      .then((res) => setCategories(res.data?.categories || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setBannersLoading(true);
    api
      .get("/api/supplies/banners")
      .then((res) => {
        if (active) setBanners(res.data?.banners || []);
      })
      .catch(() => {
        if (active) setBanners([]);
      })
      .finally(() => {
        if (active) setBannersLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadMarketplace = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [prodRes, supRes] = await Promise.all([
        api.get("/api/supplies/products", {
          params: {
            search: debouncedSearch.trim() || undefined,
            categoryId: selectedCategory || undefined,
            city: debouncedCity.trim() || undefined,
            sortBy: sortBy !== "newest" ? sortBy : undefined,
            inStockOnly: inStockOnly ? "true" : undefined,
            page,
            limit: PAGE_LIMIT,
          },
        }),
        api.get("/api/supplies/suppliers", {
          params: {
            search: debouncedSearch.trim() || undefined,
            city: debouncedCity.trim() || undefined,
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
  }, [debouncedSearch, selectedCategory, debouncedCity, sortBy, inStockOnly, page]);

  useEffect(() => {
    loadMarketplace();
  }, [loadMarketplace]);

  const handleProtectedAction = (product) => {
    if (!isAuthenticated) {
      const dest = encodeURIComponent("/supplies");
      navigate(`/login?mode=customer&redirect=${dest}`);
      return;
    }
    setError("");
    setQuickAddProduct(product);
  };

  const handleConfirmQuickAdd = async (product, selectedQty) => {
    setAddingId(product.id);
    setError("");
    try {
      if (addSupplyItem) {
        await addSupplyItem(product, selectedQty);
      } else if (canPurchaseWholesale) {
        await api.post("/api/supply-cart/items", {
          productId: product.id,
          quantity: selectedQty,
        });
      } else {
        await api.post("/api/customer/supply-cart/items", {
          productId: product.id,
          quantity: selectedQty,
        });
      }
      setNotice(`Added ${selectedQty} ${product.unit || "unit"} of ${product.name} to your Tiffzy cart.`);
    } catch (err) {
      if (err?.response?.status === 401) {
        setBuyerCapabilities({ authenticated: false, canPurchaseWholesale: false });
        setQuickAddProduct(null);
        navigate(`/login?mode=customer&redirect=${encodeURIComponent("/supplies")}`);
        return;
      }
      throw err;
    } finally {
      setAddingId(null);
    }
  };

  const handleExploreClick = () => {
    const el = document.getElementById("supplies-catalogue");
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <div className="min-h-screen bg-[var(--supplies-white)] text-[var(--supplies-text)]">
      <SuppliesHeader
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        isAuthenticated={isAuthenticated}
        canPurchaseWholesale={canPurchaseWholesale}
        accountLabel={effectiveUser?.name || effectiveCustomer?.name || (effectiveCustomer ? "Profile" : "")}
      />

      <SuppliesHeroBanner
        banners={banners}
        loading={bannersLoading}
        onExploreClick={handleExploreClick}
      />

      <main className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-10 py-2 sm:py-3">
        <SuppliesValueProps />

        <SuppliesCategoryGrid
          categories={categories}
          selectedCategory={selectedCategory}
          onSelectCategory={(catId) => {
            setSelectedCategory(catId);
            setPage(1);
          }}
        />

        {/* Catalogue Controls & Grid */}
        <section id="supplies-catalogue" className="py-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--supplies-border)]">
            <div>
              <h2 className="text-xl font-extrabold text-[var(--supplies-text)] tracking-tight">Wholesale Products</h2>
              <p className="text-xs text-[var(--supplies-text-secondary)]">Compare wholesale prices, MOQ, and stock across suppliers</p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <MapPin size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--supplies-text-secondary)]" />
                <input
                  type="text"
                  value={cityFilter}
                  onChange={(e) => {
                    setCityFilter(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Filter by city..."
                  className="rounded-lg border border-[var(--supplies-border)] bg-[var(--supplies-cream)] pl-8 pr-3 py-1.5 text-xs text-[var(--supplies-text)] placeholder:text-[var(--supplies-text-secondary)] outline-none focus:bg-white focus:border-[var(--supplies-primary)]"
                />
              </div>

              <select
                aria-label="Sort wholesale products"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="rounded-lg border border-[var(--supplies-border)] bg-[var(--supplies-cream)] px-3 py-1.5 text-xs font-semibold text-[var(--supplies-text)] outline-none"
              >
                <option value="newest">Newest</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--supplies-text)] cursor-pointer px-2.5 py-1.5 rounded-lg border border-[var(--supplies-border)] bg-[var(--supplies-cream)]">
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
          </div>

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

          {loading ? (
            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 2xl:grid-cols-6 gap-x-4 gap-y-5" aria-label="Loading wholesale products">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="space-y-2 animate-pulse">
                  <div className="aspect-[16/10] rounded-lg bg-slate-200" />
                  <div className="h-3 w-1/3 bg-slate-200 rounded" />
                  <div className="h-4 w-3/4 bg-slate-200 rounded" />
                  <div className="h-4 w-1/2 bg-slate-200 rounded" />
                </div>
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="py-12 text-center space-y-2.5">
              <Package size={30} className="mx-auto text-[var(--supplies-text-secondary)]" />
              <div className="font-bold text-sm text-[var(--supplies-text)]">No wholesale products match your filters</div>
              <p className="text-xs text-[var(--supplies-text-secondary)]">Try clearing your search, city filter, or category selection.</p>
              {(search || selectedCategory || cityFilter || inStockOnly) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setSelectedCategory("");
                    setCityFilter("");
                    setInStockOnly(false);
                    setPage(1);
                  }}
                  className="px-4 py-2 rounded-lg bg-[var(--supplies-primary)] hover:bg-[var(--supplies-primary-hover)] text-white text-xs font-bold"
                >
                  Clear All Filters
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 2xl:grid-cols-6 gap-x-4 gap-y-5">
              {products.map((product) => (
                <SuppliesProductCard
                  key={product.id}
                  product={product}
                  isAuthenticated={isAuthenticated}
                  addingId={addingId}
                  onOrderAction={handleProtectedAction}
                />
              ))}
            </div>
          )}

          {(page > 1 || products.length >= PAGE_LIMIT) && (
            <div className="flex items-center justify-between pt-2 text-xs">
              <span className="text-slate-500">Page {page}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white font-semibold disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={products.length < PAGE_LIMIT}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white font-semibold disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Verified Suppliers */}
        {suppliers.length > 0 && (
          <section aria-label="Verified Wholesale Suppliers" className="py-6 border-t border-[var(--supplies-border)] space-y-3">
            <h2 className="text-xl font-extrabold text-[var(--supplies-text)] tracking-tight">
              Verified Wholesale Suppliers
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8">
              {suppliers.map((sup) => (
                <SuppliesSupplierCard key={sup.id} supplier={sup} />
              ))}
            </div>
          </section>
        )}
      </main>

      <SupplyQuickAddModal
        product={quickAddProduct}
        existingCartQty={
          quickAddProduct
            ? Number(suppliesItems.find((i) => Number(i.productId) === Number(quickAddProduct.id))?.quantity || 0)
            : 0
        }
        isOpen={Boolean(quickAddProduct)}
        onClose={() => setQuickAddProduct(null)}
        onConfirm={handleConfirmQuickAdd}
      />
    </div>
  );
}
