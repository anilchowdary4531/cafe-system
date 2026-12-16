import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Kitchen from "../pages/Kitchen";
import KitchenChefDetail from "../pages/KitchenChefDetail";
import KitchenServiceQueue from "../components/server/KitchenServiceQueue";
import { api } from "../utils/apiClient";

let mockPrintServingMode = true;

vi.mock("../utils/apiClient", () => ({
  api: {
    get: vi.fn().mockImplementation((url) => {
      if (url.includes("/kitchen/config")) {
        return Promise.resolve({
          data: {
            ok: true,
            mode: "DISPATCHER",
            scope: "ITEMS",
            handsFreeMode: false,
            defaultPrepMinutes: 15,
            printServingMode: mockPrintServingMode,
          },
        });
      }
      if (url.includes("/kots")) {
        return Promise.resolve({
          data: {
            kots: [
              {
                id: 106,
                kotNo: "KOT-106",
                orderId: 9001,
                tableNo: "A2",
                stationName: "Hot Kitchen",
                status: "PENDING",
                priority: "NORMAL",
                printed: true,
                printStatus: "PRINTED",
                createdAt: new Date().toISOString(),
                order: { id: 9001, orderNo: "ORD-9001", customerName: "Guest", orderSource: "QR" },
                items: [
                  {
                    id: 501,
                    kotId: 106,
                    itemName: "Paneer Sandwich",
                    qty: 1,
                    status: "PENDING",
                    assignedChefId: null,
                  },
                ],
              },
            ],
          },
        });
      }
      if (url.includes("/kitchen/workload")) {
        return Promise.resolve({
          data: { ok: true, chefs: [{ chefId: 21, chefName: "Chef Arjun", assigned: 0 }] },
        });
      }
      if (url.includes("/kitchen/chef/") && url.includes("/assigned-items")) {
        return Promise.resolve({ data: { ok: true, items: [] } });
      }
      if (url.includes("/kitchen/available-work")) {
        return Promise.resolve({
          data: {
            ok: true,
            mode: "DISPATCHER",
            scope: "ITEMS",
            printServingMode: mockPrintServingMode,
            availableItems: mockPrintServingMode
              ? [
                  {
                    id: 501,
                    kotId: 106,
                    kotNumber: "KOT-106",
                    kotNo: "KOT-106",
                    orderNo: "ORD-9001",
                    tableNo: "A2",
                    stationName: "Hot Kitchen",
                    printed: true,
                    printStatus: "PRINTED",
                    name: "Paneer Sandwich",
                    quantity: 1,
                    status: "PENDING",
                    notes: "Extra spicy",
                    elapsedMinutes: 1,
                  },
                ]
              : [],
            availableKots: [],
          },
        });
      }
      if (url.includes("/staff")) {
        return Promise.resolve({ data: { staff: [{ id: 21, name: "Chef Arjun", designation: "Line Chef" }] } });
      }
      if (url.includes("/history")) {
        return Promise.resolve({ data: { ok: true, items: [], groupedByDate: [] } });
      }
      if (url.includes("/notifications")) {
        return Promise.resolve({ data: { notifications: [], unreadCount: 0 } });
      }
      return Promise.resolve({ data: { ok: true } });
    }),
    post: vi.fn().mockResolvedValue({ data: { ok: true } }),
    put: vi.fn().mockResolvedValue({ data: { ok: true } }),
  },
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Senior Chef", role: "CHEF", designation: "Senior Chef", restaurantId: 1, restaurantName: "Tiffzy Bistro" },
    logout: vi.fn(),
  }),
}));

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({
    socket: { on: vi.fn(), off: vi.fn(), emit: vi.fn(), connected: true },
    connected: true,
    reconnectCount: 0,
  }),
}));

vi.mock("../utils/toast", () => ({ showToast: vi.fn() }));
vi.mock("../utils/soundPlayer", () => ({ playNotificationSound: vi.fn() }));
vi.mock("../components/NotificationBell", () => ({ default: () => <div data-testid="notif-bell" /> }));
vi.mock("../components/NotificationSoundPicker", () => ({ default: () => <div /> }));

describe("Print-Based Order Serving Mode Frontend Workflow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrintServingMode = true;
  });

  it("hides Unassigned Work Queue & manual Dispatch in Kitchen.jsx when printServingMode is enabled", async () => {
    render(
      <MemoryRouter>
        <Kitchen />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId("kot-print-status-106")).toHaveTextContent("Printed");
    });

    expect(screen.queryByTestId("print-serving-kds-banner")).not.toBeInTheDocument();
    expect(screen.queryByText(/Print-Based Order Serving Mode Active/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Unassigned Work Queue/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Select Target Chef/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/BULK DISPATCH/i)).not.toBeInTheDocument();
  });

  it("preserves Unassigned Work Queue & manual Dispatch in Kitchen.jsx when printServingMode is disabled", async () => {
    mockPrintServingMode = false;
    render(
      <MemoryRouter>
        <Kitchen />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Unassigned Work Queue/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Select Target Chef/i)).toBeInTheDocument();
    expect(screen.queryByTestId("print-serving-kds-banner")).not.toBeInTheDocument();
  });

  it("renders Lightspeed-style Print KDS board in KitchenChefDetail.jsx when printServingMode is enabled even in DISPATCHER mode", async () => {
    render(
      <MemoryRouter initialEntries={["/kitchen/chef/21"]}>
        <Routes>
          <Route path="/kitchen/chef/:chefId" element={<KitchenChefDetail />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId("print-kds-board")).toBeInTheDocument();
    });

    const group = screen.getByTestId("kds-table-group-1::tno-a2");
    expect(within(group).getByText(/TABLE A2/i)).toBeInTheDocument();
    const ticket = within(group).getByTestId("kds-ticket-106");
    expect(ticket).toBeInTheDocument();
    expect(within(ticket).getByText("KOT-106")).toBeInTheDocument();
    expect(within(ticket).getByText("Paneer Sandwich")).toBeInTheDocument();
    expect(screen.queryByText(/START PREPARING/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/CLAIM ORDER/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/CLAIM ITEM/i)).not.toBeInTheDocument();
  });

  it("shows View Active Kitchen Items button in Ready tab when items are Pending/Preparing, and locks delivery on them", () => {
    render(
      <KitchenServiceQueue
        serviceQueueData={{
          readyItems: [],
          outForServiceItems: [],
          recentlyDeliveredItems: [],
          allItems: [
            {
              id: 601,
              kotItemId: 601,
              kotId: 107,
              kotNo: "KOT-107",
              orderId: 9002,
              orderNo: "ORD-9002",
              tableNo: "A2",
              stationName: "Hot Kitchen",
              itemName: "Veg Burger",
              qty: 1,
              status: "PREPARING",
              printStatus: "PRINTED",
              waiterName: null,
            },
          ],
        }}
        onMarkServed={vi.fn()}
      />
    );

    expect(screen.getByTestId("switch-to-all-kitchen-items-btn")).toHaveTextContent("View 1 Active Kitchen Item");
    expect(screen.queryByTestId("mark-served-btn-601")).not.toBeInTheDocument();
  });

  it("displays printed KOT token, Order #, Table #, special instructions, and Unassigned server in KitchenServiceQueue", () => {
    render(
      <KitchenServiceQueue
        serviceQueueData={{
          readyItems: [
            {
              id: 501,
              kotItemId: 501,
              kotId: 106,
              kotNo: "KOT-106",
              orderId: 9001,
              orderNo: "ORD-9001",
              tableNo: "A2",
              stationName: "Hot Kitchen",
              itemName: "Paneer Sandwich",
              qty: 1,
              status: "READY",
              notes: "Extra spicy",
              waiterName: null,
            },
          ],
          outForServiceItems: [],
          recentlyDeliveredItems: [],
          allItems: [],
        }}
        onMarkServed={vi.fn()}
      />
    );

    expect(screen.getByTestId("service-queue-kot-token-501")).toHaveTextContent("KOT-106");
    expect(screen.getAllByText(/Order #ORD-9001/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Special Instructions: Extra spicy/i)).toBeInTheDocument();
    expect(screen.getByText("Unassigned")).toBeInTheDocument();
    expect(screen.getByTestId("mark-served-btn-501")).toBeInTheDocument();
  });
});
