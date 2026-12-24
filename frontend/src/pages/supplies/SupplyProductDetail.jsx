import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Package, ShoppingCart, Store } from "lucide-react";
import { api } from "../../utils/apiClient";
import { useAuth } from "../../context/AuthContext";
import { getActiveStaffSession } from "../../utils/staffSessionStorage";
import { useUnifiedCart } from "../../context/UnifiedCartContext";
import UnifiedCartButton from "../../components/cart/UnifiedCartButton";

const OWNER_ALLOWED_ROLES = new Set(["OWNER", "MANAGER", "SUPER_ADMIN"]);

export default function SupplyProductDetail() {
  const { productId } = useParams();
  const navigate = useNavigate();
  const { user, staffToken, customer, customerToken } = useAuth();
  const { addSupplyItem } = useUnifiedCart() || {};
  const activeStaff = getActiveStaffSession();
  const effectiveUser = user || activeStaff?.user || null;
  const effectiveStaffToken = staffToken || activeStaff?.token || null;
  const effectiveCustomerToken =
    customerToken || (typeof window !== "undefined" ? localStorage.getItem("customerToken") : null);
  const isAuthenticated = Boolean(effectiveStaffToken || effectiveCustomerToken || effectiveUser || customer);
  const isRestaurantBuyer = Boolean(
    effectiveStaffToken && OWNER_ALLOWED_ROLES.has(String(effectiveUser?.role || "").toUpperCase())
  );

  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setLoading(true);
    setError("");
    api
      .get(`/api/supplies/products/${productId}`)
      .then((res) => setProduct(res.data?.product || null))
      .catch((err) => setError(err?.response?.data?.error || "Failed to load wholesale product"))
      .finally(() => setLoading(false));
  }, [productId]);

  const handleOrder = async () => {
    if (!isAuthenticated) {
      navigate(`/login?mode=customer&redirect=${encodeURIComponent(`/supplies/product/${productId}`)}`);
      return;
    }
    try {
      if (addSupplyItem) {
        await addSupplyItem(product, Number(product.moq || 1));
        setNotice("Added to your Tiffzy cart.");
      } else if (isRestaurantBuyer) {
        await api.post("/api/supply-cart/items", {
          productId: product.id,
          quantity: Number(product.moq || 1),
        });
        setNotice("Added to your restaurant supply cart.");
      } else {
        await api.post("/api/customer/supply-cart/items", {
          productId: product.id,
          quantity: Number(product.moq || 1),
        });
        setNotice("Added to your supplies cart.");
      }
    } catch (err) {
      setError(err?.response?.data?.message || err?.response?.data?.error || "Failed to add to cart");
    }
  };

  if (loading) {
    return <div className="min-h-screen bg-white p-8 text-center text-sm text-slate-500">Loading product...</div>;
  }

  if (error || !product) {
    return (
      <div className="min-h-screen bg-white p-8 max-w-2xl mx-auto space-y-4">
        <Link to="/supplies" className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--supplies-primary-hover)]">
          <ArrowLeft size={14} /> Back to Supplies Marketplace
        </Link>
        <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-4 text-xs text-red-700">
          {error || "Wholesale product not found"}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white py-6 px-4 sm:px-6 text-slate-900">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3">
          <Link to="/supplies" className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--supplies-primary-hover)] hover:underline">
            <ArrowLeft size={14} /> Back to Supplies Marketplace
          </Link>
          <UnifiedCartButton />
        </div>

        {notice && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-700 flex items-center justify-between">
            <span>{notice}</span>
            <Link to="/owner/supply" className="font-bold underline">View Supply Cart</Link>
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="h-72 rounded-xl bg-slate-100 flex items-center justify-center overflow-hidden">
            {product.primaryImage ? (
              <img src={product.primaryImage} alt={product.name} className="w-full h-full object-cover" />
            ) : (
              <Package size={44} className="text-slate-400" />
            )}
          </div>

          <div className="space-y-4">
            <div>
              <div className="text-xs font-semibold text-[var(--supplies-primary-hover)]">{product.category?.name || "Wholesale"}</div>
              <h1 className="text-2xl font-extrabold mt-1">{product.name}</h1>
              <Link to={`/supplies/supplier/${product.supplierId}`} className="inline-flex items-center gap-1 text-xs text-slate-600 hover:underline mt-1">
                <Store size={13} /> {product.supplierName} • {product.supplierCity}
              </Link>
            </div>

            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black">₹{product.finalPrice}</span>
              <span className="text-xs text-slate-500">/ {product.unit}</span>
              {product.discountPercent > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold">
                  {product.discountPercent}% OFF
                </span>
              )}
            </div>

            <div className="text-xs space-y-1 text-slate-600">
              <div>Minimum Order Quantity (MOQ): <span className="font-bold">{product.moq} {product.unit}</span></div>
              <div>Available Stock: <span className="font-bold">{product.availableStock} {product.unit}</span></div>
            </div>

            {product.description && (
              <p className="text-sm text-slate-700 border-t border-slate-200 pt-3">{product.description}</p>
            )}

            <button
              type="button"
              onClick={handleOrder}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[var(--supplies-primary)] text-white text-sm font-bold hover:bg-[var(--supplies-primary-hover)]"
            >
              <ShoppingCart size={16} />
              {isAuthenticated ? "Add to Cart" : "Add to Cart (Login)"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
