import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import CheckoutPrompt from "../components/CheckoutPrompt";

const mockPost = vi.fn();
const mockGet = vi.fn();

vi.mock("../utils/apiClient", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    api: {
      get: (...args) => mockGet(...args),
      post: (...args) => mockPost(...args),
    },
  };
});

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    customer: null,
    customerToken: "",
    loginCustomer: vi.fn(),
  }),
}));

vi.mock("../context/RestaurantContext", () => ({
  useRestaurantContext: () => ({
    restaurantContext: { id: 1, slug: "beanhouse", name: "Bean House", tableNo: "A2" },
    setRestaurantContext: vi.fn(),
  }),
}));

vi.mock("../hooks/useCachedGet", () => ({
  default: () => ({ data: null, loading: false }),
  invalidateGetCache: vi.fn(),
}));

describe("Customer Checkout — Cashfree Error Handling, Retry & No Duplicate Orders", () => {
  const sampleCart = [{ id: 10, menuItemId: 10, name: "Masala Dosa", price: 120, quantity: 1 }];

  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockResolvedValue({ data: { cashfree: { configured: true } } });
  });

  const renderCheckout = () =>
    render(
      <MemoryRouter initialEntries={["/m/beanhouse/A2"]}>
        <Routes>
          <Route
            path="/m/:slug/:table?"
            element={<CheckoutPrompt open={true} onClose={vi.fn()} cart={sampleCart} clearCart={vi.fn()} />}
          />
          <Route path="/orders/thank-you" element={<div>Thank You</div>} />
        </Routes>
      </MemoryRouter>
    );

  it("replaces raw 'fetch failed' with meaningful error and retries without creating a duplicate order", async () => {
    let orderCreateCount = 0;
    mockPost.mockImplementation((url) => {
      if (String(url).includes("/bill-preview")) {
        return Promise.resolve({
          data: { ok: true, bill: { subtotal: 120, taxAmount: 0, serviceChargeAmount: 0, discountAmount: 0, total: 120 } },
        });
      }
      if (String(url).includes("/r/beanhouse/order")) {
        orderCreateCount += 1;
        return Promise.resolve({ data: { order: { id: 777, orderNo: "BH-777", total: 120, tableNo: "A2" } } });
      }
      if (String(url).includes("/api/payments/create-order")) {
        return Promise.reject({
          response: {
            status: 503,
            data: { message: "Unable to reach the online payment gateway. Please try again or pay at the counter." },
          },
        });
      }
      return Promise.resolve({ data: { success: true } });
    });

    renderCheckout();

    const payBtn = await screen.findByRole("button", { name: /via Cashfree/i });
    fireEvent.click(payBtn);

    expect(
      await screen.findByText("Unable to reach the online payment gateway. Please try again or pay at the counter.")
    ).toBeInTheDocument();
    expect(screen.queryByText("fetch failed")).not.toBeInTheDocument();
    expect(orderCreateCount).toBe(1);

    // Retry payment -> must NOT create a second order!
    fireEvent.click(await screen.findByRole("button", { name: /Open Cashfree Checkout/i }));
    await waitFor(() => {
      expect(orderCreateCount).toBe(1);
    });
  });

  it("shows clear message when backend is unreachable (ERR_NETWORK)", async () => {
    mockPost.mockImplementation((url) => {
      if (String(url).includes("/bill-preview")) {
        return Promise.resolve({
          data: { ok: true, bill: { subtotal: 120, taxAmount: 0, serviceChargeAmount: 0, discountAmount: 0, total: 120 } },
        });
      }
      if (String(url).includes("/r/beanhouse/order")) {
        return Promise.resolve({ data: { order: { id: 778, orderNo: "BH-778", total: 120, tableNo: "A2" } } });
      }
      if (String(url).includes("/api/payments/create-order")) {
        return Promise.reject({ code: "ERR_NETWORK", message: "Network Error" });
      }
      return Promise.resolve({ data: { success: true } });
    });

    renderCheckout();
    const payBtn = await screen.findByRole("button", { name: /via Cashfree/i });
    fireEvent.click(payBtn);

    expect(
      await screen.findByText("Unable to connect to the server. Please check your connection and try again.")
    ).toBeInTheDocument();
  });
});
