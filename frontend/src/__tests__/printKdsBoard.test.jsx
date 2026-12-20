import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import KitchenChefDetail from "../pages/KitchenChefDetail";

const mockApiGet = vi.fn();
const mockApiPut = vi.fn();
const mockApiPost = vi.fn();
const mockPlaySound = vi.fn();
let socketCallbacks = {};

const mockSocket = {
  on: vi.fn((ev, cb) => {
    socketCallbacks[ev] = cb;
  }),
  off: vi.fn((ev) => {
    delete socketCallbacks[ev];
  }),
};

vi.mock("../utils/apiClient", () => ({
  api: {
    get: (...args) => mockApiGet(...args),
    put: (...args) => mockApiPut(...args),
    post: (...args) => mockApiPost(...args),
  },
}));

vi.mock("../utils/soundPlayer", () => ({
  playNotificationSound: (...args) => mockPlaySound(...args),
}));

vi.mock("../utils/toast", () => ({
  showToast: vi.fn(),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 21, name: "Chef Priya", role: "CHEF", designation: "Coffee Bar Chef", restaurantId: 5 },
    token: "mock-token",
  }),
}));

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({
    socket: mockSocket,
    isConnected: true,
  }),
}));

describe("Tiffzy Print KDS — Table Grouping & Tiffzy Theme", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketCallbacks = {};
    localStorage.removeItem("tiffzy_kitchen_sound_muted");
  });

  it("Test 1, 2, 3 & Theme: groups 3 Table A2 KOTs into one Table A2 group, 2 Table A3 KOTs into one Table A3 group, and uses Tiffzy light theme", async () => {
    const kots = [
      {
        id: 101,
        kotNo: "KOT-104",
        orderId: 5001,
        restaurantId: 5,
        tableId: 13,
        tableNo: "A2",
        waiterName: "Rahul",
        stationName: "Coffee Bar",
        status: "PENDING",
        printed: false,
        printStatus: "FAILED",
        printError: "Printer offline",
        createdAt: new Date(Date.now() - 5 * 60000).toISOString(),
        order: { id: 5001, orderNo: "BH-202612100710-A2-1002", fulfillment: "DINE_IN" },
        items: [
          {
            id: 1,
            itemName: "Latte",
            qty: 1,
            status: "PENDING",
            selectedModifiers: [{ name: "Oat Milk" }],
            notes: "Extra hot",
          },
          { id: 2, itemName: "Brownie", qty: 2, status: "PENDING" },
        ],
      },
      {
        id: 102,
        kotNo: "KOT-105",
        orderId: 5002,
        restaurantId: 5,
        tableId: 13,
        tableNo: "A2",
        status: "PREPARING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date(Date.now() - 3 * 60000).toISOString(),
        order: { id: 5002, orderNo: "BH-202612100712-A2-1003", orderSource: "STAFF" },
        items: [{ id: 4, itemName: "Espresso", qty: 1, status: "PREPARING" }],
      },
      {
        id: 103,
        kotNo: "KOT-106",
        orderId: 5003,
        restaurantId: 5,
        tableId: 13,
        tableNo: "A2",
        status: "READY",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date(Date.now() - 1 * 60000).toISOString(),
        order: { id: 5003, orderNo: "BH-202612100715-A2-1004", orderSource: "POS" },
        items: [{ id: 5, itemName: "Cold Brew", qty: 1, status: "READY" }],
      },
      {
        id: 104,
        kotNo: "KOT-107",
        orderId: 5004,
        restaurantId: 5,
        tableId: 14,
        tableNo: "A3",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date(Date.now() - 2 * 60000).toISOString(),
        order: { id: 5004, orderNo: "BH-202612100716-A3-1005" },
        items: [{ id: 6, itemName: "Matcha", qty: 1, status: "PENDING" }],
      },
      {
        id: 105,
        kotNo: "KOT-108",
        orderId: 5005,
        restaurantId: 5,
        tableId: 14,
        tableNo: "A3",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date(Date.now() - 1 * 60000).toISOString(),
        order: { id: 5005, orderNo: "BH-202612100718-A3-1006" },
        items: [{ id: 7, itemName: "Croissant", qty: 2, status: "PENDING" }],
      },
    ];

    mockApiGet.mockImplementation((url) => {
      if (url.includes("/kitchen/config")) {
        return Promise.resolve({
          data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", handsFreeMode: false, printServingMode: true },
        });
      }
      if (url.includes("/kots")) {
        return Promise.resolve({ data: { ok: true, kots, station: { id: 3, name: "Coffee Bar" } } });
      }
      if (url.includes("/assigned-items")) {
        return Promise.resolve({ data: { ok: true, items: [] } });
      }
      if (url.includes("/history")) {
        return Promise.resolve({ data: { ok: true, items: [], groupedByDate: [], summary: {}, pagination: {} } });
      }
      return Promise.resolve({ data: { ok: true } });
    });

    render(
      <MemoryRouter initialEntries={["/kitchen/chef/21"]}>
        <Routes>
          <Route path="/kitchen/chef/:chefId" element={<KitchenChefDetail />} />
        </Routes>
      </MemoryRouter>
    );

    const board = await screen.findByTestId("print-kds-board");
    // Tiffzy light theme (not dark navy)
    expect(board.className).toContain("bg-[#F9FAFB]");
    expect(screen.getByTestId("kds-filter-ALL_ACTIVE").className).toContain("bg-orange-500");

    // Test 1: ONE Table A2 group containing 3 KOTs
    const groupA2 = screen.getByTestId("kds-table-group-5::tid-13");
    expect(within(groupA2).getByText("TABLE A2")).toBeInTheDocument();
    expect(within(groupA2).getByText("3 KOTs")).toBeInTheDocument();
    expect(within(groupA2).getByText("4 Items")).toBeInTheDocument();
    expect(within(groupA2).getByTestId("kds-ticket-101")).toBeInTheDocument();
    expect(within(groupA2).getByTestId("kds-ticket-102")).toBeInTheDocument();
    expect(within(groupA2).getByTestId("kds-ticket-103")).toBeInTheDocument();
    expect(within(groupA2).getByText("KOT-104")).toBeInTheDocument();
    expect(within(groupA2).getByText("KOT-105")).toBeInTheDocument();
    expect(within(groupA2).getByText("KOT-106")).toBeInTheDocument();
    expect(within(groupA2).getByText("Latte")).toBeInTheDocument();
    expect(within(groupA2).getByText("Brownie")).toBeInTheDocument();
    expect(within(groupA2).getByText("Espresso")).toBeInTheDocument();
    expect(within(groupA2).getByText("Cold Brew")).toBeInTheDocument();
    expect(within(groupA2).getByText(/\+ Oat Milk/)).toBeInTheDocument();
    expect(within(groupA2).getByText(/Note: Extra hot/)).toBeInTheDocument();
    expect(within(groupA2).queryByText(/Order:/i)).not.toBeInTheDocument();
    expect(within(groupA2).queryByText(/Tap to update status/i)).not.toBeInTheDocument();
    expect(within(groupA2).queryByText(/Print error:/i)).not.toBeInTheDocument();
    expect(within(groupA2).queryByRole("button", { name: /Retry Print/i })).not.toBeInTheDocument();
    expect(within(groupA2).queryByText(/Server:/i)).not.toBeInTheDocument();
    expect(within(groupA2).queryByText(/Rahul/i)).not.toBeInTheDocument();
    expect(within(groupA2).queryByText(/\bStaff\b/i)).not.toBeInTheDocument();
    expect(within(groupA2).queryByText(/\bWaiter\b/i)).not.toBeInTheDocument();

    // Test 2 & 3: ONE separate Table A3 group containing 2 KOTs
    const groupA3 = screen.getByTestId("kds-table-group-5::tid-14");
    expect(within(groupA3).getByText("TABLE A3")).toBeInTheDocument();
    expect(within(groupA3).getByText("2 KOTs")).toBeInTheDocument();
    expect(within(groupA3).getByTestId("kds-ticket-104")).toBeInTheDocument();
    expect(within(groupA3).getByTestId("kds-ticket-105")).toBeInTheDocument();

    // Collapse & expand Table A2 group
    fireEvent.click(screen.getByTestId("kds-table-group-toggle-5::tid-13"));
    expect(within(groupA2).queryByTestId("kds-ticket-101")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("kds-table-group-toggle-5::tid-13"));
    expect(within(groupA2).getByTestId("kds-ticket-101")).toBeInTheDocument();

    // Test 7: Filter counts
    expect(screen.getByTestId("kds-filter-count-ALL_ACTIVE")).toHaveTextContent("5");
    expect(screen.getByTestId("kds-filter-count-NEW")).toHaveTextContent("3");
    expect(screen.getByTestId("kds-filter-count-COOKING")).toHaveTextContent("1");
    expect(screen.getByTestId("kds-filter-count-DONE")).toHaveTextContent("1");
    expect(screen.getByTestId("kds-filter-count-ARCHIVED")).toHaveTextContent("0");

    expect(mockPlaySound).not.toHaveBeenCalled();

    // Filter to Cooking shows only KOT-105 inside Table A2
    fireEvent.click(screen.getByTestId("kds-filter-COOKING"));
    expect(screen.getByTestId("kds-table-group-5::tid-13")).toBeInTheDocument();
    expect(screen.queryByTestId("kds-table-group-5::tid-14")).not.toBeInTheDocument();
    expect(screen.getByTestId("kds-ticket-102")).toBeInTheDocument();
    expect(screen.queryByTestId("kds-ticket-101")).not.toBeInTheDocument();
  });

  it("Test 4 & 5: live KOT for Table A2 joins existing Table A2 group, and status change on one KOT does not affect others", async () => {
    let serverKots = [
      {
        id: 201,
        kotNo: "KOT-201",
        orderId: 6001,
        restaurantId: 5,
        tableId: 13,
        tableNo: "A2",
        status: "PREPARING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        order: { id: 6001, orderNo: "BH-202612100800-A2-2001" },
        items: [{ id: 11, itemName: "Mocha", qty: 1, status: "PREPARING" }],
      },
    ];

    mockApiGet.mockImplementation((url) => {
      if (url.includes("/kitchen/config")) {
        return Promise.resolve({
          data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", handsFreeMode: false, printServingMode: true },
        });
      }
      if (url.includes("/kots")) {
        return Promise.resolve({ data: { ok: true, kots: serverKots } });
      }
      if (url.includes("/assigned-items")) {
        return Promise.resolve({ data: { ok: true, items: [] } });
      }
      if (url.includes("/history")) {
        return Promise.resolve({ data: { ok: true, items: [], groupedByDate: [], summary: {}, pagination: {} } });
      }
      return Promise.resolve({ data: { ok: true } });
    });

    mockApiPut.mockImplementation((url, body) => {
      if (url.includes("/kots/201/status")) {
        serverKots = serverKots.map((k) => (k.id === 201 ? { ...k, status: body.status } : k));
        return Promise.resolve({ data: { ok: true, kot: serverKots.find((k) => k.id === 201) } });
      }
      return Promise.resolve({ data: { ok: true } });
    });

    render(
      <MemoryRouter initialEntries={["/kitchen/chef/21"]}>
        <Routes>
          <Route path="/kitchen/chef/:chefId" element={<KitchenChefDetail />} />
        </Routes>
      </MemoryRouter>
    );

    await screen.findByTestId("kds-table-group-5::tid-13");

    // Test 4: Live KOT arrives for same Table A2 (tableId: 13) in PREPARING status
    const newKot = {
      id: 202,
      kotNo: "KOT-202",
      orderId: 6002,
      restaurantId: 5,
      tableId: 13,
      tableNo: "A2",
      status: "PREPARING",
      printed: true,
      printStatus: "PRINTED",
      createdAt: new Date().toISOString(),
      order: { id: 6002, orderNo: "BH-202612100805-A2-2002" },
      items: [{ id: 12, itemName: "Flat White", qty: 2, status: "PREPARING" }],
    };
    serverKots = [newKot, ...serverKots];

    await act(async () => {
      socketCallbacks["kot:created"]?.(newKot);
      socketCallbacks["kot_created"]?.(newKot);
      socketCallbacks["order:created"]?.({ id: 6002, tableId: 13, tableNo: "A2", kots: [newKot] });
    });

    // Still only ONE Table A2 group, now containing 2 KOTs
    const groups = screen.getAllByTestId("kds-table-group-5::tid-13");
    expect(groups).toHaveLength(1);
    expect(within(groups[0]).getByText("2 KOTs")).toBeInTheDocument();
    expect(within(groups[0]).getByTestId("kds-ticket-201")).toBeInTheDocument();
    expect(within(groups[0]).getByTestId("kds-ticket-202")).toBeInTheDocument();
    expect(mockPlaySound).toHaveBeenCalledTimes(1);

    // Test 5: Start Cooking is hidden in Print-Based Mode; Chef marks KOT-201 Done (READY) while KOT-202 remains Cooking
    fireEvent.click(screen.getByTestId("kds-ticket-201"));
    const modal = await screen.findByTestId("kds-ticket-modal");
    expect(within(modal).queryByTestId("kds-action-start-cooking")).not.toBeInTheDocument();
    fireEvent.click(within(modal).getByTestId("kds-action-mark-done"));

    await waitFor(() => {
      expect(mockApiPut).toHaveBeenCalledWith("/owner/5/kots/201/status", { status: "READY" });
      expect(screen.getByTestId("kds-ticket-stage-201")).toHaveTextContent("Done");
      expect(screen.getByTestId("kds-ticket-stage-202")).toHaveTextContent("Cooking");
    });
  });

  it("Test 6: Print failure keeps ticket visible inside its table group with controlled Retry Print", async () => {
    const kots = [
      {
        id: 301,
        kotNo: "KOT-301",
        orderId: 7001,
        restaurantId: 5,
        tableId: 15,
        tableNo: "D1",
        status: "PRINT_FAILED",
        printed: false,
        printStatus: "FAILED",
        printError: "Printer timeout",
        createdAt: new Date().toISOString(),
        order: { id: 7001, orderNo: "BH-202612100900-D1-3001" },
        items: [{ id: 21, itemName: "Americano", qty: 1, status: "PENDING" }],
      },
    ];

    mockApiGet.mockImplementation((url) => {
      if (url.includes("/kitchen/config")) {
        return Promise.resolve({
          data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", handsFreeMode: false, printServingMode: true },
        });
      }
      if (url.includes("/kots")) {
        return Promise.resolve({ data: { ok: true, kots } });
      }
      if (url.includes("/assigned-items")) {
        return Promise.resolve({ data: { ok: true, items: [] } });
      }
      if (url.includes("/history")) {
        return Promise.resolve({ data: { ok: true, items: [], groupedByDate: [], summary: {}, pagination: {} } });
      }
      return Promise.resolve({ data: { ok: true } });
    });
    mockApiPost.mockResolvedValue({ data: { ok: true } });

    render(
      <MemoryRouter initialEntries={["/kitchen/chef/21"]}>
        <Routes>
          <Route path="/kitchen/chef/:chefId" element={<KitchenChefDetail />} />
        </Routes>
      </MemoryRouter>
    );

    await screen.findByTestId("kds-ticket-301");
    expect(screen.getByTestId("kds-print-status-301")).toHaveTextContent(/Print Failed/i);
    expect(screen.queryByTestId("kds-retry-print-301")).not.toBeInTheDocument();

    // Retry Print remains available inside the ticket detail modal
    fireEvent.click(screen.getByTestId("kds-ticket-301"));
    const modal = await screen.findByTestId("kds-ticket-modal");
    fireEvent.click(within(modal).getByTestId("kds-modal-retry-print"));
    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith("/owner/5/kots/301/reprint");
    });
  });

  it("preserves original Chef Station interface when Print-Based Mode is disabled", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url.includes("/kitchen/config")) {
        return Promise.resolve({
          data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", handsFreeMode: false, printServingMode: false },
        });
      }
      if (url.includes("/assigned-items")) {
        return Promise.resolve({
          data: {
            ok: true,
            items: [{ id: 801, kotId: 80, kotNumber: "KOT-80", tableNo: "T1", name: "Chai", quantity: 1, status: "PENDING" }],
          },
        });
      }
      if (url.includes("/history")) {
        return Promise.resolve({ data: { ok: true, items: [], groupedByDate: [], summary: {}, pagination: {} } });
      }
      return Promise.resolve({ data: { ok: true } });
    });

    render(
      <MemoryRouter initialEntries={["/kitchen/chef/21"]}>
        <Routes>
          <Route path="/kitchen/chef/:chefId" element={<KitchenChefDetail />} />
        </Routes>
      </MemoryRouter>
    );

    await screen.findByTestId("my-assigned-items-section");
    expect(screen.queryByTestId("print-kds-board")).not.toBeInTheDocument();
    expect(screen.getByTestId("start-prep-item-801")).toBeInTheDocument();
  });

  it("displays HOT KITCHEN exactly once in TABLE A2 header for 3 same-station KOTs, and once per subgroup for mixed-station KOTs", async () => {
    const kots = [
      {
        id: 401,
        kotNo: "KOT-401",
        orderId: 8001,
        restaurantId: 5,
        tableId: 13,
        tableNo: "A2",
        section: "Main Floor",
        stationName: "HOT KITCHEN",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        items: [{ id: 31, itemName: "Latte", qty: 1, status: "PENDING" }],
      },
      {
        id: 402,
        kotNo: "KOT-402",
        orderId: 8002,
        restaurantId: 5,
        tableId: 13,
        tableNo: "A2",
        section: "Main Floor",
        stationName: "HOT KITCHEN",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        items: [{ id: 32, itemName: "Cappuccino", qty: 1, status: "PENDING" }],
      },
      {
        id: 403,
        kotNo: "KOT-403",
        orderId: 8003,
        restaurantId: 5,
        tableId: 13,
        tableNo: "A2",
        section: "Main Floor",
        stationName: "HOT KITCHEN",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        items: [{ id: 33, itemName: "Espresso", qty: 2, status: "PENDING" }],
      },
      {
        id: 404,
        kotNo: "KOT-404",
        orderId: 8004,
        restaurantId: 5,
        tableId: 14,
        tableNo: "A3",
        stationName: "HOT KITCHEN",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        items: [{ id: 34, itemName: "Pasta", qty: 1, status: "PENDING" }],
      },
      {
        id: 405,
        kotNo: "KOT-405",
        orderId: 8005,
        restaurantId: 5,
        tableId: 14,
        tableNo: "A3",
        stationName: "COFFEE BAR",
        status: "PENDING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date().toISOString(),
        items: [{ id: 35, itemName: "Iced Latte", qty: 1, status: "PENDING" }],
      },
    ];

    mockApiGet.mockImplementation((url) => {
      if (url.includes("/kitchen/config")) {
        return Promise.resolve({
          data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", handsFreeMode: false, printServingMode: true },
        });
      }
      if (url.includes("/kots")) {
        return Promise.resolve({ data: { ok: true, kots } });
      }
      if (url.includes("/assigned-items")) {
        return Promise.resolve({ data: { ok: true, items: [] } });
      }
      if (url.includes("/history")) {
        return Promise.resolve({ data: { ok: true, items: [], groupedByDate: [], summary: {}, pagination: {} } });
      }
      return Promise.resolve({ data: { ok: true } });
    });

    render(
      <MemoryRouter initialEntries={["/kitchen/chef/21"]}>
        <Routes>
          <Route path="/kitchen/chef/:chefId" element={<KitchenChefDetail />} />
        </Routes>
      </MemoryRouter>
    );

    const groupA2 = await screen.findByTestId("kds-table-group-5::tid-13");
    expect(within(groupA2).getAllByText("HOT KITCHEN")).toHaveLength(1);
    expect(within(groupA2).getByTestId("kds-table-group-station-5::tid-13")).toHaveTextContent("HOT KITCHEN");
    expect(within(groupA2).getByText("Latte")).toBeInTheDocument();
    expect(within(groupA2).getByText("Cappuccino")).toBeInTheDocument();
    expect(within(groupA2).getByText("Espresso")).toBeInTheDocument();

    // Mixed-station Table A3 shows each station once per subgroup, not in the table header
    const groupA3 = screen.getByTestId("kds-table-group-5::tid-14");
    expect(within(groupA3).queryByTestId("kds-table-group-station-5::tid-14")).not.toBeInTheDocument();
    expect(within(groupA3).getAllByText("HOT KITCHEN")).toHaveLength(1);
    expect(within(groupA3).getAllByText("COFFEE BAR")).toHaveLength(1);
  });
});
