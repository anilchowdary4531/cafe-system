import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import SuppliesMarketplace from "../pages/supplies/SuppliesMarketplace";
import SupplyProductDetail from "../pages/supplies/SupplyProductDetail";
import SupplySupplierDetail from "../pages/supplies/SupplySupplierDetail";
import { api } from "../utils/apiClient";
import { writeStaffSession } from "../utils/staffSessionStorage";

describe("B2B Supplies Marketplace — Discovery, Filters & Protected Purchasing", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("renders Tiffzy Supplies Marketplace for logged-out visitors and redirects protected Order click to /login", async () => {
    vi.spyOn(api, "get").mockImplementation((url) => {
      if (url === "/api/supplies/categories") {
        return Promise.resolve({ data: { categories: [{ id: 1, name: "Rice & Grains" }] } });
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
                businessType: "Wholesale",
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

    await waitFor(() => expect(screen.getByText("Tiffzy Supplies Marketplace")).toBeInTheDocument());
    expect(screen.getByText("Everything your restaurant needs, from trusted suppliers.")).toBeInTheDocument();
    expect(screen.getByText("Sona Masoori Rice 25kg")).toBeInTheDocument();
    expect(screen.getByText("10% OFF")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Order \(Login\)/i }));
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
    fireEvent.click(screen.getByRole("button", { name: /Add to Order/i }));

    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith("/api/supply-cart/items", { productId: 201, quantity: 3 })
    );
  });

  it("renders SupplyProductDetail and SupplySupplierDetail views", async () => {
    vi.spyOn(api, "get").mockImplementation((url) => {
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
      <MemoryRouter initialEntries={["/supplies/product/201"]}>
        <Routes>
          <Route path="/supplies/product/:productId" element={<SupplyProductDetail />} />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText("Refined sunflower oil")).toBeInTheDocument());
    unmount();

    render(
      <MemoryRouter initialEntries={["/supplies/supplier/9"]}>
        <Routes>
          <Route path="/supplies/supplier/:supplierId" element={<SupplySupplierDetail />} />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText("Verified Wholesale Partner")).toBeInTheDocument());
  });
});
