import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SupplyQuickAddModal from "../components/supplies/SupplyQuickAddModal";
import SuppliesMarketplace from "../pages/supplies/SuppliesMarketplace";
import { CartProvider } from "../context/CartContext";
import { UnifiedCartProvider } from "../context/UnifiedCartContext";
import UnifiedCartDrawer from "../components/cart/UnifiedCartDrawer";
import { api } from "../utils/apiClient";

const samplePackProduct = {
  id: 301,
  supplierId: 9,
  supplierName: "PackRight Co",
  supplierCity: "Hyderabad",
  name: "Food Containers 500ml",
  unit: "PACK",
  moq: 2,
  quantityIncrement: 1,
  category: "Packaging",
  finalPrice: 200,
  priceWithTax: 220,
  discountAmount: 20,
  discountPercent: 9,
  availableStock: 10,
  primaryImage: "",
  bulkTiers: [
    { minQuantity: 2, unitPrice: 200 },
    { minQuantity: 5, unitPrice: 180 },
  ],
};

describe("Supplies Quick Add Modal & Bulk Pricing", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("defaults to quantity 1, supports +/- and manual entry, validates 0/negative/decimals/stock, and updates bulk tier pricing", () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <SupplyQuickAddModal
        product={samplePackProduct}
        existingCartQty={0}
        isOpen={true}
        onClose={onClose}
        onConfirm={onConfirm}
      />
    );

    const qtyInput = screen.getByLabelText("Quantity");
    expect(qtyInput.value).toBe("1");
    expect(screen.getAllByText("₹200").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: /Decrease quantity/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Add to Cart/i })).not.toBeDisabled();

    // Plus button -> 2 PACK -> ₹400
    fireEvent.click(screen.getByRole("button", { name: /Increase quantity/i }));
    expect(qtyInput.value).toBe("2");
    expect(screen.getByText("₹400")).toBeInTheDocument();

    // Minus button -> 1 PACK -> ₹200
    fireEvent.click(screen.getByRole("button", { name: /Decrease quantity/i }));
    expect(qtyInput.value).toBe("1");
    expect(screen.getAllByText("₹200").length).toBeGreaterThanOrEqual(1);

    // Invalid 0 or negative
    fireEvent.change(qtyInput, { target: { value: "0" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/minimum 1 PACK/i);
    expect(screen.getByRole("button", { name: /Add to Cart/i })).toBeDisabled();

    // Invalid decimal for PACK
    fireEvent.change(qtyInput, { target: { value: "2.5" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/Decimal quantities are not allowed for PACK/i);
    expect(screen.getByRole("button", { name: /Add to Cart/i })).toBeDisabled();

    // Above available stock
    fireEvent.change(qtyInput, { target: { value: "20" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/Only 10 PACK available/i);
    expect(screen.getByRole("button", { name: /Add to Cart/i })).toBeDisabled();

    // Bulk pricing tier: 5+ PACK -> ₹180/PACK -> subtotal ₹900
    fireEvent.click(screen.getByRole("button", { name: /5\+ PACK/i }));
    expect(qtyInput.value).toBe("5");
    expect(screen.getByText("₹900")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add to Cart/i })).not.toBeDisabled();
  });

  it("opens from product card, adds selected quantity to unified cart, and increments existing cart item", async () => {
    localStorage.setItem("customerToken", "cust-jwt");
    localStorage.setItem("customer", JSON.stringify({ name: "Priya", phone: "9876543210" }));

    let cartQty = 0;
    vi.spyOn(api, "get").mockImplementation((url) => {
      if (url === "/api/supplies/buyer-capabilities") {
        return Promise.resolve({
          data: { authenticated: true, actorType: "CUSTOMER", role: "CUSTOMER", canPurchaseSupplies: true, canPurchaseWholesale: false },
        });
      }
      if (url === "/api/customer/supply-cart") {
        return Promise.resolve({ data: { items: [], subtotal: 0, itemCount: 0 } });
      }
      if (url === "/api/supplies/categories") return Promise.resolve({ data: { categories: [] } });
      if (url === "/api/supplies/products") {
        return Promise.resolve({ data: { products: [samplePackProduct] } });
      }
      if (url === "/api/supplies/suppliers") return Promise.resolve({ data: { suppliers: [] } });
      return Promise.resolve({ data: {} });
    });

    const postSpy = vi.spyOn(api, "post").mockImplementation((url, body) => {
      if (url === "/api/customer/supply-cart/items") {
        cartQty = body.quantity;
        return Promise.resolve({
          data: {
            items: [
              {
                id: 1,
                productId: 301,
                productName: "Food Containers 500ml",
                supplierName: "PackRight Co",
                unit: "PACK",
                moq: 2,
                availableStock: 10,
                quantity: cartQty,
                finalPrice: 200,
                itemTotal: 200 * cartQty,
              },
            ],
            subtotal: 200 * cartQty,
            itemCount: 1,
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter initialEntries={["/supplies"]}>
        <CartProvider>
          <UnifiedCartProvider>
            <SuppliesMarketplace />
            <UnifiedCartDrawer />
          </UnifiedCartProvider>
        </CartProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText("Food Containers 500ml")).toBeInTheDocument());

    // 1st Quick Add: 1 PACK (starts at 1)
    fireEvent.click(screen.getByRole("button", { name: /^Add to Cart$/i }));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Add to Cart \(PACK\)/i }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith("/api/customer/supply-cart/items", { productId: 301, quantity: 1 });
      expect(screen.getByRole("button", { name: /Open Tiffzy Cart \(1 items\)/i })).toBeInTheDocument();
    });

    // 2nd Quick Add: +2 PACK -> total 3 PACK in unified cart
    fireEvent.click(screen.getByRole("button", { name: /^Add to Cart$/i }));
    await waitFor(() => expect(screen.getByText(/Currently in cart:/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Increase quantity/i }));
    fireEvent.click(screen.getByRole("button", { name: /Add to Cart \(PACK\)/i }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith("/api/customer/supply-cart/items", { productId: 301, quantity: 3 });
      expect(screen.getByRole("button", { name: /Open Tiffzy Cart \(3 items\)/i })).toBeInTheDocument();
    });
  });
});
