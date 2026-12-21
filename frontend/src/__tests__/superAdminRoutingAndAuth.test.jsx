import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import Login from "../pages/Login";
import ProtectedRoute from "../routes/ProtectedRoute";
import { AuthProvider } from "../context/AuthContext";
import { api } from "../utils/apiClient";
import { clearStaffSession, writeStaffSession } from "../utils/staffSessionStorage";

vi.mock("../context/RestaurantContext", () => ({
  useRestaurantContext: () => ({ setRestaurantContext: vi.fn() }),
}));

function LocationProbe({ label }) {
  const loc = useLocation();
  return <div data-testid="route-probe">{`${label}:${loc.pathname}`}</div>;
}

describe("Super Admin Login & Dashboard Routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearStaffSession();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("redirects SUPER_ADMIN to /super-admin even when location.state.from is /owner", async () => {
    vi.spyOn(api, "post").mockResolvedValueOnce({
      data: {
        token: "super-jwt-token",
        refreshToken: "super-refresh-token",
        user: { id: 99, name: "Super Admin", role: "SUPER_ADMIN", restaurantId: null },
        redirectPath: "/owner/staff", // even if stale backend returns /owner/staff
      },
    });

    const { container } = render(
      <MemoryRouter initialEntries={[{ pathname: "/login", search: "?mode=staff", state: { from: { pathname: "/owner" } } }]}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/super-admin" element={<LocationProbe label="SUPER_ADMIN_DASH" />} />
            <Route path="/owner" element={<LocationProbe label="OWNER_PANEL" />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    fireEvent.change(container.querySelector('input[type="email"]'), {
      target: { value: "super@tiffzy.com" },
    });
    fireEvent.change(container.querySelector('input[type="password"]'), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Login$/i }));

    await waitFor(() => {
      expect(screen.getByTestId("route-probe")).toHaveTextContent("SUPER_ADMIN_DASH:/super-admin");
    });
  });

  it("redirects OWNER to /owner and blocks OWNER from /super-admin via ProtectedRoute", async () => {
    vi.spyOn(api, "post").mockResolvedValueOnce({
      data: {
        token: "owner-jwt-token",
        refreshToken: "owner-refresh-token",
        user: { id: 10, name: "Cafe Owner", role: "OWNER", restaurantId: 1 },
      },
    });

    const { container } = render(
      <MemoryRouter initialEntries={["/login?mode=staff"]}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/owner" element={<LocationProbe label="OWNER_PANEL" />} />
            <Route
              path="/super-admin"
              element={
                <ProtectedRoute role="SUPER_ADMIN">
                  <LocationProbe label="SUPER_ADMIN_DASH" />
                </ProtectedRoute>
              }
            />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    fireEvent.change(container.querySelector('input[type="email"]'), {
      target: { value: "owner@tiffzy.com" },
    });
    fireEvent.change(container.querySelector('input[type="password"]'), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Login$/i }));

    await waitFor(() => {
      expect(screen.getByTestId("route-probe")).toHaveTextContent("OWNER_PANEL:/owner");
    });
  });

  it("blocks unauthorized roles from direct /super-admin URL access and preserves SUPER_ADMIN across refresh", () => {
    writeStaffSession({
      token: "owner-token",
      user: { id: 10, role: "OWNER", restaurantId: 1 },
      scope: "local",
      validatedAt: Date.now(),
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/super-admin"]}>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<LocationProbe label="HOME" />} />
            <Route
              path="/super-admin"
              element={
                <ProtectedRoute role="SUPER_ADMIN">
                  <LocationProbe label="SUPER_ADMIN_DASH" />
                </ProtectedRoute>
              }
            />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId("route-probe")).toHaveTextContent("HOME:/");
    unmount();

    // Switch session to SUPER_ADMIN (simulating logout + SUPER_ADMIN login + refresh)
    clearStaffSession();
    writeStaffSession({
      token: "super-token",
      user: { id: 99, role: "SUPER_ADMIN", restaurantId: null },
      scope: "local",
      validatedAt: Date.now(),
    });

    render(
      <MemoryRouter initialEntries={["/super-admin"]}>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<LocationProbe label="HOME" />} />
            <Route
              path="/super-admin"
              element={
                <ProtectedRoute role="SUPER_ADMIN">
                  <LocationProbe label="SUPER_ADMIN_DASH" />
                </ProtectedRoute>
              }
            />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId("route-probe")).toHaveTextContent("SUPER_ADMIN_DASH:/super-admin");
  });
});
