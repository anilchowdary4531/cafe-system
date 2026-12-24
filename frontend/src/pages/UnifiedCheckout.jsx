import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Package, Store, UtensilsCrossed } from "lucide-react";
import { useUnifiedCart } from "../context/UnifiedCartContext";
import { useAuth } from "../context/AuthContext";
import { api } from "../utils/apiClient";

const generateRequestId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `uchk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export default function UnifiedCheckout() {
  const navigate = useNavigate();
  const { customerToken } = useAuth() || {};
  const effectiveCustomerToken =
    customerToken || (typeof window !== "undefined" ? localStorage.getItem("customerToken") : null);

  const {
    foodItems = [],
    retailItems = [],
    suppliesItems = [],
    foodSubtotal = 0,
    retailSubtotal = 0,
    suppliesSubtotal = 0,
    combinedSubtotal = 0,
    clearRetailCart,
    clearSuppliesCart,
  } = useUnifiedCart() || {};

  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [paymentMode, setPaymentMode] = useState("CASH_ON_DELIVERY");
  const [clientRequestId] = useState(generateRequestId);

  const [validatedSummary, setValidatedSummary] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [orderResult, setOrderResult] = useState(null);

  useEffect(() => {
    if (!effectiveCustomerToken || (retailItems.length === 0 && suppliesItems.length === 0)) {
      setValidatedSummary(null);
      return;
    }
    api
      .post("/api/customer/unified-checkout/validate", {
        retailItems: retailItems.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        supplyItems: suppliesItems.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      })
      .then((res) => setValidatedSummary(res.data))
      .catch((err) => setError(err?.response?.data?.message || "Cart validation failed"));
  }, [effectiveCustomerToken, retailItems, suppliesItems]);

  const handlePlaceUnifiedOrder = async (e) => {
    e.preventDefault();
    if (!effectiveCustomerToken) {
      navigate("/login?mode=customer&redirect=%2Fcheckout");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await api.post("/api/customer/unified-checkout", {
        retailItems: retailItems.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        supplyItems: suppliesItems.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        deliveryAddress,
        notes: notes.trim() || undefined,
        paymentMode,
        clientRequestId,
      });
      setOrderResult(res.data);
      if (retailItems.length > 0 && clearRetailCart) clearRetailCart();
      if (suppliesItems.length > 0 && clearSuppliesCart) clearSuppliesCart();
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to complete unified checkout");
    } finally {
      setSubmitting(false);
    }
  };

  if (orderResult) {
    return (
      <div className="min-h-screen bg-[#f8fafc] py-10 px-4">
        <div className="max-w-xl mx-auto rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2 text-emerald-600">
            <CheckCircle2 size={24} />
            <h1 className="text-xl font-extrabold">Orders Confirmed</h1>
          </div>
          <p className="text-xs text-slate-600">
            Your items have been split into independent fulfilment orders:
          </p>
          {(orderResult.shopOrders || []).map((o) => (
            <div key={o.id} className="rounded-xl border border-slate-200 p-3 text-xs flex justify-between">
              <span className="font-bold">Retail Shop Order #{o.orderNo}</span>
              <span className="font-extrabold">₹{o.totalAmount}</span>
            </div>
          ))}
          {(orderResult.supplyOrders || []).map((o) => (
            <div key={o.id} className="rounded-xl border border-slate-200 p-3 text-xs flex justify-between">
              <span className="font-bold">Supplies Order #{o.orderNo}</span>
              <span className="font-extrabold">₹{o.totalAmount}</span>
            </div>
          ))}
          <div className="flex gap-2 pt-2">
            <Link to="/shops" className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold">
              Continue Shopping
            </Link>
            <Link to="/supplies" className="px-4 py-2 rounded-lg bg-[var(--supplies-primary)] hover:bg-[var(--supplies-primary-hover)] text-white text-xs font-bold">
              Back to Supplies
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] py-8 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--supplies-primary-hover)]">
          <ArrowLeft size={14} /> Back to Tiffzy
        </Link>

        <h1 className="text-2xl font-extrabold text-slate-900">Unified Tiffzy Checkout</h1>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-800">
          Items from <strong>Food</strong>, <strong>Retail Shops</strong>, and <strong>Supplies</strong> are fulfilled independently by their respective restaurants, shops, and wholesale suppliers.
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700 font-semibold">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            {foodItems.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between font-extrabold">
                  <span className="flex items-center gap-1.5"><UtensilsCrossed size={14} className="text-[var(--supplies-primary)]" /> Food Fulfilment Group</span>
                  <span>₹{foodSubtotal}</span>
                </div>
                <p className="text-slate-500">{foodItems.length} restaurant item(s). Complete restaurant food checkout via your restaurant cart.</p>
                <Link to="/cart" className="inline-block text-[var(--supplies-primary-hover)] font-bold hover:underline">
                  Complete Food Order →
                </Link>
              </div>
            )}

            {retailItems.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between font-extrabold">
                  <span className="flex items-center gap-1.5"><Store size={14} className="text-[var(--supplies-primary)]" /> Retail Shop Fulfilment Group</span>
                  <span>₹{validatedSummary?.retailSubtotal ?? retailSubtotal}</span>
                </div>
                {retailItems.map((i) => (
                  <div key={i.productId} className="flex justify-between text-slate-600">
                    <span>{i.name} × {i.quantity}</span>
                    <span>₹{i.totalPrice}</span>
                  </div>
                ))}
              </div>
            )}

            {suppliesItems.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between font-extrabold">
                  <span className="flex items-center gap-1.5"><Package size={14} className="text-[var(--supplies-primary)]" /> Supplies Fulfilment Group</span>
                  <span>₹{validatedSummary?.suppliesSubtotal ?? suppliesSubtotal}</span>
                </div>
                {suppliesItems.map((i) => (
                  <div key={i.productId} className="flex justify-between text-slate-600">
                    <span>{i.name} × {i.quantity}</span>
                    <span>₹{i.totalPrice}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handlePlaceUnifiedOrder} className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-4 text-xs h-fit">
            <h2 className="text-base font-extrabold">Delivery & Payment</h2>
            <div>
              <label className="block font-semibold mb-1">Delivery Address *</label>
              <input
                type="text"
                required
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="Enter full delivery address"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Payment Mode</label>
              <select
                aria-label="Payment mode"
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none"
              >
                <option value="CASH_ON_DELIVERY">Cash on Delivery</option>
                <option value="CASHFREE">Online Payment (Cashfree)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Notes (optional)</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 outline-none"
              />
            </div>
            <div className="border-t border-slate-200 pt-3 flex justify-between text-sm font-black">
              <span>Total</span>
              <span>₹{validatedSummary?.grandTotal ?? combinedSubtotal}</span>
            </div>
            <button
              type="submit"
              disabled={submitting || (retailItems.length === 0 && suppliesItems.length === 0)}
              className="w-full py-3 rounded-lg bg-[var(--supplies-primary)] text-white font-bold hover:bg-[var(--supplies-primary-hover)] disabled:opacity-50"
            >
              {submitting ? "Processing..." : "Place Orders"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
