import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axios from "axios";
import OwnerChefs from "../pages/admin/OwnerChefs";
import OwnerLayout from "../layouts/OwnerLayout";
import { api } from "../utils/apiClient";

vi.mock("axios", () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
        put: vi.fn(),
        delete: vi.fn(),
        defaults: { headers: { common: {} } },
    },
}));

vi.mock("../utils/apiClient", () => ({
    api: {
        get: vi.fn(),
        post: vi.fn(),
    },
}));

vi.mock("../context/AuthContext", () => ({
    useAuth: () => ({
        user: {
            id: 1,
            name: "Owner",
            role: "OWNER",
            restaurantId: 2,
            restaurant: { id: 2, name: "Bean House" },
        },
        restaurantId: 2,
        logout: vi.fn(),
    }),
}));

vi.mock("../context/StaffSocketContext", () => ({
    useStaffSocket: () => ({
        socket: {
            on: vi.fn(),
            off: vi.fn(),
            emit: vi.fn(),
        },
        connected: true,
    }),
}));

describe("OwnerChefs & Chefs Navbar Integration", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("renders Chefs icon in OwnerLayout navbar and navigates to /owner/chefs", async () => {
        axios.get.mockResolvedValue({ data: [] });
        api.get.mockResolvedValue({ data: {} });

        render(
            <MemoryRouter initialEntries={["/owner"]}>
                <Routes>
                    <Route path="/owner" element={<OwnerLayout />} />
                    <Route path="/owner/chefs" element={<div data-testid="chefs-page-route">Chefs Route</div>} />
                </Routes>
            </MemoryRouter>
        );

        const chefsBtn = await screen.findByTestId("navbar-chefs-btn");
        expect(chefsBtn).toHaveAttribute("title", "Chefs");
        fireEvent.click(chefsBtn);
        expect(await screen.findByTestId("chefs-page-route")).toBeInTheDocument();
    });

    it("loads restaurant chefs with station, availability, and workload, and opens chef detail on click", async () => {
        api.get.mockImplementation((url) => {
            if (url === "/owner/2/staff") {
                return Promise.resolve({
                    data: {
                        users: [
                            { id: 10, name: "Arjun Verma", role: "CHEF", designation: "Head Chef", kitchenStation: "Grill", isActive: true },
                            { id: 11, name: "Meera Nair", role: "CHEF", designation: "Pastry Chef", isActive: true },
                            { id: 12, name: "Kiran Rao", role: "STAFF", designation: "Line Cook", isActive: false },
                            { id: 13, name: "Saimohan", role: "WAITER", designation: "Server", isActive: true },
                        ],
                    },
                });
            }
            if (url === "/owner/2/kitchen/workload") {
                return Promise.resolve({
                    data: {
                        chefs: [
                            { chefId: 10, chefName: "Arjun Verma", assigned: 3, pending: 1, preparing: 2, ready: 0, capacity: 10 },
                            { chefId: 11, chefName: "Meera Nair", assigned: 0, pending: 0, preparing: 0, ready: 0, capacity: 8 },
                        ],
                    },
                });
            }
            return Promise.resolve({ data: {} });
        });

        render(
            <MemoryRouter initialEntries={["/owner/chefs"]}>
                <Routes>
                    <Route path="/owner/chefs" element={<OwnerChefs />} />
                    <Route path="/kitchen/chef/:chefId" element={<div data-testid="chef-detail-route">Chef Detail</div>} />
                </Routes>
            </MemoryRouter>
        );

        await waitFor(() => {
            expect(screen.getByText("Arjun Verma")).toBeInTheDocument();
            expect(screen.getByText("Meera Nair")).toBeInTheDocument();
            expect(screen.getByText("Kiran Rao")).toBeInTheDocument();
        });

        // Non-chef waiter is excluded
        expect(screen.queryByText("Saimohan")).not.toBeInTheDocument();

        // Station, availability, and workload
        expect(screen.getByTestId("chef-card-10")).toHaveTextContent("Grill");
        expect(screen.getByTestId("chef-card-10")).toHaveTextContent("Busy");
        expect(screen.getByTestId("chef-card-10")).toHaveTextContent("3/10 active");
        expect(screen.getByTestId("chef-card-11")).toHaveTextContent("Available");
        expect(screen.getByTestId("chef-card-12")).toHaveTextContent("Offline");

        // Clicking a chef navigates to their detail view
        fireEvent.click(screen.getByTestId("chef-card-10"));
        expect(await screen.findByTestId("chef-detail-route")).toBeInTheDocument();
    });

    it("handles API error with Retry button", async () => {
        api.get.mockRejectedValueOnce({ response: { data: { message: "Unable to load staff" } } });

        render(
            <MemoryRouter initialEntries={["/owner/chefs"]}>
                <OwnerChefs />
            </MemoryRouter>
        );

        expect(await screen.findByText("Unable to load staff")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    });
});
