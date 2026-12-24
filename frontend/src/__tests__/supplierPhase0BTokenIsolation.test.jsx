import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import SupplierProtectedRoute from "../routes/SupplierProtectedRoute";
import SupplierLogin from "../pages/supplier/SupplierLogin";
import SupplierDashboard from "../pages/supplier/SupplierDashboard";
import { resolveEndpointScope, applyAuthHeaders } from "../utils/authInterceptor";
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

describe("Phase 0B — Frontend Supplier Token Isolation & Logout Cleanup", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
    window.history.pushState({}, "", "/");
  });

  it("SupplierProtectedRoute requires supplierToken and ignores staff token", () => {
    localStorage.setItem("token", "staff-only-jwt");

    render(
      <MemoryRouter initialEntries={["/supplier"]}>
        <Routes>
          <Route
            path="/supplier"
            element={
              <SupplierProtectedRoute>
                <div>Protected Supplier Area</div>
              </SupplierProtectedRoute>
            }
          />
          <Route path="/supplier/login" element={<div>Supplier Login Page</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText("Supplier Login Page")).toBeInTheDocument();
  });

  it("SupplierLogin stores only supplier tokens without overwriting existing staff or customer sessions", async () => {
    localStorage.setItem("token", "independent-staff-jwt");
    localStorage.setItem("user", JSON.stringify({ id: 5, role: "OWNER" }));
    localStorage.setItem("customerToken", "independent-customer-jwt");

    vi.spyOn(api, "post").mockResolvedValue({
      data: {
        token: "supplier-jwt-123",
        refreshToken: "supplier-refresh-123",
        supplier: { id: 42, email: "sup@tiffzy.com", businessName: "Fresh Mart" },
      },
    });

    render(
      <MemoryRouter initialEntries={["/supplier/login"]}>
        <Routes>
          <Route path="/supplier/login" element={<SupplierLogin />} />
          <Route path="/supplier" element={<div>Supplier Dashboard Landing</div>} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByPlaceholderText("supplier@abcfoods.com"), {
      target: { value: "sup@tiffzy.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("Enter password"), {
      target: { value: "Secret@123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Log In to Supplier Portal/i }));

    await waitFor(() => {
      expect(screen.getByText("Supplier Dashboard Landing")).toBeInTheDocument();
    });

    expect(localStorage.getItem("supplierToken")).toBe("supplier-jwt-123");
    expect(localStorage.getItem("supplier_refresh_token")).toBe("supplier-refresh-123");
    // Independent staff & customer sessions must remain untouched
    expect(localStorage.getItem("token")).toBe("independent-staff-jwt");
    expect(localStorage.getItem("customerToken")).toBe("independent-customer-jwt");
  });

  it("authInterceptor routes /notifications to supplierToken when on /supplier path even if staff token exists", () => {
    localStorage.setItem("token", "staff-jwt");
    localStorage.setItem("user", JSON.stringify({ id: 1, role: "OWNER" }));
    localStorage.setItem("supplierToken", "supplier-jwt");
    window.history.pushState({}, "", "/supplier");

    expect(resolveEndpointScope({ url: "/notifications?limit=50" })).toBe("supplier");
    const cfg = applyAuthHeaders({ url: "/notifications?limit=50", headers: {} });
    expect(cfg.headers.Authorization).toBe("Bearer supplier-jwt");
  });

  it("SupplierDashboard header logout clears only supplier session and calls /auth/supplier/logout", async () => {
    localStorage.setItem("supplierToken", "supplier-jwt");
    localStorage.setItem("supplier_refresh_token", "supplier-refresh");
    localStorage.setItem("supplier", JSON.stringify({ id: 42 }));
    localStorage.setItem("token", "staff-jwt");
    localStorage.setItem("customerToken", "customer-jwt");

    vi.spyOn(api, "get").mockResolvedValue({ data: { supplier: { id: 42, status: "ACTIVE" }, products: [], orders: [], threads: [], notifications: [], unreadCount: 0 } });
    const postSpy = vi.spyOn(api, "post").mockResolvedValue({ data: { message: "ok" } });

    render(
      <MemoryRouter initialEntries={["/supplier"]}>
        <Routes>
          <Route path="/supplier" element={<SupplierDashboard />} />
          <Route path="/supplier/login" element={<div>Supplier Login Redirected</div>} />
        </Routes>
      </MemoryRouter>
    );

    const logoutBtn = await screen.findByRole("button", { name: /Logout/i });
    fireEvent.click(logoutBtn);

    await waitFor(() => {
      expect(screen.getByText("Supplier Login Redirected")).toBeInTheDocument();
    });

    expect(postSpy).toHaveBeenCalledWith("/auth/supplier/logout", {}, { authScope: "supplier" });
    expect(localStorage.getItem("supplierToken")).toBeNull();
    expect(localStorage.getItem("supplier")).toBeNull();
    expect(localStorage.getItem("supplier_refresh_token")).toBeNull();
    // Independent sessions preserved
    expect(localStorage.getItem("token")).toBe("staff-jwt");
    expect(localStorage.getItem("customerToken")).toBe("customer-jwt");
  });
});
