import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Kitchen from "../pages/Kitchen";

const mockApiGet = vi.fn();
const mockApiPut = vi.fn();
const mockApiPost = vi.fn();
const mockShowToast = vi.fn();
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
  showToast: (...args) => mockShowToast(...args),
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

describe("Senior Chef Command Center (/kitchen) — Print Failure Alert & Page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketCallbacks = {};
  });

  const makeFailedKot = (id, kotNo, tableId, tableNo, stationName, itemName, qty = 1) => ({
    id,
    kotNo,
    orderId: 5000 + id,
    restaurantId: 5,
    tableId,
    tableNo,
    stationId: stationName === "HOT KITCHEN" ? 1 : 2,
    stationName,
    status: "PRINT_FAILED",
    priority: "NORMAL",
    printed: false,
    printStatus: "FAILED",
    printError: "Thermal printer offline",
    createdAt: new Date(Date.now() - 4 * 60000).toISOString(),
    items: [{ id: id * 10, itemName, qty, status: "PENDING" }],
  });

  const setupMocks = (kotsRef, printServingMode = true) => {
    mockApiGet.mockImplementation((url) => {
      if (url.includes("/kitchen/config")) {
        return Promise.resolve({
          data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", printServingMode },
        });
      }
      if (url.includes("/kots")) {
        return Promise.resolve({ data: { ok: true, kots: kotsRef.current } });
      }
      if (url.includes("/kitchen/workload")) {
        return Promise.resolve({ data: { ok: true, chefs: [] } });
      }
      if (url.includes("/stations")) {
        return Promise.resolve({
          data: {
            ok: true,
            stations: [
              { id: 1, name: "HOT KITCHEN" },
              { id: 2, name: "BARISTA" },
            ],
          },
        });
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

  const renderKitchen = () =>
    render(
      <MemoryRouter initialEntries={["/kitchen"]}>
        <Routes>
          <Route path="/kitchen" element={<Kitchen />} />
          <Route path="/kitchen/print-failures" element={<Kitchen />} />
        </Routes>
      </MemoryRouter>
    );

  it("hides the alert icon when no print failures exist and removes the old banner failure pill", async () => {
    const kotsRef = {
      current: [
        {
          id: 101,
          kotNo: "KOT-101",
          orderId: 5101,
          restaurantId: 5,
          tableId: 10,
          tableNo: "A1",
          stationName: "HOT KITCHEN",
          status: "PENDING",
          printed: true,
          printStatus: "PRINTED",
          createdAt: new Date().toISOString(),
          items: [{ id: 1010, itemName: "Idli", qty: 2, status: "PENDING" }],
        },
      ],
    };
    setupMocks(kotsRef, true);

    renderKitchen();

    await waitFor(() => {
      expect(screen.getByTestId("kot-print-status-101")).toBeInTheDocument();
    });

    expect(screen.queryByTestId("print-serving-kds-banner")).not.toBeInTheDocument();
    expect(screen.queryByText(/Print-Based Order Serving Mode Active/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId("print-failures-nav-btn")).not.toBeInTheDocument();
    expect(screen.queryByText(/Use Print button on ticket to retry/i)).not.toBeInTheDocument();
  });

  it("shows compact alert icon with count, opens Print Failures page grouped by table, retries print, and returns to Command Center", async () => {
    const kot106 = makeFailedKot(106, "KOT-106", 13, "A2", "HOT KITCHEN", "Latte", 1);
    const kot105 = makeFailedKot(105, "KOT-105", 13, "A2", "HOT KITCHEN", "Latte", 1);
    const kot104 = makeFailedKot(104, "KOT-104", 13, "A2", "HOT KITCHEN", "Latte", 1);
    const kot201 = makeFailedKot(201, "KOT-201", 14, "B1", "BARISTA", "Cappuccino", 2);

    const kotsRef = { current: [kot106, kot105, kot104, kot201] };
    setupMocks(kotsRef, true);

    mockApiPost.mockImplementation((url) => {
      if (url.includes("/kots/106/reprint")) {
        const printed106 = {
          ...kot106,
          status: "PRINTED",
          printed: true,
          printStatus: "PRINTED",
          printError: null,
        };
        kotsRef.current = kotsRef.current.map((k) => (k.id === 106 ? printed106 : k));
        return Promise.resolve({
          data: { ok: true, result: { ok: true, kot: printed106 } },
        });
      }
      return Promise.resolve({ data: { ok: true } });
    });

    renderKitchen();

    // Banner must NOT be rendered
    await waitFor(() => {
      expect(screen.getByTestId("print-failures-nav-btn")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("print-serving-kds-banner")).not.toBeInTheDocument();
    expect(screen.queryByText(/Print-Based Order Serving Mode Active/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Use Print button on ticket to retry/i)).not.toBeInTheDocument();

    // Compact red alert icon + badge should show 4
    const alertBtn = await screen.findByTestId("print-failures-nav-btn");
    expect(within(alertBtn).getByTestId("print-failures-badge")).toHaveTextContent("4");

    // Click to open Print Failures page
    fireEvent.click(alertBtn);

    const page = await screen.findByTestId("print-failures-page");
    expect(within(page).getByRole("heading", { name: "Print Failures" })).toBeInTheDocument();
    expect(within(page).getByTestId("print-failures-total-count")).toHaveTextContent("4 Failed KOTs");

    // Grouped by table: TABLE A2 (3 failures) and TABLE B1 (1 failure)
    const tableA2Group = within(page).getByTestId("print-failure-table-group-A2");
    expect(tableA2Group).toHaveTextContent("TABLE A2");
    expect(tableA2Group).toHaveTextContent("KOT-106");
    expect(tableA2Group).toHaveTextContent("KOT-105");
    expect(tableA2Group).toHaveTextContent("KOT-104");
    expect(tableA2Group).toHaveTextContent("1x Latte");
    expect(tableA2Group).toHaveTextContent("HOT KITCHEN");
    expect(tableA2Group).toHaveTextContent("Print Failed");

    const tableB1Group = within(page).getByTestId("print-failure-table-group-B1");
    expect(tableB1Group).toHaveTextContent("TABLE B1");
    expect(tableB1Group).toHaveTextContent("KOT-201");
    expect(tableB1Group).toHaveTextContent("2x Cappuccino");
    expect(tableB1Group).toHaveTextContent("BARISTA");

    // Retry Print on KOT-106 -> succeeds, removes KOT-106, updates badge to 3
    fireEvent.click(within(page).getByTestId("retry-print-btn-106"));

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith("/owner/5/kots/106/reprint");
      expect(screen.queryByTestId("print-failure-row-106")).not.toBeInTheDocument();
      expect(screen.getByTestId("print-failures-badge")).toHaveTextContent("3");
      expect(screen.getByTestId("print-failures-total-count")).toHaveTextContent("3 Failed KOTs");
    });

    // Return navigation via Back button
    fireEvent.click(within(page).getByTestId("print-failures-back-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("print-failures-page")).not.toBeInTheDocument();
      expect(screen.getByTestId("print-failures-nav-btn")).toBeInTheDocument();
    });
  });

  it("shows clear error and keeps KOT visible when Retry Print fails again", async () => {
    const kot106 = makeFailedKot(106, "KOT-106", 13, "A2", "HOT KITCHEN", "Latte", 1);
    const kotsRef = { current: [kot106] };
    setupMocks(kotsRef, true);

    mockApiPost.mockResolvedValueOnce({
      data: {
        ok: false,
        result: {
          ok: false,
          error: "Printer paper jam",
          kot: { ...kot106, printError: "Printer paper jam" },
        },
      },
    });

    renderKitchen();

    const alertBtn = await screen.findByTestId("print-failures-nav-btn");
    fireEvent.click(alertBtn);

    const page = await screen.findByTestId("print-failures-page");
    fireEvent.click(within(page).getByTestId("retry-print-btn-106"));

    await waitFor(() => {
      expect(screen.getByTestId("print-failure-row-106")).toBeInTheDocument();
      expect(screen.getByTestId("print-failure-error-106")).toHaveTextContent("Printer paper jam");
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Reprint Failed",
          message: "Printer paper jam",
          variant: "error",
        })
      );
    });
    expect(screen.getByTestId("print-failures-badge")).toHaveTextContent("1");
  });

  it("updates badge and failed list in real time via socket events without duplicating records", async () => {
    const kot106 = makeFailedKot(106, "KOT-106", 13, "A2", "HOT KITCHEN", "Latte", 1);
    const kotsRef = { current: [kot106] };
    setupMocks(kotsRef, true);

    renderKitchen();

    const alertBtn = await screen.findByTestId("print-failures-nav-btn");
    expect(within(alertBtn).getByTestId("print-failures-badge")).toHaveTextContent("1");

    // Duplicate kot:print_failed for same KOT 106 must NOT duplicate count
    act(() => {
      socketCallbacks["kot:print_failed"]?.(kot106);
    });
    expect(screen.getByTestId("print-failures-badge")).toHaveTextContent("1");

    // New kot:print_failed for KOT 107 increases count to 2
    const kot107 = makeFailedKot(107, "KOT-107", 14, "B1", "BARISTA", "Mocha", 1);
    act(() => {
      socketCallbacks["kot:print_failed"]?.(kot107);
    });
    await waitFor(() => {
      expect(screen.getByTestId("print-failures-badge")).toHaveTextContent("2");
    });

    // kot:printed for KOT 106 & 107 removes both and hides alert icon
    act(() => {
      socketCallbacks["kot:printed"]?.({ ...kot106, status: "PRINTED", printed: true, printStatus: "PRINTED", printError: null });
      socketCallbacks["kot:printed"]?.({ ...kot107, status: "PRINTED", printed: true, printStatus: "PRINTED", printError: null });
    });
    await waitFor(() => {
      expect(screen.queryByTestId("print-failures-nav-btn")).not.toBeInTheDocument();
    });
  });
});
