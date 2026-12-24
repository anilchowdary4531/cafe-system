import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import SuppliesMarketplace from "../pages/supplies/SuppliesMarketplace";
import SupplyProductDetail from "../pages/supplies/SupplyProductDetail";
import SupplySupplierDetail from "../pages/supplies/SupplySupplierDetail";
import UnifiedCheckout from "../pages/UnifiedCheckout";
import { CartProvider } from "../context/CartContext";
import { UnifiedCartProvider } from "../context/UnifiedCartContext";
import UnifiedCartDrawer from "../components/cart/UnifiedCartDrawer";
import { api } from "../utils/apiClient";
import { writeStaffSession } from "../utils/staffSessionStorage";

describe("B2B Supplies Marketplace — Amazon Business Inspired Redesign", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("renders B2B hero, value propositions, categories, product cards, and supplier cards without Restaurant Owner Login button", async () => {
    const getSpy = vi.spyOn(api, "get").mockImplementation((url) => {
      if (url === "/api/supplies/categories") {
        return Promise.resolve({
          data: {
            categories: [
              { id: 1, name: "Rice & Grains", imageUrl: "" },
              { id: 2, name: "Oils & Spices", imageUrl: "https://example.com/oil.jpg" },
            ],
          },
        });
      }
      if (url === "/api/supplies/products") {
        return Promise.resolve({
          data: {
            products: [
              {
                id: 201,
                supplierId: 9,
                supplierName: "Apex Agro Wholesale",
                supplierCity: "Hyderabad",
                name: "Sona Masoori Rice 25kg",
                unit: "BAG",
                moq: 2,
                category: "Rice & Grains",
                finalPrice: 1250,
                discountPercent: 10,
                availableStock: 40,
                primaryImage: "",
              },
            ],
          },
        });
      }
      if (url === "/api/supplies/suppliers") {
        return Promise.resolve({
          data: {
            suppliers: [
              {
                id: 9,
                businessName: "Apex Agro Wholesale",
                city: "Hyderabad",
                rating: 4.9,
                isVerified: true,
                activeProductCount: 12,
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter initialEntries={["/supplies"]}>
        <Routes>
          <Route path="/supplies" element={<SuppliesMarketplace />} />
          <Route path="/login" element={<div>Login Redirect Screen</div>} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() =>
      expect(screen.getByText("Smarter sourcing for your restaurant business.")).toBeInTheDocument()
    );
    expect(screen.queryByText(/Restaurant Owner Login/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Explore Supplies/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Become a Supplier/i })).toHaveAttribute("href", "/supplier/register");

    // Value Propositions
    expect(screen.getByText("Everything in one place")).toBeInTheDocument();
    expect(screen.getByText("Better wholesale pricing")).toBeInTheDocument();
    expect(screen.getByText("Trusted suppliers")).toBeInTheDocument();
    expect(screen.getByText("Simpler restaurant purchasing")).toBeInTheDocument();

    // Categories, Product Card, and Supplier Card
    expect(screen.getByText("Oils & Spices")).toBeInTheDocument();
    expect(screen.getByText("Sona Masoori Rice 25kg")).toBeInTheDocument();
    expect(screen.getByText("10% OFF")).toBeInTheDocument();
    expect(screen.getByText("12 wholesale products • ★ 4.9")).toBeInTheDocument();

    // Category click triggers filtered fetch
    fireEvent.click(screen.getByRole("button", { name: /Oils & Spices/i }));
    await waitFor(() =>
      expect(getSpy).toHaveBeenCalledWith(
        "/api/supplies/products",
        expect.objectContaining({ params: expect.objectContaining({ categoryId: "2" }) })
      )
    );

    // Add to Cart (Login) redirects logged-out visitors
    fireEvent.click(screen.getByRole("button", { name: /Add to Cart \(Login\)/i }));
    await waitFor(() => expect(screen.getByText("Login Redirect Screen")).toBeInTheDocument());
  });

  it("allows authenticated restaurant OWNER to add wholesale product to supply cart", async () => {
    writeStaffSession({
      token: "owner-jwt",
      user: { id: 1, role: "OWNER", name: "King Owner" },
      scope: "local",
    });

    vi.spyOn(api, "get").mockImplementation((url) => {
      if (url === "/api/supplies/categories") return Promise.resolve({ data: { categories: [] } });
      if (url === "/api/supplies/products") {
        return Promise.resolve({
          data: {
            products: [
              {
                id: 201,
                supplierId: 9,
                supplierName: "Apex Agro",
                supplierCity: "Hyderabad",
                name: "Cooking Oil 15L",
                unit: "TIN",
                moq: 3,
                category: "Oils & Spices",
                finalPrice: 2100,
                discountPercent: 0,
                availableStock: 25,
                primaryImage: "",
              },
            ],
          },
        });
      }
      if (url === "/api/supplies/suppliers") return Promise.resolve({ data: { suppliers: [] } });
      return Promise.resolve({ data: {} });
    });

    const postSpy = vi.spyOn(api, "post").mockResolvedValue({ data: { items: [] } });

    render(
      <MemoryRouter initialEntries={["/supplies"]}>
        <Routes>
          <Route path="/supplies" element={<SuppliesMarketplace />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText("Cooking Oil 15L")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: /Supply Cart/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Add to Cart$/i }));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Increase quantity/i }));
    fireEvent.click(screen.getByRole("button", { name: /Increase quantity/i }));
    fireEvent.click(screen.getByRole("button", { name: /Add to Cart \(TIN\)/i }));

    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith("/api/supply-cart/items", { productId: 201, quantity: 3 })
    );
  });

  it("renders empty marketplace state and detail views cleanly", async () => {
    vi.spyOn(api, "get").mockImplementation((url) => {
      if (url === "/api/supplies/categories") return Promise.resolve({ data: { categories: [] } });
      if (url === "/api/supplies/products") return Promise.resolve({ data: { products: [] } });
      if (url === "/api/supplies/suppliers") return Promise.resolve({ data: { suppliers: [] } });
      if (url === "/api/supplies/products/201") {
        return Promise.resolve({
          data: {
            product: {
              id: 201,
              supplierId: 9,
              supplierName: "Apex Agro",
              supplierCity: "Hyderabad",
              name: "Cooking Oil 15L",
              unit: "TIN",
              moq: 3,
              finalPrice: 2100,
              availableStock: 25,
              description: "Refined sunflower oil",
            },
          },
        });
      }
      if (url === "/api/supplies/suppliers/9") {
        return Promise.resolve({
          data: {
            supplier: { id: 9, businessName: "Apex Agro", businessType: "Wholesale", city: "Hyderabad", rating: 4.9, isVerified: true },
            products: [{ id: 201, name: "Cooking Oil 15L", unit: "TIN", moq: 3, finalPrice: 2100 }],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/supplies"]}>
        <SuppliesMarketplace />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText("No wholesale products match your filters")).toBeInTheDocument());
    unmount();

    const { unmount: u2 } = render(
      <MemoryRouter initialEntries={["/supplies/product/201"]}>
        <Routes>
          <Route path="/supplies/product/:productId" element={<SupplyProductDetail />} />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText("Refined sunflower oil")).toBeInTheDocument());
    u2();

    render(
      <MemoryRouter initialEntries={["/supplies/supplier/9"]}>
        <Routes>
          <Route path="/supplies/supplier/:supplierId" element={<SupplySupplierDetail />} />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText("Verified Wholesale Partner")).toBeInTheDocument());
  });

  it("allows logged-in ordinary customer to add to customer supplies cart and checkout", async () => {
    localStorage.setItem("customerToken", "cust-jwt");
    localStorage.setItem("customer", JSON.stringify({ name: "Priya", phone: "9876543210" }));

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
        return Promise.resolve({
          data: {
            products: [
              {
                id: 201,
                supplierId: 9,
                supplierName: "Apex Agro",
                supplierCity: "Hyderabad",
                name: "Basmati Rice 10kg",
                unit: "BAG",
                moq: 1,
                category: "Rice",
                finalPrice: 900,
                discountPercent: 0,
                availableStock: 10,
                primaryImage: "",
              },
            ],
          },
        });
      }
      if (url === "/api/supplies/suppliers") return Promise.resolve({ data: { suppliers: [] } });
      return Promise.resolve({ data: {} });
    });

    const postSpy = vi.spyOn(api, "post").mockImplementation((url) => {
      if (url === "/api/customer/supply-cart/items") {
        return Promise.resolve({
          data: {
            items: [{ id: 1, productId: 201, productName: "Basmati Rice 10kg", unit: "BAG", moq: 1, quantity: 1, finalPrice: 900, itemTotal: 900 }],
            subtotal: 900,
            itemCount: 1,
          },
        });
      }
      if (url === "/api/customer/unified-checkout") {
        return Promise.resolve({
          data: {
            deduplicated: false,
            shopOrders: [],
            supplyOrders: [{ id: 11, orderNo: "CSUP-11", supplierName: "Apex Agro", totalAmount: 900 }],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter initialEntries={["/supplies"]}>
        <CartProvider>
          <UnifiedCartProvider>
            <Routes>
              <Route path="/supplies" element={<SuppliesMarketplace />} />
              <Route path="/checkout" element={<UnifiedCheckout />} />
            </Routes>
            <UnifiedCartDrawer />
          </UnifiedCartProvider>
        </CartProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText("Basmati Rice 10kg")).toBeInTheDocument());
    expect(screen.getByText("Priya")).toBeInTheDocument();
    expect(screen.queryByText(/Restaurant Only/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Add to Cart$/i }));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Add to Cart \(BAG\)/i }));
    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith("/api/customer/supply-cart/items", { productId: 201, quantity: 1 })
    );

    fireEvent.click(screen.getByRole("button", { name: /Open Tiffzy Cart \(1 items\)/i }));
    fireEvent.click(screen.getByRole("link", { name: /Proceed to Unified Checkout/i }));

    await waitFor(() => expect(screen.getByPlaceholderText(/Enter full delivery address/i)).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText(/Enter full delivery address/i), {
      target: { value: "14 Jubilee Hills" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Place Order/i }));

    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith(
        "/api/customer/unified-checkout",
        expect.objectContaining({
          deliveryAddress: "14 Jubilee Hills",
          paymentMode: "CASH_ON_DELIVERY",
        })
      )
    );
    await waitFor(() => expect(screen.getByText(/CSUP-11/)).toBeInTheDocument());
  });
});
