import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { showToast } from "../utils/toast";
import {
    ORDER_FLOW_SCOPES,
    resolveOrderFlowScope,
    setStoredOrderFlowScope,
} from "../utils/orderFlow";
import {
    CART_ACCOUNT_CHANGE_EVENT,
    CART_RESET_EVENT,
    clearStaleGuestCartStorage,
    getActiveCartAccountKey,
} from "../utils/cartReset";

const CartContext = createContext();

const STORAGE_PREFIX = "cafe_system:cart";

const getStorageKey = (scope, accountKey = getActiveCartAccountKey()) => {
    if (scope === ORDER_FLOW_SCOPES.ONLINE) {
        return `${STORAGE_PREFIX}:online:${accountKey || "guest"}`;
    }
    return `${STORAGE_PREFIX}:${scope}`;
};

const readStoredCartByKey = (key) => {
    try {
        const parsed = JSON.parse(localStorage.getItem(key));
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const readStoredCart = (scope, accountKey = getActiveCartAccountKey()) => {
    if (scope === ORDER_FLOW_SCOPES.ONLINE) {
        if (!accountKey || accountKey === "guest") {
            return [];
        }
        return readStoredCartByKey(getStorageKey(scope, accountKey));
    }
    return readStoredCartByKey(getStorageKey(scope, accountKey));
};

const writeStoredCart = (scope, cart, accountKey = getActiveCartAccountKey()) => {
    try {
        localStorage.setItem(getStorageKey(scope, accountKey), JSON.stringify(cart));
    } catch {
        // ignore storage access failures
    }
};

export function CartProvider({ children }) {
    const location = useLocation();
    const accountKeyRef = useRef(getActiveCartAccountKey());
    const [cartsByScope, setCartsByScope] = useState(() => {
        const initialAccount = accountKeyRef.current;
        if (initialAccount === "guest") {
            clearStaleGuestCartStorage();
        }
        return {
            [ORDER_FLOW_SCOPES.ONLINE]: readStoredCart(ORDER_FLOW_SCOPES.ONLINE, initialAccount),
            [ORDER_FLOW_SCOPES.TABLE]: readStoredCart(ORDER_FLOW_SCOPES.TABLE, initialAccount),
        };
    });
    const [activeScope, setActiveScope] = useState(() => resolveOrderFlowScope(window.location.pathname));

    useEffect(() => {
        const nextScope = resolveOrderFlowScope(location.pathname);
        setActiveScope(nextScope);
    }, [location.pathname]);

    useEffect(() => {
        const handleCartReset = () => {
            accountKeyRef.current = "guest";
            clearStaleGuestCartStorage();
            setCartsByScope({
                [ORDER_FLOW_SCOPES.ONLINE]: [],
                [ORDER_FLOW_SCOPES.TABLE]: [],
            });
        };

        const handleAccountChange = (event) => {
            const nextKey = event?.detail?.accountKey || getActiveCartAccountKey();
            accountKeyRef.current = nextKey;
            if (nextKey === "guest") {
                clearStaleGuestCartStorage();
            }
            setCartsByScope((prev) => ({
                ...prev,
                [ORDER_FLOW_SCOPES.ONLINE]: readStoredCart(ORDER_FLOW_SCOPES.ONLINE, nextKey),
            }));
        };

        const handleStorage = (event) => {
            if (!event || ["customerToken", "customer", "staffToken", "auth_token"].includes(event.key)) {
                const nextKey = getActiveCartAccountKey();
                if (nextKey !== accountKeyRef.current) {
                    handleAccountChange({ detail: { accountKey: nextKey } });
                }
            }
        };

        window.addEventListener(CART_RESET_EVENT, handleCartReset);
        window.addEventListener("auth:logout", handleCartReset);
        window.addEventListener(CART_ACCOUNT_CHANGE_EVENT, handleAccountChange);
        window.addEventListener("storage", handleStorage);
        return () => {
            window.removeEventListener(CART_RESET_EVENT, handleCartReset);
            window.removeEventListener("auth:logout", handleCartReset);
            window.removeEventListener(CART_ACCOUNT_CHANGE_EVENT, handleAccountChange);
            window.removeEventListener("storage", handleStorage);
        };
    }, []);

    const scope = activeScope === ORDER_FLOW_SCOPES.TABLE ? ORDER_FLOW_SCOPES.TABLE : ORDER_FLOW_SCOPES.ONLINE;
    const cart = cartsByScope[scope] || [];

    const updateCart = useCallback((updater) => {
        setCartsByScope((prev) => {
            const currentScope = resolveOrderFlowScope(window.location.pathname) || scope;
            const active = currentScope === ORDER_FLOW_SCOPES.TABLE ? ORDER_FLOW_SCOPES.TABLE : ORDER_FLOW_SCOPES.ONLINE;
            const currentCart = prev[active] || [];
            const nextCart = typeof updater === "function" ? updater(currentCart) : updater;
            const normalized = Array.isArray(nextCart) ? nextCart : [];

            if (normalized === currentCart) return prev;

            writeStoredCart(active, normalized, accountKeyRef.current);
            setStoredOrderFlowScope(active);

            return {
                ...prev,
                [active]: normalized,
            };
        });

        const currentScope = resolveOrderFlowScope(window.location.pathname) || scope;
        setActiveScope(currentScope === ORDER_FLOW_SCOPES.TABLE ? ORDER_FLOW_SCOPES.TABLE : ORDER_FLOW_SCOPES.ONLINE);
    }, [scope]);

    const getItemKey = (i) => i?.cartKey || (i?.variantId ? `${i?.id || i?.menuItemId}_var_${i.variantId}` : (i?.id || i?.menuItemId));

    const addToCart = useCallback((item, { silent = false } = {}) => {
        if (!item) return;
        const normalizedId = item.id || item.menuItemId || item.cartKey;
        const itemKey = item.cartKey || (item.variantId ? `${normalizedId}_var_${item.variantId}` : normalizedId);
        const addQty = Math.max(1, Number(item.quantity || item.qty || 1));

        updateCart((currentCart) => {
            const existing = currentCart.find((i) => getItemKey(i) === itemKey);
            if (existing) {
                return currentCart.map((i) =>
                    getItemKey(i) === itemKey ? { ...i, quantity: (i.quantity || 0) + addQty } : i
                );
            }

            return [...currentCart, { ...item, id: normalizedId, quantity: addQty }];
        });

        if (!silent) {
            const itemName = String(item?.name || "Item");
            showToast({
                title: "Added to cart",
                message: itemName,
                variant: "success",
                actionLabel: "Undo",
                onAction: () => {
                    updateCart((currentCart) => {
                        const existing = currentCart.find((i) => getItemKey(i) === itemKey);
                        if (!existing) return currentCart;
                        if (Number(existing.quantity || 0) <= addQty) {
                            return currentCart.filter((i) => getItemKey(i) !== itemKey);
                        }
                        return currentCart.map((i) =>
                            getItemKey(i) === itemKey ? { ...i, quantity: i.quantity - addQty } : i
                        );
                    });
                },
            });
        }
    }, [updateCart]);

    const increaseQty = useCallback((id) => {
        updateCart((currentCart) =>
            currentCart.map((i) => (i.id === id || i.cartKey === id || getItemKey(i) === id ? { ...i, quantity: (i.quantity || 0) + 1 } : i))
        );
    }, [updateCart]);

    const decreaseQty = useCallback((id) => {
        updateCart((currentCart) =>
            currentCart
                .map((i) => (i.id === id || i.cartKey === id || getItemKey(i) === id ? { ...i, quantity: (i.quantity || 0) - 1 } : i))
                .filter((i) => (i.quantity || 0) > 0)
        );
    }, [updateCart]);

    const removeFromCart = useCallback((id) => {
        updateCart((currentCart) => currentCart.filter((item) => item.id !== id && item.cartKey !== id && getItemKey(item) !== id));
    }, [updateCart]);

    const clearCart = useCallback(() => {
        updateCart([]);
    }, [updateCart]);

    const total = cart.reduce((sum, i) => sum + Number(i.price || 0) * Math.max(1, Number(i.quantity || i.qty || 1)), 0);

    const value = useMemo(
        () => ({
            cart,
            addToCart,
            increaseQty,
            decreaseQty,
            removeFromCart,
            clearCart,
            total,
        }),
        [addToCart, cart, clearCart, decreaseQty, increaseQty, removeFromCart, total]
    );

    return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export const useCart = () => useContext(CartContext) || { cart: [], addToCart: () => {}, total: 0, increaseQty: () => {}, decreaseQty: () => {}, removeFromCart: () => {}, clearCart: () => {} };
