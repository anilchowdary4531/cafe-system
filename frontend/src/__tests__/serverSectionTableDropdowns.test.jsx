import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import Server from "../pages/Server";

let currentMockTables = [];

vi.mock("../hooks/useCachedGet", () => ({
  default: (url) => {
    const urlStr = String(url || "");
    if (urlStr.includes("/tables")) {
      return { data: { tables: currentMockTables }, loading: false, refresh: vi.fn() };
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
      get: vi.fn().mockResolvedValue({ data: { success: true, count: 0, entries: [] } }),
      post: vi.fn().mockResolvedValue({ data: { success: true } }),
      put: vi.fn().mockResolvedValue({ data: { success: true } }),
      delete: vi.fn().mockResolvedValue({ data: { success: true } }),
    },
  };
});

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 50, name: "Server Sam", role: "WAITER", designation: "Server", restaurantId: 1 },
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

describe("Server Panel — Select Section & Select Table Dropdowns", () => {
  const mockTables = [
    { id: 1, tableNo: "A1", section: "Indoor", seats: 4, status: "AVAILABLE", isOccupied: false },
    { id: 2, tableNo: "A2", section: "Indoor", seats: 4, status: "OCCUPIED", isOccupied: true, activeOrders: [{ id: 11, status: "PREPARING" }] },
    { id: 3, tableNo: "P1", section: "Patio", seats: 2, status: "AVAILABLE", isOccupied: false },
    { id: 4, tableNo: "P2", section: "Patio", seats: 6, status: "RESERVED", isReserved: true, activeReservation: { customerName: "Alice" } },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    currentMockTables = mockTables;
  });

  const renderServer = () =>
    render(
      <MemoryRouter initialEntries={["/server"]}>
        <Server />
      </MemoryRouter>
    );

  it("renders Select Section & Select Table dropdowns with dynamic restaurant data and composes filters", () => {
    renderServer();

    const sectionSelect = screen.getByTestId("server-select-section");
    const tableSelect = screen.getByTestId("server-select-table");

    // 1. Default: All Sections + All Tables shows all 4 tables
    expect(screen.getByText("A1")).toBeInTheDocument();
    expect(screen.getByText("A2")).toBeInTheDocument();
    expect(screen.getByText("P1")).toBeInTheDocument();
    expect(screen.getByText("P2")).toBeInTheDocument();

    // 2. Select Indoor section -> only Indoor tables appear and Select Table options update
    fireEvent.change(sectionSelect, { target: { value: "Indoor" } });
    expect(screen.getByText("A1")).toBeInTheDocument();
    expect(screen.getByText("A2")).toBeInTheDocument();
    expect(screen.queryByText("P1")).not.toBeInTheDocument();
    expect(screen.queryByText("P2")).not.toBeInTheDocument();
    expect(tableSelect.querySelectorAll("option").length).toBe(3); // All Tables + A1 + A2

    // 3. Select Table A2 -> only Table A2 shows and its status badge appears
    fireEvent.change(tableSelect, { target: { value: "2" } });
    expect(screen.getByText("A2")).toBeInTheDocument();
    expect(screen.queryByText("A1")).not.toBeInTheDocument();
    const statusBadge = screen.getByTestId("selected-table-status-badge");
    expect(statusBadge).toHaveTextContent("Table A2:");
    expect(statusBadge).toHaveTextContent("Occupied");

    // 4. Changing section to Patio resets Select Table to ALL because A2 is not in Patio
    fireEvent.change(sectionSelect, { target: { value: "Patio" } });
    expect(tableSelect.value).toBe("ALL");
    expect(screen.getByText("P1")).toBeInTheDocument();
    expect(screen.getByText("P2")).toBeInTheDocument();
    expect(screen.queryByText("A2")).not.toBeInTheDocument();

    // 5. Search combined with section dropdown
    const searchInput = screen.getByLabelText("Search tables, waiters, guests");
    fireEvent.change(searchInput, { target: { value: "Alice" } });
    expect(screen.getByText("P2")).toBeInTheDocument();
    expect(screen.queryByText("P1")).not.toBeInTheDocument();
  });

  it("handles empty tables/sections gracefully without crashing", () => {
    currentMockTables = [];
    renderServer();

    const sectionSelect = screen.getByTestId("server-select-section");
    const tableSelect = screen.getByTestId("server-select-table");
    expect(sectionSelect.value).toBe("ALL");
    expect(tableSelect.value).toBe("ALL");
    expect(screen.getByText(/No sections available/i)).toBeInTheDocument();
    expect(screen.getByText(/No tables in this section/i)).toBeInTheDocument();
  });
});
