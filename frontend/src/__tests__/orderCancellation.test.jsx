import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import OwnerOrders from "../pages/admin/OwnerOrders";

vi.mock("axios");

const mockSocketHandlers = {};
const mockSocket = {
  on: vi.fn((event, handler) => {
    mockSocketHandlers[event] = handler;
  }),
  off: vi.fn((event) => {
    delete mockSocketHandlers[event];
  }),
};

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({ socket: mockSocket }),
}));

vi.mock("../components/OwnerMenuButton", () => ({
  default: () => <button type="button">Menu</button>,
}));

describe("OwnerOrders — Order Cancellation Display & Real-Time Sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(mockSocketHandlers).forEach((k) => delete mockSocketHandlers[k]);
    localStorage.setItem("user", JSON.stringify({ id: 1, restaurantId: 10, role: "OWNER", name: "Owner" }));
  });

  it("displays CANCELLED status, cancellation reason, cancelled by, and timestamp, and filters by Cancelled tab", async () => {
    axios.get.mockResolvedValue({
      data: {
        orders: [
          {
            id: 1,
            orderNo: "ORD-001",
            status: "PLACED",
            tableNo: "T1",
            total: 250,
            items: [{ id: 11, itemName: "Latte", qty: 1, price: 250, total: 250 }],
            createdAt: new Date().toISOString(),
          },
          {
            id: 2,
            orderNo: "ORD-002",
            status: "CANCELLED",
            tableNo: "T2",
            total: 400,
            cancellationReason: "Mistakenly placed",
            cancelledByName: "Anita Server",
            cancelledByRole: "WAITER",
            cancelledAt: "2026-12-15T10:15:00.000Z",
            previousStatus: "PREPARING",
            kots: [{ id: 50, kotNo: "KOT-50", printed: true }],
            items: [{ id: 12, itemName: "Pasta", qty: 1, price: 400, total: 400 }],
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });

    render(<OwnerOrders />);

    await waitFor(() => {
      expect(screen.getByText("ORD-002")).toBeInTheDocument();
    });

    expect(screen.getAllByText("CANCELLED").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Mistakenly placed")).toBeInTheDocument();
    expect(screen.getByText(/By: Anita Server \(WAITER\)/)).toBeInTheDocument();

    // Open Order Items modal to inspect full Cancellation Audit
    fireEvent.click(screen.getByText("ORD-002"));
    expect(screen.getByText("Cancellation Audit")).toBeInTheDocument();
    expect(screen.getByText(/Previous Status:/)).toBeInTheDocument();
    expect(screen.getByText(/KOT-50 \(Printed\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Close items popup"));

    // Filter using Cancelled tab
    fireEvent.click(screen.getByRole("button", { name: /Cancelled/i }));
    expect(screen.queryByText("ORD-001")).not.toBeInTheDocument();
    expect(screen.getByText("ORD-002")).toBeInTheDocument();
  });

  it("updates order to CANCELLED in real time when order:cancelled socket event arrives", async () => {
    axios.get.mockResolvedValue({
      data: {
        orders: [
          {
            id: 5,
            orderNo: "ORD-005",
            status: "PLACED",
            tableNo: "T3",
            total: 300,
            items: [{ id: 15, itemName: "Burger", qty: 1, price: 300, total: 300 }],
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });

    render(<OwnerOrders />);
    await waitFor(() => expect(screen.getByText("ORD-005")).toBeInTheDocument());

    act(() => {
      mockSocketHandlers["order:cancelled"]?.({
        id: 5,
        orderId: 5,
        restaurantId: 10,
        status: "CANCELLED",
        cancellationReason: "Duplicate order",
        cancelledByName: "Ravi Server",
        cancelledByRole: "SERVER",
        cancelledAt: "2026-12-15T10:20:00.000Z",
      });
    });

    await waitFor(() => {
      expect(screen.getAllByText("CANCELLED").length).toBeGreaterThanOrEqual(2);
    });
    expect(screen.getByText("Duplicate order")).toBeInTheDocument();
    expect(screen.getByText(/By: Ravi Server \(SERVER\)/)).toBeInTheDocument();
  });
});
