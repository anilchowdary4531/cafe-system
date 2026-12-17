import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import CheckoutPrompt from "../components/CheckoutPrompt";
import ThankYou from "../pages/ThankYou";
import { RestaurantContextProvider } from "../context/RestaurantContext";
import { AuthProvider } from "../context/AuthContext";
import { api } from "../utils/apiClient";

const mockNavigate = vi.fn();

vi.mock("react-router-dom", async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        useNavigate: () => mockNavigate,
    };
});

vi.mock("../utils/apiClient", async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        api: {
            ...actual.api,
            post: vi.fn(),
            get: vi.fn(),
        },
        invalidateGetCache: vi.fn(),
    };
});

describe("Cash on Table Checkout & ThankYou Flow", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        localStorage.clear();
        localStorage.setItem("cafe_system:order_flow_scope:v1", "qr:beanhouse:A3");
        localStorage.setItem(
            "cafe_system:restaurant_context:qr:beanhouse:A3",
            JSON.stringify({ slug: "beanhouse", name: "Bean House", id: 1, tableNo: "A3" })
        );
    });

    it("1. Guest selects Cash on Table on /m/beanhouse/A3, places order without /payments/verify or Cashfree, and navigates with PENDING status", async () => {
        const mockCart = [
            { id: 10, name: "Latte", price: 180, quantity: 1 },
            { id: 11, name: "Espresso", price: 120, quantity: 1 },
        ];
        const clearCart = vi.fn();
        const onClose = vi.fn();

        api.get.mockResolvedValue({ data: { cashfree: { configured: true } } });
        api.post.mockImplementation(async (url) => {
            if (url === "/customer/checkout/preview") {
                return {
                    data: {
                        ok: true,
                        billing: {
                            subtotal: 300,
                            tax: 14.29,
                            taxes: [{ name: "GST", rate: 5, amount: 14.29, isInclusive: true }],
                            charges: [{ name: "Packaging Charge", amount: 10, type: "FIXED" }],
                            total: 310,
                            couponDiscount: 0,
                            loyaltyDiscount: 0,
                        },
                    },
                };
            }
            if (url === "/r/beanhouse/order") {
                return {
                    data: {
                        message: "Order placed successfully",
                        order: {
                            id: 501,
                            orderNo: "BH-A3-501",
                            total: 310,
                            status: "PLACED",
                            paymentMode: "CASH",
                            paymentStatus: "PENDING",
                        },
                    },
                };
            }
            throw new Error(`Unexpected POST to ${url}`);
        });

        render(
            <MemoryRouter initialEntries={["/m/beanhouse/A3"]}>
                <AuthProvider>
                    <RestaurantContextProvider initialValue={{ slug: "beanhouse", name: "Bean House", id: 1, tableNo: "A3" }}>
                        <Routes>
                            <Route
                                path="/m/:slug/:table"
                                element={<CheckoutPrompt open={true} onClose={onClose} cart={mockCart} clearCart={clearCart} />}
                            />
                        </Routes>
                    </RestaurantContextProvider>
                </AuthProvider>
            </MemoryRouter>
        );

        await waitFor(() => {
            expect(screen.getAllByText("₹300.00").length).toBeGreaterThan(0);
            expect(screen.getByText(/14\.29/)).toBeInTheDocument();
            expect(screen.getByText("₹10.00")).toBeInTheDocument();
            expect(screen.getByText("Rs 310.00")).toBeInTheDocument();
        });

        // Select Cash on Table
        const cashBtn = screen.getByText("Cash on Table").closest("button");
        fireEvent.click(cashBtn);

        const submitBtn = screen.getByRole("button", { name: /place table order/i });
        fireEvent.click(submitBtn);
        // Second immediate click should not fire duplicate order request
        fireEvent.click(submitBtn);

        await waitFor(() => {
            expect(clearCart).toHaveBeenCalledTimes(1);
            expect(onClose).toHaveBeenCalledTimes(1);
            expect(mockNavigate).toHaveBeenCalledTimes(1);
        });

        const orderPosts = api.post.mock.calls.filter(([url]) => url === "/r/beanhouse/order");
        expect(orderPosts).toHaveLength(1);
        expect(orderPosts[0][1]).toMatchObject({
            tableNumber: "A3",
            fulfillment: "dinein",
            paymentMethod: "CASH",
        });
        expect(orderPosts[0][1].clientOperationId).toBeTruthy();

        // Must NEVER call staff /payments/verify or Cashfree /api/payments/create-order
        const forbiddenCalls = api.post.mock.calls.filter(([url]) =>
            url.includes("/payments/verify") || url.includes("/api/payments/create-order")
        );
        expect(forbiddenCalls).toHaveLength(0);

        // Must NOT show "Authentication required"
        expect(screen.queryByText(/authentication required/i)).not.toBeInTheDocument();

        // Navigates to ThankYou with paymentMode=CASH & paymentStatus=PENDING
        const [navUrl, navOptions] = mockNavigate.mock.calls[0];
        expect(navUrl).toContain("paymentMode=CASH");
        expect(navUrl).toContain("paymentStatus=PENDING");
        expect(navOptions?.state).toMatchObject({
            orderId: 501,
            orderNo: "BH-A3-501",
            amount: 310,
            paymentMode: "CASH",
            paymentStatus: "PENDING",
            fulfillment: "dinein",
        });
    });

    it("2. ThankYou page renders Cash on Table confirmation with PENDING payment status and order tracking", () => {
        render(
            <MemoryRouter
                initialEntries={[
                    {
                        pathname: "/orders/thank-you",
                        search: "?slug=beanhouse&orderNo=BH-A3-501&orderId=501&amount=310.00&fulfillment=dinein&paymentMode=CASH&paymentStatus=PENDING",
                    },
                ]}
            >
                <RestaurantContextProvider initialValue={{ slug: "beanhouse", name: "Bean House", id: 1, tableNo: "A3" }}>
                    <Routes>
                        <Route path="/orders/thank-you" element={<ThankYou />} />
                    </Routes>
                </RestaurantContextProvider>
            </MemoryRouter>
        );

        expect(screen.getByText("Order Placed Successfully")).toBeInTheDocument();
        expect(screen.getByText("Cash on Table")).toBeInTheDocument();
        expect(screen.getByText("PENDING")).toBeInTheDocument();
        expect(screen.getByText("Order Tracking")).toBeInTheDocument();
    });

    it("3. Online Cashfree flow still creates Cashfree payment session (regression check)", async () => {
        const mockCart = [{ id: 10, name: "Latte", price: 180, quantity: 1 }];

        api.get.mockResolvedValue({ data: { cashfree: { configured: true } } });
        api.post.mockImplementation(async (url) => {
            if (url === "/customer/checkout/preview") {
                return { data: { ok: true, billing: { subtotal: 180, tax: 0, total: 180, taxes: [], charges: [] } } };
            }
            if (url === "/r/beanhouse/order") {
                return { data: { order: { id: 601, orderNo: "BH-A3-601", total: 180 } } };
            }
            if (url === "/api/payments/create-order") {
                return { data: { payment_session_id: "cf_sess_123", is_production: false } };
            }
            return { data: {} };
        });

        window.Cashfree = vi.fn(() => ({
            checkout: vi.fn().mockResolvedValue({ error: { message: "closed" } }),
        }));

        render(
            <MemoryRouter initialEntries={["/m/beanhouse/A3"]}>
                <AuthProvider>
                    <RestaurantContextProvider initialValue={{ slug: "beanhouse", name: "Bean House", id: 1, tableNo: "A3" }}>
                        <Routes>
                            <Route
                                path="/m/:slug/:table"
                                element={<CheckoutPrompt open={true} onClose={() => {}} cart={mockCart} clearCart={() => {}} />}
                            />
                        </Routes>
                    </RestaurantContextProvider>
                </AuthProvider>
            </MemoryRouter>
        );

        await waitFor(() => expect(screen.getByText("Rs 180.00")).toBeInTheDocument());
        const payOnlineBtn = screen.getByRole("button", { name: /pay rs 180\.00 via cashfree/i });
        fireEvent.click(payOnlineBtn);

        await waitFor(() => {
            const cfCalls = api.post.mock.calls.filter(([url]) => url === "/api/payments/create-order");
            expect(cfCalls).toHaveLength(1);
        });
    });
});
