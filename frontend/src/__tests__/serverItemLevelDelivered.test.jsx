import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import Server from "../pages/Server";
import { LanguageProvider } from "../context/LanguageContext";
import { RestaurantThemeProvider } from "../context/ThemeContext";
import { RestaurantContextProvider } from "../context/RestaurantContext";
import { CartProvider } from "../context/CartContext";
import { api } from "../utils/apiClient";
import { showToast } from "../utils/toast";

const mockUser = {
  id: 101,
  name: "Bean House Waiter",
  email: "waiter@tiffzy.com",
  role: "WAITER",
  designation: "Server",
  restaurantId: 1,
  restaurant: { name: "Bean House" },
  isActive: true,
};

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
    user: mockUser,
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
      get: vi.fn().mockResolvedValue({ data: { success: true, data: [] } }),
      post: vi.fn().mockResolvedValue({ data: { ok: true } }),
      put: vi.fn().mockResolvedValue({ data: { ok: true, success: true } }),
      delete: vi.fn(),
    },
  };
});

let mockTablesData = {};
let mockServiceQueueData = {};
let mockKitchenConfigData = {};
const mockRefreshQueue = vi.fn();

vi.mock("../hooks/useCachedGet", () => ({
  default: (url) => {
    const urlStr = String(url || "");
    if (urlStr.includes("/tables")) {
      return { data: mockTablesData, loading: false, refresh: vi.fn() };
    }
    if (urlStr.includes("/kitchen-service-queue")) {
      return { data: mockServiceQueueData, loading: false, refresh: mockRefreshQueue };
    }
    if (urlStr.includes("/kitchen/config")) {
      return { data: mockKitchenConfigData, loading: false, refresh: vi.fn() };
    }
    if (urlStr.includes("/ready-runner-items")) {
      return { data: { items: [] }, loading: false, refresh: vi.fn() };
    }
    if (urlStr.includes("/menu")) {
      return { data: { items: [] }, loading: false, refresh: vi.fn() };
    }
    if (urlStr.includes("/reservations")) {
      return { data: { reservations: [] }, loading: false, refresh: vi.fn() };
    }
    if (urlStr.includes("/kots")) {
      return { data: { kots: [] }, loading: false, refresh: vi.fn() };
    }
    return { data: {}, loading: false, refresh: vi.fn() };
  },
}));

vi.mock("../utils/soundPlayer", () => ({
  playNotificationSound: vi.fn(),
  getActiveSoundConfig: vi.fn(() => ({ id: "sound1", name: "Chime" })),
  saveSoundConfig: vi.fn(),
  isSoundEnabled: vi.fn(() => false),
  setSoundEnabled: vi.fn(),
  isVibrationEnabled: vi.fn(() => false),
  setVibrationEnabled: vi.fn(),
  triggerNotificationVibration: vi.fn(),
  VIBRATION_PATTERNS: [],
  getVibrationPattern: vi.fn(() => "default"),
  setVibrationPattern: vi.fn(),
  isVibrationSupported: vi.fn(() => false),
  BUILTIN_SOUNDS: [],
}));

vi.mock("../utils/toast", () => ({
  showToast: vi.fn(),
}));

describe("Server Panel — Item-Level Mark Delivered in Expanded Table List", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketCallbacks = {};
    mockKitchenConfigData = { ok: true, printServingMode: true };

    mockTablesData = {
      tables: [
        {
          id: 10,
          tableNo: "A1",
          section: "Indoor",
          capacity: 4,
          status: "OCCUPIED",
          hasActiveOrder: true,
          assignedWaiterName: "Bean House Waiter",
          activeOrders: [
            {
              id: 5001,
              orderNo: "ORD-5001",
              status: "PARTIALLY_DELIVERED",
              items: [],
            },
          ],
          activeSession: {
            id: 901,
            tableId: 10,
            waiterId: 101,
            waiterName: "Bean House Waiter",
          },
        },
      ],
    };

    mockServiceQueueData = {
      readyItems: [],
      outForServiceItems: [],
      recentlyDeliveredItems: [],
      allItems: [
        {
          id: 801,
          kotItemId: 801,
          orderItemId: 7001,
          kotId: 119,
          kotNo: "KOT-119",
          orderId: 5001,
          orderNo: "ORD-5001",
          tableId: 10,
          tableNo: "A1",
          itemName: "Latte",
          qty: 1,
          status: "PREPARING",
          kitchenStatus: "PREPARING",
          printStatus: "NOT_PRINTED",
          deliveryStatus: "IN_KITCHEN",
          waiterName: "Bean House Waiter",
          kot: { order: { status: "PARTIALLY_DELIVERED" } },
        },
        {
          id: 802,
          kotItemId: 802,
          orderItemId: 7002,
          kotId: 119,
          kotNo: "KOT-119",
          orderId: 5001,
          orderNo: "ORD-5001",
          tableId: 10,
          tableNo: "A1",
          itemName: "Espresso",
          qty: 1,
          status: "READY",
          kitchenStatus: "READY",
          deliveryStatus: "READY_TO_SERVE",
          waiterName: "Bean House Waiter",
          kot: { order: { status: "PARTIALLY_DELIVERED" } },
        },
        {
          id: 803,
          kotItemId: 803,
          orderItemId: 7003,
          kotId: 119,
          kotNo: "KOT-119",
          orderId: 5001,
          orderNo: "ORD-5001",
          tableId: 10,
          tableNo: "A1",
          itemName: "Croissant",
          qty: 1,
          status: "SERVED",
          kitchenStatus: "SERVED",
          deliveryStatus: "DELIVERED",
          waiterName: "Bean House Waiter",
          kot: { order: { status: "PARTIALLY_DELIVERED" } },
        },
      ],
    };
  });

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

  it("enables individual Mark Delivered for PREPARING and NOT_PRINTED items in Print-Based Mode, delivers individually with partial/all status updates", async () => {
    let resolvePut;
    api.put.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePut = resolve;
        })
    );

    renderServer();

    const expandBtn = await screen.findByTestId("table-items-toggle-10");
    fireEvent.click(expandBtn);

    await screen.findByTestId("table-items-panel-10");

    // 1. PREPARING + NOT_PRINTED item (801) displays enabled Mark Delivered button (not blocked by kitchen/print status)
    const prepBtn = screen.getByTestId("expanded-item-mark-delivered-801");
    expect(prepBtn).toHaveTextContent("Mark Delivered");
    expect(prepBtn).not.toBeDisabled();
    expect(prepBtn).toHaveAttribute("title", "Mark item delivered");

    // 2. Clicking PREPARING item (801) triggers only 1 API call even on double-click, and updates only item 801
    fireEvent.click(prepBtn);
    expect(prepBtn).toBeDisabled();
    expect(prepBtn).toHaveTextContent("Delivering...");
    fireEvent.click(prepBtn);

    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.put).toHaveBeenCalledWith("/api/v1/staff/food-runner-items/801/delivered");

    resolvePut({ data: { ok: true, success: true } });

    await waitFor(() => {
      expect(screen.getByTestId("expanded-item-delivered-801")).toHaveTextContent("DELIVERED");
    });
    // Item 802 remains undelivered -> table header still shows PARTIALLY DELIVERED
    expect(screen.getByTestId("bulk-partially-delivered-10")).toHaveTextContent("PARTIALLY DELIVERED");
    expect(screen.getByTestId("expanded-item-mark-delivered-802")).not.toBeDisabled();

    // 3. Deliver remaining READY item (802) individually -> all items delivered, shows ALL DELIVERED
    api.put.mockResolvedValueOnce({ data: { ok: true, success: true } });
    fireEvent.click(screen.getByTestId("expanded-item-mark-delivered-802"));

    await waitFor(() => {
      expect(screen.getByTestId("expanded-item-delivered-802")).toHaveTextContent("DELIVERED");
      expect(screen.getByTestId("bulk-all-delivered-10")).toHaveTextContent("ALL DELIVERED");
    });
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Delivered 🍽️",
        variant: "success",
      })
    );
    expect(mockRefreshQueue).toHaveBeenCalled();

    // 4. SERVED item (803) shows green DELIVERED badge
    expect(screen.getByTestId("expanded-item-delivered-803")).toHaveTextContent("DELIVERED");
  });

  it("hides Mark Delivered button completely when Print-Based Mode is disabled", async () => {
    mockKitchenConfigData = { ok: true, printServingMode: false };
    renderServer();

    const expandBtn = await screen.findByTestId("table-items-toggle-10");
    fireEvent.click(expandBtn);
    await screen.findByTestId("table-items-panel-10");

    expect(screen.queryByTestId("expanded-item-mark-delivered-801")).not.toBeInTheDocument();
    expect(screen.queryByTestId("expanded-item-mark-delivered-802")).not.toBeInTheDocument();
  });

  it("shows an error toast and keeps item actionable if delivery API fails", async () => {
    api.put.mockRejectedValue({
      response: { data: { message: "Cannot deliver item with status 'PREPARING'." } },
    });

    renderServer();

    const expandBtn = await screen.findByTestId("table-items-toggle-10");
    fireEvent.click(expandBtn);

    const deliverBtn = await screen.findByTestId("expanded-item-mark-delivered-802");
    fireEvent.click(deliverBtn);

    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Error",
          message: "Cannot deliver item with status 'PREPARING'.",
          variant: "error",
        })
      );
      expect(deliverBtn).not.toBeDisabled();
    });
  });

  it("shows enabled orange Mark All Delivered button (never Waiting for kitchen), delivers all active table items, and shows ALL DELIVERED", async () => {
    api.put.mockResolvedValue({
      data: {
        ok: true,
        success: true,
        deliveredCount: 2,
        deliveredItemIds: [801, 802],
      },
    });

    renderServer();

    const expandBtn = await screen.findByTestId("table-items-toggle-10");
    fireEvent.click(expandBtn);
    await screen.findByTestId("table-items-panel-10");

    // 1. Shows PARTIALLY DELIVERED badge (803 is SERVED, 801 PREPARING, 802 READY)
    expect(screen.getByTestId("bulk-partially-delivered-10")).toHaveTextContent("PARTIALLY DELIVERED");

    // 2. Bulk button is enabled ("Mark All Delivered") and never displays "Waiting for kitchen"
    const bulkBtn = screen.getByTestId("bulk-mark-delivered-10");
    expect(bulkBtn).not.toBeDisabled();
    expect(bulkBtn).toHaveTextContent("Mark All Delivered");
    expect(screen.queryByText("Waiting for kitchen")).not.toBeInTheDocument();

    fireEvent.click(bulkBtn);

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith("/api/v1/staff/tables/10/deliver-all", { itemIds: [801, 802] });
    });

    // 3. After backend confirmation, all items (801, 802, 803) are DELIVERED and header shows ALL DELIVERED in green
    await waitFor(() => {
      expect(screen.getByTestId("expanded-item-delivered-801")).toHaveTextContent("DELIVERED");
      expect(screen.getByTestId("expanded-item-delivered-802")).toHaveTextContent("DELIVERED");
      expect(screen.getByTestId("bulk-all-delivered-10")).toHaveTextContent("ALL DELIVERED");
    });
  });
});
