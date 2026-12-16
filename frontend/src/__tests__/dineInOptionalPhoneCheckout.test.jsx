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

let mockRestaurantContext = { id: 1, slug: "beanhouse", name: "Bean House", tableNo: "A2" };
vi.mock("../context/RestaurantContext", () => ({
  useRestaurantContext: () => ({
    restaurantContext: mockRestaurantContext,
    setRestaurantContext: vi.fn(),
  }),
}));

vi.mock("../hooks/useCachedGet", () => ({
  default: () => ({ data: null, loading: false }),
  invalidateGetCache: vi.fn(),
}));

describe("Customer Checkout — Optional Phone for Dine-In, Mandatory for Takeaway/Delivery", () => {
  const sampleCart = [{ id: 10, menuItemId: 10, name: "Masala Dosa", price: 120, quantity: 1 }];

  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockResolvedValue({ data: { cashfree: { configured: false } } });
    mockPost.mockImplementation((url) => {
      if (String(url).includes("/bill-preview")) {
        return Promise.resolve({
          data: {
            ok: true,
            bill: { subtotal: 120, taxAmount: 0, serviceChargeAmount: 0, discountAmount: 0, total: 120 },
          },
        });
      }
      if (String(url).includes("/order")) {
        return Promise.resolve({
          data: { order: { id: 501, orderNo: "BH-101", total: 120, tableNo: "A2" } },
        });
      }
      if (String(url).includes("/payments/verify")) {
        return Promise.resolve({ data: { success: true } });
      }
      return Promise.resolve({ data: { success: true } });
    });
  });

  const renderCheckout = (route = "/m/beanhouse/A2") =>
    render(
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route
            path="/m/:slug/:table?"
            element={<CheckoutPrompt open={true} onClose={vi.fn()} cart={sampleCart} clearCart={vi.fn()} />}
          />
          <Route path="/orders/thank-you" element={<div>Thank You</div>} />
        </Routes>
      </MemoryRouter>
    );

  it("allows placing a Dine-In order on /m/beanhouse/A2 without entering a phone number", async () => {
    mockRestaurantContext = { id: 1, slug: "beanhouse", name: "Bean House", tableNo: "A2" };
    renderCheckout("/m/beanhouse/A2");

    const cashBtn = await screen.findByText("COD");
    fireEvent.click(cashBtn);

    const submitBtn = await screen.findByRole("button", { name: /Place Table Order/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        "/r/beanhouse/order",
        expect.objectContaining({
          tableNumber: "A2",
          fulfillment: "dinein",
          phone: "",
        })
      );
    });
    expect(screen.queryByText("Phone number is required to continue.")).not.toBeInTheDocument();
  });

  it("still requires phone number for Takeaway and Delivery orders", async () => {
    mockRestaurantContext = { id: 1, slug: "beanhouse", name: "Bean House", tableNo: "" };
    renderCheckout("/m/beanhouse");

    const submitBtn = await screen.findByRole("button", { name: /Send OTP/i });
    fireEvent.click(submitBtn);

    expect(await screen.findByText("Phone number is required to continue.")).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalledWith("/r/beanhouse/order", expect.anything());
  });
});
