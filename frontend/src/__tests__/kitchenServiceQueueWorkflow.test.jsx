import React from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import KitchenServiceQueue from "../components/server/KitchenServiceQueue";
import Server from "../pages/Server";

const readyItem = {
  id: 101,
  kotItemId: 101,
  orderNo: "ORD-101",
  tableNo: "A1",
  itemName: "Masala Dosa",
  qty: 1,
  status: "READY",
  stationName: "South Indian",
  readyAt: new Date().toISOString(),
  notes: "Extra chutney",
};
const outItem = {
  id: 102,
  kotItemId: 102,
  orderNo: "ORD-101",
  tableNo: "A1",
  itemName: "Filter Coffee",
  qty: 2,
  status: "OUT_FOR_SERVICE",
  stationName: "Beverages",
  pickedUpByName: "Server Sam",
};
const prepItem = {
  id: 103,
  kotItemId: 103,
  orderNo: "ORD-101",
  tableNo: "A1",
  itemName: "Idli Vada",
  qty: 1,
  status: "PREPARING",
  stationName: "South Indian",
};
const deliveredItem = {
  id: 104,
  kotItemId: 104,
  orderNo: "ORD-100",
  tableNo: "B2",
  itemName: "Paneer Tikka",
  qty: 1,
  status: "SERVED",
  stationName: "Tandoor",
  deliveredByName: "Server Sam",
  deliveredAt: new Date().toISOString(),
};

const serviceQueueData = {
  readyItems: [readyItem],
  outForServiceItems: [outItem],
  recentlyDeliveredItems: [deliveredItem],
  allItems: [readyItem, outItem, prepItem, deliveredItem],
};

let mockServiceQueueData = serviceQueueData;
let mockFoodRunnerItems = [readyItem];
let socketListeners = {};

vi.mock("../hooks/useCachedGet", () => ({
  default: (url) => {
    const urlStr = String(url || "");
    if (urlStr.includes("/tables")) {
      return { data: { tables: [{ id: 1, tableNo: "A1", section: "Indoor", seats: 4, status: "OCCUPIED", isOccupied: true }] }, loading: false, refresh: vi.fn() };
    }
    if (urlStr.includes("/menu")) return { data: { items: [] }, loading: false, refresh: vi.fn() };
    if (urlStr.includes("/reservations")) return { data: { reservations: [] }, loading: false, refresh: vi.fn() };
    if (urlStr.includes("/orders")) return { data: { orders: [] }, loading: false, refresh: vi.fn() };
    if (urlStr.includes("/kots")) return { data: { kots: [] }, loading: false, refresh: vi.fn() };
    if (urlStr.includes("/food-runner-items")) return { data: { items: mockFoodRunnerItems }, loading: false, refresh: vi.fn() };
    if (urlStr.includes("/kitchen-service-queue")) {
      return { data: mockServiceQueueData, loading: false, refresh: vi.fn() };
    }
    return { data: null, loading: false, refresh: vi.fn() };
  },
}));

vi.mock("../utils/apiClient", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    api: {
      get: vi.fn().mockResolvedValue({ data: { success: true, count: 0, entries: [] } }),
      post: vi.fn().mockResolvedValue({ data: { success: true } }),
      put: vi.fn().mockResolvedValue({ data: { success: true } }),
      delete: vi.fn().mockResolvedValue({ data: { success: true } }),
    },
  };
});

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 50, name: "Server Sam", role: "WAITER", designation: "Server", restaurantId: 1 },
    logout: vi.fn(),
  }),
}));

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({
    socket: {
      on: vi.fn((event, handler) => {
        socketListeners[event] = handler;
      }),
      off: vi.fn((event) => {
        delete socketListeners[event];
      }),
      emit: vi.fn(),
    },
    connected: true,
    isConnected: true,
  }),
}));

vi.mock("../context/TableStateContext", () => ({
  useCanonicalTables: () => ({
    tables: [],
    refreshTables: vi.fn(),
  }),
}));

describe("Server Panel — KITCHEN READY / SERVICE QUEUE", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockServiceQueueData = serviceQueueData;
    mockFoodRunnerItems = [readyItem];
    socketListeners = {};
  });

  it("renders all 4 views and enforces per-item pickup and delivery actions", () => {
    const onPickUpItem = vi.fn();
    const onMarkServed = vi.fn();

    render(
      <KitchenServiceQueue
        serviceQueueData={serviceQueueData}
        onPickUpItem={onPickUpItem}
        onMarkServed={onMarkServed}
      />
    );

    expect(screen.getByText("KITCHEN READY / SERVICE QUEUE")).toBeInTheDocument();
    expect(screen.getByText("Masala Dosa")).toBeInTheDocument();
    expect(screen.getByText(/Extra chutney/i)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("pickup-item-btn-101"));
    expect(onPickUpItem).toHaveBeenCalledWith(readyItem);

    fireEvent.click(screen.getByTestId("mark-served-btn-101"));
    expect(onMarkServed).toHaveBeenCalledWith(readyItem);

    fireEvent.click(screen.getByTestId("service-queue-tab-out_for_service"));
    expect(screen.getByText("Filter Coffee")).toBeInTheDocument();
    expect(screen.getByTestId("mark-served-btn-102")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("service-queue-tab-delivered"));
    expect(screen.getByText("Paneer Tikka")).toBeInTheDocument();
    expect(screen.queryByTestId("mark-served-btn-104")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("service-queue-tab-all"));
    expect(screen.getByText("Idli Vada")).toBeInTheDocument();
    expect(screen.queryByTestId("mark-served-btn-103")).not.toBeInTheDocument();
  });

  it("opens Kitchen Ready as a floating paper panel from header trigger and defaults to Ready to Serve on every reopen", () => {
    render(
      <MemoryRouter initialEntries={["/server"]}>
        <Server />
      </MemoryRouter>
    );

    // Closed by default — not permanently rendered on page
    expect(screen.queryByTestId("kitchen-service-queue-floating")).not.toBeInTheDocument();

    const triggerBtn = screen.getByTestId("server-ready-distribute-nav-btn");
    expect(triggerBtn).toHaveTextContent("1");

    // 1. First click opens floating panel on Ready to Serve
    fireEvent.click(triggerBtn);
    const floatingQueue = screen.getByTestId("kitchen-service-queue-floating");
    expect(floatingQueue).toBeInTheDocument();
    expect(within(floatingQueue).getByText("KITCHEN READY / SERVICE QUEUE")).toBeInTheDocument();
    expect(within(floatingQueue).getByTestId("service-queue-tab-ready")).toHaveAttribute("aria-selected", "true");
    expect(within(floatingQueue).getByText("Masala Dosa")).toBeInTheDocument();

    // Switch tab to Out for Service
    fireEvent.click(within(floatingQueue).getByTestId("service-queue-tab-out_for_service"));
    expect(within(floatingQueue).getByTestId("service-queue-tab-out_for_service")).toHaveAttribute("aria-selected", "true");
    expect(within(floatingQueue).getByText("Filter Coffee")).toBeInTheDocument();

    // 2. Second click closes it
    fireEvent.click(triggerBtn);
    expect(screen.queryByTestId("kitchen-service-queue-floating")).not.toBeInTheDocument();

    // 3. Reopening defaults back to Ready to Serve
    fireEvent.click(triggerBtn);
    const reopenedQueue = screen.getByTestId("kitchen-service-queue-floating");
    expect(reopenedQueue).toBeInTheDocument();
    expect(within(reopenedQueue).getByTestId("service-queue-tab-ready")).toHaveAttribute("aria-selected", "true");
    expect(within(reopenedQueue).getByText("Masala Dosa")).toBeInTheDocument();
    expect(within(reopenedQueue).queryByText("Filter Coffee")).not.toBeInTheDocument();

    // 4. Close via Escape key
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("kitchen-service-queue-floating")).not.toBeInTheDocument();

    // 5. Reopen and close via X button
    fireEvent.click(triggerBtn);
    fireEvent.click(screen.getByTestId("close-service-queue-btn"));
    expect(screen.queryByTestId("kitchen-service-queue-floating")).not.toBeInTheDocument();

    // 6. Reopen and close via outside click
    fireEvent.click(triggerBtn);
    expect(screen.getByTestId("kitchen-service-queue-floating")).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId("kitchen-service-queue-floating")).not.toBeInTheDocument();
  });

  it("defaults to Ready to Serve and shows 'No items ready to serve.' when only delivered items exist", () => {
    mockServiceQueueData = {
      readyItems: [],
      outForServiceItems: [],
      recentlyDeliveredItems: [deliveredItem],
      allItems: [deliveredItem],
    };
    mockFoodRunnerItems = [];

    render(
      <MemoryRouter initialEntries={["/server"]}>
        <Server />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByTestId("server-ready-distribute-nav-btn"));
    expect(screen.getByTestId("service-queue-tab-ready")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("service-queue-tab-all")).toHaveAttribute("aria-selected", "false");
    expect(screen.getByText("No items ready to serve.")).toBeInTheDocument();
    expect(screen.queryByText("Paneer Tikka")).not.toBeInTheDocument();
  });

  it("defaults to Ready to Serve when preparing and delivered items exist without auto-switching to All Kitchen Items", () => {
    mockServiceQueueData = {
      readyItems: [],
      outForServiceItems: [],
      recentlyDeliveredItems: [deliveredItem],
      allItems: [prepItem, deliveredItem],
    };
    mockFoodRunnerItems = [];

    render(
      <MemoryRouter initialEntries={["/server"]}>
        <Server />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByTestId("server-ready-distribute-nav-btn"));
    expect(screen.getByTestId("service-queue-tab-ready")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("No items ready to serve.")).toBeInTheDocument();
    expect(screen.queryByText("Idli Vada")).not.toBeInTheDocument();
    expect(screen.queryByText("Paneer Tikka")).not.toBeInTheDocument();
  });

  it("defaults to Ready to Serve when no kitchen items exist", () => {
    mockServiceQueueData = {
      readyItems: [],
      outForServiceItems: [],
      recentlyDeliveredItems: [],
      allItems: [],
    };
    mockFoodRunnerItems = [];

    render(
      <MemoryRouter initialEntries={["/server"]}>
        <Server />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByTestId("server-ready-distribute-nav-btn"));
    expect(screen.getByTestId("service-queue-tab-ready")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("No items ready to serve.")).toBeInTheDocument();
  });

  it("filters Ready to Serve by actual backend status, excluding delivered, preparing, out-for-service, and cancelled items", () => {
    const cancelledItem = { id: 105, kotItemId: 105, orderNo: "ORD-102", tableNo: "C1", itemName: "Samosa", qty: 1, status: "CANCELLED" };
    render(
      <KitchenServiceQueue
        serviceQueueData={{
          readyItems: [readyItem, prepItem, deliveredItem, outItem, cancelledItem],
          outForServiceItems: [outItem],
          recentlyDeliveredItems: [deliveredItem],
          allItems: [readyItem, prepItem, deliveredItem, outItem, cancelledItem],
        }}
      />
    );

    expect(screen.getByTestId("service-queue-tab-ready")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Masala Dosa")).toBeInTheDocument();
    expect(screen.queryByText("Idli Vada")).not.toBeInTheDocument();
    expect(screen.queryByText("Paneer Tikka")).not.toBeInTheDocument();
    expect(screen.queryByText("Filter Coffee")).not.toBeInTheDocument();
    expect(screen.queryByText("Samosa")).not.toBeInTheDocument();
  });

  it("shows new items becoming READY through real-time updates in Ready to Serve", () => {
    mockServiceQueueData = {
      readyItems: [],
      outForServiceItems: [],
      recentlyDeliveredItems: [],
      allItems: [prepItem],
    };
    mockFoodRunnerItems = [];

    const { rerender } = render(
      <MemoryRouter initialEntries={["/server"]}>
        <Server />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByTestId("server-ready-distribute-nav-btn"));
    expect(screen.getByTestId("service-queue-tab-ready")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("No items ready to serve.")).toBeInTheDocument();

    const newlyReadyItem = { ...prepItem, status: "READY", readyAt: new Date().toISOString() };
    mockServiceQueueData = {
      readyItems: [newlyReadyItem],
      outForServiceItems: [],
      recentlyDeliveredItems: [],
      allItems: [newlyReadyItem],
    };
    mockFoodRunnerItems = [newlyReadyItem];

    rerender(
      <MemoryRouter initialEntries={["/server"]}>
        <Server />
      </MemoryRouter>
    );

    const floatingQueue = screen.getByTestId("kitchen-service-queue-floating");
    expect(within(floatingQueue).getByTestId("service-queue-tab-ready")).toHaveAttribute("aria-selected", "true");
    expect(within(floatingQueue).getByText("Idli Vada")).toBeInTheDocument();
  });
});
