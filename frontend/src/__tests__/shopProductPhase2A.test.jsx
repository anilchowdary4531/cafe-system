import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ShopProducts from "../pages/shop/ShopProducts";
import { api } from "../utils/apiClient";
import { writeStaffSession } from "../utils/staffSessionStorage";

describe("Phase 2A — Retail Shop Context Selector & Product Catalogue", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
    writeStaffSession({
      token: "merchant-jwt",
      user: { id: 10, role: "MERCHANT", name: "Ramesh Merchant" },
      scope: "local",
    });
  });

  it("supports multi-shop selection, product listing, filtering, and creating a product", async () => {
    const getSpy = vi.spyOn(api, "get").mockImplementation((url) => {
      if (url === "/partner/capabilities") {
        return Promise.resolve({ data: { authorizedModes: ["RETAIL_SHOP"] } });
      }
      if (url === "/api/shop/context/shops") {
        return Promise.resolve({
          data: {
            shops: [
              { id: 1, shopName: "Kirana One", category: { name: "Grocery" } },
              { id: 2, shopName: "Kirana Two", category: { name: "General Store" } },
            ],
          },
        });
      }
      if (url === "/api/shop/product-categories") {
        return Promise.resolve({
          data: { categories: [{ id: 11, name: "Staples & Grains" }] },
        });
      }
      if (url === "/api/shop/1/products") {
        return Promise.resolve({
          data: {
            products: [
              {
                id: 101,
                productName: "Toor Dal 1kg",
                sku: "TOOR-1",
                unit: "KG",
                sellingPrice: 145,
                mrp: 170,
                isActive: true,
                category: { name: "Staples & Grains" },
                images: [],
              },
            ],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          },
        });
      }
      if (url === "/api/shop/2/products") {
        return Promise.resolve({
          data: {
            products: [],
            pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    const postSpy = vi.spyOn(api, "post").mockResolvedValue({
      data: {
        product: { id: 102, productName: "Sugar 1kg", sku: "SUG-1", unit: "KG", sellingPrice: 48 },
      },
    });

    render(
      <MemoryRouter>
        <ShopProducts />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText("Toor Dal 1kg")).toBeInTheDocument());

    // Switch shop context from Shop 1 to Shop 2
    const shopSelect = screen.getByLabelText("Select retail shop");
    fireEvent.change(shopSelect, { target: { value: "2" } });

    await waitFor(() => expect(getSpy).toHaveBeenCalledWith("/api/shop/2/products", expect.any(Object)));
    expect(screen.getByText("No retail products yet")).toBeInTheDocument();

    // Open Add Product modal & create product
    fireEvent.click(screen.getByRole("button", { name: /Add Product/i }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Organic Toor Dal 1kg"), {
      target: { value: "Sugar 1kg" },
    });
    fireEvent.change(screen.getByPlaceholderText("e.g. GRO-TOOR-1KG"), {
      target: { value: "SUG-1" },
    });
    fireEvent.change(screen.getByPlaceholderText("120.00"), {
      target: { value: "48" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create Product/i }));

    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith(
        "/api/shop/2/products",
        expect.objectContaining({ productName: "Sugar 1kg", sku: "SUG-1", sellingPrice: 48 })
      )
    );
  });

  it("renders empty unapproved shop state when owner has zero approved shops", async () => {
    vi.spyOn(api, "get").mockImplementation((url) => {
      if (url === "/partner/capabilities") return Promise.resolve({ data: { authorizedModes: [] } });
      if (url === "/api/shop/context/shops") return Promise.resolve({ data: { shops: [] } });
      if (url === "/api/shop/product-categories") return Promise.resolve({ data: { categories: [] } });
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter>
        <ShopProducts />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText("No Approved Retail Shop Found")).toBeInTheDocument());
  });
});
