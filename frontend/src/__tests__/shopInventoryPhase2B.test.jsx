import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ShopInventory from "../pages/shop/ShopInventory";
import { api } from "../utils/apiClient";
import { writeStaffSession } from "../utils/staffSessionStorage";

describe("Phase 2B — Retail Shop Inventory Dashboard", () => {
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

  it("renders inventory summary, low-stock alerts, stock status badges, and submits stock adjustment", async () => {
    vi.spyOn(api, "get").mockImplementation((url) => {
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
        return Promise.resolve({ data: { categories: [{ id: 11, name: "Staples" }] } });
      }
      if (url === "/api/shop/1/inventory") {
        return Promise.resolve({
          data: {
            items: [
              {
                inventoryId: 501,
                productId: 101,
                productName: "Toor Dal 1kg",
                sku: "TOOR-1",
                unit: "KG",
                quantityOnHand: 3,
                reservedQuantity: 0,
                availableQuantity: 3,
                lowStockThreshold: 5,
                stockStatus: "LOW_STOCK",
                images: [],
              },
            ],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          },
        });
      }
      if (url === "/api/shop/1/inventory/summary") {
        return Promise.resolve({
          data: {
            summary: { totalProducts: 1, inStockCount: 0, lowStockCount: 1, outOfStockCount: 0 },
            lowStockAlerts: [
              { productId: 101, productName: "Toor Dal 1kg", availableQuantity: 3, unit: "KG", stockStatus: "LOW_STOCK" },
            ],
          },
        });
      }
      if (url === "/api/shop/1/inventory/transactions") {
        return Promise.resolve({
          data: {
            transactions: [
              {
                id: 1,
                productId: 101,
                transactionType: "OPENING_STOCK",
                quantity: 3,
                previousQuantity: 0,
                newQuantity: 3,
                reason: "Initial stock",
                createdAt: new Date().toISOString(),
                product: { productName: "Toor Dal 1kg" },
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { items: [], summary: {}, lowStockAlerts: [], transactions: [] } });
    });

    const postSpy = vi.spyOn(api, "post").mockResolvedValue({ data: { deduplicated: false } });

    render(
      <MemoryRouter>
        <ShopInventory />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText(/Replenishment Alerts/i)).toBeInTheDocument());
    expect(screen.getAllByText("Low Stock").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("OPENING_STOCK")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Adjust Stock/i }));
    fireEvent.change(screen.getByPlaceholderText("e.g. 25"), { target: { value: "10" } });
    fireEvent.change(screen.getByPlaceholderText("e.g. Supplier restock / Damaged in transit"), {
      target: { value: "Restock delivery" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Apply Adjustment/i }));

    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith(
        "/api/shop/1/inventory/101/adjust",
        expect.objectContaining({
          transactionType: "STOCK_ADDED",
          quantity: 10,
          reason: "Restock delivery",
        })
      )
    );
  });

  it("displays API error banner with Retry when inventory fails to load", async () => {
    vi.spyOn(api, "get").mockImplementation((url) => {
      if (url === "/partner/capabilities") return Promise.resolve({ data: { authorizedModes: ["RETAIL_SHOP"] } });
      if (url === "/api/shop/context/shops") {
        return Promise.resolve({ data: { shops: [{ id: 1, shopName: "Kirana One" }] } });
      }
      if (url === "/api/shop/product-categories") return Promise.resolve({ data: { categories: [] } });
      return Promise.reject({ response: { data: { message: "Inventory service unavailable" } } });
    });

    render(
      <MemoryRouter>
        <ShopInventory />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText("Inventory service unavailable")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();
  });
});
