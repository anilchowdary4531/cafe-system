import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import OwnerKitchenLive from "../pages/admin/OwnerKitchenLive";
import { api } from "../utils/apiClient";

vi.mock("../utils/apiClient", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, role: "OWNER", restaurantId: 1, name: "Owner" },
  }),
}));

vi.mock("../context/RestaurantContext", () => ({
  useRestaurant: () => ({
    restaurant: { id: 1, name: "Tiffzy Cafe" },
    restaurantId: 1,
  }),
}));

vi.mock("../context/SocketContext", () => ({
  useSocket: () => ({
    socket: null,
    isConnected: false,
  }),
}));

vi.mock("../components/ToastProvider", () => ({
  useToast: () => ({
    showToast: vi.fn(),
  }),
}));

describe("OwnerKitchenLive — KOT Audit Log Details Modal Pricing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockImplementation((url) => {
      if (url.includes("/kitchen/live-orders")) {
        return Promise.resolve({ data: { orders: [] } });
      }
      if (url.includes("/kots")) {
        return Promise.resolve({
          data: {
            ok: true,
            kots: [
              {
                id: 301,
                kotNo: "KOT-301",
                orderId: 701,
                tableNo: "A1",
                status: "SERVED",
                createdAt: "2026-12-14T10:00:00Z",
                station: { id: 1, name: "Barista" },
                order: {
                  id: 701,
                  orderNo: "ORD-701",
                  tableNo: "A1",
                  subtotal: 340,
                  discountAmount: 20,
                  taxAmount: 17,
                  total: 337,
                  items: [
                    {
                      id: 901,
                      menuItemId: 11,
                      itemName: "Latte",
                      variantName: "Large",
                      selectedModifiers: [{ name: "Oat Milk", price: 20 }],
                      qty: 2,
                      price: 120,
                      total: 240,
                    },
                    {
                      id: 902,
                      menuItemId: 12,
                      itemName: "Espresso",
                      qty: 1,
                      price: 100,
                      total: 100,
                    },
                  ],
                },
                items: [
                  {
                    id: 1,
                    orderItemId: 901,
                    menuItemId: 11,
                    itemName: "Latte",
                    variantName: "Large",
                    qty: 2,
                    status: "SERVED",
                  },
                  {
                    id: 2,
                    orderItemId: 902,
                    menuItemId: 12,
                    itemName: "Espresso",
                    qty: 1,
                    status: "SERVED",
                  },
                  {
                    id: 3,
                    orderItemId: 9999,
                    menuItemId: 99,
                    itemName: "Unpriced Item",
                    qty: 1,
                    status: "SERVED",
                  },
                ],
              },
            ],
          },
        });
      }
      if (url.includes("/stations")) {
        return Promise.resolve({ data: { stations: [] } });
      }
      if (url.includes("/printers")) {
        return Promise.resolve({ data: { printers: [] } });
      }
      if (url.includes("/kitchen/assignment-config")) {
        return Promise.resolve({ data: { mode: "SELF_PICK", printServingMode: true } });
      }
      if (url.includes("/kitchen/workload")) {
        return Promise.resolve({ data: { chefs: [] } });
      }
      if (url.includes("/kitchen/service-queue")) {
        return Promise.resolve({ data: { allItems: [] } });
      }
      return Promise.resolve({ data: {} });
    });
  });

  it("displays authoritative unit prices, line totals, modifiers, order summary, and 'Price unavailable' instead of ₹0.00", async () => {
    render(
      <MemoryRouter initialEntries={["/owner/kitchen?tab=audit"]}>
        <OwnerKitchenLive />
      </MemoryRouter>
    );

    const viewBtn = await screen.findByTitle("View Read-Only Audit Details");
    fireEvent.click(viewBtn);

    expect(await screen.findByText(/KOT Items Snapshot/i)).toBeInTheDocument();
    expect(screen.getByText("₹120.00 × 2")).toBeInTheDocument();
    expect(screen.getByText("₹240.00")).toBeInTheDocument();
    expect(screen.getByText("₹100.00 × 1")).toBeInTheDocument();
    expect(screen.getByText("₹100.00")).toBeInTheDocument();
    expect(screen.getByText(/Oat Milk/)).toBeInTheDocument();
    expect(screen.getByText("Price unavailable")).toBeInTheDocument();
    expect(screen.queryByText("₹0.00")).not.toBeInTheDocument();

    // Order financial summary
    expect(screen.getByText("Order Subtotal")).toBeInTheDocument();
    expect(screen.getByText("₹340.00")).toBeInTheDocument();
    expect(screen.getByText("-₹20.00")).toBeInTheDocument();
    expect(screen.getByText("₹17.00")).toBeInTheDocument();
    expect(screen.getByText("₹337.00")).toBeInTheDocument();
  });
});
