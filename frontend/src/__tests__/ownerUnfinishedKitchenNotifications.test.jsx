import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import OwnerNotifications from "../pages/admin/OwnerNotifications";
import { api } from "../utils/apiClient";
import { showToast } from "../utils/toast";

let socketCallbacks = {};
const mockSocket = {
  on: vi.fn((ev, cb) => {
    socketCallbacks[ev] = cb;
  }),
  off: vi.fn((ev) => {
    delete socketCallbacks[ev];
  }),
};

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Owner", role: "OWNER", restaurantId: 1 },
  }),
}));

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({
    socket: mockSocket,
  }),
}));

vi.mock("../utils/staffSessionStorage", () => ({
  getActiveStaffToken: () => "mock-owner-token",
}));

vi.mock("../utils/soundPlayer", () => ({
  playNotificationSound: vi.fn(() => Promise.resolve()),
}));

vi.mock("../utils/toast", () => ({
  showToast: vi.fn(),
}));

vi.mock("../components/OwnerMenuButton", () => ({
  default: () => <div data-testid="owner-menu-btn" />,
}));

vi.mock("../utils/apiClient", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    put: vi.fn(),
  },
}));

describe("Owner Notification Center — Unfinished Kitchen Items Resolution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketCallbacks = {};

    api.get.mockResolvedValue({
      data: {
        notifications: [
          {
            id: 501,
            notificationType: "UNFINISHED_KITCHEN_ITEMS_ALERT",
            title: "Unfinished Kitchen Items — Table A3",
            message: "Table A3 has been marked FREE, but 2 kitchen items are still unfinished.",
            isRead: false,
            createdAt: new Date().toISOString(),
            data: {
              alertType: "UNFINISHED_KITCHEN_ITEMS",
              resolutionStatus: "UNRESOLVED",
              tableId: 3,
              tableNo: "A3",
              totalUnfinishedItems: 2,
              items: [
                {
                  kotItemId: 1001,
                  kotId: 200,
                  kotNo: "KOT-200",
                  orderId: 500,
                  orderNo: "ORD-500",
                  itemName: "Latte",
                  qty: 1,
                  status: "PREPARING",
                  pendingMinutes: 12,
                  resolutionState: "UNRESOLVED",
                },
                {
                  kotItemId: 1002,
                  kotId: 200,
                  kotNo: "KOT-200",
                  orderId: 500,
                  orderNo: "ORD-500",
                  itemName: "Pasta",
                  qty: 2,
                  status: "READY",
                  pendingMinutes: 10,
                  resolutionState: "UNRESOLVED",
                },
              ],
            },
          },
        ],
      },
    });
    api.post.mockResolvedValue({ data: { ok: true, success: true } });
  });

  it("displays unfinished kitchen items with details and resolves via Keep in Kitchen", async () => {
    render(
      <MemoryRouter>
        <OwnerNotifications />
      </MemoryRouter>
    );

    const panel = await screen.findByTestId("unfinished-kitchen-panel-501");
    expect(panel).toHaveTextContent("2 Unresolved of 2 Item(s)");
    expect(screen.getByTestId("unfinished-item-row-1001")).toHaveTextContent("1x Latte");
    expect(screen.getByTestId("unfinished-item-row-1002")).toHaveTextContent("2x Pasta");
    expect(screen.getByTestId("notif-filter-UNRESOLVED_KITCHEN")).toHaveTextContent("UNRESOLVED KITCHEN (1)");

    fireEvent.click(screen.getByTestId("keep-in-kitchen-501"));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        "/owner/1/kitchen/unfinished-items/resolve",
        expect.objectContaining({
          notificationId: 501,
          itemIds: [1001, 1002],
          action: "KEEP_IN_KITCHEN",
        })
      );
    });
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Kept in Kitchen",
        variant: "success",
      })
    );
  });

  it("requires confirmation before cancelling via Remove from Kitchen", async () => {
    render(
      <MemoryRouter>
        <OwnerNotifications />
      </MemoryRouter>
    );

    await screen.findByTestId("unfinished-kitchen-panel-501");
    fireEvent.click(screen.getByTestId("remove-from-kitchen-501"));

    const modal = await screen.findByTestId("confirm-remove-kitchen-modal");
    expect(modal).toHaveTextContent("Confirm Remove from Kitchen");

    fireEvent.click(screen.getByTestId("confirm-remove-kitchen-btn"));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        "/owner/1/kitchen/unfinished-items/resolve",
        expect.objectContaining({
          notificationId: 501,
          itemIds: [1001, 1002],
          action: "REMOVE_FROM_KITCHEN",
        })
      );
    });
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Removed from Kitchen",
        variant: "success",
      })
    );
  });
});
