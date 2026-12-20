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
});
