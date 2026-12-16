import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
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

describe("Senior Chef Command Center (/kitchen) — Table-Based KOT Grouping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketCallbacks = {};
  });

  const baseKots = [
    {
      id: 104,
      kotNo: "KOT-104",
      orderId: 5001,
      restaurantId: 5,
      tableId: 13,
      tableNo: "A2",
      stationId: 1,
      stationName: "HOT KITCHEN",
      status: "PENDING",
      priority: "NORMAL",
      printed: true,
      printStatus: "PRINTED",
      createdAt: new Date(Date.now() - 5 * 60000).toISOString(),
      items: [{ id: 1, itemName: "Latte", qty: 1, status: "PENDING" }],
    },
    {
      id: 105,
      kotNo: "KOT-105",
      orderId: 5002,
      restaurantId: 5,
      tableId: 13,
      tableNo: "A2",
      stationId: 1,
      stationName: "HOT KITCHEN",
      status: "PENDING",
      priority: "URGENT",
      printed: true,
      printStatus: "PRINTED",
      createdAt: new Date(Date.now() - 3 * 60000).toISOString(),
      items: [{ id: 2, itemName: "Latte", qty: 1, status: "PENDING" }],
    },
    {
      id: 106,
      kotNo: "KOT-106",
      orderId: 5003,
      restaurantId: 5,
      tableId: 13,
      tableNo: "A2",
      stationId: 1,
      stationName: "HOT KITCHEN",
      status: "PENDING",
      priority: "NORMAL",
      printed: false,
      printStatus: "FAILED",
      printError: "Printer offline",
      createdAt: new Date(Date.now() - 1 * 60000).toISOString(),
      items: [{ id: 3, itemName: "Latte", qty: 1, status: "PENDING" }],
    },
    {
      id: 107,
      kotNo: "KOT-107",
      orderId: 5004,
      restaurantId: 5,
      tableId: 14,
      tableNo: "A3",
      stationId: 2,
      stationName: "COFFEE BAR",
      status: "PREPARING",
      priority: "NORMAL",
      printed: true,
      printStatus: "PRINTED",
      createdAt: new Date(Date.now() - 2 * 60000).toISOString(),
      items: [{ id: 4, itemName: "Cappuccino", qty: 2, status: "PREPARING" }],
    },
  ];

  const setupMocks = (kotsRef, printServingMode = true) => {
    mockApiGet.mockImplementation((url) => {
      if (url.includes("/kitchen/config")) {
        return Promise.resolve({
          data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", printServingMode },
        });
      }
      if (url.includes("/kots")) {
        return Promise.resolve({ data: { ok: true, kots: kotsRef() } });
      }
      if (url.includes("/stations")) {
        return Promise.resolve({
          data: {
            stations: [
              { id: 1, name: "HOT KITCHEN" },
              { id: 2, name: "COFFEE BAR" },
            ],
          },
        });
      }
      if (url.includes("/kitchen/workload")) {
        return Promise.resolve({ data: { ok: true, chefs: [] } });
      }
      if (url.includes("/notifications")) {
        return Promise.resolve({ data: { notifications: [], unreadCount: 0 } });
      }
      return Promise.resolve({ data: { ok: true } });
    });
  };

  it("groups 3 Table A2 KOTs into ONE group with HOT KITCHEN shown once, separates Table A3, and supports collapse/expand", async () => {
    setupMocks(() => baseKots);

    render(
      <MemoryRouter>
        <Kitchen />
      </MemoryRouter>
    );

    const groupA2 = await screen.findByTestId("senior-table-group-5::tid-13");
    expect(within(groupA2).getByText("TABLE A2")).toBeInTheDocument();
    expect(within(groupA2).getAllByText("HOT KITCHEN")).toHaveLength(1);
    expect(within(groupA2).getByText("3 KOTs")).toBeInTheDocument();
    expect(within(groupA2).getByText("3 Items")).toBeInTheDocument();
    expect(within(groupA2).getByText("3 New")).toBeInTheDocument();

    // All 3 KOTs remain independently identifiable inside TABLE A2
    expect(within(groupA2).getByTestId("senior-kot-row-104")).toBeInTheDocument();
    expect(within(groupA2).getByTestId("senior-kot-row-105")).toBeInTheDocument();
    expect(within(groupA2).getByTestId("senior-kot-row-106")).toBeInTheDocument();

    // Table A3 is a separate group
    const groupA3 = screen.getByTestId("senior-table-group-5::tid-14");
    expect(within(groupA3).getByText("TABLE A3")).toBeInTheDocument();
    expect(within(groupA3).getByText("COFFEE BAR")).toBeInTheDocument();
    expect(within(groupA3).getByTestId("senior-kot-row-107")).toBeInTheDocument();

    // Collapse & expand Table A2
    fireEvent.click(screen.getByTestId("senior-table-group-toggle-5::tid-13"));
    expect(within(groupA2).queryByTestId("senior-kot-row-104")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("senior-table-group-toggle-5::tid-13"));
    expect(within(groupA2).getByTestId("senior-kot-row-104")).toBeInTheDocument();
  });

  it("hides Start Cooking, Retry Print, and adjacent manual buttons in Print-Based Mode while keeping Print Failed indicator, and preserves manual workflow when disabled", async () => {
    let liveKots = [...baseKots];
    setupMocks(() => liveKots, true);

    const { unmount } = render(
      <MemoryRouter>
        <Kitchen />
      </MemoryRouter>
    );

    await screen.findByTestId("senior-table-group-5::tid-13");

    // Print-Based Mode ON: no manual action buttons on KOT rows
    expect(screen.queryByRole("button", { name: /Start Cooking/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Start Preparing/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Mark Done/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Retry Print/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId("senior-reprint-kot-106")).not.toBeInTheDocument();
    expect(screen.queryByTitle("View KOT details")).not.toBeInTheDocument();

    // Print Failed status indicator remains visible
    expect(screen.getByTestId("kot-print-status-106")).toHaveTextContent("Print Failed");

    // Status filter: Cooking shows only KOT-107 (Table A3)
    fireEvent.click(screen.getByTestId("senior-status-filter-COOKING"));
    expect(screen.queryByTestId("senior-table-group-5::tid-13")).not.toBeInTheDocument();
    expect(screen.getByTestId("senior-table-group-5::tid-14")).toBeInTheDocument();

    // Back to All Active
    fireEvent.click(screen.getByTestId("senior-status-filter-ALL_ACTIVE"));
    expect(screen.getByTestId("senior-table-group-5::tid-13")).toBeInTheDocument();

    // Live Socket.IO update: new KOT-108 for Table A2 arrives (emit twice to test deduplication)
    const newKot = {
      id: 108,
      kotNo: "KOT-108",
      orderId: 5005,
      restaurantId: 5,
      tableId: 13,
      tableNo: "A2",
      stationId: 1,
      stationName: "HOT KITCHEN",
      status: "PENDING",
      priority: "NORMAL",
      printed: true,
      printStatus: "PRINTED",
      createdAt: new Date().toISOString(),
      items: [{ id: 5, itemName: "Brownie", qty: 1, status: "PENDING" }],
    };

    await act(async () => {
      socketCallbacks["kot:created"]?.(newKot);
      socketCallbacks["kot:created"]?.(newKot);
    });

    const groupA2 = screen.getByTestId("senior-table-group-5::tid-13");
    expect(within(groupA2).getByText("4 KOTs")).toBeInTheDocument();
    expect(within(groupA2).getAllByTestId("senior-kot-row-108")).toHaveLength(1);

    // Now test Print-Based Mode OFF: manual workflow (Start Preparing + Retry Print) is preserved
    unmount();
    setupMocks(() => baseKots, false);
    mockApiPut.mockResolvedValue({ data: { ok: true, kot: { ...baseKots[0], status: "PREPARING" } } });
    mockApiPost.mockResolvedValue({ data: { ok: true } });

    render(
      <MemoryRouter>
        <Kitchen />
      </MemoryRouter>
    );

    const row104 = await screen.findByTestId("senior-kot-row-104");
    fireEvent.click(within(row104).getByRole("button", { name: /Start Preparing/i }));
    await waitFor(() => {
      expect(mockApiPut).toHaveBeenCalledWith(
        "/owner/5/kots/104/status",
        expect.objectContaining({ status: "PREPARING" })
      );
    });

    fireEvent.click(screen.getByTestId("senior-reprint-kot-106"));
    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith("/owner/5/kots/106/reprint");
    });
  });

  it("shows separate station subgroups when a table has KOTs from different stations", async () => {
    const mixedKots = [
      {
        id: 201,
        kotNo: "KOT-201",
        orderId: 6001,
        restaurantId: 5,
        tableId: 20,
        tableNo: "B1",
        stationId: 1,
        stationName: "HOT KITCHEN",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        items: [{ id: 10, itemName: "Pasta", qty: 1, status: "PENDING" }],
      },
      {
        id: 202,
        kotNo: "KOT-202",
        orderId: 6002,
        restaurantId: 5,
        tableId: 20,
        tableNo: "B1",
        stationId: 2,
        stationName: "COFFEE BAR",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        items: [{ id: 11, itemName: "Latte", qty: 1, status: "PENDING" }],
      },
    ];
    setupMocks(() => mixedKots);

    render(
      <MemoryRouter>
        <Kitchen />
      </MemoryRouter>
    );

    const groupB1 = await screen.findByTestId("senior-table-group-5::tid-20");
    expect(within(groupB1).queryByTestId("senior-table-group-station-5::tid-20")).not.toBeInTheDocument();
    expect(within(groupB1).getByTestId("senior-station-subgroup-5::tid-20-hot kitchen")).toHaveTextContent("HOT KITCHEN");
    expect(within(groupB1).getByTestId("senior-station-subgroup-5::tid-20-coffee bar")).toHaveTextContent("COFFEE BAR");
  });

  it("handles order:created with KOTs and recovers missed updates on socket reconnect", async () => {
    let liveKots = [...baseKots];
    setupMocks(() => liveKots, true);

    render(
      <MemoryRouter>
        <Kitchen />
      </MemoryRouter>
    );

    await screen.findByTestId("senior-table-group-5::tid-13");

    // Emit order:created with a new KOT for Table A2 (without separate kot:created)
    const orderPayload = {
      id: 5009,
      orderNo: "BH-5009",
      restaurantId: 5,
      tableId: 13,
      tableNo: "A2",
      kots: [
        {
          id: 109,
          kotNo: "KOT-109",
          orderId: 5009,
          restaurantId: 5,
          tableId: 13,
          tableNo: "A2",
          stationName: "HOT KITCHEN",
          status: "PENDING",
          printed: true,
          printStatus: "PRINTED",
          createdAt: new Date().toISOString(),
          items: [{ id: 19, itemName: "Mocha", qty: 1, status: "PENDING" }],
        },
      ],
    };
    liveKots = [orderPayload.kots[0], ...liveKots];

    await act(async () => {
      socketCallbacks["order:created"]?.(orderPayload);
    });

    const groupA2 = screen.getByTestId("senior-table-group-5::tid-13");
    expect(within(groupA2).getByTestId("senior-kot-row-109")).toBeInTheDocument();

    // Simulate disconnect and reconnect -> recovers missed updates via targeted API refetch
    const callsBeforeReconnect = mockApiGet.mock.calls.filter(([u]) => u.includes("/kots")).length;
    await act(async () => {
      socketCallbacks["disconnect"]?.();
      socketCallbacks["connect"]?.();
    });

    await waitFor(() => {
      const callsAfter = mockApiGet.mock.calls.filter(([u]) => u.includes("/kots")).length;
      expect(callsAfter).toBeGreaterThan(callsBeforeReconnect);
    });
  });
});
