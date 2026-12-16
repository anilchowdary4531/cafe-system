import React from "react";
import { render, screen, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import OwnerNotifications from "../pages/admin/OwnerNotifications";

const socketHandlers = {};
const mockSocket = {
  on: vi.fn((event, handler) => {
    socketHandlers[event] = handler;
  }),
  off: vi.fn((event) => {
    delete socketHandlers[event];
  }),
};

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({ socket: mockSocket }),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, role: "OWNER", restaurantId: 5 } }),
}));

vi.mock("../utils/apiClient", () => ({
  api: {
    get: vi.fn().mockResolvedValue({
      data: {
        notifications: [
          {
            id: 7360,
            notificationType: "NEW_ORDER",
            title: "🔔 New Order Received!",
            message: "New order BH-202612100715-A2-1004 (Table A2) for ₹170.",
            isRead: false,
            createdAt: "2026-12-10T01:45:31.572Z",
          },
        ],
      },
    }),
    patch: vi.fn().mockResolvedValue({ data: { success: true } }),
    put: vi.fn().mockResolvedValue({ data: { success: true } }),
  },
}));

vi.mock("../utils/soundPlayer", () => ({
  playNotificationSound: vi.fn(),
}));

vi.mock("../components/OwnerMenuButton", () => ({
  default: () => <button type="button">Menu</button>,
}));

describe("OwnerNotifications — Deduplication & Socket Cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("token", "test-token");
    Object.keys(socketHandlers).forEach((k) => delete socketHandlers[k]);
  });

  it("deduplicates API + repeated Socket.IO notification:new events and cleans up listeners on unmount", async () => {
    const { unmount } = render(
      <MemoryRouter>
        <OwnerNotifications />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/BH-202612100715-A2-1004/)).toHaveLength(1);
    });

    // Re-emitting existing notification ID (API + Socket race / reconnect) must NOT duplicate
    act(() => {
      socketHandlers["notification:new"]?.({
        id: 7360,
        notificationType: "NEW_ORDER",
        title: "🔔 New Order Received!",
        message: "New order BH-202612100715-A2-1004 (Table A2) for ₹170.",
      });
    });
    expect(screen.getAllByText(/BH-202612100715-A2-1004/)).toHaveLength(1);

    // Receiving a brand new notification twice over Socket.IO -> only 1 rendered
    const newNotif = {
      id: 7365,
      notificationType: "NEW_ORDER",
      title: "🔔 New Order Received!",
      message: "New order BH-1005 (Table A1) for ₹250.",
    };
    act(() => {
      socketHandlers["notification:new"]?.(newNotif);
      socketHandlers["notification:new"]?.(newNotif);
    });
    expect(screen.getAllByText(/BH-1005/)).toHaveLength(1);

    unmount();
    expect(mockSocket.off).toHaveBeenCalledWith("notification:new", expect.any(Function));
  });
});
