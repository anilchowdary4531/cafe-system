import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import Server from "../pages/Server";

vi.mock("../hooks/useCachedGet", () => ({
  default: (url) => {
    const urlStr = String(url || "");
    if (urlStr.includes("/tables")) {
      return {
        data: {
          tables: [
            {
              id: 1,
              tableNo: "A1",
              section: "Indoor",
              seats: 4,
              status: "AVAILABLE",
              isOccupied: false,
              assignedWaiterName: "Sam",
            },
          ],
        },
        loading: false,
        refresh: vi.fn(),
      };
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

describe("Server Panel — Column Visibility Control", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const renderServer = () =>
    render(
      <MemoryRouter initialEntries={["/server"]}>
        <Server />
      </MemoryRouter>
    );

  it("hides column options by default, toggles columns immediately, and closes on icon, outside click, and Escape", () => {
    renderServer();

    // 1. Only one trigger exists, and it sits at the far right of the status legend row (not beside the search bar)
    const searchInput = screen.getByLabelText("Search tables, waiters, guests");
    const triggers = screen.getAllByTestId("server-column-visibility-trigger");
    expect(triggers).toHaveLength(1);
    const trigger = triggers[0];
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    const searchContainer = searchInput.parentElement;
    expect(searchContainer.className).toContain("w-full");
    expect(searchContainer.className).toContain("lg:w-64");
    expect(searchContainer).not.toContainElement(trigger);

    const statusLegendRow = screen.getByTestId("server-status-legend-row");
    expect(statusLegendRow.className).toContain("justify-between");
    expect(statusLegendRow).toContainElement(trigger);

    // Status legend badges remain in order: Available -> Reserved -> Occupied -> Blocked -> Trigger
    const availableEl = screen.getByText(/Available \(/);
    const reservedEl = screen.getByText(/Reserved \(/);
    const occupiedEl = screen.getByText(/Occupied \(/);
    const blockedEl = screen.getByText(/Blocked \(/);
    expect(availableEl.compareDocumentPosition(reservedEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(reservedEl.compareDocumentPosition(occupiedEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(occupiedEl.compareDocumentPosition(blockedEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(blockedEl.compareDocumentPosition(trigger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Options panel must be hidden on initial load
    expect(screen.queryByTestId("server-column-visibility-popover")).not.toBeInTheDocument();

    // All columns visible initially
    const tableRow = screen.getByTestId("table-card-1");
    expect(tableRow).toHaveTextContent("4 Seats");
    expect(tableRow).toHaveTextContent("Indoor");
    expect(tableRow).toHaveTextContent("AVAILABLE");
    expect(tableRow).toHaveTextContent("Sam");
    expect(tableRow).toHaveTextContent("Block");

    // 2. Click icon to open panel
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("server-column-visibility-popover")).toBeInTheDocument();

    // 3. Hide "Seats" and "Assigned Server" -> disappears immediately
    const seatsCheckbox = screen.getByLabelText("Seats");
    const serverCheckbox = screen.getByLabelText("Assigned Server");
    fireEvent.click(seatsCheckbox);
    fireEvent.click(serverCheckbox);
    expect(tableRow).not.toHaveTextContent("4 Seats");
    expect(tableRow).toHaveTextContent("Indoor");
    expect(tableRow).not.toHaveTextContent("Server:");

    // 4. Show them again -> returns immediately
    fireEvent.click(seatsCheckbox);
    fireEvent.click(serverCheckbox);
    expect(tableRow).toHaveTextContent("4 Seats");
    expect(tableRow).toHaveTextContent("Sam");

    // 5a. Close via icon click
    fireEvent.click(trigger);
    expect(screen.queryByTestId("server-column-visibility-popover")).not.toBeInTheDocument();

    // 5b. Re-open and close via outside click
    fireEvent.click(trigger);
    expect(screen.getByTestId("server-column-visibility-popover")).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId("server-column-visibility-popover")).not.toBeInTheDocument();

    // 5c. Re-open and close via Escape
    fireEvent.click(trigger);
    expect(screen.getByTestId("server-column-visibility-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("server-column-visibility-popover")).not.toBeInTheDocument();
  });
});
