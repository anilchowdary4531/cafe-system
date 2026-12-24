import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Package, Store } from "lucide-react";
import { api } from "../../utils/apiClient";
import { API_BASE_URL } from "../../config";

export default function CustomerShopProductDetail() {
  const { shopId, productId } = useParams();
  const [shop, setShop] = useState(null);
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    setError("");
    api
      .get(`/api/customer/shops/${shopId}/products/${productId}`)
      .then((res) => {
        setShop(res.data?.shop || null);
        setProduct(res.data?.product || null);
      })
      .catch((err) => {
        setError(err?.response?.data?.message || "Failed to load product details");
      })
      .finally(() => setLoading(false));
  }, [shopId, productId]);

  if (loading) {
    return (
      <div className="theme-page min-h-screen p-8 text-center text-sm theme-muted">
        Loading product details...
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="theme-page min-h-screen p-8 max-w-2xl mx-auto space-y-4">
        <Link to={`/shops/${shopId}`} className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-500 hover:underline">
          <ArrowLeft size={14} />
          Back to Shop
        </Link>
        <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 p-4 text-xs text-red-600 dark:text-red-300">
          {error || "Product not found"}
        </div>
      </div>
    );
  }

  const primaryImg = product.images?.find((i) => i.isPrimary) || product.images?.[0];
  const imgUrl = primaryImg ? `${API_BASE_URL || ""}${primaryImg.url}` : null;

  return (
    <div className="theme-page min-h-screen py-6 px-4 sm:px-6">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex items-center justify-between text-xs">
          <Link to={`/shops/${shopId}`} className="inline-flex items-center gap-1.5 font-bold text-orange-500 hover:underline">
            <ArrowLeft size={14} />
            Back to {shop?.shopName || "Shop"}
          </Link>
          {shop && (
            <span className="inline-flex items-center gap-1 theme-muted font-semibold">
              <Store size={13} />
              {shop.shopName}
            </span>
          )}
        </div>

        <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="h-72 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center overflow-hidden">
            {imgUrl ? (
              <img src={imgUrl} alt={product.productName} className="w-full h-full object-cover" />
            ) : (
              <Package size={44} className="theme-muted" />
            )}
          </div>

          <div className="space-y-4">
            <div>
              <div className="text-xs font-semibold text-orange-500">
                {product.category?.name || "Retail Product"}
                {product.brand ? ` • ${product.brand}` : ""}
              </div>
              <h1 className="text-2xl font-extrabold mt-1">{product.productName}</h1>
            </div>

            <div className="flex items-baseline gap-2.5">
              <span className="text-3xl font-black">₹{product.sellingPrice}</span>
              <span className="text-xs theme-muted">/ {product.unit}</span>
              {product.mrp && (
                <span className="text-sm line-through theme-muted">₹{product.mrp}</span>
              )}
            </div>

            <div>
              <span
                className={`inline-block px-3 py-1 rounded-full text-xs font-bold ${
                  product.isPurchasable
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                    : "bg-red-500/15 text-red-600 dark:text-red-300"
                }`}
              >
                {product.isPurchasable
                  ? `Available (${product.availableQuantity} ${product.unit} in stock)`
                  : "Out of Stock"}
              </span>
            </div>

            {product.description && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <h2 className="text-xs font-bold uppercase theme-muted mb-1">Description</h2>
                <p className="text-sm leading-relaxed">{product.description}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
