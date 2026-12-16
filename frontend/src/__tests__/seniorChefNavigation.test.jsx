import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import OwnerLayout from "../layouts/OwnerLayout";
import ProtectedRoute from "../routes/ProtectedRoute";

let mockUser = {
    id: 1,
    role: "OWNER",
    designation: "Owner",
    restaurantId: 1,
    restaurant: { id: 1, name: "Tiffzy Cafe" },
    access: {
        dashboard: true,
        orders: true,
        menu: true,
        tables: true,
        kitchen: true,
        analytics: true,
        finance: true,
        staff: true,
        settings: true,
    },
};

vi.mock("../context/AuthContext", () => ({
    useAuth: () => ({
        user: mockUser,
        staffToken: "test-token",
        logout: vi.fn(),
    }),
}));

vi.mock("../context/StaffSocketContext", () => ({
    useStaffSocket: () => ({ socket: null, connected: false }),
}));

vi.mock("../hooks/useStaffNotifications", () => ({
    useStaffNotifications: () => ({ unreadCount: 0, fetchUnreadCount: vi.fn() }),
}));

vi.mock("../utils/apiClient", () => ({
    api: {
        get: vi.fn().mockResolvedValue({ data: { orders: [], tables: [], kots: [] } }),
        post: vi.fn().mockResolvedValue({ data: {} }),
        put: vi.fn().mockResolvedValue({ data: {} }),
    },
}));

vi.mock("../utils/staffSessionStorage", async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        getActiveStaffSession: () => ({ token: "test-token", user: mockUser }),
        getActiveStaffToken: () => "test-token",
        isStaffOfflineGracePeriodExpired: () => false,
        clearStaffSession: vi.fn(),
    };
});

describe("Senior Chef Command Center Navigation & Authorization", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockUser = {
            id: 1,
            role: "OWNER",
            designation: "Owner",
            restaurantId: 1,
            restaurant: { id: 1, name: "Tiffzy Cafe" },
            access: {
                dashboard: true,
                orders: true,
                menu: true,
                tables: true,
                kitchen: true,
                analytics: true,
                finance: true,
                staff: true,
                settings: true,
            },
        };
    });

    it("renders 'Senior Chef Command Center' under 'Kitchen Operations' for OWNER and navigates to /kitchen on click", async () => {
        render(
            <MemoryRouter initialEntries={["/owner"]}>
                <Routes>
                    <Route path="/owner" element={<OwnerLayout />}>
                        <Route index element={<div data-testid="owner-dashboard">Owner Dashboard</div>} />
                        <Route path="kitchen" element={<div data-testid="owner-kitchen">Kitchen Operations</div>} />
                    </Route>
                    <Route
                        path="/kitchen"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <div data-testid="senior-chef-command-center">Senior Chef Command Center Page</div>
                            </ProtectedRoute>
                        }
                    />
                </Routes>
            </MemoryRouter>
        );

        // Default Owner Panel view does NOT show Senior Chef Command Center page
        expect(screen.getByTestId("owner-dashboard")).toBeInTheDocument();
        expect(screen.queryByTestId("senior-chef-command-center")).not.toBeInTheDocument();

        const kitchenOpsLink = screen.getByRole("link", { name: /Kitchen Operations/i });
        const seniorChefLink = screen.getByRole("link", { name: /Senior Chef Command Center/i });
        expect(kitchenOpsLink).toHaveAttribute("href", "/owner/kitchen");
        expect(seniorChefLink).toHaveAttribute("href", "/kitchen");

        // Verify Senior Chef Command Center appears directly after Kitchen Operations
        const links = screen.getAllByRole("link").map((el) => el.textContent.trim());
        const opsIdx = links.findIndex((t) => t.includes("Kitchen Operations"));
        const seniorIdx = links.findIndex((t) => t.includes("Senior Chef Command Center"));
        expect(seniorIdx).toBe(opsIdx + 1);

        // Clicking navigates to /kitchen
        fireEvent.click(seniorChefLink);
        expect(await screen.findByTestId("senior-chef-command-center")).toBeInTheDocument();
    });

    it("hides 'Senior Chef Command Center' link for unauthorized users (Line Chef and Cashier)", () => {
        // Line Chef (non-senior)
        mockUser = {
            ...mockUser,
            id: 21,
            role: "CHEF",
            designation: "Line Chef",
            access: { ...mockUser.access, kitchen: true },
        };

        const { unmount } = render(
            <MemoryRouter initialEntries={["/owner"]}>
                <Routes>
                    <Route path="/owner" element={<OwnerLayout />}>
                        <Route index element={<div>Owner</div>} />
                    </Route>
                </Routes>
            </MemoryRouter>
        );
        expect(screen.queryByRole("link", { name: /Senior Chef Command Center/i })).not.toBeInTheDocument();
        unmount();

        // Cashier with kitchen: false
        mockUser = {
            ...mockUser,
            id: 31,
            role: "CASHIER",
            designation: "Cashier",
            access: { ...mockUser.access, kitchen: false },
        };
        render(
            <MemoryRouter initialEntries={["/owner"]}>
                <Routes>
                    <Route path="/owner" element={<OwnerLayout />}>
                        <Route index element={<div>Owner</div>} />
                    </Route>
                </Routes>
            </MemoryRouter>
        );
        expect(screen.queryByRole("link", { name: /Senior Chef Command Center/i })).not.toBeInTheDocument();
    });

    it("enforces route-level authorization on direct access / refresh to /kitchen", () => {
        // 1. Senior Chef allowed directly on /kitchen
        mockUser = { ...mockUser, id: 10, role: "CHEF", designation: "Senior Chef" };
        const { unmount: unmountSenior } = render(
            <MemoryRouter initialEntries={["/kitchen"]}>
                <Routes>
                    <Route
                        path="/kitchen"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <div data-testid="senior-chef-command-center">Senior Chef Command Center Page</div>
                            </ProtectedRoute>
                        }
                    />
                </Routes>
            </MemoryRouter>
        );
        expect(screen.getByTestId("senior-chef-command-center")).toBeInTheDocument();
        unmountSenior();

        // 2. Line Chef blocked from direct /kitchen access and redirected to /kitchen/chef/21
        mockUser = { ...mockUser, id: 21, role: "CHEF", designation: "Line Chef" };
        const { unmount: unmountLine } = render(
            <MemoryRouter initialEntries={["/kitchen"]}>
                <Routes>
                    <Route
                        path="/kitchen"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <div data-testid="senior-chef-command-center">Senior Chef Command Center Page</div>
                            </ProtectedRoute>
                        }
                    />
                    <Route path="/kitchen/chef/21" element={<div data-testid="line-chef-station">Line Chef Station</div>} />
                </Routes>
            </MemoryRouter>
        );
        expect(screen.queryByTestId("senior-chef-command-center")).not.toBeInTheDocument();
        expect(screen.getByTestId("line-chef-station")).toBeInTheDocument();
        unmountLine();

        // 3. Cashier blocked from direct /kitchen access and redirected to /
        mockUser = { ...mockUser, id: 31, role: "CASHIER", designation: "Cashier" };
        render(
            <MemoryRouter initialEntries={["/kitchen"]}>
                <Routes>
                    <Route path="/" element={<div data-testid="home-redirect">Home</div>} />
                    <Route
                        path="/kitchen"
                        element={
                            <ProtectedRoute roles={["SUPER_ADMIN", "OWNER", "MANAGER", "CHEF"]} requireSeniorChef>
                                <div data-testid="senior-chef-command-center">Senior Chef Command Center Page</div>
                            </ProtectedRoute>
                        }
                    />
                </Routes>
            </MemoryRouter>
        );
        expect(screen.queryByTestId("senior-chef-command-center")).not.toBeInTheDocument();
        expect(screen.getByTestId("home-redirect")).toBeInTheDocument();
    });
});
