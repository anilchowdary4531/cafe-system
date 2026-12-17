import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { computeFrontendBill } from "../utils/billingPreview";
import Cart from "../pages/Cart";

let mockMenuRestaurant = null;
let mockCart = [
  { id: 1, name: "Paneer Tikka", price: 300, quantity: 1 },
];

vi.mock("../hooks/useCachedGet", () => ({
  default: () => ({
    data: mockMenuRestaurant ? { restaurant: mockMenuRestaurant, menu: [] } : null,
    refresh: vi.fn(),
  }),
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({
    cart: mockCart,
    removeFromCart: vi.fn(),
    updateQuantity: vi.fn(),
    clearCart: vi.fn(),
    totalItems: mockCart.length,
  }),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    customer: { id: 10, name: "Test Customer", phone: "9876543210" },
    customerToken: "token",
  }),
}));

vi.mock("../context/RestaurantContext", () => ({
  useRestaurantContext: () => ({
    slug: "test-cafe",
    restaurantContext: { slug: "test-cafe" },
  }),
}));

vi.mock("../components/CheckoutPrompt", () => ({
  default: () => null,
}));

vi.mock("../components/Footer", () => ({
  default: () => null,
}));

describe("Tax Configuration Synchronization — Frontend Billing & Cart", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCart = [{ id: 1, name: "Paneer Tikka", price: 300, quantity: 1 }];
  });

  it("computeFrontendBill: ₹300 subtotal with no taxes -> ₹0.00 tax, ₹300.00 total", () => {
    const bill = computeFrontendBill({
      subtotal: 300,
      restaurant: {
        billingConfig: { taxes: [], charges: [] },
        taxEnabled: true, // stale legacy flag must be ignored when billingConfig.taxes is []
        defaultTaxPercent: 5,
      },
    });
    expect(bill.tax).toBe(0);
    expect(bill.taxes).toHaveLength(0);
    expect(bill.total).toBe(300);
  });

  it("computeFrontendBill: ₹300 subtotal with 5% tax -> ₹15.00 tax, ₹315.00 total", () => {
    const bill = computeFrontendBill({
      subtotal: 300,
      restaurant: {
        billingConfig: {
          taxes: [{ name: "GST", rate: 5, type: "PERCENTAGE", isInclusive: false, isEnabled: true, appliesTo: ["ALL"] }],
          charges: [],
        },
      },
    });
    expect(bill.tax).toBe(15);
    expect(bill.taxes).toHaveLength(1);
    expect(bill.total).toBe(315);
  });

  it("computeFrontendBill: ₹300 subtotal with CGST 2.5% + SGST 2.5% -> ₹15.00 tax, ₹315.00 total", () => {
    const bill = computeFrontendBill({
      subtotal: 300,
      restaurant: {
        billingConfig: {
          taxes: [
            { name: "CGST", rate: 2.5, type: "PERCENTAGE", isInclusive: false, isEnabled: true, appliesTo: ["ALL"] },
            { name: "SGST", rate: 2.5, type: "PERCENTAGE", isInclusive: false, isEnabled: true, appliesTo: ["ALL"] },
          ],
          charges: [],
        },
      },
    });
    expect(bill.tax).toBe(15);
    expect(bill.taxes).toHaveLength(2);
    expect(bill.taxes[0].amount).toBe(7.5);
    expect(bill.taxes[1].amount).toBe(7.5);
    expect(bill.total).toBe(315);
  });

  it("Cart displays tax-free ₹300.00 summary when no taxes are configured and updates when 5% or CGST+SGST is configured", () => {
    mockMenuRestaurant = {
      id: 1,
      name: "Test Cafe",
      slug: "test-cafe",
      billingConfig: { taxes: [], charges: [] },
      taxEnabled: false,
      defaultTaxPercent: 0,
    };

    const { rerender } = render(
      <MemoryRouter initialEntries={["/r/test-cafe/cart"]}>
        <Routes>
          <Route path="/r/:slug/cart" element={<Cart />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText("Tax (No tax configured)")).toBeInTheDocument();
    expect(screen.getByText("₹0.00")).toBeInTheDocument();
    expect(screen.getAllByText("Pay ₹300.00").length).toBeGreaterThanOrEqual(1);

    // Update to 5% tax
    mockMenuRestaurant = {
      id: 1,
      name: "Test Cafe",
      slug: "test-cafe",
      billingConfig: {
        taxes: [{ name: "GST", rate: 5, type: "PERCENTAGE", isInclusive: false, isEnabled: true, appliesTo: ["ALL"] }],
        charges: [],
      },
      taxEnabled: true,
      defaultTaxPercent: 5,
    };

    rerender(
      <MemoryRouter initialEntries={["/r/test-cafe/cart"]}>
        <Routes>
          <Route path="/r/:slug/cart" element={<Cart />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText("GST (5%)")).toBeInTheDocument();
    expect(screen.getByText("₹15.00")).toBeInTheDocument();
    expect(screen.getAllByText("Pay ₹315.00").length).toBeGreaterThanOrEqual(1);

    // Update to CGST 2.5% + SGST 2.5%
    mockMenuRestaurant = {
      id: 1,
      name: "Test Cafe",
      slug: "test-cafe",
      billingConfig: {
        taxes: [
          { name: "CGST", rate: 2.5, type: "PERCENTAGE", isInclusive: false, isEnabled: true, appliesTo: ["ALL"] },
          { name: "SGST", rate: 2.5, type: "PERCENTAGE", isInclusive: false, isEnabled: true, appliesTo: ["ALL"] },
        ],
        charges: [],
      },
      taxEnabled: true,
      defaultTaxPercent: 5,
    };

    rerender(
      <MemoryRouter initialEntries={["/r/test-cafe/cart"]}>
        <Routes>
          <Route path="/r/:slug/cart" element={<Cart />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText("CGST (2.5%)")).toBeInTheDocument();
    expect(screen.getByText("SGST (2.5%)")).toBeInTheDocument();
    expect(screen.getAllByText("₹7.50")).toHaveLength(2);
    expect(screen.getAllByText("Pay ₹315.00").length).toBeGreaterThanOrEqual(1);
  });
});
