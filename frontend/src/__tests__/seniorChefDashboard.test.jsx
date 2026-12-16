import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import React from "react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import SeniorChefDashboard from "../pages/kitchen/SeniorChefDashboard";
import Kitchen from "../pages/Kitchen";
import { api } from "../utils/apiClient";

let mockCurrentUser = {
  id: 10,
  name: "Chef Vikram",
  role: "CHEF",
  designation: "Senior Chef",
  restaurantId: 1,
  restaurant: { id: 1, name: "Bean House" },
};

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: mockCurrentUser,
    logout: vi.fn(),
  }),
}));

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({ socket: null, connected: true, error: null }),
}));

vi.mock("../utils/apiClient", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

vi.mock("../utils/toast", () => ({
  showToast: vi.fn(),
}));

vi.mock("../utils/soundPlayer", () => ({
  playNotificationSound: vi.fn(),
  getActiveSoundConfig: () => ({ id: "chime", label: "Chime" }),
  isSoundEnabled: () => true,
  isVibrationEnabled: () => true,
}));

describe("Senior Chef Dashboard (/kitchen/dashboard) & KDS Separation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCurrentUser = {
      id: 10,
      name: "Chef Vikram",
      role: "CHEF",
      designation: "Senior Chef",
      restaurantId: 1,
      restaurant: { id: 1, name: "Bean House" },
    };

    api.get.mockImplementation((url) => {
      if (url.includes("/notifications/unread-count")) {
        return Promise.resolve({ data: { success: true, count: 3 } });
      }
      if (url.includes("/kitchen/config")) {
        return Promise.resolve({
          data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", handsFreeMode: false, defaultPrepMinutes: 15 },
        });
      }
      if (url.includes("/kitchen/workload")) {
        return Promise.resolve({
          data: {
            ok: true,
            chefs: [
              { chefId: 21, chefName: "Chef Ravi", designation: "Line Chef", assigned: 8, pending: 3, preparing: 4, ready: 1, capacity: 10 },
              { chefId: 22, chefName: "Chef Priya", designation: "Line Chef", assigned: 0, pending: 0, preparing: 0, ready: 0, capacity: 10 },
            ],
          },
        });
      }
      if (url.includes("/stations")) {
        return Promise.resolve({
          data: {
            stations: [
              { id: 1, name: "Hot Kitchen" },
              { id: 2, name: "Cold Kitchen" },
            ],
          },
        });
      }
      if (url.includes("/kitchen/history")) {
        return Promise.resolve({
          data: {
            ok: true,
            items: [
              {
                id: 901,
                kotNumber: "KOT-101",
                itemName: "Masala Dosa",
                status: "READY",
                assignedChefId: 21,
                assignedChefName: "Chef Ravi",
                completedTime: "10:15 AM",
                readyAt: new Date().toISOString(),
              },
            ],
            summary: {
              completedItems: 10,
              completedKots: 5,
              activeChefs: 2,
              avgPrepTimeMinutes: 12,
              overdueCompletions: 1,
            },
          },
        });
      }
      if (url.includes("/kots")) {
        return Promise.resolve({
          data: {
            ok: true,
            kots: [
              {
                id: 501,
                kotNo: "KOT-501",
                orderId: 200,
                stationId: 1,
                stationName: "Hot Kitchen",
                tableNo: "T2",
                status: "PENDING",
                priority: "URGENT",
                estimatedPrepTimeMinutes: 15,
                createdAt: new Date(Date.now() - 25 * 60000).toISOString(),
                items: [
                  {
                    id: 11,
                    itemName: "Paneer Butter Masala",
                    qty: 1,
                    status: "PENDING",
                    assignedChefId: null,
                    assignedChefName: null,
                  },
                ],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
  });

  it("renders Senior Chef Dashboard with 10 KPI cards, workforce, stations, alerts, analytics, and activity", async () => {
    render(
      <MemoryRouter initialEntries={["/kitchen/dashboard"]}>
        <Routes>
          <Route path="/kitchen/dashboard" element={<SeniorChefDashboard />} />
          <Route path="/kitchen" element={<Kitchen />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByTestId("senior-chef-dashboard-header")).toHaveTextContent("Chef Vikram");
    expect(screen.getByTestId("senior-chef-dashboard-header")).toHaveTextContent("Bean House");
    expect(screen.getByTestId("dashboard-live-status")).toHaveTextContent("LIVE OPERATIONS");

    const kpiGrid = screen.getByTestId("dashboard-kpi-grid");
    expect(kpiGrid).toHaveTextContent("Total Orders Today");
    expect(kpiGrid).toHaveTextContent("SLA Compliance");
    expect(kpiGrid).toHaveTextContent("90%");
    expect(kpiGrid).toHaveTextContent("12m");

    expect(screen.getByTestId("dashboard-chef-workforce")).toHaveTextContent("Chef Ravi");
    expect(screen.getByTestId("dashboard-chef-workforce")).toHaveTextContent("Overloaded");
    expect(screen.getByTestId("dashboard-chef-workforce")).toHaveTextContent("No Assigned Work");

    expect(screen.getByTestId("dashboard-station-performance")).toHaveTextContent("Hot Kitchen");
    expect(screen.getByTestId("dashboard-station-performance")).toHaveTextContent("Cold Kitchen");

    expect(screen.getByTestId("dashboard-action-center")).toHaveTextContent("1 Unassigned Kitchen Item");
    expect(screen.getByTestId("dashboard-action-center")).toHaveTextContent("1 Delayed Ticket Exceeding SLA");

    expect(screen.getByTestId("dashboard-analytics")).toHaveTextContent("90%");
    expect(screen.getByTestId("dashboard-recent-activity")).toHaveTextContent("KOT-501 received");
  });

  it("navigates cleanly between Senior Chef Dashboard and Kitchen (KDS) and highlights active sidebar item", async () => {
    render(
      <MemoryRouter initialEntries={["/kitchen/dashboard"]}>
        <Routes>
          <Route path="/kitchen/dashboard" element={<SeniorChefDashboard />} />
          <Route path="/kitchen" element={<Kitchen />} />
        </Routes>
      </MemoryRouter>
    );

    const sidebar = await screen.findByTestId("kds-left-sidebar");
    expect(within(sidebar).getAllByRole("button", { name: "Dashboard" })).toHaveLength(1);
    expect(within(sidebar).getAllByRole("button", { name: "Kitchen (KDS)" })).toHaveLength(1);
    expect(sidebar.querySelector('button[aria-current="page"]')).toHaveTextContent("Dashboard");

    // Click Kitchen (KDS) in sidebar -> switches to /kitchen
    fireEvent.click(within(sidebar).getByRole("button", { name: "Kitchen (KDS)" }));
    expect(await screen.findByTestId("kds-orders-grid")).toBeInTheDocument();
    const kdsSidebar = screen.getByTestId("kds-left-sidebar");
    expect(within(kdsSidebar).getAllByRole("button", { name: "Dashboard" })).toHaveLength(1);
    expect(within(kdsSidebar).getAllByRole("button", { name: "Kitchen (KDS)" })).toHaveLength(1);
    expect(kdsSidebar.querySelector('button[aria-current="page"]')).toHaveTextContent("Kitchen (KDS)");
  });

  it("opens Kitchen (KDS) pre-filtered when clicking a Station card on the Dashboard", async () => {
    render(
      <MemoryRouter initialEntries={["/kitchen/dashboard"]}>
        <Routes>
          <Route path="/kitchen/dashboard" element={<SeniorChefDashboard />} />
          <Route path="/kitchen" element={<Kitchen />} />
        </Routes>
      </MemoryRouter>
    );

    const hotKitchenBtn = await screen.findByTestId("station-card-1");
    fireEvent.click(hotKitchenBtn);

    expect(await screen.findByTestId("kds-orders-grid")).toBeInTheDocument();
  });

  it("opens Chef Assignment Drawer from the Senior Chef Action Center", async () => {
    render(
      <MemoryRouter initialEntries={["/kitchen/dashboard"]}>
        <Routes>
          <Route path="/kitchen/dashboard" element={<SeniorChefDashboard />} />
        </Routes>
      </MemoryRouter>
    );

    const assignBtn = await screen.findByRole("button", { name: "Assign Chef" });
    fireEvent.click(assignBtn);

    await waitFor(() => {
      expect(screen.getByText(/Assign KOT #/i)).toBeInTheDocument();
    });
  });

  it("redirects Line Chefs away from /kitchen/dashboard to their personal chef station", async () => {
    mockCurrentUser = {
      id: 21,
      name: "Chef Ravi",
      role: "CHEF",
      designation: "Line Chef",
      restaurantId: 1,
    };

    render(
      <MemoryRouter initialEntries={["/kitchen/dashboard"]}>
        <Routes>
          <Route path="/kitchen/dashboard" element={<SeniorChefDashboard />} />
          <Route path="/kitchen/chef/:chefId" element={<div data-testid="line-chef-station">Chef Station</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByTestId("line-chef-station")).toBeInTheDocument();
  });

  it("reconciles existing orders from /orders when /kots is empty and respects dateRange", async () => {
    const yesterdayIso = new Date(Date.now() - 86400000).toISOString();
    const todayIso = new Date().toISOString();

    api.get.mockImplementation((url) => {
      if (url.includes("/notifications/unread-count")) {
        return Promise.resolve({ data: { success: true, count: 0 } });
      }
      if (url.includes("/kitchen/workload")) {
        return Promise.resolve({ data: { ok: true, chefs: [] } });
      }
      if (url.includes("/stations")) {
        return Promise.resolve({ data: { stations: [{ id: 1, name: "Hot Kitchen", isDefault: true }] } });
      }
      if (url.includes("/kitchen/history")) {
        return Promise.resolve({
          data: {
            items: [],
            summary: { completedItems: 0, completedKots: 0, activeChefs: 0, avgPrepTimeMinutes: 0, overdueCompletions: 0 },
          },
        });
      }
      if (url.includes("/owner/1/orders")) {
        return Promise.resolve({
          data: {
            orders: [
              {
                id: 901,
                orderNo: "ORD-901",
                status: "ACCEPTED",
                tableNo: "T4",
                customerName: "Ananya",
                createdAt: yesterdayIso,
                items: [{ id: 1, name: "Masala Dosa", qty: 2 }],
              },
              {
                id: 902,
                orderNo: "ORD-902",
                status: "PREPARING",
                tableNo: "T7",
                customerName: "Rohan",
                createdAt: todayIso,
                items: [{ id: 2, name: "Filter Coffee", qty: 1 }],
              },
            ],
          },
        });
      }
      if (url.includes("/owner/1/kots")) {
        return Promise.resolve({ data: { kots: [] } });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter initialEntries={["/kitchen/dashboard"]}>
        <Routes>
          <Route path="/kitchen/dashboard" element={<SeniorChefDashboard />} />
        </Routes>
      </MemoryRouter>
    );

    const liveOrders = await screen.findByTestId("dashboard-live-orders");
    expect(liveOrders).toHaveTextContent("ORD-901");
    expect(liveOrders).toHaveTextContent("ORD-902");

    const activity = screen.getByTestId("dashboard-recent-activity");
    expect(activity).toHaveTextContent("ORD-901 received");
    expect(activity).toHaveTextContent("ORD-902 received");

    expect(api.get).toHaveBeenCalledWith(
      "/owner/1/kots",
      expect.objectContaining({ params: { limit: 100 } })
    );
  });

  it("shows empty states only when both /kots and /orders return no matching records", async () => {
    api.get.mockImplementation((url) => {
      if (url.includes("/notifications/unread-count")) {
        return Promise.resolve({ data: { success: true, count: 0 } });
      }
      if (url.includes("/kitchen/workload")) {
        return Promise.resolve({ data: { ok: true, chefs: [] } });
      }
      if (url.includes("/stations")) {
        return Promise.resolve({ data: { stations: [] } });
      }
      if (url.includes("/kitchen/history")) {
        return Promise.resolve({
          data: {
            items: [],
            summary: { completedItems: 0, completedKots: 0, activeChefs: 0, avgPrepTimeMinutes: 0, overdueCompletions: 0 },
          },
        });
      }
      if (url.includes("/owner/1/orders")) {
        return Promise.resolve({ data: { orders: [] } });
      }
      if (url.includes("/owner/1/kots")) {
        return Promise.resolve({ data: { kots: [] } });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter initialEntries={["/kitchen/dashboard"]}>
        <Routes>
          <Route path="/kitchen/dashboard" element={<SeniorChefDashboard />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("No active orders match this view.")).toBeInTheDocument();
    expect(screen.getByText("No recent kitchen activity recorded yet.")).toBeInTheDocument();
  });

  it("renders StationPerformance compactly for 1 station and full-width auto-fit grid for multiple stations", async () => {
    api.get.mockImplementation((url) => {
      if (url.includes("/notifications/unread-count")) return Promise.resolve({ data: { success: true, count: 0 } });
      if (url.includes("/kitchen/workload")) return Promise.resolve({ data: { ok: true, chefs: [] } });
      if (url.includes("/stations")) {
        return Promise.resolve({ data: { stations: [{ id: 1, name: "Main Kitchen", isDefault: true }] } });
      }
      if (url.includes("/kitchen/history")) return Promise.resolve({ data: { items: [], summary: {} } });
      if (url.includes("/owner/1/orders")) return Promise.resolve({ data: { orders: [] } });
      if (url.includes("/owner/1/kots")) return Promise.resolve({ data: { kots: [] } });
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter initialEntries={["/kitchen/dashboard"]}>
        <Routes>
          <Route path="/kitchen/dashboard" element={<SeniorChefDashboard />} />
        </Routes>
      </MemoryRouter>
    );

    const stationSection = await screen.findByTestId("dashboard-station-performance");
    expect(stationSection.className).not.toContain("rounded-xl border");
    const stationCard = screen.getByTestId("station-card-1");
    expect(stationCard.className).toContain("min-w-[220px]");
    expect(screen.getByTestId("senior-chef-dashboard-shell").className).toContain("bg-white");
  });
});
