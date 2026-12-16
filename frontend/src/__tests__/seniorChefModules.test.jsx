import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import React from "react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import KitchenSettings from "../pages/kitchen/KitchenSettings";
import KitchenOrders from "../pages/kitchen/KitchenOrders";
import KitchenTables from "../pages/kitchen/KitchenTables";
import KitchenInventory from "../pages/kitchen/KitchenInventory";
import KitchenReservations from "../pages/kitchen/KitchenReservations";
import { api } from "../utils/apiClient";
import axios from "axios";

let mockCurrentUser = {
  id: 10,
  name: "Chef Vikram",
  role: "CHEF",
  designation: "Senior Chef",
  restaurantId: 5,
  restaurant: { id: 5, name: "Bean House" },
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

vi.mock("axios", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

vi.mock("../utils/toast", () => ({
  showToast: vi.fn(),
}));

vi.mock("../utils/soundPlayer", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    playNotificationSound: vi.fn(),
    getActiveSoundConfig: () => ({ id: "chime", label: "Chime" }),
    isSoundEnabled: () => true,
    isVibrationEnabled: () => true,
  };
});

describe("Senior Chef Multi-Module Pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockCurrentUser = {
      id: 10,
      name: "Chef Vikram",
      role: "CHEF",
      designation: "Senior Chef",
      restaurantId: 5,
      restaurant: { id: 5, name: "Bean House" },
    };
  });

  it("Phase 1: KitchenSettings loads and saves kitchen-only config using active restaurantId and hides POS", async () => {
    api.get.mockImplementation((url) => {
      if (url === "/owner/5/kitchen/config") {
        return Promise.resolve({
          data: { mode: "DISPATCHER", scope: "ITEMS", handsFreeMode: false, defaultPrepMinutes: 15 },
        });
      }
      if (url === "/owner/5/stations") {
        return Promise.resolve({ data: { stations: [{ id: 1, name: "Hot Kitchen", isActive: true }] } });
      }
      if (url === "/owner/5/printers") {
        return Promise.resolve({ data: { printers: [{ id: 2, name: "Main Thermal", isActive: true }] } });
      }
      return Promise.resolve({ data: {} });
    });
    api.put.mockResolvedValue({
      data: { ok: true, mode: "SELF_PICK", scope: "BOTH", defaultPrepMinutes: 20 },
    });

    render(
      <MemoryRouter initialEntries={["/kitchen/settings"]}>
        <Routes>
          <Route path="/kitchen/settings" element={<KitchenSettings />} />
        </Routes>
      </MemoryRouter>
    );

    const page = await screen.findByTestId("kitchen-settings-page");
    expect(page).toHaveTextContent("Hot Kitchen");
    expect(page).toHaveTextContent("Main Thermal");
    expect(page).not.toHaveTextContent(/Bank Account/i);
    expect(page).not.toHaveTextContent(/GST/i);

    const sidebar = screen.getByTestId("kds-left-sidebar");
    expect(within(sidebar).queryByRole("button", { name: "POS" })).not.toBeInTheDocument();
    expect(within(sidebar).getByRole("button", { name: "Settings" })).toHaveAttribute("aria-current", "page");

    expect(screen.queryByTestId("kitchen-settings-hands-free")).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId("kitchen-settings-mode"), { target: { value: "SELF_PICK" } });
    fireEvent.change(screen.getByTestId("kitchen-settings-scope"), { target: { value: "BOTH" } });
    fireEvent.change(screen.getByTestId("kitchen-settings-prep-minutes"), { target: { value: "20" } });
    fireEvent.click(screen.getByTestId("kitchen-settings-save-btn"));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith("/owner/5/kitchen/config", {
        mode: "SELF_PICK",
        scope: "BOTH",
        defaultPrepMinutes: 20,
      });
    });
  });

  it("Phase 1: KitchenSettings redirects Line Chef and renders error/retry on failure", async () => {
    api.get.mockRejectedValueOnce(new Error("Network error"));
    render(
      <MemoryRouter initialEntries={["/kitchen/settings"]}>
        <Routes>
          <Route path="/kitchen/settings" element={<KitchenSettings />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("Network error");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();

    mockCurrentUser = { id: 21, name: "Chef Ravi", role: "CHEF", designation: "Line Chef", restaurantId: 5 };
    render(
      <MemoryRouter initialEntries={["/kitchen/settings"]}>
        <Routes>
          <Route path="/kitchen/settings" element={<KitchenSettings />} />
          <Route path="/kitchen/chef/:chefId" element={<div data-testid="line-chef-redirect">Line Chef</div>} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByTestId("line-chef-redirect")).toBeInTheDocument();
  });

  it("Phase 2: KitchenOrders renders orders without payment/refund controls and updates kitchen status", async () => {
    axios.get.mockResolvedValue({
      data: {
        orders: [
          {
            id: 101,
            orderNo: "ORD-101",
            status: "PLACED",
            tableNo: "4",
            fulfillment: "DINEIN",
            customerName: "Aarav",
            notes: "Extra spicy, no peanuts",
            total: 950,
            paymentStatus: "PAID",
            createdAt: new Date().toISOString(),
            items: [{ id: 1, name: "Paneer Tikka", qty: 2, notes: "Less oil" }],
          },
        ],
      },
    });
    axios.put.mockResolvedValue({
      data: {
        order: {
          id: 101,
          orderNo: "ORD-101",
          status: "ACCEPTED",
          tableNo: "4",
          fulfillment: "DINEIN",
          customerName: "Aarav",
          notes: "Extra spicy, no peanuts",
          createdAt: new Date().toISOString(),
          items: [{ id: 1, name: "Paneer Tikka", qty: 2, notes: "Less oil" }],
        },
      },
    });

    render(
      <MemoryRouter initialEntries={["/kitchen/orders"]}>
        <Routes>
          <Route path="/kitchen/orders" element={<KitchenOrders />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("#ORD-101")).toBeInTheDocument();
    expect(screen.getByText(/Extra spicy, no peanuts/)).toBeInTheDocument();
    expect(screen.getByText(/Paneer Tikka/)).toBeInTheDocument();
    expect(screen.queryByText(/₹950/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Refund|Settle|Delete|Cancel Order/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Accept Order" }));

    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringMatching(/\/owner\/5\/orders\/101\/status$/),
        expect.objectContaining({ status: "ACCEPTED", changedByName: "Chef Vikram" })
      );
    });
  });

  it("Phase 3: KitchenTables renders read-only table occupancy, sessions, and linked orders without mutations", async () => {
    api.get.mockResolvedValueOnce({
      data: {
        tables: [
          {
            id: 1,
            tableNo: "T1",
            section: "Patio",
            capacity: 4,
            status: "OCCUPIED",
            isOccupied: true,
            occupiedSince: new Date(Date.now() - 25 * 60000).toISOString(),
            activeSession: { id: 9, status: "OPEN" },
            activeOrders: [{ id: 501, orderNo: "ORD-501", status: "PREPARING" }],
          },
          {
            id: 2,
            tableNo: "T2",
            section: "Indoor",
            capacity: 2,
            status: "AVAILABLE",
            isOccupied: false,
            activeOrders: [],
          },
        ],
      },
    });

    render(
      <MemoryRouter initialEntries={["/kitchen/tables"]}>
        <Routes>
          <Route path="/kitchen/tables" element={<KitchenTables />} />
        </Routes>
      </MemoryRouter>
    );

    const page = await screen.findByTestId("kitchen-tables-page");
    expect(page).toHaveTextContent("Table T1");
    expect(page).toHaveTextContent("Patio");
    expect(page).toHaveTextContent("Session: OPEN");
    expect(page).toHaveTextContent("#ORD-501");
    expect(page).toHaveTextContent("25m seated");
    expect(screen.getByText("Read-Only View")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add Table|Edit|Delete|Clear|Settle|Assign Waiter/i })).not.toBeInTheDocument();
  });

  it("Phase 4: KitchenInventory shows stock/low-alerts/recipes and logs kitchen wastage without procurement controls", async () => {
    api.get.mockImplementation((url) => {
      if (url.endsWith("/inventory/materials")) {
        return Promise.resolve({
          data: {
            materials: [
              { id: 11, name: "Tomatoes", category: "Produce", unit: "kg", currentStock: 2, minStockLevel: 5 },
              { id: 12, name: "Basmati Rice", category: "Grains", unit: "kg", currentStock: 25, minStockLevel: 10 },
            ],
          },
        });
      }
      if (url.endsWith("/inventory/recipes")) {
        return Promise.resolve({
          data: {
            recipes: [
              {
                id: 7,
                menuItem: { id: 1, name: "Tomato Soup" },
                items: [{ id: 1, rawMaterialId: 11, quantity: 0.5, unit: "kg", rawMaterial: { name: "Tomatoes", unit: "kg" } }],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
    api.post.mockResolvedValueOnce({ data: { message: "Wastage recorded successfully" } });

    render(
      <MemoryRouter initialEntries={["/kitchen/inventory"]}>
        <Routes>
          <Route path="/kitchen/inventory" element={<KitchenInventory />} />
        </Routes>
      </MemoryRouter>
    );

    const page = await screen.findByTestId("kitchen-inventory-page");
    expect(page).toHaveTextContent("Tomatoes");
    expect(page).toHaveTextContent("Low Stock");
    expect(screen.queryByRole("button", { name: /Add Material|Stock In|Procurement|Suppliers|Delete/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Recipes" }));
    expect(await screen.findByText("Tomato Soup")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Log Wastage" }));
    fireEvent.change(screen.getByLabelText(/Quantity/i), { target: { value: "1.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Wastage" }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        "/owner/5/inventory/wastage",
        expect.objectContaining({ rawMaterialId: 11, quantity: 1.5, reason: "Spoilage" })
      );
    });
  });

  it("Phase 5: KitchenReservations renders read-only upcoming reservations with dietary notes and no mutations", async () => {
    const futureDate = new Date(Date.now() + 86400000).toISOString();
    api.get.mockResolvedValue({
      data: {
        reservations: [
          {
            id: 41,
            reservationNo: "RES-41",
            customerName: "Meera Kapoor",
            reservationDate: futureDate,
            startTime: "19:30",
            endTime: "21:00",
            guestCount: 6,
            status: "CONFIRMED",
            table: { tableNo: "T8" },
            specialRequests: "2 vegan guests, severe nut allergy",
          },
        ],
      },
    });

    render(
      <MemoryRouter initialEntries={["/kitchen/reservations"]}>
        <Routes>
          <Route path="/kitchen/reservations" element={<KitchenReservations />} />
        </Routes>
      </MemoryRouter>
    );

    const page = await screen.findByTestId("kitchen-reservations-page");
    expect(page).toHaveTextContent("Meera Kapoor");
    expect(page).toHaveTextContent("6 guests");
    expect(page).toHaveTextContent("Table T8");
    expect(page).toHaveTextContent("2 vegan guests, severe nut allergy");
    expect(screen.getByText("Read-Only Planning")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /New Reservation|Check In|Seat Guest|Cancel Reservation|No Show|Edit/i })
    ).not.toBeInTheDocument();
  });

  it("Sidebar toggle collapses/expands KdsSidebar, hides labels while keeping icons/active highlight, and lets main content expand", async () => {
    api.get.mockResolvedValue({ data: { tables: [] } });

    render(
      <MemoryRouter initialEntries={["/kitchen/tables"]}>
        <Routes>
          <Route path="/kitchen/tables" element={<KitchenTables />} />
          <Route path="/kitchen/inventory" element={<KitchenInventory />} />
        </Routes>
      </MemoryRouter>
    );

    const sidebar = await screen.findByTestId("kds-left-sidebar");
    const shell = screen.getByTestId("senior-chef-shell");
    const mainContent = shell.querySelector("main")?.parentElement;
    expect(mainContent).toHaveClass("flex-1", "min-w-0");

    // Expanded initially
    expect(sidebar).toHaveAttribute("data-collapsed", "false");
    expect(sidebar.className).toContain("w-[224px]");
    expect(within(sidebar).getByText("Bean House")).toBeInTheDocument();
    expect(within(sidebar).getByText("Dashboard")).toBeInTheDocument();
    expect(within(sidebar).getByRole("button", { name: "Tables" })).toHaveAttribute("aria-current", "page");

    // Collapse via hamburger toggle
    const collapseBtn = within(sidebar).getByRole("button", { name: "Collapse sidebar" });
    expect(collapseBtn).toHaveAttribute("title", "Collapse sidebar");
    fireEvent.click(collapseBtn);

    expect(sidebar).toHaveAttribute("data-collapsed", "true");
    expect(sidebar.className).toContain("w-[72px]");
    expect(within(sidebar).queryByText("Bean House")).not.toBeInTheDocument();
    expect(within(sidebar).queryByText("Dashboard")).not.toBeInTheDocument();
    expect(within(sidebar).queryByText("Sign Out")).not.toBeInTheDocument();

    // Icons & active state & tooltips remain intact in collapsed mode
    const tablesBtnCollapsed = within(sidebar).getByRole("button", { name: "Tables" });
    expect(tablesBtnCollapsed).toHaveAttribute("aria-current", "page");
    expect(tablesBtnCollapsed).toHaveAttribute("title", "Tables");
    expect(tablesBtnCollapsed.querySelector("svg")).toBeInTheDocument();

    // Expand toggle has accessible label and tooltip
    const expandBtn = within(sidebar).getByRole("button", { name: "Expand sidebar" });
    expect(expandBtn).toHaveAttribute("title", "Expand sidebar");

    // Navigation works while collapsed
    fireEvent.click(within(sidebar).getByRole("button", { name: "Inventory" }));
    expect(await screen.findByTestId("kitchen-inventory-page")).toBeInTheDocument();
    expect(screen.getByTestId("kds-left-sidebar")).toHaveAttribute("data-collapsed", "true");
    expect(within(screen.getByTestId("kds-left-sidebar")).getByRole("button", { name: "Inventory" })).toHaveAttribute(
      "aria-current",
      "page"
    );

    // Expand back
    fireEvent.click(within(screen.getByTestId("kds-left-sidebar")).getByRole("button", { name: "Expand sidebar" }));
    expect(screen.getByTestId("kds-left-sidebar")).toHaveAttribute("data-collapsed", "false");
    expect(screen.getByTestId("kds-left-sidebar").className).toContain("w-[224px]");
    expect(within(screen.getByTestId("kds-left-sidebar")).getByText("Dashboard")).toBeInTheDocument();
  });
});
