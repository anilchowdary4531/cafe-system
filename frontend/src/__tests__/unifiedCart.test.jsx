import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { CartProvider, useCart } from "../context/CartContext";
import { UnifiedCartProvider, useUnifiedCart } from "../context/UnifiedCartContext";
import UnifiedCartButton from "../components/cart/UnifiedCartButton";
import UnifiedCartDrawer from "../components/cart/UnifiedCartDrawer";
import UnifiedCheckout from "../pages/UnifiedCheckout";

const mockApiGet = vi.fn();
const mockApiPost = vi.fn();
const mockApiPut = vi.fn();
const mockApiDelete = vi.fn();

vi.mock("../utils/apiClient", () => ({
  api: {
    get: (...args) => mockApiGet(...args),
    post: (...args) => mockApiPost(...args),
    put: (...args) => mockApiPut(...args),
    delete: (...args) => mockApiDelete(...args),
  },
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    staffToken: null,
    customer: { id: 10, name: "Ananya" },
    customerToken: "cust-jwt-token",
  }),
}));

function Harness() {
  const { addToCart } = useCart();
  const { addRetailItem, addSupplyItem, combinedSubtotal, totalItemCount } = useUnifiedCart();

  return (
    <div>
      <UnifiedCartButton />
      <div data-testid="subtotal">{combinedSubtotal}</div>
      <div data-testid="count">{totalItemCount}</div>
      <button
        type="button"
        onClick={() =>
          addToCart(
            { id: 1, name: "Chicken Biryani", price: 250, restaurantName: "Spice Garden", restaurantSlug: "spice-garden" },
            "online"
          )
        }
      >
        Add Food
      </button>
      <button
        type="button"
        onClick={() =>
          addRetailItem(
            { id: 101, productName: "Organic Rice", sellingPrice: 120, unit: "kg", availableQuantity: 5 },
            { id: 7, shopName: "Fresh Mart" },
            2
          )
        }
      >
        Add Retail
      </button>
      <button
        type="button"
        onClick={() =>
          addSupplyItem(
            {
              id: 201,
              name: "Sunflower Oil 5L",
              finalPrice: 600,
              unit: "CAN",
              moq: 2,
              availableStock: 10,
              supplier: { id: 3, businessName: "Deccan Oils" },
            },
            2
          )
        }
      >
        Add Supply
      </button>
      <UnifiedCartDrawer />
    </div>
  );
}

describe("Unified Tiffzy Cart & Checkout", () => {
  beforeEach(() => {
    localStorage.clear();
    mockApiGet.mockReset();
    mockApiPost.mockReset();
    mockApiPut.mockReset();
    mockApiDelete.mockReset();

    mockApiGet.mockImplementation((url) => {
      if (url === "/api/customer/supply-cart") {
        return Promise.resolve({ data: { items: [], subtotal: 0 } });
      }
      return Promise.resolve({ data: {} });
    });
    mockApiPost.mockImplementation((url, body) => {
      if (url === "/api/customer/supply-cart/items") {
        return Promise.resolve({
          data: {
            items: [
              {
                id: 55,
                productId: body.productId,
                productName: "Sunflower Oil 5L",
                supplierId: 3,
                supplierName: "Deccan Oils",
                finalPrice: 600,
                unit: "CAN",
                moq: 2,
                quantity: body.quantity,
                availableStock: 10,
              },
            ],
            subtotal: 1200,
          },
        });
      }
      if (url === "/api/customer/unified-checkout") {
        return Promise.resolve({
          data: {
            deduplicated: false,
            shopOrders: [{ id: 1, orderNo: "SHP-1001", shopName: "Fresh Mart", totalAmount: 240 }],
            supplyOrders: [{ id: 2, orderNo: "CSUP-2001", supplierName: "Deccan Oils", totalAmount: 1200 }],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
    mockApiPut.mockResolvedValue({
      data: {
        items: [
          {
            id: 55,
            productId: 201,
            productName: "Sunflower Oil 5L",
            supplierId: 3,
            supplierName: "Deccan Oils",
            finalPrice: 600,
            unit: "CAN",
            moq: 2,
            quantity: 3,
            availableStock: 10,
          },
        ],
        subtotal: 1800,
      },
    });
    mockApiDelete.mockResolvedValue({ data: { items: [], subtotal: 0 } });
  });

  it("combines Food, Retail Shops, and Supplies in one cart drawer with combined count and subtotal", async () => {
    render(
      <MemoryRouter>
        <CartProvider>
          <UnifiedCartProvider>
            <Harness />
          </UnifiedCartProvider>
        </CartProvider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByText("Add Food"));
    fireEvent.click(screen.getByText("Add Retail"));
    fireEvent.click(screen.getByText("Add Supply"));

    await waitFor(() => {
      // 1 food + 2 retail + 2 supply = 5 items; subtotal = 250 + 240 + 1200 = 1690
      expect(screen.getByTestId("count").textContent).toBe("5");
      expect(screen.getByTestId("subtotal").textContent).toBe("1690");
    });

    fireEvent.click(screen.getByRole("button", { name: /Open Tiffzy Cart \(5 items\)/i }));

    expect(screen.getByText("Food")).toBeTruthy();
    expect(screen.getByText("Retail Shops")).toBeTruthy();
    expect(screen.getByText("Supplies")).toBeTruthy();
    expect(screen.getByText("Chicken Biryani")).toBeTruthy();
    expect(screen.getByText("Organic Rice")).toBeTruthy();
    expect(screen.getByText("Sunflower Oil 5L")).toBeTruthy();
  });

  it("executes UnifiedCheckout for Retail + Supplies and creates separate orders", async () => {
    localStorage.setItem(
      "tiffzy_retail_cart:customer:10",
      JSON.stringify([
        {
          productId: 101,
          shopId: 7,
          shopName: "Fresh Mart",
          productName: "Organic Rice",
          unit: "kg",
          unitPrice: 120,
          quantity: 2,
          availableStock: 5,
        },
      ])
    );

    render(
      <MemoryRouter>
        <CartProvider>
          <UnifiedCartProvider>
            <UnifiedCheckout />
          </UnifiedCartProvider>
        </CartProvider>
      </MemoryRouter>
    );

    const addressInput = screen.getByPlaceholderText(/Enter full delivery address/i);
    fireEvent.change(addressInput, { target: { value: "42 MG Road, Hyderabad" } });
    fireEvent.click(screen.getByRole("button", { name: /Place Order/i }));

    await waitFor(() => {
      expect(screen.getByText(/Orders Confirmed/i)).toBeTruthy();
      expect(screen.getByText(/SHP-1001/)).toBeTruthy();
      expect(screen.getByText(/CSUP-2001/)).toBeTruthy();
    });
  });
});
