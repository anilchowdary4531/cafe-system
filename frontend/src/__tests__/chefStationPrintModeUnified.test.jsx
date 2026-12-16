import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import KitchenChefDetail from "../pages/KitchenChefDetail";

const mockApiGet = vi.fn();
const mockApiPut = vi.fn();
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
    post: vi.fn(),
  },
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 21, name: "Bean House Chef", role: "CHEF", designation: "Chef", restaurantId: 5 },
    token: "mock-token",
  }),
}));

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({
    socket: mockSocket,
    isConnected: true,
  }),
}));

describe("Chef Station — Unified Print-Based Serving Mode Queue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketCallbacks = {};
  });

  it("renders Lightspeed-style Print KDS board, shows PRINT FAILED with Retry Print, and transitions status via ticket modal", async () => {
    const kots = [
      {
        id: 2906,
        kotNo: "KOT-105",
        orderId: 9003,
        tableNo: "A2",
        stationName: "Coffee Bar",
        status: "PENDING",
        printed: false,
        printStatus: "FAILED",
        printError: "Printer offline",
        createdAt: new Date(Date.now() - 4 * 60000).toISOString(),
        order: { id: 9003, orderNo: "BH-202612100712-A2-1003", orderSource: "QR_ORDER" },
        items: [
          { id: 4407, kotId: 2906, itemName: "Latte", qty: 1, status: "PENDING", notes: "Oat milk" },
        ],
      },
      {
        id: 2907,
        kotNo: "KOT-106",
        orderId: 9004,
        tableNo: "A2",
        stationName: "Coffee Bar",
        status: "PREPARING",
        printed: true,
        printStatus: "PRINTED",
        createdAt: new Date(Date.now() - 2 * 60000).toISOString(),
        order: { id: 9004, orderNo: "BH-202612100715-A2-1004", orderSource: "WAITER" },
        items: [
          { id: 4408, kotId: 2907, itemName: "Espresso", qty: 2, status: "PREPARING" },
        ],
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
      if (url.includes("/notifications")) {
        return Promise.resolve({ data: { ok: true, data: [] } });
      }
      return Promise.resolve({ data: { ok: true } });
    });
    mockApiPut.mockResolvedValue({ data: { ok: true } });

    render(
      <MemoryRouter initialEntries={["/kitchen/chef/21"]}>
        <Routes>
          <Route path="/kitchen/chef/:chefId" element={<KitchenChefDetail />} />
        </Routes>
      </MemoryRouter>
    );

    const board = await screen.findByTestId("print-kds-board");
    expect(board).toBeInTheDocument();

    // Both KOTs appear as separate ticket cards
    expect(screen.getByTestId("kds-ticket-2906")).toBeInTheDocument();
    expect(screen.getByTestId("kds-ticket-2907")).toBeInTheDocument();

    // Print failure must not hide the ticket and must display Print Failed indicator without card retry banner
    expect(screen.getByTestId("kds-print-status-2906")).toHaveTextContent(/Print Failed/i);
    expect(screen.queryByTestId("kds-retry-print-2906")).not.toBeInTheDocument();
    expect(screen.getByTestId("kds-print-status-2907")).toHaveTextContent(/Printed/i);

    // No Start Preparing, Claim, Assign, or Dispatch controls on normal ticket cards
    expect(screen.queryByText(/START PREPARING/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/CLAIM ORDER/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/CLAIM ITEM/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Select Target Chef/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Bulk Dispatch/i)).not.toBeInTheDocument();

    // Click KOT-106 (Cooking) to open modal and mark Done
    fireEvent.click(screen.getByTestId("kds-ticket-2907"));
    const modal = await screen.findByTestId("kds-ticket-modal");
    fireEvent.click(within(modal).getByTestId("kds-action-mark-done"));

    await waitFor(() => {
      expect(mockApiPut).toHaveBeenCalledWith(
        "/owner/5/kots/2907/status",
        expect.objectContaining({ status: "READY" })
      );
    });
  });

  it("restores Traditional Self-Pick / Assigned sections when printServingMode is OFF", async () => {
    mockApiGet.mockImplementation((url) => {
      if (url.includes("/kitchen/config")) {
        return Promise.resolve({
          data: { ok: true, mode: "SELF_PICK", scope: "ITEMS", handsFreeMode: false, printServingMode: false },
        });
      }
      if (url.includes("/assigned-items")) {
        return Promise.resolve({
          data: {
            ok: true,
            items: [
              { id: 702, kotId: 91, kotNumber: "KOT-91", tableNo: "T2", name: "Coffee", quantity: 1, status: "PENDING" },
            ],
          },
        });
      }
      if (url.includes("/available-work")) {
        return Promise.resolve({
          data: {
            ok: true,
            mode: "SELF_PICK",
            scope: "ITEMS",
            printServingMode: false,
            availableItems: [
              { id: 701, kotId: 90, kotNumber: "KOT-90", tableNo: "T1", name: "Tea", quantity: 1, status: "PENDING" },
            ],
            availableKots: [],
          },
        });
      }
      if (url.includes("/history")) {
        return Promise.resolve({ data: { ok: true, items: [], groupedByDate: [], summary: {}, pagination: {} } });
      }
      return Promise.resolve({ data: { ok: true, data: [] } });
    });

    render(
      <MemoryRouter initialEntries={["/kitchen/chef/21"]}>
        <Routes>
          <Route path="/kitchen/chef/:chefId" element={<KitchenChefDetail />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId("my-assigned-items-section")).toBeInTheDocument();
    });
    expect(within(screen.getByTestId("my-assigned-items-section")).getByText(/My Assigned Items \(1\)/i)).toBeInTheDocument();
    expect(screen.getByTestId("start-prep-item-702")).toHaveTextContent(/START PREPARING/i);
    expect(screen.getByTestId("shared-chef-station-queue")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /CLAIM ITEM/i })).toBeInTheDocument();
  });

  it("groups 3 KOTs for Table A2 into ONE Table A2 container with 3 independent KOT sections", async () => {
    const kots = [
      {
        id: 2905,
        kotNo: "KOT-104",
        orderId: 1002,
        restaurantId: 5,
        tableId: 13,
        tableNo: "A2",
        status: "PENDING",
        printStatus: "PRINTED",
        printed: true,
        createdAt: new Date().toISOString(),
        order: { id: 1002, orderNo: "BH-202612100710-A2-1002" },
        items: [{ id: 4406, kotId: 2905, itemName: "Latte", qty: 1, status: "PENDING" }],
      },
      {
        id: 2906,
        kotNo: "KOT-105",
        orderId: 1003,
        restaurantId: 5,
        tableId: 13,
        tableNo: "A2",
        status: "PREPARING",
        printStatus: "PRINTED",
        printed: true,
        createdAt: new Date().toISOString(),
        order: { id: 1003, orderNo: "BH-202612100712-A2-1003" },
        items: [{ id: 4407, kotId: 2906, itemName: "Cappuccino", qty: 1, status: "PREPARING" }],
      },
      {
        id: 2907,
        kotNo: "KOT-106",
        orderId: 1004,
        restaurantId: 5,
        tableId: 13,
        tableNo: "A2",
        status: "PENDING",
        printStatus: "PRINTED",
        printed: true,
        createdAt: new Date().toISOString(),
        order: { id: 1004, orderNo: "BH-202612100715-A2-1004" },
        items: [{ id: 4408, kotId: 2907, itemName: "Brownie", qty: 2, status: "PENDING" }],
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
      return Promise.resolve({ data: { ok: true, data: [] } });
    });

    render(
      <MemoryRouter initialEntries={["/kitchen/chef/21"]}>
        <Routes>
          <Route path="/kitchen/chef/:chefId" element={<KitchenChefDetail />} />
        </Routes>
      </MemoryRouter>
    );

    const groupA2 = await screen.findByTestId("kds-table-group-5::tid-13");
    expect(within(groupA2).getByText("TABLE A2")).toBeInTheDocument();
    expect(within(groupA2).getByText("3 KOTs")).toBeInTheDocument();
    expect(within(groupA2).getByText("3 Items")).toBeInTheDocument();

    const t1 = within(groupA2).getByTestId("kds-ticket-2905");
    const t2 = within(groupA2).getByTestId("kds-ticket-2906");
    const t3 = within(groupA2).getByTestId("kds-ticket-2907");

    expect(within(t1).getByText("KOT-104")).toBeInTheDocument();
    expect(within(t1).getByText("Latte")).toBeInTheDocument();

    expect(within(t2).getByText("KOT-105")).toBeInTheDocument();
    expect(within(t2).getByText("Cappuccino")).toBeInTheDocument();

    expect(within(t3).getByText("KOT-106")).toBeInTheDocument();
    expect(within(t3).getByText("Brownie")).toBeInTheDocument();
  });
});
