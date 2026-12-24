import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useCart } from "./CartContext";
import { useAuth } from "./AuthContext";
import { api } from "../utils/apiClient";
import { getActiveStaffSession } from "../utils/staffSessionStorage";
import { CART_ACCOUNT_CHANGE_EVENT, clearStaleGuestCartStorage } from "../utils/cartReset";

const UnifiedCartContext = createContext(null);

const RETAIL_STORAGE_PREFIX = "tiffzy_retail_cart";
const SUPPLIES_GUEST_KEY = "tiffzy_supplies_guest_cart";
const OWNER_ROLES = new Set(["OWNER", "MANAGER", "SUPER_ADMIN"]);
const round2 = (n) => Number(Number(n || 0).toFixed(2));
const getRetailStorageKey = (accountKey) => `${RETAIL_STORAGE_PREFIX}:${accountKey || "guest"}`;

const readJsonArray = (key) => {
  try {
    if (typeof window === "undefined") return [];
    const parsed = JSON.parse(localStorage.getItem(key));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeJsonArray = (key, arr) => {
  try {
    if (typeof window !== "undefined") {
      localStorage.setItem(key, JSON.stringify(arr));
    }
  } catch {
    // ignore storage errors
  }
};

export function useUnifiedCart() {
  return useContext(UnifiedCartContext) || {};
}

export function UnifiedCartProvider({ children }) {
  const { cart: rawFoodCart = [], addToCart: addFoodToCart, updateQuantity: updateFoodQty, removeFromCart: removeFoodItem, clearCart: clearFoodCart } = useCart() || {};
  const { user, staffToken, customer, customerToken } = useAuth() || {};

  const activeStaff = getActiveStaffSession();
  const effectiveUser = user || activeStaff?.user || null;
  const effectiveStaffToken = staffToken || activeStaff?.token || null;
  const effectiveCustomerToken =
    customerToken || (typeof window !== "undefined" ? localStorage.getItem("customerToken") : null);
  const isWholesaleBuyer = Boolean(
    effectiveStaffToken && OWNER_ROLES.has(String(effectiveUser?.role || "").toUpperCase())
  );

  const accountIdentityKey = useMemo(() => {
    if (isWholesaleBuyer && effectiveUser?.id) return `staff:${effectiveUser.id}`;
    if (effectiveCustomerToken && customer?.id) return `customer:${customer.id}`;
    if (effectiveCustomerToken) return "customer:active";
    return "guest";
  }, [isWholesaleBuyer, effectiveUser?.id, effectiveCustomerToken, customer?.id]);

  const [retailItems, setRetailItems] = useState(() =>
    accountIdentityKey === "guest" ? [] : readJsonArray(getRetailStorageKey(accountIdentityKey))
  );
  const [suppliesItems, setSuppliesItems] = useState([]);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const requestEpochRef = useRef(0);
  const abortControllerRef = useRef(null);

  const foodItems = useMemo(
    () =>
      (Array.isArray(rawFoodCart) ? rawFoodCart : []).map((item) => ({
        id: item.id || item.menuItemId || item.cartKey,
        cartKey: item.cartKey || item.id || item.menuItemId,
        name: item.name || item.title || "Food Item",
        restaurantName: item.restaurantName || item.restaurant?.name || "Restaurant",
        price: round2(item.price || 0),
        quantity: Number(item.quantity || 1),
        totalPrice: round2((item.price || 0) * (item.quantity || 1)),
        raw: item,
      })),
    [rawFoodCart]
  );

  const refreshSuppliesFromBackend = useCallback(async () => {
    requestEpochRef.current += 1;
    const epoch = requestEpochRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (accountIdentityKey === "guest") {
      setSuppliesItems([]);
      return;
    }

    if (isWholesaleBuyer) {
      try {
        const res = await api.get("/api/supply-cart", { signal: controller.signal });
        if (epoch !== requestEpochRef.current) return;
        const items = (res.data?.items || []).map((i) => ({
          id: i.id,
          productId: i.productId,
          name: i.productName || i.name,
          supplierName: i.supplierName || "Supplier",
          unit: i.unit || "UNIT",
          moq: Number(i.moq || 1),
          quantityIncrement: Number(i.quantityIncrement || 1),
          availableStock: i.availableStock ?? 999,
          price: round2(i.finalPrice || i.unitPrice || 0),
          quantity: Number(i.quantity || 1),
          totalPrice: round2(i.itemTotal || (i.finalPrice || 0) * (i.quantity || 1)),
        }));
        setSuppliesItems(items);
      } catch {
        if (epoch !== requestEpochRef.current) return;
        setSuppliesItems([]);
      }
      return;
    }

    if (effectiveCustomerToken) {
      try {
        // Merge any guest supplies items on login
        const guest = readJsonArray(SUPPLIES_GUEST_KEY);
        if (guest.length > 0) {
          for (const g of guest) {
            if (epoch !== requestEpochRef.current) return;
            await api.post("/api/customer/supply-cart/items", {
              productId: g.productId,
              quantity: Math.max(Number(g.moq || 1), Number(g.quantity || 1)),
            }).catch(() => {});
          }
          writeJsonArray(SUPPLIES_GUEST_KEY, []);
        }
        const res = await api.get("/api/customer/supply-cart", { signal: controller.signal });
        if (epoch !== requestEpochRef.current) return;
        const items = (res.data?.items || []).map((i) => ({
          id: i.id,
          productId: i.productId,
          name: i.productName,
          supplierName: i.supplierName || "Supplier",
          unit: i.unit || "UNIT",
          moq: Number(i.moq || 1),
          quantityIncrement: Number(i.quantityIncrement || 1),
          availableStock: i.availableStock ?? 999,
          price: round2(i.finalPrice || 0),
          quantity: Number(i.quantity || 1),
          totalPrice: round2(i.itemTotal || (i.finalPrice || 0) * (i.quantity || 1)),
        }));
        setSuppliesItems(items);
      } catch {
        if (epoch !== requestEpochRef.current) return;
        setSuppliesItems([]);
      }
    }
  }, [accountIdentityKey, isWholesaleBuyer, effectiveCustomerToken]);

  // Isolate and sync carts whenever authenticated account changes
  useEffect(() => {
    setDrawerOpen(false);
    setSuppliesItems([]);
    if (accountIdentityKey === "guest") {
      clearStaleGuestCartStorage();
      setRetailItems([]);
    } else {
      setRetailItems(readJsonArray(getRetailStorageKey(accountIdentityKey)));
    }
    try {
      window.dispatchEvent(
        new CustomEvent(CART_ACCOUNT_CHANGE_EVENT, { detail: { accountKey: accountIdentityKey } })
      );
    } catch {
      // ignore event errors
    }
    refreshSuppliesFromBackend();
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [accountIdentityKey, refreshSuppliesFromBackend]);

  // Immediately clear visible cart state & cancel in-flight requests on logout
  useEffect(() => {
    const handleReset = () => {
      requestEpochRef.current += 1;
      abortControllerRef.current?.abort();
      setDrawerOpen(false);
      setSuppliesItems([]);
      setRetailItems([]);
      try {
        localStorage.removeItem(RETAIL_STORAGE_PREFIX);
        localStorage.removeItem(getRetailStorageKey("guest"));
        localStorage.removeItem(SUPPLIES_GUEST_KEY);
      } catch {
        // ignore storage errors
      }
    };
    window.addEventListener("tiffzy:cart:reset", handleReset);
    window.addEventListener("auth:logout", handleReset);
    return () => {
      window.removeEventListener("tiffzy:cart:reset", handleReset);
      window.removeEventListener("auth:logout", handleReset);
    };
  }, []);

  const addRetailItem = useCallback((product, shop, qty = 1) => {
    const addQty = Math.max(1, Number(qty || 1));
    setRetailItems((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      const next = existing
        ? prev.map((i) =>
            i.productId === product.id
              ? {
                  ...i,
                  quantity: i.quantity + addQty,
                  totalPrice: round2((i.quantity + addQty) * i.price),
                }
              : i
          )
        : [
            ...prev,
            {
              id: `retail-${product.id}`,
              productId: product.id,
              shopId: shop?.id || product.shopId,
              shopName: shop?.shopName || "Retail Shop",
              name: product.productName,
              unit: product.unit || "PIECE",
              price: round2(product.sellingPrice),
              availableQuantity: Number(product.availableQuantity ?? 999),
              quantity: addQty,
              totalPrice: round2(product.sellingPrice * addQty),
            },
          ];
      writeJsonArray(getRetailStorageKey(accountIdentityKey), next);
      return next;
    });
  }, [accountIdentityKey]);

  const updateRetailQty = useCallback((productId, nextQty) => {
    setRetailItems((prev) => {
      const next =
        nextQty <= 0
          ? prev.filter((i) => i.productId !== productId)
          : prev.map((i) =>
              i.productId === productId
                ? { ...i, quantity: nextQty, totalPrice: round2(nextQty * i.price) }
                : i
            );
      writeJsonArray(getRetailStorageKey(accountIdentityKey), next);
      return next;
    });
  }, [accountIdentityKey]);

  const clearRetailCart = useCallback(() => {
    writeJsonArray(getRetailStorageKey(accountIdentityKey), []);
    setRetailItems([]);
  }, [accountIdentityKey]);

  const addSupplyItem = useCallback(
    async (product, qty = null) => {
      const minQty = isWholesaleBuyer ? Number(product.moq || 1) : 1;
      const targetQty = Math.max(minQty, Number(qty || minQty));
      const existing = suppliesItems.find((i) => Number(i.productId) === Number(product.id));
      const nextQty = existing ? Number((Number(existing.quantity || 0) + targetQty).toFixed(3)) : targetQty;

      if (isWholesaleBuyer) {
        await api.post("/api/supply-cart/items", { productId: product.id, quantity: nextQty });
        await refreshSuppliesFromBackend();
        return;
      }
      if (effectiveCustomerToken) {
        const res = await api.post("/api/customer/supply-cart/items", { productId: product.id, quantity: nextQty });
        const items = (res.data?.items || []).map((i) => ({
          id: i.id,
          productId: i.productId,
          name: i.productName,
          supplierName: i.supplierName || "Supplier",
          unit: i.unit || "UNIT",
          moq: Number(i.moq || 1),
          quantityIncrement: Number(i.quantityIncrement || 1),
          availableStock: i.availableStock ?? 999,
          price: round2(i.finalPrice || 0),
          quantity: Number(i.quantity || 1),
          totalPrice: round2(i.itemTotal || (i.finalPrice || 0) * (i.quantity || 1)),
        }));
        setSuppliesItems(items);
        return;
      }
      // Guest persistence
      setSuppliesItems((prev) => {
        const existingGuest = prev.find((i) => i.productId === product.id);
        const next = existingGuest
          ? prev.map((i) =>
              i.productId === product.id
                ? { ...i, quantity: i.quantity + targetQty, totalPrice: round2((i.quantity + targetQty) * i.price) }
                : i
            )
          : [
              ...prev,
              {
                id: `sup-${product.id}`,
                productId: product.id,
                name: product.name,
                supplierName: product.supplierName || "Supplier",
                unit: product.unit || "UNIT",
                moq: Number(product.moq || 1),
                quantityIncrement: Number(product.quantityIncrement || 1),
                availableStock: product.availableStock ?? 999,
                price: round2(product.finalPrice),
                quantity: targetQty,
                totalPrice: round2(product.finalPrice * targetQty),
              },
            ];
        writeJsonArray(SUPPLIES_GUEST_KEY, next);
        return next;
      });
    },
    [isWholesaleBuyer, effectiveCustomerToken, refreshSuppliesFromBackend, suppliesItems]
  );

  const updateSupplyQty = useCallback(
    async (item, nextQty) => {
      if (isWholesaleBuyer) {
        if (nextQty <= 0) await api.delete(`/api/supply-cart/items/${item.id}`);
        else await api.put(`/api/supply-cart/items/${item.id}`, { quantity: nextQty });
        await refreshSuppliesFromBackend();
        return;
      }
      if (effectiveCustomerToken) {
        const res =
          nextQty <= 0
            ? await api.delete(`/api/customer/supply-cart/items/${item.id}`)
            : await api.put(`/api/customer/supply-cart/items/${item.id}`, { quantity: nextQty });
        const items = (res.data?.items || []).map((i) => ({
          id: i.id,
          productId: i.productId,
          name: i.productName,
          supplierName: i.supplierName || "Supplier",
          unit: i.unit || "UNIT",
          moq: Number(i.moq || 1),
          price: round2(i.finalPrice || 0),
          quantity: Number(i.quantity || 1),
          totalPrice: round2(i.itemTotal || (i.finalPrice || 0) * (i.quantity || 1)),
        }));
        setSuppliesItems(items);
        return;
      }
      setSuppliesItems((prev) => {
        const next =
          nextQty <= 0
            ? prev.filter((i) => i.productId !== item.productId)
            : prev.map((i) =>
                i.productId === item.productId
                  ? { ...i, quantity: nextQty, totalPrice: round2(nextQty * i.price) }
                  : i
              );
        writeJsonArray(SUPPLIES_GUEST_KEY, next);
        return next;
      });
    },
    [isWholesaleBuyer, effectiveCustomerToken, refreshSuppliesFromBackend]
  );

  const clearSuppliesCart = useCallback(() => {
    writeJsonArray(SUPPLIES_GUEST_KEY, []);
    setSuppliesItems([]);
  }, []);

  const foodSubtotal = useMemo(() => round2(foodItems.reduce((s, i) => s + i.totalPrice, 0)), [foodItems]);
  const retailSubtotal = useMemo(() => round2(retailItems.reduce((s, i) => s + i.totalPrice, 0)), [retailItems]);
  const suppliesSubtotal = useMemo(() => round2(suppliesItems.reduce((s, i) => s + i.totalPrice, 0)), [suppliesItems]);
  const combinedSubtotal = round2(foodSubtotal + retailSubtotal + suppliesSubtotal);

  const totalItemCount = useMemo(
    () =>
      foodItems.reduce((s, i) => s + i.quantity, 0) +
      retailItems.reduce((s, i) => s + i.quantity, 0) +
      suppliesItems.reduce((s, i) => s + i.quantity, 0),
    [foodItems, retailItems, suppliesItems]
  );

  return (
    <UnifiedCartContext.Provider
      value={{
        foodItems,
        retailItems,
        suppliesItems,
        foodSubtotal,
        retailSubtotal,
        suppliesSubtotal,
        combinedSubtotal,
        totalItemCount,
        drawerOpen,
        openDrawer: () => setDrawerOpen(true),
        closeDrawer: () => setDrawerOpen(false),
        addFoodToCart,
        updateFoodQty,
        removeFoodItem,
        clearFoodCart,
        addRetailItem,
        updateRetailQty,
        removeRetailItem: (productId) => updateRetailQty(productId, 0),
        clearRetailCart,
        addSupplyItem,
        updateSupplyQty,
        removeSupplyItem: (item) => updateSupplyQty(item, 0),
        clearSuppliesCart,
        refreshSuppliesFromBackend,
        isWholesaleBuyer,
      }}
    >
      {children}
    </UnifiedCartContext.Provider>
  );
}
