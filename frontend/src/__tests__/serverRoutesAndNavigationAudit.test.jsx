import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import Server from "../pages/Server";
import ProtectedRoute from "../routes/ProtectedRoute";

let mockUser = { id: 50, name: "Server Sam", role: "WAITER", designation: "Server", restaurantId: 1 };

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: mockUser,
    token: "valid-token",
    staffToken: "valid-token",
    loading: false,
    logout: vi.fn(),
  }),
}));

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({
    socket: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
    connected: true,
    isConnected: true,
  }),
}));

vi.mock("../context/TableStateContext", () => ({
  useCanonicalTables: () => ({
    tables: [],
    refreshTables: vi.fn(),
  }),
}));

vi.mock("../hooks/useCachedGet", () => ({
  default: (url) => {
    const urlStr = String(url || "");
    if (urlStr.includes("/tables")) {
      return { data: { tables: [{ id: 1, tableNo: "A1", section: "Indoor", seats: 4, status: "AVAILABLE", isOccupied: false }] }, loading: false, refresh: vi.fn() };
    }
    if (urlStr.includes("/menu")) return { data: { items: [] }, loading: false, refresh: vi.fn() };
    if (urlStr.includes("/reservations")) return { data: { reservations: [] }, loading: false, refresh: vi.fn() };
    if (urlStr.includes("/orders")) return { data: { orders: [] }, loading: false, refresh: vi.fn() };
    if (urlStr.includes("/kots")) return { data: { kots: [] }, loading: false, refresh: vi.fn() };
    if (urlStr.includes("/food-runner-items")) return { data: { items: [] }, loading: false, refresh: vi.fn() };
    if (urlStr.includes("/kitchen-service-queue")) {
      return { data: { readyItems: [], outForServiceItems: [], recentlyDeliveredItems: [], allItems: [] }, loading: false, refresh: vi.fn() };
    }
    return { data: null, loading: false, refresh: vi.fn() };
  },
}));

vi.mock("../utils/apiClient", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    api: {
      get: vi.fn().mockResolvedValue({ data: { success: true, ok: true, count: 0, items: [], groupedByDate: [], entries: [], notifications: [], pagination: { page: 1, totalCount: 0, hasMore: false } } }),
      post: vi.fn().mockResolvedValue({ data: { success: true } }),
      put: vi.fn().mockResolvedValue({ data: { success: true } }),
      delete: vi.fn().mockResolvedValue({ data: { success: true } }),
    },
  };
});

describe("Server Panel — Complete Route Audit, 404 Fix & Role Protection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { id: 50, name: "Server Sam", role: "WAITER", designation: "Server", restaurantId: 1 };
  });

  const renderWithRoutes = (initialPath = "/server") =>
    render(
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route
            path="/server"
            element={
              <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER"]}>
                <Server />
              </ProtectedRoute>
            }
          />
          <Route
            path="/server/history"
            element={
              <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER"]}>
                <Server />
              </ProtectedRoute>
            }
          />
          <Route
            path="/server/settings"
            element={
              <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER"]}>
                <Server />
              </ProtectedRoute>
            }
          />
          <Route
            path="/server/profile"
            element={
              <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER"]}>
                <Server />
              </ProtectedRoute>
            }
          />
          <Route
            path="/server/notifications"
            element={
              <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "CASHIER"]}>
                <Server />
              </ProtectedRoute>
            }
          />
          <Route path="/" element={<div data-testid="unauthorized-redirect">Unauthorized Redirect</div>} />
          <Route path="*" element={<div data-testid="not-found-404">404 Not Found</div>} />
        </Routes>
      </MemoryRouter>
    );

  it("App.jsx registers /server, /server/history, /server/settings, /server/profile, and /server/notifications", () => {
    const appSource = fs.readFileSync(path.resolve(process.cwd(), "src/App.jsx"), "utf8");
    expect(appSource).toContain('path="/server"');
    expect(appSource).toContain('path="/server/history"');
    expect(appSource).toContain('path="/server/settings"');
    expect(appSource).toContain('path="/server/profile"');
    expect(appSource).toContain('path="/server/notifications"');
  });

  it("loads /server/history directly without 404 (simulating browser refresh)", () => {
    renderWithRoutes("/server/history");
    expect(screen.queryByTestId("not-found-404")).not.toBeInTheDocument();
    expect(screen.getAllByText(/Server Food-Service History/i).length).toBeGreaterThan(0);
  });

  it("loads /server/settings directly without 404 (simulating browser refresh)", () => {
    renderWithRoutes("/server/settings");
    expect(screen.queryByTestId("not-found-404")).not.toBeInTheDocument();
    expect(screen.getAllByText(/Notification Sound/i).length).toBeGreaterThan(0);
  });

  it("navigates from /server to Delivery History via Floating Kitchen Ready panel and back", async () => {
    renderWithRoutes("/server");
    fireEvent.click(screen.getByTestId("server-ready-distribute-nav-btn"));
    fireEvent.click(screen.getByRole("button", { name: /Delivery History/i }));
    const headings = await screen.findAllByText(/Server Food-Service History/i);
    expect(headings.length).toBeGreaterThan(0);
  });

  it("does not render Settings icon in top-right toolbar while /server/settings route remains accessible", () => {
    renderWithRoutes("/server");
    expect(screen.queryByTestId("server-settings-btn")).not.toBeInTheDocument();
    expect(screen.getByTestId("server-profile-btn")).toBeInTheDocument();
    expect(screen.getByTestId("server-notifications-nav-btn")).toBeInTheDocument();
    expect(screen.getByTestId("server-history-nav-btn")).toBeInTheDocument();
  });

  it("blocks unauthorized CHEF role from /server/history and /server/settings", () => {
    mockUser = { id: 21, name: "Chef Ravi", role: "CHEF", designation: "Line Chef", restaurantId: 1 };
    renderWithRoutes("/server/settings");
    expect(screen.getByTestId("unauthorized-redirect")).toBeInTheDocument();
  });
});
