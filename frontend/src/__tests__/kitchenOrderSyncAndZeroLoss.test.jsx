import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import OwnerKitchenLive from "../pages/admin/OwnerKitchenLive";
import { api } from "../utils/apiClient";

const socketHandlers = {};
const mockSocket = {
  on: vi.fn((event, fn) => {
    socketHandlers[event] = fn;
  }),
  off: vi.fn((event) => {
    delete socketHandlers[event];
  }),
};

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Owner", role: "OWNER", restaurantId: 7 },
    loading: false,
  }),
}));

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({ socket: mockSocket, connected: true }),
}));

vi.mock("../components/OwnerMenuButton", () => ({
  default: () => <button type="button">Menu</button>,
}));

vi.mock("../utils/toast", () => ({
  showToast: vi.fn(),
}));

vi.mock("../utils/soundPlayer", () => ({
  playNotificationSound: vi.fn(),
}));

describe("OwnerKitchenLive — Order Synchronization, Carryover Visibility & Reconnect Recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(socketHandlers).forEach((k) => delete socketHandlers[k]);

    const twoDaysAgo = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    const now = new Date().toISOString();

    vi.spyOn(api, "get").mockImplementation((url) => {
      if (url.includes("/orders/live")) {
        return Promise.resolve({
          data: {
            orders: [
              {
                id: 101,
                orderNo: "ORD-101",
                status: "PLACED",
                tableNo: "T1",
                createdAt: twoDaysAgo,
                isCarryover: true,
                hasPrintFailure: true,
                items: [{ id: 1, itemName: "Masala Dosa", qty: 1 }],
                kots: [{ id: 11, kotNo: "KOT-011", status: "PENDING", printStatus: "FAILED", items: [] }],
              },
            ],
          },
        });
      }
      if (url.includes("/kots?scope=today")) {
        return Promise.resolve({
          data: {
            kots: [
              {
                id: 11,
                kotNo: "KOT-011",
                orderId: 101,
                status: "PENDING",
                printStatus: "FAILED",
                printError: "Printer offline",
                createdAt: twoDaysAgo,
                isCarryover: true,
                isPrintFailed: true,
                order: { id: 101, orderNo: "ORD-101", tableNo: "T1", items: [] },
                items: [{ id: 1, itemName: "Masala Dosa", qty: 1 }],
              },
              {
                id: 12,
                kotNo: "KOT-012",
                orderId: 102,
                status: "SERVED",
                printStatus: "PRINTED",
                createdAt: now,
                isCarryover: false,
                isPrintFailed: false,
                order: { id: 102, orderNo: "ORD-102", tableNo: "T2", items: [] },
                items: [{ id: 2, itemName: "Filter Coffee", qty: 1 }],
              },
            ],
            summary: {
              todayCount: 1,
              activeCount: 1,
              pendingCount: 1,
              preparingCount: 0,
              readyCount: 0,
              servedCount: 1,
              cancelledCount: 0,
              carryoverCount: 1,
              printFailedCount: 1,
            },
          },
        });
      }
      if (url.includes("/stations")) return Promise.resolve({ data: { stations: [] } });
      if (url.includes("/printers")) return Promise.resolve({ data: { printers: [] } });
      if (url.includes("/kitchen/print-logs")) return Promise.resolve({ data: { logs: [] } });
      if (url.includes("/kitchen/config")) return Promise.resolve({ data: { mode: "DISPATCHER", scope: "ITEMS" } });
      return Promise.resolve({ data: {} });
    });
  });

  it("uses summary.todayCount for KOTs Today, shows Carryover & Print Failed badges, and displays carryover orders in Live KOTs", async () => {
    render(
      <MemoryRouter>
        <OwnerKitchenLive />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith("/owner/7/kots?scope=today&limit=200");
      expect(api.get).toHaveBeenCalledWith("/orders/live?restaurantId=7");
    });

    // Today's KOT count is 1 (not 2 total returned records)
    expect(screen.getByText("KOTs Today").nextSibling.textContent).toBe("1");
    expect(screen.getByTestId("overview-carryover-orders")).toHaveTextContent("1");
    expect(screen.getByTestId("overview-print-failed-kots")).toHaveTextContent("1");

    // Switch to Live KOTs tab -> carryover order ORD-101 is visible
    fireEvent.click(screen.getByText(/Live KOTs/i));
    await waitFor(() => {
      expect(screen.getByText("ORD-101")).toBeInTheDocument();
    });

    // Reconnect triggers full reconciliation
    const liveCallsBefore = api.get.mock.calls.filter((c) => c[0].includes("/orders/live")).length;
    await act(async () => {
      socketHandlers.connect?.();
    });
    await waitFor(() => {
      const liveCallsAfter = api.get.mock.calls.filter((c) => c[0].includes("/orders/live")).length;
      expect(liveCallsAfter).toBeGreaterThan(liveCallsBefore);
    });
  });

  it("displays partial item cancellations and full KOT cancellations when CANCELLED filter is selected in KOT Audit Trail", async () => {
    const now = new Date().toISOString();
    api.get.mockImplementation((url) => {
      if (url.includes("/orders/live")) return Promise.resolve({ data: { orders: [] } });
      if (url.includes("/kots?scope=today")) {
        return Promise.resolve({
          data: {
            kots: [
              {
                id: 201,
                kotNo: "KOT-201",
                orderId: 301,
                status: "PREPARING",
                printStatus: "PRINTED",
                createdAt: now,
                cancelledByName: "Cashier",
                cancellationReason: "Out of stock",
                order: { id: 301, orderNo: "ORD-301", tableNo: "T4", items: [] },
                items: [
                  { id: 1, itemName: "Paneer Tikka", qty: 1, status: "CANCELLED" },
                  { id: 2, itemName: "Butter Naan", qty: 2, status: "PREPARING" },
                ],
              },
              {
                id: 202,
                kotNo: "KOT-202",
                orderId: 302,
                status: "CANCELLED",
                printStatus: "PRINTED",
                createdAt: now,
                cancelledAt: now,
                cancelledByName: "Manager",
                cancellationReason: "Customer left",
                order: { id: 302, orderNo: "ORD-302", tableNo: "T5", items: [] },
                items: [{ id: 3, itemName: "Masala Chai", qty: 2, status: "CANCELLED" }],
              },
              {
                id: 203,
                kotNo: "KOT-203",
                orderId: 303,
                status: "READY",
                printStatus: "PRINTED",
                createdAt: now,
                order: { id: 303, orderNo: "ORD-303", tableNo: "T6", items: [] },
                items: [{ id: 4, itemName: "Idli", qty: 2, status: "READY" }],
              },
            ],
            summary: { todayCount: 3, cancelledCount: 2 },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter>
        <OwnerKitchenLive />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith("/owner/7/kots?scope=today&limit=200");
    });

    fireEvent.click(screen.getByText(/KOT Audit Trail/i));
    await waitFor(() => {
      expect(screen.getByText("KOT-201")).toBeInTheDocument();
      expect(screen.getByText("KOT-203")).toBeInTheDocument();
      expect(screen.getByText("Partial Cancel")).toBeInTheDocument();
    });

    // Select CANCELLED status filter pill
    fireEvent.click(screen.getByRole("button", { name: /^CANCELLED$/i }));

    await waitFor(() => {
      expect(screen.getByText("PARTIAL ITEM CANCELLED")).toBeInTheDocument();
      expect(screen.getByText("Partial (KOT PREPARING)")).toBeInTheDocument();
      expect(screen.getByText(/1x Paneer Tikka — Reason: Out of stock/)).toBeInTheDocument();
      expect(screen.getByText("FULL KOT CANCELLED")).toBeInTheDocument();
      expect(screen.getByText("Full KOT")).toBeInTheDocument();
      expect(screen.getByText(/2x Masala Chai — Reason: Customer left/)).toBeInTheDocument();
      expect(screen.queryByText("KOT-203")).not.toBeInTheDocument();
    });
  });
});
