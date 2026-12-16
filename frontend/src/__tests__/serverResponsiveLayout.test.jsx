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
            { id: 2, tableNo: "P1", section: "Patio", seats: 2, status: "OCCUPIED", isOccupied: true, activeOrders: [{ id: 11, status: "READY" }] },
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

describe("Server Panel — Responsive Design Audit (320px–1920px+)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("prevents horizontal overflow and adapts filters, table rows, and floating queue across mobile, tablet, and desktop", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/server"]}>
        <Server />
      </MemoryRouter>
    );

    const root = container.firstElementChild;
    expect(root.className).toContain("overflow-x-hidden");
    expect(root.className).toContain("w-full");

    // Dropdowns sit side-by-side in a 2-column 50/50 grid on mobile (grid-cols-2), wrap on tablet, side-by-side on desktop
    const sectionSelect = screen.getByTestId("server-select-section");
    const tableSelect = screen.getByTestId("server-select-table");
    const dropdownWrapper = sectionSelect.parentElement.parentElement;
    expect(dropdownWrapper.className).toContain("grid-cols-2");
    expect(dropdownWrapper.className).toContain("md:flex-wrap");
    expect(dropdownWrapper.className).toContain("lg:flex-nowrap");
    expect(dropdownWrapper.className).toContain("min-w-0");
    expect(sectionSelect.className).toContain("w-full");
    expect(sectionSelect.className).toContain("min-w-0");
    expect(tableSelect.className).toContain("w-full");
    expect(tableSelect.className).toContain("min-w-0");

    // Table rows stack on mobile (flex-col) and expand horizontally on tablet/desktop (md:flex-row)
    const tableRow = screen.getByTestId("table-card-1");
    expect(tableRow.className).toContain("flex-col");
    expect(tableRow.className).toContain("md:flex-row");

    // Floating Kitchen Ready panel uses bottom-sheet on mobile and anchored floating panel on desktop
    fireEvent.click(screen.getByTestId("server-ready-distribute-nav-btn"));
    const floatingPanel = screen.getByTestId("kitchen-service-queue-floating");
    expect(floatingPanel.className).toContain("rounded-t-2xl");
    expect(floatingPanel.className).toContain("sm:rounded-xl");
    expect(floatingPanel.className).toContain("overflow-y-auto");
    expect(floatingPanel.parentElement.className).toContain("inset-x-0");
    expect(floatingPanel.parentElement.className).toContain("bottom-0");
    expect(floatingPanel.parentElement.className).toContain("sm:top-16");
    expect(floatingPanel.parentElement.className).toContain("sm:right-4");
  });
});
