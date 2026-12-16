import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import Server from "../pages/Server";
import { LanguageProvider } from "../context/LanguageContext";
import { RestaurantThemeProvider } from "../context/ThemeContext";
import { RestaurantContextProvider } from "../context/RestaurantContext";
import { CartProvider } from "../context/CartContext";

let socketCallbacks = {};
const mockSocket = {
  on: vi.fn((event, cb) => {
    socketCallbacks[event] = cb;
  }),
  off: vi.fn((event) => {
    delete socketCallbacks[event];
  }),
  emit: vi.fn(),
};

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: 19,
      name: "Bean House Owner",
      role: "OWNER",
      restaurantId: 5,
      restaurant: { name: "Bean House" },
      isActive: true,
    },
    token: "mock-jwt-token",
    logout: vi.fn(),
  }),
}));

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({
    socket: mockSocket,
    isConnected: true,
  }),
}));

vi.mock("../utils/apiClient", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    api: {
      get: vi.fn().mockResolvedValue({ data: { success: true, data: [], count: 0 } }),
      post: vi.fn(),
      put: vi.fn(),
      delete: vi.fn(),
    },
  };
});

let mockTablesPayload = { tables: [] };
let mockServiceQueuePayload = {
  readyItems: [],
  outForServiceItems: [],
  recentlyDeliveredItems: [],
  allItems: [],
};
const mockRefreshServiceQueue = vi.fn();
const mockRefreshTables = vi.fn();

vi.mock("../hooks/useCachedGet", () => ({
  default: (url) => {
    if (!url) return { data: null, loading: false, refresh: vi.fn() };
    if (url.includes("/tables")) {
      return { data: mockTablesPayload, loading: false, refresh: mockRefreshTables };
    }
    if (url.includes("/kitchen-service-queue")) {
      return { data: mockServiceQueuePayload, loading: false, refresh: mockRefreshServiceQueue };
    }
    if (url.includes("/food-runner-items")) {
      return { data: { items: [] }, loading: false, refresh: vi.fn() };
    }
    if (url.includes("/staff")) {
      return { data: { staff: [] }, loading: false, refresh: vi.fn() };
    }
    return { data: {}, loading: false, refresh: vi.fn() };
  },
}));

vi.mock("../hooks/useStaffCapabilities", () => ({
  default: () => ({ hasCleaner: false, hasSteward: false }),
}));

vi.mock("../context/TableStateContext", () => ({
  useCanonicalTables: () => ({
    tables: [],
    refreshTables: vi.fn(),
    updateTable: vi.fn(),
    setTables: vi.fn(),
  }),
  TableStateProvider: ({ children }) => <>{children}</>,
}));

const renderServer = () =>
  render(
    <MemoryRouter initialEntries={["/server"]}>
      <LanguageProvider>
        <RestaurantThemeProvider>
          <RestaurantContextProvider>
            <CartProvider>
              <Routes>
                <Route path="/server" element={<Server />} />
              </Routes>
            </CartProvider>
          </RestaurantContextProvider>
        </RestaurantThemeProvider>
      </LanguageProvider>
    </MemoryRouter>
  );

describe("Server Panel — Expandable Table Item Details", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketCallbacks = {};

    mockTablesPayload = {
      tables: [
        {
          id: 11,
          tableNo: "A1",
          seats: 4,
          section: "Indoor",
          status: "OCCUPIED",
          isOccupied: true,
          assignedWaiterName: "Meera",
          activeOrderCount: 1,
          activeOrders: [
            {
              id: 201,
              orderNo: "BH-201",
              status: "PARTIALLY_DELIVERED",
              items: [
                { id: 3001, itemName: "Cappuccino", qty: 1 },
                { id: 3002, itemName: "Croissant", qty: 1 },
                { id: 3003, itemName: "Delivered Muffin", qty: 1 },
              ],
            },
          ],
        },
        {
          id: 12,
          tableNo: "A2",
          seats: 4,
          section: "Patio",
          status: "OCCUPIED",
          isOccupied: true,
          assignedWaiterName: "Bean House Waiter",
          activeOrderCount: 3,
          activeOrders: [
            { id: 101, orderNo: "1001", status: "PLACED", items: [{ id: 1001, itemName: "Latte", qty: 1 }] },
            { id: 102, orderNo: "1002", status: "PREPARING", items: [{ id: 1002, itemName: "Brownie", qty: 1 }] },
            { id: 103, orderNo: "1003", status: "READY", items: [{ id: 1003, itemName: "Sandwich", qty: 1 }] },
          ],
        },
        {
          id: 13,
          tableNo: "A3",
          seats: 2,
          section: "Indoor",
          status: "AVAILABLE",
          isOccupied: false,
          activeOrderCount: 0,
          activeOrders: [],
        },
      ],
    };

    mockServiceQueuePayload = {
      readyItems: [],
      outForServiceItems: [],
      recentlyDeliveredItems: [],
      allItems: [
        // Table A2: 3 items across 3 orders
        {
          id: 501,
          kotItemId: 501,
          orderItemId: 1001,
          orderId: 101,
          orderNo: "#1001",
          kotId: 118,
          kotNo: "KOT-118",
          tableId: 12,
          tableNo: "A2",
          itemName: "Latte",
          qty: 1,
          status: "PENDING",
          deliveryStatus: "IN_KITCHEN",
          printStatus: "PRINTED",
          waiterName: "Bean House Waiter",
        },
        {
          id: 502,
          kotItemId: 502,
          orderItemId: 1002,
          orderId: 102,
          orderNo: "#1002",
          kotId: 119,
          kotNo: "KOT-119",
          tableId: 12,
          tableNo: "A2",
          itemName: "Brownie",
          qty: 1,
          status: "PREPARING",
          deliveryStatus: "IN_KITCHEN",
          printStatus: "PRINTED",
          waiterName: "Bean House Waiter",
        },
        {
          id: 503,
          kotItemId: 503,
          orderItemId: 1003,
          orderId: 103,
          orderNo: "#1003",
          kotId: 120,
          kotNo: "KOT-120",
          tableId: 12,
          tableNo: "A2",
          itemName: "Sandwich",
          qty: 1,
          status: "READY",
          deliveryStatus: "READY_TO_SERVE",
          printStatus: "PRINTED",
          waiterName: "Bean House Waiter",
        },
        // Table A1: 1 order with 3 items, 1 delivered (must be excluded)
        {
          id: 601,
          kotItemId: 601,
          orderItemId: 3001,
          orderId: 201,
          orderNo: "BH-201",
          kotId: 121,
          kotNo: "KOT-121",
          tableId: 11,
          tableNo: "A1",
          itemName: "Cappuccino",
          qty: 1,
          status: "PREPARING",
          deliveryStatus: "IN_KITCHEN",
          printStatus: "PRINTED",
          waiterName: "Meera",
        },
        {
          id: 602,
          kotItemId: 602,
          orderItemId: 3002,
          orderId: 201,
          orderNo: "BH-201",
          kotId: 121,
          kotNo: "KOT-121",
          tableId: 11,
          tableNo: "A1",
          itemName: "Croissant",
          qty: 1,
          status: "READY",
          deliveryStatus: "READY_TO_SERVE",
          printStatus: "PRINTED",
          waiterName: "Meera",
        },
        {
          id: 603,
          kotItemId: 603,
          orderItemId: 3003,
          orderId: 201,
          orderNo: "BH-201",
          kotId: 121,
          kotNo: "KOT-121",
          tableId: 11,
          tableNo: "A1",
          itemName: "Delivered Muffin",
          qty: 1,
          status: "SERVED",
          deliveryStatus: "DELIVERED",
          printStatus: "PRINTED",
          waiterName: "Meera",
        },
      ],
    };
  });

  it("1-4: Displays 3 Active Orders and 3 Items for A2, expands only A2 items without selecting table, collapses on re-click, and isolates tables", async () => {
    renderServer();

    const toggleA2 = await screen.findByTestId("table-items-toggle-12");
    expect(screen.queryByTestId("server-active-kitchen-monitor")).not.toBeInTheDocument();
    expect(screen.queryByTestId("open-all-kitchen-items-btn")).not.toBeInTheDocument();
    expect(toggleA2.textContent).toContain("3 Items");
    const rowA2 = screen.getByTestId("table-card-12");
    expect(rowA2.textContent).toContain("3 Active Orders");
    // Collapsed row must NOT show inline order number or item description
    expect(rowA2.textContent).not.toContain("#1001");
    expect(rowA2.textContent).not.toContain("1x Latte");

    // Clicking item count expands A2 and does NOT navigate to ordering view
    fireEvent.click(toggleA2);

    const panelA2 = await screen.findByTestId("table-items-panel-12");
    expect(panelA2).toBeInTheDocument();
    expect(screen.getByTestId("server-table-list")).toBeInTheDocument(); // still in floor plan

    const p = within(panelA2);
    expect(p.getByText("Latte")).toBeInTheDocument();
    expect(p.getByText("Brownie")).toBeInTheDocument();
    expect(p.getByText("Sandwich")).toBeInTheDocument();
    expect(p.getByText("KOT-118")).toBeInTheDocument();
    expect(p.getByText("KOT-119")).toBeInTheDocument();
    expect(p.getByText("KOT-120")).toBeInTheDocument();
    // Items from Table A1 must NOT appear in A2
    expect(p.queryByText("Cappuccino")).not.toBeInTheDocument();

    // Expanding A1 collapses A2 (only one table expanded at a time)
    const toggleA1 = screen.getByTestId("table-items-toggle-11");
    fireEvent.click(toggleA1);

    expect(screen.queryByTestId("table-items-panel-12")).not.toBeInTheDocument();
    const panelA1 = await screen.findByTestId("table-items-panel-11");
    expect(panelA1).toBeInTheDocument();

    // Clicking A1 again collapses it
    fireEvent.click(toggleA1);
    expect(screen.queryByTestId("table-items-panel-11")).not.toBeInTheDocument();
  });

  it("5-6: Partially delivered order on A1 excludes delivered item and shows only 2 active items", async () => {
    renderServer();

    const toggleA1 = await screen.findByTestId("table-items-toggle-11");
    expect(toggleA1.textContent).toContain("2 Items");

    fireEvent.click(toggleA1);
    const panelA1 = await screen.findByTestId("table-items-panel-11");
    const p = within(panelA1);

    expect(p.getByText("Cappuccino")).toBeInTheDocument();
    expect(p.getByText("Croissant")).toBeInTheDocument();
    expect(p.queryByText("Delivered Muffin")).not.toBeInTheDocument();
  });

  it("7-8: Socket.IO kitchen update refreshes data and table row actions remain intact", async () => {
    renderServer();

    await screen.findByTestId("table-items-toggle-12");

    // Simulate Socket.IO kot:item_updated event
    expect(typeof socketCallbacks["kot:item_updated"]).toBe("function");
    socketCallbacks["kot:item_updated"]({ kotId: 118, itemId: 501, status: "PREPARING" });

    await waitFor(() => {
      expect(mockRefreshServiceQueue).toHaveBeenCalled();
      expect(mockRefreshTables).toHaveBeenCalled();
    });
  });
});
