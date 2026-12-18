import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { ChefHat, LoaderCircle, Minus, Plus, Search, ShoppingBag, Trash2, UtensilsCrossed, X } from "lucide-react";
import { API } from "../config";
import { showToast } from "../utils/toast";
import {
    ActivePlacedOrdersSection,
    CancelledOrdersSection,
    getOrderTotal,
} from "./ActivePlacedOrdersSection";
import CancelOrderDialog from "./CancelOrderDialog";

const formatMoney = (value) => {
    const amount = Number(value || 0);
    if (!Number.isFinite(amount)) return "₹0.00";
    return `₹${amount.toFixed(2)}`;
};

/**
 * Shared Table Ordering & Send KOT to Kitchen Modal for Owner Panel (/owner and /owner/tables).
 * Matches the Server Panel ordering interface, individual active order cards, and order cancellation workflow.
 */
export default function TableOrderModal({
    isOpen,
    onClose,
    table,
    restaurantId,
    onOrderSuccess,
    onOrderCancelled,
    onOpenAssignServer,
}) {
    const [menuItems, setMenuItems] = useState([]);
    const [loadingMenu, setLoadingMenu] = useState(false);
    const [menuError, setMenuError] = useState("");
    const [activeCategory, setActiveCategory] = useState("ALL");
    const [searchTerm, setSearchTerm] = useState("");
    const [cart, setCart] = useState({});
    const [orderNotes, setOrderNotes] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState("");

    // Order cancellation state (mirrors Server Panel)
    const [cancelOrderTarget, setCancelOrderTarget] = useState(null);
    const [cancelReasonPreset, setCancelReasonPreset] = useState("Mistakenly placed");
    const [cancelCustomReason, setCancelCustomReason] = useState("");
    const [cancellingOrder, setCancellingOrder] = useState(false);
    const [cancelError, setCancelError] = useState("");
    const [cancelledOrderIds, setCancelledOrderIds] = useState([]);
    const [sessionCancelledOrders, setSessionCancelledOrders] = useState([]);

    const submittingRef = useRef(false);
    const clientOperationIdRef = useRef(null);

    // Load active menu items when modal opens
    useEffect(() => {
        if (!isOpen || !restaurantId) return;
        let cancelled = false;

        const fetchMenu = async () => {
            try {
                setLoadingMenu(true);
                setMenuError("");
                const res = await axios.get(`${API}/owner/${restaurantId}/menu`);
                if (cancelled) return;
                const raw = Array.isArray(res.data?.items)
                    ? res.data.items
                    : Array.isArray(res.data)
                    ? res.data
                    : [];
                setMenuItems(raw);
            } catch (err) {
                if (cancelled) return;
                setMenuError(err?.response?.data?.message || err?.message || "Failed to load menu items.");
            } finally {
                if (!cancelled) setLoadingMenu(false);
            }
        };

        fetchMenu();
        return () => {
            cancelled = true;
        };
    }, [isOpen, restaurantId]);

    // Reset transient modal state when opening for a new table
    useEffect(() => {
        if (isOpen && table) {
            setCart({});
            setOrderNotes("");
            setSubmitError("");
            setSearchTerm("");
            setActiveCategory("ALL");
            setCancelOrderTarget(null);
            setCancelError("");
            setCancelledOrderIds([]);
            setSessionCancelledOrders([]);
            clientOperationIdRef.current = null;
        }
    }, [isOpen, table?.id]);

    const categories = useMemo(() => {
        const set = new Set();
        menuItems.forEach((item) => {
            if (item?.category) set.add(String(item.category).trim());
        });
        return ["ALL", ...Array.from(set)];
    }, [menuItems]);

    const filteredMenu = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return menuItems.filter((item) => {
            if (!item) return false;
            if (activeCategory !== "ALL" && String(item.category || "").trim() !== activeCategory) {
                return false;
            }
            if (q) {
                const nameMatch = String(item.name || "").toLowerCase().includes(q);
                const catMatch = String(item.category || "").toLowerCase().includes(q);
                return nameMatch || catMatch;
            }
            return true;
        });
    }, [menuItems, activeCategory, searchTerm]);

    const cartItems = useMemo(() => Object.values(cart), [cart]);

    const cartSubtotal = useMemo(() => {
        return cartItems.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.qty || 0), 0);
    }, [cartItems]);

    const activeOrders = useMemo(() => {
        const raw = Array.isArray(table?.activeOrders)
            ? table.activeOrders
            : Array.isArray(table?.activeSession?.orders)
            ? table.activeSession.orders
            : [];
        return raw.filter((ord) => {
            if (!ord) return false;
            if (String(ord.status || "").toUpperCase() === "CANCELLED") return false;
            if (ord.id && cancelledOrderIds.includes(Number(ord.id))) return false;
            return true;
        });
    }, [table, cancelledOrderIds]);

    const activeOrdersSubtotal = useMemo(() => {
        return activeOrders.reduce((sum, ord) => sum + getOrderTotal(ord), 0);
    }, [activeOrders]);

    const invalidateOperationId = () => {
        clientOperationIdRef.current = null;
    };

    const handleAddToCart = (item) => {
        if (item?.isAvailable === false) return;
        invalidateOperationId();
        setSubmitError("");
        setCart((prev) => {
            const existing = prev[item.id];
            const nextQty = existing ? existing.qty + 1 : 1;
            return {
                ...prev,
                [item.id]: {
                    id: item.id,
                    name: item.name,
                    price: Number(item.price || 0),
                    category: item.category,
                    qty: nextQty,
                },
            };
        });
    };

    const handleUpdateQty = (itemId, delta) => {
        invalidateOperationId();
        setSubmitError("");
        setCart((prev) => {
            const existing = prev[itemId];
            if (!existing) return prev;
            const nextQty = existing.qty + delta;
            if (nextQty <= 0) {
                const copy = { ...prev };
                delete copy[itemId];
                return copy;
            }
            return {
                ...prev,
                [itemId]: { ...existing, qty: nextQty },
            };
        });
    };

    const handleRemoveFromCart = (itemId) => {
        invalidateOperationId();
        setSubmitError("");
        setCart((prev) => {
            const copy = { ...prev };
            delete copy[itemId];
            return copy;
        });
    };

    const handleOpenCancelOrder = (order) => {
        setCancelOrderTarget(order);
        setCancelReasonPreset("Mistakenly placed");
        setCancelCustomReason("");
        setCancelError("");
    };

    const handleConfirmCancelOrder = async () => {
        if (!cancelOrderTarget || !restaurantId || cancellingOrder) return;
        const resolvedReason =
            cancelReasonPreset === "Other"
                ? String(cancelCustomReason || "").trim()
                : String(cancelReasonPreset || "Mistakenly placed").trim();

        if (!resolvedReason) {
            showToast({
                title: "Reason Required",
                message: "Please enter a cancellation reason.",
                variant: "warning",
            });
            return;
        }

        setCancellingOrder(true);
        setCancelError("");
        try {
            const res = await axios.post(
                `${API}/owner/${restaurantId}/orders/${cancelOrderTarget.id}/cancel`,
                { reason: resolvedReason }
            );

            const cancelledOrder = res.data?.order || {
                ...cancelOrderTarget,
                status: "CANCELLED",
                cancellationReason: resolvedReason,
                cancelledAt: new Date().toISOString(),
            };

            const cancelledId = Number(cancelOrderTarget.id);
            if (cancelledId) {
                setCancelledOrderIds((prev) => (prev.includes(cancelledId) ? prev : [...prev, cancelledId]));
            }
            setSessionCancelledOrders((prev) => {
                if (prev.some((o) => Number(o.id) === cancelledId)) return prev;
                return [cancelledOrder, ...prev];
            });

            showToast({
                title: res.data?.alreadyCancelled ? "Order Already Cancelled" : "Order Cancelled",
                message: `Order #${cancelOrderTarget.orderNo || cancelOrderTarget.id} was cancelled (${resolvedReason}).`,
                variant: "success",
            });
            setCancelOrderTarget(null);
            setCancelError("");

            if (onOrderCancelled) {
                await onOrderCancelled(cancelledOrder);
            } else if (onOrderSuccess) {
                await onOrderSuccess(null);
            }
        } catch (err) {
            const msg = err?.response?.data?.message || err?.message || "Failed to cancel order.";
            setCancelError(msg);
            showToast({ title: "Cancellation Failed", message: msg, variant: "error" });
        } finally {
            setCancellingOrder(false);
        }
    };

    const handleSendKOT = async () => {
        if (!table || !restaurantId) return;
        if (submittingRef.current || submitting) return;

        if (cartItems.length === 0) {
            showToast({
                title: "Cart Empty",
                message: "Add menu items before sending KOT to kitchen.",
                variant: "warning",
            });
            return;
        }

        submittingRef.current = true;
        setSubmitting(true);
        setSubmitError("");

        if (!clientOperationIdRef.current) {
            clientOperationIdRef.current = `own_ord_${table.id || table.tableNo}_${Date.now()}_${Math.random()
                .toString(36)
                .slice(2, 9)}`;
        }

        const assignedId = table.assignedWaiterId || table.activeSession?.waiterId || null;
        const assignedName = table.assignedWaiterName || table.activeSession?.waiterName || null;
        const canonicalTableSessionId =
            table.tableSessionId || table.sessionId || table.activeSession?.id || null;

        const payload = {
            clientOperationId: clientOperationIdRef.current,
            idempotencyKey: clientOperationIdRef.current,
            tableNo: table.tableNo,
            tableId: table.id,
            tableSessionId: canonicalTableSessionId,
            waiterId: assignedId || null,
            waiterName: assignedName || null,
            notes: orderNotes.trim() || null,
            items: cartItems.map((i) => ({
                menuItemId: i.id,
                qty: i.qty,
                notes: i.notes || null,
            })),
            orderSource: "POS",
            fulfillment: "DINEIN",
        };

        try {
            const res = await axios.post(`${API}/owner/${restaurantId}/orders`, payload);
            if (res.data?.success || res.data?.order) {
                showToast({
                    title: "KOT Sent to Kitchen!",
                    message: `Order for Table ${table.tableNo} submitted successfully.`,
                    variant: "success",
                });
                clientOperationIdRef.current = null;
                setCart({});
                setOrderNotes("");
                await onOrderSuccess?.(res.data?.order || null);
                onClose?.();
            } else {
                const msg = res.data?.message || "Order submission did not succeed.";
                setSubmitError(msg);
                showToast({ title: "Order Failed", message: msg, variant: "error" });
            }
        } catch (err) {
            const msg = err?.response?.data?.message || err?.message || "Failed to send KOT to kitchen.";
            setSubmitError(msg);
            showToast({ title: "Order Error", message: msg, variant: "error" });
        } finally {
            submittingRef.current = false;
            setSubmitting(false);
        }
    };

    if (!isOpen || !table) return null;

    const assignedServerName = table.assignedWaiterName || table.activeSession?.waiterName || null;

    return (
        <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/65 p-2 sm:p-4 backdrop-blur-sm"
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-labelledby="table-order-modal-title"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-6xl rounded-2xl border border-[color:var(--app-border)]/40 bg-white dark:bg-slate-900 text-[color:var(--app-text)] shadow-2xl flex flex-col max-h-[92vh] overflow-hidden"
            >
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--app-border)]/40 px-4 sm:px-6 py-3.5 shrink-0">
                    <div>
                        <h3 id="table-order-modal-title" className="text-base sm:text-lg font-bold flex items-center gap-2">
                            <UtensilsCrossed className="h-5 w-5 text-orange-500" />
                            <span>Order Food — Table {table.tableNo}</span>
                            <span className="text-xs font-semibold theme-muted">
                                ({table.seats || 4} Seats)
                            </span>
                        </h3>
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-xs">
                            <span className="theme-muted">
                                Section: <strong>{table.section || "Main Floor"}</strong>
                            </span>
                            <span className="theme-muted">•</span>
                            {assignedServerName ? (
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                    <span>👤 Assigned Server:</span>
                                    <strong className="font-extrabold">{assignedServerName}</strong>
                                </span>
                            ) : (
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-0.5 text-[11px] text-slate-500">
                                    No server assigned
                                    {onOpenAssignServer && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onClose?.();
                                                onOpenAssignServer(table);
                                            }}
                                            className="text-orange-500 font-bold hover:underline ml-1"
                                        >
                                            Assign
                                        </button>
                                    )}
                                </span>
                            )}
                            {(table.isOccupied || table.activeSession || activeOrders.length > 0) && (
                                <span className="inline-flex items-center rounded-full bg-blue-500/15 border border-blue-500/30 px-2 py-0.5 text-[10px] font-bold text-blue-600 dark:text-blue-400">
                                    Active Session
                                </span>
                            )}
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-xl border border-[color:var(--app-border)]/40 p-2 theme-muted hover:text-[color:var(--app-text)] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                        aria-label="Close order modal"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3 overflow-y-auto lg:overflow-hidden">
                    {/* Left: Menu Browser */}
                    <div className="lg:col-span-2 flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r border-[color:var(--app-border)]/40 p-3.5 sm:p-4 space-y-3 lg:overflow-y-auto">
                        {/* Search + Categories */}
                        <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                            <div className="relative flex-1">
                                <Search className="h-4 w-4 theme-muted absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    placeholder="Search menu items..."
                                    className="w-full rounded-xl border border-[color:var(--app-border)]/40 bg-transparent pl-9 pr-3 py-2 text-xs outline-none focus:border-orange-500"
                                />
                            </div>
                        </div>

                        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-1 shrink-0">
                            {categories.map((cat) => (
                                <button
                                    key={cat}
                                    type="button"
                                    onClick={() => setActiveCategory(cat)}
                                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                                        activeCategory === cat
                                            ? "bg-orange-500 text-white shadow-xs"
                                            : "theme-muted bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10"
                                    }`}
                                >
                                    {cat}
                                </button>
                            ))}
                        </div>

                        {/* Menu Grid */}
                        {loadingMenu ? (
                            <div className="flex-1 flex items-center justify-center py-12 text-xs theme-muted">
                                Loading active menu...
                            </div>
                        ) : menuError ? (
                            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-500">
                                {menuError}
                            </div>
                        ) : filteredMenu.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-[color:var(--app-border)]/40 p-8 text-center text-xs theme-muted">
                                No matching menu items found.
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 min-[480px]:grid-cols-3 sm:grid-cols-4 gap-2.5 sm:gap-3">
                                {filteredMenu.map((item) => {
                                    const unavailable = item.isAvailable === false;
                                    const inCartQty = cart[item.id]?.qty || 0;
                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            disabled={unavailable}
                                            onClick={() => handleAddToCart(item)}
                                            className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition shadow-xs ${
                                                unavailable
                                                    ? "opacity-50 cursor-not-allowed border-gray-200 dark:border-slate-800 bg-gray-50 dark:bg-slate-900"
                                                    : inCartQty > 0
                                                    ? "border-orange-500 bg-orange-500/5 hover:bg-orange-500/10 cursor-pointer"
                                                    : "border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-orange-500 cursor-pointer"
                                            }`}
                                        >
                                            <div>
                                                <div className="flex items-start justify-between gap-1">
                                                    <p className="font-bold text-xs text-[color:var(--app-text)] line-clamp-2">
                                                        {item.name}
                                                    </p>
                                                    {inCartQty > 0 && (
                                                        <span className="shrink-0 rounded-full bg-orange-500 text-white px-1.5 py-0.5 text-[10px] font-extrabold">
                                                            {inCartQty}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[10px] theme-muted mt-0.5">{item.category}</p>
                                            </div>
                                            <div className="flex justify-between items-center mt-3 pt-1.5 border-t border-gray-100 dark:border-slate-800">
                                                <span className="font-extrabold text-xs text-orange-500">
                                                    {formatMoney(item.price)}
                                                </span>
                                                <span
                                                    className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                                                        unavailable
                                                            ? "bg-red-500/15 text-red-500"
                                                            : "bg-orange-500 text-white"
                                                    }`}
                                                >
                                                    {unavailable ? "Unavailable" : "+ Add"}
                                                </span>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Right: Table Cart & Active Placed Orders */}
                    <div className="flex flex-col min-h-0 p-3.5 sm:p-4 bg-white dark:bg-slate-900 justify-between gap-3 lg:overflow-y-auto">
                        <div className="space-y-3 min-h-0 flex-1 flex flex-col">
                            <div className="border-b border-[color:var(--app-border)]/40 pb-2 shrink-0">
                                <div className="flex items-center justify-between">
                                    <h4 className="font-bold text-sm flex items-center gap-1.5">
                                        <ShoppingBag className="h-4 w-4 text-orange-500" />
                                        <span>Table {table.tableNo} Cart</span>
                                    </h4>
                                    <span className="text-xs font-mono font-bold text-orange-500">
                                        {cartItems.reduce((s, i) => s + i.qty, 0)} Items
                                    </span>
                                </div>
                                {assignedServerName && (
                                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-1 flex items-center gap-1">
                                        <span>👤</span> Assigned Server: <strong>{assignedServerName}</strong>
                                    </p>
                                )}
                            </div>

                            {/* Individual Active Placed Order Cards (Shared with Server Panel) */}
                            <ActivePlacedOrdersSection
                                activeOrders={activeOrders}
                                subtotal={activeOrdersSubtotal}
                                cancellingOrder={cancellingOrder}
                                onCancelOrder={handleOpenCancelOrder}
                                formatMoney={formatMoney}
                            />

                            {/* Cancelled Orders in Current Session */}
                            <CancelledOrdersSection cancelledOrders={sessionCancelledOrders} />

                            {/* New Cart Items */}
                            <div className="flex-1 overflow-y-auto space-y-2 min-h-[100px]">
                                {cartItems.length === 0 ? (
                                    <p className="text-xs theme-muted text-center py-6">
                                        Select menu items on the left to build order.
                                    </p>
                                ) : (
                                    cartItems.map((item) => (
                                        <div
                                            key={item.id}
                                            className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-[color:var(--app-border)]/25 p-2.5 text-xs"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <p className="font-bold text-slate-900 dark:text-white truncate">{item.name}</p>
                                                <p className="text-[10px] theme-muted">
                                                    {formatMoney(item.price)} each
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => handleUpdateQty(item.id, -1)}
                                                    className="rounded-md border border-[color:var(--app-border)]/40 p-1 hover:bg-black/5 dark:hover:bg-white/10"
                                                    aria-label={`Decrease ${item.name} quantity`}
                                                >
                                                    <Minus className="h-3 w-3" />
                                                </button>
                                                <span className="font-mono font-bold w-5 text-center">{item.qty}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => handleUpdateQty(item.id, 1)}
                                                    className="rounded-md border border-[color:var(--app-border)]/40 p-1 hover:bg-black/5 dark:hover:bg-white/10"
                                                    aria-label={`Increase ${item.name} quantity`}
                                                >
                                                    <Plus className="h-3 w-3" />
                                                </button>
                                                <span className="font-bold text-orange-500 ml-1 w-16 text-right font-mono">
                                                    {formatMoney(item.price * item.qty)}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveFromCart(item.id)}
                                                    className="text-red-500 hover:text-red-400 p-1"
                                                    aria-label={`Remove ${item.name}`}
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>

                            {/* Order Notes */}
                            <div className="shrink-0">
                                <input
                                    type="text"
                                    value={orderNotes}
                                    onChange={(e) => {
                                        invalidateOperationId();
                                        setOrderNotes(e.target.value);
                                    }}
                                    placeholder="Kitchen / order notes (optional)..."
                                    className="w-full rounded-xl border border-[color:var(--app-border)]/40 bg-[color:var(--app-bg)] px-3 py-2 text-xs outline-none focus:border-orange-500"
                                />
                            </div>
                        </div>

                        {/* Footer */}
                        <div className="space-y-2.5 pt-3 border-t border-[color:var(--app-border)]/40 shrink-0">
                            {submitError && (
                                <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-500 font-medium">
                                    {submitError}
                                </div>
                            )}

                            {activeOrders.length > 0 && (
                                <div className="flex justify-between items-center text-xs text-slate-600 dark:text-slate-300">
                                    <span>Active Placed Orders Subtotal:</span>
                                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                                        {formatMoney(activeOrdersSubtotal)}
                                    </span>
                                </div>
                            )}

                            <div className="flex items-center justify-between text-sm font-bold">
                                <span>Subtotal:</span>
                                <span className="text-orange-500 font-mono text-base">{formatMoney(cartSubtotal)}</span>
                            </div>

                            <button
                                type="button"
                                disabled={cartItems.length === 0 || submitting}
                                onClick={handleSendKOT}
                                className="w-full rounded-xl bg-orange-500 py-3 text-xs sm:text-sm font-bold text-white hover:bg-orange-600 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-sm flex items-center justify-center gap-2"
                            >
                                {submitting ? (
                                    <LoaderCircle className="h-4 w-4 animate-spin" />
                                ) : (
                                    <ChefHat className="h-4 w-4" />
                                )}
                                {submitting ? "Sending KOT to Kitchen..." : "Send KOT to Kitchen"}
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Cancel Order Confirmation Dialog (Shared with Server Panel) */}
            <CancelOrderDialog
                order={cancelOrderTarget}
                tableNo={table?.tableNo}
                cancelling={cancellingOrder}
                error={cancelError}
                reasonPreset={cancelReasonPreset}
                customReason={cancelCustomReason}
                onReasonPresetChange={setCancelReasonPreset}
                onCustomReasonChange={setCancelCustomReason}
                onClose={() => setCancelOrderTarget(null)}
                onConfirm={handleConfirmCancelOrder}
            />
        </div>
    );
}
