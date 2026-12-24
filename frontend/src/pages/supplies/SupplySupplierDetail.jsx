import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Package, ShieldCheck, Store } from "lucide-react";
import { api } from "../../utils/apiClient";

export default function SupplySupplierDetail() {
  const { supplierId } = useParams();
  const [supplier, setSupplier] = useState(null);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    setError("");
    api
      .get(`/api/supplies/suppliers/${supplierId}`)
      .then((res) => {
        setSupplier(res.data?.supplier || null);
        setProducts(res.data?.products || []);
      })
      .catch((err) => setError(err?.response?.data?.error || "Failed to load supplier profile"))
      .finally(() => setLoading(false));
  }, [supplierId]);

  if (loading) {
    return <div className="min-h-screen bg-white p-8 text-center text-sm text-slate-500">Loading supplier...</div>;
  }

  if (error || !supplier) {
    return (
      <div className="min-h-screen bg-white p-8 max-w-2xl mx-auto space-y-4">
        <Link to="/supplies" className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--supplies-primary-hover)]">
          <ArrowLeft size={14} /> Back to Supplies Marketplace
        </Link>
        <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-4 text-xs text-red-700">
          {error || "Supplier not found"}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white py-6 px-4 sm:px-6 text-slate-900">
      <div className="max-w-6xl mx-auto space-y-6">
        <Link to="/supplies" className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--supplies-primary-hover)] hover:underline">
          <ArrowLeft size={14} /> Back to Supplies Marketplace
        </Link>

        <div className="rounded-2xl border border-slate-200 p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Store size={22} className="text-[var(--supplies-primary)]" />
              <h1 className="text-2xl font-extrabold">{supplier.businessName}</h1>
              {supplier.isVerified && <ShieldCheck size={18} className="text-emerald-600" />}
            </div>
            <div className="text-xs text-slate-600">
              {supplier.businessType} • {supplier.city}{supplier.state ? `, ${supplier.state}` : ""} • ★ {supplier.rating}
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold">
            Verified Wholesale Partner
          </span>
        </div>

        <h2 className="text-lg font-extrabold">Supplier Catalogue ({products.length})</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {products.map((product) => (
            <Link
              key={product.id}
              to={`/supplies/product/${product.id}`}
              className="rounded-2xl border border-[var(--supplies-border)] p-4 hover:border-[var(--supplies-primary)] transition space-y-2"
            >
              <div className="h-32 rounded-xl bg-slate-100 flex items-center justify-center overflow-hidden">
                {product.primaryImage ? (
                  <img src={product.primaryImage} alt={product.name} className="w-full h-full object-cover" />
                ) : (
                  <Package size={24} className="text-slate-400" />
                )}
              </div>
              <div className="font-bold text-sm">{product.name}</div>
              <div className="text-xs text-slate-500">
                ₹{product.finalPrice} / {product.unit} • MOQ {product.moq}
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
