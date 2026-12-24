import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import CustomerShopsDiscovery from "../pages/customer/CustomerShopsDiscovery";
import CustomerShopCatalogue from "../pages/customer/CustomerShopCatalogue";
import CustomerShopProductDetail from "../pages/customer/CustomerShopProductDetail";
import { api } from "../utils/apiClient";

vi.mock("../components/MapLocationPicker", () => ({
  default: ({ onSelectLocation }) => (
    <button type="button" onClick={() => onSelectLocation({ lat: 17.385, lng: 78.4867 })}>
      Pick Discovery Location
    </button>
  ),
}));

describe("Phase 3A — Customer Retail Shop Discovery & Product Search", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("discovers shops, supports map location selection, and navigates to shop catalogue and product detail", async () => {
    const getSpy = vi.spyOn(api, "get").mockImplementation((url) => {
      if (url === "/api/customer/shops/categories") {
        return Promise.resolve({ data: { categories: [{ id: 1, name: "Grocery" }] } });
      }
      if (url === "/api/customer/shops/search" || url === "/api/customer/shops/nearby") {
        return Promise.resolve({
          data: {
            shops: [
              {
                id: 55,
                shopName: "Charminar Fresh Mart",
                category: { name: "Grocery" },
                address: { addressLine1: "10 Charminar Rd", city: "Hyderabad" },
                distanceKm: url.includes("nearby") ? 1.2 : null,
                activeProductCount: 2,
              },
            ],
          },
        });
      }
      if (url === "/api/shop/product-categories") {
        return Promise.resolve({ data: { categories: [{ id: 10, name: "Dairy" }] } });
      }
      if (url === "/api/customer/shops/55/products") {
        return Promise.resolve({
          data: {
            shop: {
              id: 55,
              shopName: "Charminar Fresh Mart",
              category: { name: "Grocery" },
              address: { addressLine1: "10 Charminar Rd", city: "Hyderabad", state: "TS", pincode: "500002" },
            },
            products: [
              {
                id: 77,
                productName: "Farm Fresh Milk 1L",
                unit: "LITER",
                sellingPrice: 64,
                mrp: 70,
                isPurchasable: true,
                availableQuantity: 18,
                stockStatus: "IN_STOCK",
                images: [],
              },
            ],
            pagination: { page: 1, totalPages: 1, total: 1 },
          },
        });
      }
      if (url === "/api/customer/shops/55/products/77") {
        return Promise.resolve({
          data: {
            shop: { id: 55, shopName: "Charminar Fresh Mart" },
            product: {
              id: 77,
              productName: "Farm Fresh Milk 1L",
              brand: "Heritage",
              unit: "LITER",
              sellingPrice: 64,
              mrp: 70,
              description: "Pasteurized toned milk",
              isPurchasable: true,
              availableQuantity: 18,
              images: [],
            },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter initialEntries={["/shops"]}>
        <Routes>
          <Route path="/shops" element={<CustomerShopsDiscovery />} />
          <Route path="/shops/:shopId" element={<CustomerShopCatalogue />} />
          <Route path="/shops/:shopId/products/:productId" element={<CustomerShopProductDetail />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText("Charminar Fresh Mart")).toBeInTheDocument());

    // Manual map location selection triggers nearby endpoint
    fireEvent.click(screen.getByRole("button", { name: /Select on Map/i }));
    fireEvent.click(screen.getByRole("button", { name: /Pick Discovery Location/i }));
    await waitFor(() => expect(getSpy).toHaveBeenCalledWith("/api/customer/shops/nearby", expect.any(Object)));

    // Open shop catalogue
    fireEvent.click(screen.getByText("Charminar Fresh Mart"));
    await waitFor(() => expect(screen.getByText("Farm Fresh Milk 1L")).toBeInTheDocument());

    // Open product detail
    fireEvent.click(screen.getByText("Farm Fresh Milk 1L"));
    await waitFor(() => expect(screen.getByText("Pasteurized toned milk")).toBeInTheDocument());
    expect(screen.getByText(/Available \(18 LITER in stock\)/i)).toBeInTheDocument();
  });
});
