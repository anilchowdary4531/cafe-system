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
            { id: 1, tableNo: "A1", section: "Indoor", seats: 4, status: "AVAILABLE", isOccupied: false },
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

describe("Server Panel — Collapsible Meal Period Selector", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hides Breakfast/Lunch/Dinner by default, toggles on SlidersHorizontal click, closes on Escape & outside-click, and preserves selection", () => {
    render(
      <MemoryRouter initialEntries={["/server"]}>
        <Server />
      </MemoryRouter>
    );

    // 1. Completely hidden by default
    expect(screen.queryByTestId("meal-period-selector-popover")).not.toBeInTheDocument();
    expect(screen.queryByText(/Breakfast/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Lunch/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Dinner/i)).not.toBeInTheDocument();

    const trigger = screen.getByTestId("meal-period-selector-trigger");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    // 2. First click opens floating selector with responsive classes
    fireEvent.click(trigger);
    const popover = screen.getByTestId("meal-period-selector-popover");
    expect(popover).toBeInTheDocument();
    expect(popover.className).toContain("inset-x-0");
    expect(popover.className).toContain("bottom-0");
    expect(popover.className).toContain("sm:top-16");
    expect(popover.className).toContain("sm:right-4");

    expect(screen.getByTestId("meal-period-option-breakfast")).toBeInTheDocument();
    expect(screen.getByTestId("meal-period-option-lunch")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("meal-period-option-lunch").className).toContain("bg-orange-500");
    expect(screen.getByTestId("meal-period-option-dinner")).toBeInTheDocument();

    // 3. Switch to Dinner without resetting table list
    fireEvent.click(screen.getByTestId("meal-period-option-dinner"));
    expect(screen.getByTestId("meal-period-option-dinner")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("meal-period-option-dinner").className).toContain("bg-orange-500");
    expect(screen.getByText("A1")).toBeInTheDocument();

    // 4. Second click on trigger closes it
    fireEvent.click(trigger);
    expect(screen.queryByTestId("meal-period-selector-popover")).not.toBeInTheDocument();

    // 5. Reopen preserves Dinner selection
    fireEvent.click(trigger);
    expect(screen.getByTestId("meal-period-option-dinner")).toHaveAttribute("aria-pressed", "true");

    // 6. Escape closes it
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("meal-period-selector-popover")).not.toBeInTheDocument();

    // 7. Reopen and outside-click closes it
    fireEvent.click(trigger);
    expect(screen.getByTestId("meal-period-selector-popover")).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId("meal-period-selector-popover")).not.toBeInTheDocument();
  });
});
