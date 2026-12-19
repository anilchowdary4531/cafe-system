import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import axios from "axios";
import ServerAssignmentQuickView from "../components/ServerAssignmentQuickView";
import OwnerLayout from "../layouts/OwnerLayout";

vi.mock("axios", () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
        put: vi.fn(),
        delete: vi.fn(),
        defaults: { headers: { common: {} } },
    },
}));

vi.mock("../context/AuthContext", () => ({
    useAuth: () => ({
        user: {
            id: 1,
            name: "Owner",
            role: "OWNER",
            restaurantId: 9,
            restaurant: { id: 9, name: "Tiffzy Cafe" },
        },
        restaurantId: 9,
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

describe("ServerAssignmentQuickView", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("renders active & inactive servers, assigned tables, unassigned tables, and handles outside click & Escape", () => {
        const servers = [
            { id: 101, name: "Saimohan", role: "WAITER", isActive: true },
            { id: 102, name: "Staff", role: "SERVER", isActive: true },
            { id: 103, name: "Kumar", role: "WAITER", isActive: true },
            { id: 104, name: "Inactive Sam", role: "WAITER", isActive: false },
        ];
        const tables = [
            { id: 1, tableNo: "1", isOccupied: false, status: "AVAILABLE", assignedWaiterId: null },
            { id: 2, tableNo: "2", isOccupied: true, assignedWaiterId: 101 },
            { id: 5, tableNo: "5", isOccupied: true, assignedWaiterId: 101 },
            { id: 3, tableNo: "T1", isOccupied: true, assignedWaiterId: 102 },
            { id: 4, tableNo: "T3", isOccupied: true, assignedWaiterId: 102 },
            { id: 6, tableNo: "4", isOccupied: false, status: "AVAILABLE", assignedWaiterId: null },
            { id: 7, tableNo: "T2", isOccupied: false, status: "AVAILABLE", assignedWaiterId: null },
        ];

        render(
            <div>
                <div data-testid="outside-area">Outside</div>
                <ServerAssignmentQuickView servers={servers} tables={tables} />
            </div>
        );

        const triggerBtn = screen.getByTestId("navbar-server-assignments-btn");
        expect(triggerBtn).toHaveAttribute("title", "Server Assignments");
        expect(screen.queryByTestId("server-assignments-popover")).not.toBeInTheDocument();

        // Open panel
        fireEvent.click(triggerBtn);
        const popover = screen.getByTestId("server-assignments-popover");
        expect(popover).toBeInTheDocument();
        expect(screen.getByText("Server Management")).toBeInTheDocument();
        expect(screen.getByText("3 active / 4 total servers")).toBeInTheDocument();

        // Saimohan -> 2, 5 (2 Tables Assigned)
        expect(screen.getByTestId("server-assignment-row-101")).toHaveTextContent("Saimohan");
        expect(screen.getByTestId("server-assignment-row-101")).toHaveTextContent("2, 5");
        expect(screen.getByTestId("server-assignment-row-101")).toHaveTextContent("2 Tables Assigned");
        expect(screen.getByTestId("server-assignment-row-101")).toHaveTextContent("Active");

        // Staff -> T1, T3 (2 Tables Assigned)
        expect(screen.getByTestId("server-assignment-row-102")).toHaveTextContent("T1, T3");

        // Kumar -> None (0 Tables Assigned, Available)
        expect(screen.getByTestId("server-assignment-row-103")).toHaveTextContent("None");
        expect(screen.getByTestId("server-assignment-row-103")).toHaveTextContent("Available");

        // Inactive Sam -> Inactive, Unavailable
        expect(screen.getByTestId("server-assignment-row-104")).toHaveTextContent("Inactive");
        expect(screen.getByTestId("server-assignment-row-104")).toHaveTextContent("Unavailable");

        // Unassigned Tables footer -> 1, 4, T2
        const unassignedFooter = screen.getByTestId("unassigned-tables-summary");
        expect(unassignedFooter).toHaveTextContent("Unassigned Tables");
        expect(unassignedFooter).toHaveTextContent("1, 4, T2");

        // Clicking inside popover does NOT close it
        fireEvent.mouseDown(popover);
        expect(screen.getByTestId("server-assignments-popover")).toBeInTheDocument();

        // Pressing Escape closes it
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByTestId("server-assignments-popover")).not.toBeInTheDocument();

        // Reopen and click outside to close
        fireEvent.click(triggerBtn);
        expect(screen.getByTestId("server-assignments-popover")).toBeInTheDocument();
        fireEvent.mouseDown(screen.getByTestId("outside-area"));
        expect(screen.queryByTestId("server-assignments-popover")).not.toBeInTheDocument();
    });

    it("integrates into OwnerLayout navbar, shows all restaurant servers, and keeps table card server names visible at all zoom levels", async () => {
        localStorage.removeItem("owner_table_zoom_level");
        axios.get.mockImplementation((url) => {
            if (url.includes("/staff")) {
                return Promise.resolve({
                    data: {
                        users: [
                            { id: 201, name: "Anita", role: "WAITER", isActive: true },
                            { id: 202, name: "Vikram", role: "STAFF", isActive: true },
                            { id: 203, name: "Old Server", role: "WAITER", isActive: false },
                        ],
                    },
                });
            }
            if (url.includes("/tables")) {
                return Promise.resolve({
                    data: [
                        { id: 11, tableNo: "1", seats: 4, isOccupied: true, assignedWaiterId: 201, assignedWaiterName: "Anita" },
                        { id: 12, tableNo: "2", seats: 4, isOccupied: false, status: "AVAILABLE", assignedWaiterId: null },
                    ],
                });
            }
            if (url.includes("/notifications")) {
                return Promise.resolve({ data: { notifications: [], unreadCount: 0 } });
            }
            return Promise.resolve({ data: {} });
        });

        render(
            <MemoryRouter initialEntries={["/owner"]}>
                <OwnerLayout />
            </MemoryRouter>
        );

        const navBtn = await screen.findByTestId("navbar-server-assignments-btn");
        fireEvent.click(navBtn);

        await waitFor(() => {
            expect(screen.getByTestId("server-assignments-popover")).toBeInTheDocument();
            expect(screen.getByTestId("server-assignment-row-201")).toHaveTextContent("1");
            expect(screen.getByTestId("server-assignment-row-201")).toHaveTextContent("Assigned");
            expect(screen.getByTestId("server-assignment-row-202")).toHaveTextContent("Available");
            expect(screen.getByTestId("server-assignment-row-203")).toHaveTextContent("Inactive");
            expect(screen.getByTestId("unassigned-tables-summary")).toHaveTextContent("2");
        });

        // Verify table card server name remains visible at 100%, 80%, and 50% zoom
        const zoomOutBtn = screen.getByRole("button", { name: "Zoom Out" });
        expect(screen.getByTitle(/Assigned: Anita/i)).toBeVisible();
        fireEvent.click(zoomOutBtn); // 90%
        fireEvent.click(zoomOutBtn); // 80%
        expect(screen.getByTitle(/Assigned: Anita/i)).toBeVisible();
        fireEvent.click(zoomOutBtn); // 70%
        fireEvent.click(zoomOutBtn); // 60%
        fireEvent.click(zoomOutBtn); // 50%
        expect(screen.getByTitle(/Assigned: Anita/i)).toBeVisible();
    });
});
