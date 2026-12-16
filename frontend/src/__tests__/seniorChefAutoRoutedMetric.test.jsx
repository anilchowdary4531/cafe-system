import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Kitchen from "../pages/Kitchen";

const mockApiGet = vi.fn();
const mockApiPut = vi.fn();
const mockApiPost = vi.fn();
let socketCallbacks = {};

const mockSocket = {
  on: vi.fn((ev, cb) => {
    socketCallbacks[ev] = cb;
  }),
  off: vi.fn((ev) => {
    delete socketCallbacks[ev];
  }),
  emit: vi.fn(),
  connected: true,
};

vi.mock("../utils/apiClient", () => ({
  api: {
    get: (...args) => mockApiGet(...args),
    put: (...args) => mockApiPut(...args),
    post: (...args) => mockApiPost(...args),
  },
}));

vi.mock("../utils/soundPlayer", () => ({
  playNotificationSound: vi.fn(),
}));

vi.mock("../utils/toast", () => ({
  showToast: vi.fn(),
}));

vi.mock("../components/NotificationBell", () => ({
  default: () => <div data-testid="notif-bell" />,
}));

vi.mock("../components/NotificationSoundPicker", () => ({
  default: () => <div />,
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: 1,
      name: "Senior Chef",
      role: "CHEF",
      designation: "Senior Chef",
      restaurantId: 5,
      restaurantName: "Tiffzy Bistro",
    },
    logout: vi.fn(),
  }),
}));

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({
    socket: mockSocket,
    connected: true,
    reconnectCount: 0,
  }),
}));

describe("Senior Chef Command Center (/kitchen) — Auto-Routed Metric in Print-Based Mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketCallbacks = {};
  });

  const setupMocks = (kots, printServingMode) => {
    mockApiGet.mockImplementation((url) => {
      if (url.includes("/kitchen/config")) {
        return Promise.resolve({
          data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", printServingMode },
        });
      }
      if (url.includes("/kots")) {
        return Promise.resolve({ data: { ok: true, kots } });
      }
      if (url.includes("/kitchen/workload")) {
        return Promise.resolve({ data: { ok: true, chefs: [] } });
      }
      if (url.includes("/stations")) {
        return Promise.resolve({ data: { ok: true, stations: [{ id: 1, name: "HOT KITCHEN" }] } });
      }
      if (url.includes("/unread-count")) {
        return Promise.resolve({ data: { success: true, count: 0 } });
      }
      if (url.includes("/kitchen/history")) {
        return Promise.resolve({
          data: {
            ok: true,
            items: [],
            summary: { completedItems: 0, completedKots: 0, activeChefs: 0, avgPrepTimeMinutes: 0, overdueCompletions: 0 },
            pagination: { page: 1, totalCount: 0, hasMore: false },
          },
        });
      }
      return Promise.resolve({ data: { ok: true } });
    });
  };

  it("replaces Unassigned with Auto-Routed when Print-Based Mode is ON, separates routing failures, and updates in real time", async () => {
    const kots = [
      // Routed to station shared queue (assignedChefId: null, stationId: 1)
      {
        id: 101,
        kotNo: "KOT-101",
        tableNo: "A1",
        stationId: 1,
        stationName: "HOT KITCHEN",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        items: [{ id: 1001, itemName: "Latte", qty: 1, status: "PENDING", assignedChefId: null }],
      },
      // Routed and auto-assigned to chef
      {
        id: 102,
        kotNo: "KOT-102",
        tableNo: "A2",
        stationId: 1,
        stationName: "HOT KITCHEN",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        items: [{ id: 1002, itemName: "Dosa", qty: 2, status: "PENDING", assignedChefId: 21 }],
      },
      // Genuine routing failure: stationId null and no assignedChefId
      {
        id: 103,
        kotNo: "KOT-103",
        tableNo: "A3",
        stationId: null,
        stationName: "MAIN KITCHEN",
        status: "PENDING",
        printed: false,
        printStatus: "NOT_PRINTED",
        createdAt: new Date().toISOString(),
        items: [{ id: 1003, itemName: "Soup", qty: 1, status: "PENDING", assignedChefId: null }],
      },
      // Explicit routing failure
      {
        id: 104,
        kotNo: "KOT-104",
        tableNo: "A4",
        stationId: 1,
        stationName: "HOT KITCHEN",
        routingStatus: "FAILED",
        routingError: "No active station queue",
        status: "PENDING",
        createdAt: new Date().toISOString(),
        items: [{ id: 1004, itemName: "Tea", qty: 1, status: "PENDING", assignedChefId: null }],
      },
    ];

    setupMocks(kots, true);

    render(
      <MemoryRouter>
        <Kitchen />
      </MemoryRouter>
    );

    const autoRoutedCard = await screen.findByTestId("summary-auto-routed-card");
    expect(autoRoutedCard).toHaveTextContent(/Auto-Routed/i);
    expect(screen.getByTestId("summary-auto-routed-count")).toHaveTextContent("2");
    expect(screen.getByTestId("summary-auto-routed-desc")).toHaveTextContent("Automatically Routed");

    // Routing failures tracked separately, not counted as Auto-Routed
    expect(screen.getByTestId("summary-routing-failed-card")).toBeInTheDocument();
    expect(screen.getByTestId("summary-routing-failed-count")).toHaveTextContent("2");

    // Old Unassigned / Needs Dispatch card must not be shown
    expect(screen.queryByTestId("summary-unassigned-card")).not.toBeInTheDocument();
    expect(screen.queryByText(/Needs Dispatch/i)).not.toBeInTheDocument();

    // Real-time socket update adds another auto-routed KOT -> count becomes 3
    act(() => {
      socketCallbacks["kot_created"]?.({
        id: 105,
        kotNo: "KOT-105",
        tableNo: "A5",
        stationId: 1,
        stationName: "HOT KITCHEN",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        items: [{ id: 1005, itemName: "Coffee", qty: 1, status: "PENDING", assignedChefId: null }],
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("summary-auto-routed-count")).toHaveTextContent("3");
    });
  });

  it("restores Unassigned metric and Needs Dispatch description when Print-Based Mode is OFF", async () => {
    const kots = [
      {
        id: 201,
        kotNo: "KOT-201",
        tableNo: "B1",
        stationId: 1,
        stationName: "HOT KITCHEN",
        status: "PENDING",
        createdAt: new Date().toISOString(),
        items: [
          { id: 2001, itemName: "Idli", qty: 1, status: "PENDING", assignedChefId: null },
          { id: 2002, itemName: "Vada", qty: 1, status: "PENDING", assignedChefId: null },
        ],
      },
    ];

    setupMocks(kots, false);

    render(
      <MemoryRouter>
        <Kitchen />
      </MemoryRouter>
    );

    const unassignedCard = await screen.findByTestId("summary-unassigned-card");
    expect(unassignedCard).toHaveTextContent(/Unassigned/i);
    expect(screen.getByTestId("summary-unassigned-count")).toHaveTextContent("2");
    expect(unassignedCard).toHaveTextContent("Needs Dispatch");
    expect(screen.queryByTestId("summary-auto-routed-card")).not.toBeInTheDocument();
  });

  it("calculates In Kitchen as active routed item quantities (Pending/Preparing/Ready), excludes Cancelled/Served/Delivered, and updates via real-time events", async () => {
    const initialKots = [
      {
        id: 301,
        kotNo: "KOT-301",
        tableId: 13,
        tableNo: "A2",
        stationId: 1,
        stationName: "HOT KITCHEN",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        items: [
          { id: 3001, itemName: "Latte", qty: 2, status: "PENDING", assignedChefId: null },
          { id: 3002, itemName: "Espresso", qty: 1, status: "PENDING", assignedChefId: null },
        ],
      },
      // Cancelled item should be excluded
      {
        id: 302,
        kotNo: "KOT-302",
        tableId: 13,
        tableNo: "A2",
        stationId: 1,
        stationName: "HOT KITCHEN",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        items: [
          { id: 3003, itemName: "Tea", qty: 2, status: "CANCELLED", assignedChefId: null },
        ],
      },
      // Routing failure should be excluded from In Kitchen
      {
        id: 303,
        kotNo: "KOT-303",
        tableId: 14,
        tableNo: "B1",
        stationId: null,
        stationName: "MAIN KITCHEN",
        status: "PENDING",
        createdAt: new Date().toISOString(),
        items: [
          { id: 3004, itemName: "Soup", qty: 4, status: "PENDING", assignedChefId: null },
        ],
      },
    ];

    setupMocks(initialKots, true);

    render(
      <MemoryRouter>
        <Kitchen />
      </MemoryRouter>
    );

    // 2 Latte + 1 Espresso = 3 In Kitchen; Auto-Routed = 2 KOTs; Preparing = 0
    await waitFor(() => {
      expect(screen.getByTestId("kds-in-kitchen-count")).toHaveTextContent("3");
    });
    expect(screen.getByTestId("summary-auto-routed-count")).toHaveTextContent("2");
    expect(screen.getByTestId("summary-preparing-count")).toHaveTextContent("0");

    // Duplicate kot_created for KOT-301 must not double-count
    act(() => {
      socketCallbacks["kot_created"]?.(initialKots[0]);
    });
    expect(screen.getByTestId("kds-in-kitchen-count")).toHaveTextContent("3");

    // Move Latte (qty 2) to PREPARING -> In Kitchen stays 3, Preparing becomes 2
    act(() => {
      socketCallbacks["kot:item_updated"]?.({
        kotId: 301,
        itemId: 3001,
        status: "PREPARING",
      });
    });
    await waitFor(() => {
      expect(screen.getByTestId("summary-preparing-count")).toHaveTextContent("2");
      expect(screen.getByTestId("kds-in-kitchen-count")).toHaveTextContent("3");
    });

    // Move Espresso (qty 1) to READY -> remains included in In Kitchen (3)
    act(() => {
      socketCallbacks["kot:item_updated"]?.({
        kotId: 301,
        itemId: 3002,
        status: "READY",
      });
    });
    await waitFor(() => {
      expect(screen.getByTestId("kds-in-kitchen-count")).toHaveTextContent("3");
      expect(screen.getByTestId("summary-preparing-count")).toHaveTextContent("2");
    });

    // Mark Latte (qty 2) as SERVED -> removed from In Kitchen (3 -> 1) and Preparing (2 -> 0)
    act(() => {
      socketCallbacks["kot:item_updated"]?.({
        kotId: 301,
        itemId: 3001,
        status: "SERVED",
      });
    });
    await waitFor(() => {
      expect(screen.getByTestId("kds-in-kitchen-count")).toHaveTextContent("1");
      expect(screen.getByTestId("summary-preparing-count")).toHaveTextContent("0");
    });
  });

  it("tracks auto-routed PREPARING items (2 Latte + 1 Espresso = 3), survives printer failure, and updates Preparing/Ready on item READY", async () => {
    const initialKots = [
      {
        id: 401,
        kotNo: "KOT-401",
        tableId: 20,
        tableNo: "A4",
        stationId: 1,
        stationName: "BAR",
        status: "PREPARING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        items: [
          { id: 4001, itemName: "Latte", qty: 2, status: "PREPARING", assignedChefId: null },
          { id: 4002, itemName: "Espresso", qty: 1, status: "PREPARING", assignedChefId: null },
        ],
      },
    ];

    setupMocks(initialKots, true);

    render(
      <MemoryRouter>
        <Kitchen />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId("summary-auto-routed-count")).toHaveTextContent("1");
      expect(screen.getByTestId("kds-in-kitchen-count")).toHaveTextContent("3");
      expect(screen.getByTestId("summary-preparing-count")).toHaveTextContent("3");
      expect(screen.getByTestId("summary-ready-count")).toHaveTextContent("0");
    });

    // Simulate printer failure -> items must remain PREPARING
    act(() => {
      socketCallbacks["kot:print_failed"]?.({
        ...initialKots[0],
        printed: false,
        printStatus: "FAILED",
        printError: "Printer offline",
      });
    });
    expect(screen.getByTestId("summary-preparing-count")).toHaveTextContent("3");
    expect(screen.getByTestId("kds-in-kitchen-count")).toHaveTextContent("3");

    // Mark Espresso (qty 1) READY -> Preparing decreases by 1 (to 2), Ready increases by 1 (to 1)
    act(() => {
      socketCallbacks["kot:item_updated"]?.({
        kotId: 401,
        itemId: 4002,
        status: "READY",
      });
    });
    await waitFor(() => {
      expect(screen.getByTestId("summary-preparing-count")).toHaveTextContent("2");
      expect(screen.getByTestId("summary-ready-count")).toHaveTextContent("1");
      expect(screen.getByTestId("kds-in-kitchen-count")).toHaveTextContent("3");
    });

    // Three additional routed items arrive via Socket.IO -> Preparing increases from 2 to 5, In Kitchen to 6
    const secondKot = {
      id: 402,
      kotNo: "KOT-402",
      tableId: 21,
      tableNo: "A5",
      stationId: 1,
      stationName: "HOT KITCHEN",
      status: "PREPARING",
      printed: true,
      printStatus: "PRINTED",
      createdAt: new Date().toISOString(),
      items: [
        { id: 4003, itemName: "Sandwich", qty: 2, status: "PREPARING", assignedChefId: null },
        { id: 4004, itemName: "Tea", qty: 1, status: "PREPARING", assignedChefId: null },
      ],
    };
    act(() => {
      socketCallbacks["kot:created"]?.(secondKot);
      // Duplicate routing event must not double-count
      socketCallbacks["kot:created"]?.(secondKot);
    });
    await waitFor(() => {
      expect(screen.getByTestId("summary-auto-routed-count")).toHaveTextContent("2");
      expect(screen.getByTestId("summary-preparing-count")).toHaveTextContent("5");
      expect(screen.getByTestId("kds-in-kitchen-count")).toHaveTextContent("6");
    });
  });
});
