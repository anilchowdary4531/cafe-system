import React, { StrictMode } from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import Kitchen from "../pages/Kitchen";
import { api } from "../utils/apiClient";
import { showToast } from "../utils/toast";

vi.mock("../utils/apiClient", () => ({
  api: {
    get: vi.fn(),
    put: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("../utils/toast", () => ({
  showToast: vi.fn(),
}));

vi.mock("../utils/soundPlayer", () => ({
  playNotificationSound: vi.fn(),
}));

const socketHandlers = new Map();
const mockSocket = {
  on: vi.fn((event, fn) => {
    if (!socketHandlers.has(event)) socketHandlers.set(event, new Set());
    socketHandlers.get(event).add(fn);
  }),
  off: vi.fn((event, fn) => {
    socketHandlers.get(event)?.delete(fn);
  }),
  emit: vi.fn(),
};

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Senior Chef", role: "CHEF", designation: "Senior Chef", restaurantId: 1 },
    logout: vi.fn(),
  }),
}));

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({
    socket: mockSocket,
    connected: true,
    isConnected: true,
  }),
}));

describe("Senior Chef Kitchen KDS — Config & Hands-Free Toast Lifecycle", () => {
  let currentConfig;

  beforeEach(() => {
    vi.clearAllMocks();
    socketHandlers.clear();
    currentConfig = {
      ok: true,
      mode: "DISPATCHER",
      scope: "ITEMS",
      handsFreeMode: false,
      defaultPrepMinutes: 15,
    };

    api.get.mockImplementation((url) => {
      if (url.includes("/kitchen/config")) {
        return Promise.resolve({ data: { ...currentConfig } });
      }
      if (url.includes("/stations")) {
        return Promise.resolve({ data: { stations: [] } });
      }
      if (url.includes("/kots")) {
        return Promise.resolve({ data: { kots: [] } });
      }
      if (url.includes("/kitchen/workload")) {
        return Promise.resolve({ data: { ok: true, chefs: [] } });
      }
      if (url.includes("/kitchen/history")) {
        return Promise.resolve({ data: { ok: true, items: [], groupedByDate: [], pagination: { page: 1, totalCount: 0 } } });
      }
      if (url.includes("/notifications/unread-count")) {
        return Promise.resolve({ data: { success: true, count: 0 } });
      }
      return Promise.resolve({ data: { ok: true } });
    });

    api.put.mockImplementation((url, body) => {
      if (url.includes("/kitchen/config")) {
        currentConfig = { ...currentConfig, ...body, ok: true };
        return Promise.resolve({ data: { ...currentConfig } });
      }
      return Promise.resolve({ data: { ok: true } });
    });
  });

  const renderKitchen = ({ strict = false } = {}) => {
    const tree = (
      <MemoryRouter initialEntries={["/kitchen"]}>
        <Routes>
          <Route path="/kitchen" element={<Kitchen />} />
          <Route path="/kitchen/history" element={<Kitchen />} />
        </Routes>
      </MemoryRouter>
    );
    return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  };

  it("emits zero config toasts on initial load, refresh, or StrictMode remount", async () => {
    const { unmount } = renderKitchen({ strict: true });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /SELF-PICK/i })).toBeInTheDocument();
    });

    expect(screen.queryByTestId("hands-free-mode-toggle")).not.toBeInTheDocument();
    expect(showToast).not.toHaveBeenCalled();

    // Simulate Refresh button click
    fireEvent.click(screen.getByTestId("refresh-nav-btn"));
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith(expect.stringContaining("/kots"));
    });
    expect(showToast).not.toHaveBeenCalled();

    // Unmount and remount (navigate away and return)
    unmount();
    renderKitchen({ strict: true });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /SELF-PICK/i })).toBeInTheDocument();
    });
    expect(showToast).not.toHaveBeenCalled();
  });

  it("shows exactly one toast when switching DISPATCHER -> SELF_PICK even if socket echoes kitchen:config_updated", async () => {
    renderKitchen();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /SELF-PICK/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /SELF-PICK/i }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith("/owner/1/kitchen/config", { mode: "SELF_PICK" });
    });

    // Simulate backend socket broadcast echoing kitchen:config_updated
    const handlers = socketHandlers.get("kitchen:config_updated") || new Set();
    handlers.forEach((fn) => fn({ ok: true, mode: "SELF_PICK", scope: "ITEMS", handsFreeMode: false, defaultPrepMinutes: 15 }));

    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("Kitchen mode changed to SELF_PICK", "success");
  });
});
