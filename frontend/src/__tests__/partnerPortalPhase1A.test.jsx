import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import BusinessModeSwitcher from "../components/partner/BusinessModeSwitcher";
import SupplierDashboard from "../pages/supplier/SupplierDashboard";
import SupplierProtectedRoute from "../routes/SupplierProtectedRoute";
import { BUSINESS_MODES } from "../utils/partnerAccess";
import { api } from "../utils/apiClient";

vi.mock("socket.io-client", () => {
  const mockIo = () => ({
    on: vi.fn(),
    emit: vi.fn(),
    disconnect: vi.fn(),
  });
  return { default: mockIo, io: mockIo };
});

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }) => <div>{children}</div>,
  AreaChart: ({ children }) => <div>{children}</div>,
  Area: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
  CartesianGrid: () => null,
}));

describe("Phase 1A — Partner Portal Foundation & Business Mode Switcher", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("renders only authorized business modes in BusinessModeSwitcher and supports switching", () => {
    const onSelectMode = vi.fn();

    const { rerender } = render(
      <BusinessModeSwitcher
        authorizedModes={[BUSINESS_MODES.WHOLESALE_SUPPLIER]}
        activeMode={BUSINESS_MODES.WHOLESALE_SUPPLIER}
        onSelectMode={onSelectMode}
      />
    );

    expect(screen.getByText("Wholesale Supplier")).toBeInTheDocument();
    expect(screen.queryByText("Retail Shop")).not.toBeInTheDocument();

    rerender(
      <BusinessModeSwitcher
        authorizedModes={[BUSINESS_MODES.WHOLESALE_SUPPLIER, BUSINESS_MODES.RETAIL_SHOP]}
        activeMode={BUSINESS_MODES.WHOLESALE_SUPPLIER}
        onSelectMode={onSelectMode}
      />
    );

    expect(screen.getByText("Wholesale Supplier")).toBeInTheDocument();
    const retailBtn = screen.getByRole("button", { name: /Retail Shop/i });
    fireEvent.click(retailBtn);
    expect(onSelectMode).toHaveBeenCalledWith(BUSINESS_MODES.RETAIL_SHOP);
  });

  it("rejects unauthorized ?mode=shop URL access for supplier-only accounts and preserves session", async () => {
    localStorage.setItem("supplierToken", "supplier-jwt-active");

    vi.spyOn(api, "get").mockImplementation((url) => {
      if (url.includes("/partner/capabilities")) {
        return Promise.resolve({
          data: {
            identityType: "SUPPLIER",
            supplierId: 1,
            authorizedModes: [BUSINESS_MODES.WHOLESALE_SUPPLIER],
            defaultMode: BUSINESS_MODES.WHOLESALE_SUPPLIER,
          },
        });
      }
      if (url.includes("/suppliers/me")) {
        return Promise.resolve({ data: { id: 1, status: "ACTIVE", profile: { businessName: "Fresh Mart" } } });
      }
      return Promise.resolve({ data: { products: [], orders: [], threads: [], notifications: [], unreadCount: 0 } });
    });

    render(
      <MemoryRouter initialEntries={["/supplier?mode=shop"]}>
        <Routes>
          <Route
            path="/supplier"
            element={
              <SupplierProtectedRoute>
                <SupplierDashboard />
              </SupplierProtectedRoute>
            }
          />
          <Route path="/supplier/login" element={<div>Supplier Login</div>} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByText(/You are not authorized to access Retail Shop mode with this account/i)
      ).toBeInTheDocument();
    });

    expect(localStorage.getItem("supplierToken")).toBe("supplier-jwt-active");
    expect(screen.getByText("Wholesale")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Retail/i })).not.toBeInTheDocument();
  });

  it("preserves existing SupplierDashboard sidebar navigation and tab switching", async () => {
    localStorage.setItem("supplierToken", "supplier-jwt-active");

    vi.spyOn(api, "get").mockImplementation((url) => {
      if (url.includes("/partner/capabilities")) {
        return Promise.resolve({
          data: {
            identityType: "SUPPLIER",
            supplierId: 1,
            authorizedModes: [BUSINESS_MODES.WHOLESALE_SUPPLIER],
            defaultMode: BUSINESS_MODES.WHOLESALE_SUPPLIER,
          },
        });
      }
      if (url.includes("/suppliers/me")) {
        return Promise.resolve({ data: { id: 1, status: "ACTIVE", profile: { businessName: "Fresh Mart" } } });
      }
      return Promise.resolve({ data: { products: [], orders: [], threads: [], notifications: [], unreadCount: 0 } });
    });

    render(
      <MemoryRouter initialEntries={["/partner"]}>
        <Routes>
          <Route
            path="/partner"
            element={
              <SupplierProtectedRoute>
                <SupplierDashboard />
              </SupplierProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    const menuToggle = await screen.findByLabelText("Toggle navigation menu");
    fireEvent.click(menuToggle);

    expect(screen.getAllByText("Catalog Products").length).toBeGreaterThan(0);
    expect(screen.getAllByText("B2B Orders").length).toBeGreaterThan(0);
    expect(screen.getByText("Fresh Mart")).toBeInTheDocument();
  });
});
