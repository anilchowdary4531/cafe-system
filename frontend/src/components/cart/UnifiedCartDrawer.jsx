import { Link } from "react-router-dom";
import { X, UtensilsCrossed, Store, Package, ShoppingBag } from "lucide-react";
import { useUnifiedCart } from "../../context/UnifiedCartContext";
import UnifiedCartSection from "./UnifiedCartSection";
import UnifiedCartItem from "./UnifiedCartItem";

export default function UnifiedCartDrawer() {
  const {
    foodItems = [],
    retailItems = [],
    suppliesItems = [],
    foodSubtotal = 0,
    retailSubtotal = 0,
    suppliesSubtotal = 0,
    combinedSubtotal = 0,
    totalItemCount = 0,
    drawerOpen = false,
    closeDrawer,
    updateFoodQty,
    removeFoodItem,
    updateRetailQty,
    removeRetailItem,
    updateSupplyQty,
    removeSupplyItem,
    isWholesaleBuyer = false,
  } = useUnifiedCart() || {};

  if (!drawerOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex justify-end" role="dialog" aria-label="Tiffzy Unified Cart">
      <div className="bg-[#f8fafc] w-full max-w-md h-full flex flex-col justify-between p-5 overflow-y-auto shadow-2xl">
        <div className="space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <ShoppingBag size={18} className="text-[var(--supplies-primary)]" />
              <h2 className="text-base font-extrabold text-slate-900">
                Tiffzy Cart ({totalItemCount})
              </h2>
            </div>
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="Close cart"
              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50"
            >
              <X size={16} />
            </button>
          </div>

          {totalItemCount === 0 ? (
            <div className="py-12 text-center space-y-3">
              <ShoppingBag size={32} className="mx-auto text-slate-300" />
              <div className="font-bold text-sm text-slate-800">Your Tiffzy cart is empty</div>
              <p className="text-xs text-slate-500">
                Add items from Food ordering, Retail Shops, or Supplies Marketplace.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Food Section */}
              <UnifiedCartSection
                title="Food"
                icon={UtensilsCrossed}
                subtotal={foodSubtotal}
                count={foodItems.reduce((s, i) => s + i.quantity, 0)}
              >
                {foodItems.map((item) => (
                  <UnifiedCartItem
                    key={item.cartKey}
                    name={item.name}
                    subtitle={item.restaurantName}
                    price={item.price}
                    quantity={item.quantity}
                    totalPrice={item.totalPrice}
                    onDecrement={() => updateFoodQty && updateFoodQty(item.id, item.quantity - 1)}
                    onIncrement={() => updateFoodQty && updateFoodQty(item.id, item.quantity + 1)}
                    onRemove={() => removeFoodItem && removeFoodItem(item.id)}
                  />
                ))}
              </UnifiedCartSection>

              {/* Retail Shops Section */}
              <UnifiedCartSection
                title="Retail Shops"
                icon={Store}
                subtotal={retailSubtotal}
                count={retailItems.reduce((s, i) => s + i.quantity, 0)}
              >
                {retailItems.map((item) => (
                  <UnifiedCartItem
                    key={item.productId}
                    name={item.name}
                    subtitle={`${item.shopName} • ${item.unit}`}
                    price={item.price}
                    quantity={item.quantity}
                    totalPrice={item.totalPrice}
                    onDecrement={() => updateRetailQty && updateRetailQty(item.productId, item.quantity - 1)}
                    onIncrement={() => updateRetailQty && updateRetailQty(item.productId, item.quantity + 1)}
                    onRemove={() => removeRetailItem && removeRetailItem(item.productId)}
                  />
                ))}
              </UnifiedCartSection>

              {/* Supplies Section */}
              <UnifiedCartSection
                title="Supplies"
                icon={Package}
                subtotal={suppliesSubtotal}
                count={suppliesItems.reduce((s, i) => s + i.quantity, 0)}
              >
                {suppliesItems.map((item) => {
                  const step = Number(item.quantityIncrement || 1);
                  const minQty = isWholesaleBuyer ? Number(item.moq || 1) : 1;
                  const nextDec = Number((item.quantity - step).toFixed(3));
                  const nextInc = Number((item.quantity + step).toFixed(3));
                  return (
                    <UnifiedCartItem
                      key={item.productId}
                      name={item.name}
                      subtitle={`${item.supplierName} • ${item.unit}`}
                      price={item.price}
                      quantity={item.quantity}
                      totalPrice={item.totalPrice}
                      badge={isWholesaleBuyer ? `MOQ ${minQty}` : undefined}
                      onDecrement={() =>
                        updateSupplyQty && updateSupplyQty(item, nextDec < minQty ? 0 : nextDec)
                      }
                      onIncrement={() => {
                        if (item.availableStock != null && nextInc > Number(item.availableStock)) return;
                        updateSupplyQty && updateSupplyQty(item, nextInc);
                      }}
                      onRemove={() => removeSupplyItem && removeSupplyItem(item)}
                    />
                  );
                })}
              </UnifiedCartSection>
            </div>
          )}
        </div>

        {totalItemCount > 0 && (
          <div className="border-t border-slate-200 pt-4 space-y-3 bg-[#f8fafc]">
            <div className="flex items-center justify-between text-sm font-black text-slate-900">
              <span>Combined Subtotal</span>
              <span>₹{combinedSubtotal}</span>
            </div>
            <Link
              to="/checkout"
              onClick={closeDrawer}
              className="block w-full text-center py-3 rounded-lg bg-[var(--supplies-primary)] text-white text-sm font-bold hover:bg-[var(--supplies-primary-hover)] transition"
            >
              Proceed to Unified Checkout
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
