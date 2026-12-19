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

    it("renders active servers with deduplicated table numbers, excludes inactive servers, and handles outside click & Escape", () => {
        const servers = [
            { id: 101, name: "Ramesh", role: "WAITER", isActive: true },
            { id: 102, name: "Suresh", role: "SERVER", isActive: true },
            { id: 103, name: "Kumar", role: "WAITER", isActive: true },
            { id: 104, name: "Inactive Sam", role: "WAITER", isActive: false },
        ];
        const tables = [
            { id: 1, tableNo: "1", isOccupied: true, assignedWaiterId: 101 },
            { id: 3, tableNo: "3", isOccupied: true, assignedWaiterId: 101 },
            { id: 2, tableNo: "2", isOccupied: true, assignedWaiterId: 102 },
            { id: 4, tableNo: "T1", isOccupied: true, assignedWaiterId: 102 },
            { id: 5, tableNo: "5", isOccupied: false, status: "AVAILABLE", assignedWaiterId: null },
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
        expect(screen.getByText("3 active servers")).toBeInTheDocument();

        // Active servers shown; inactive excluded
        expect(screen.getByText("Ramesh")).toBeInTheDocument();
        expect(screen.getByText("Table 1, Table 3")).toBeInTheDocument();
        expect(screen.getByText("Suresh")).toBeInTheDocument();
        expect(screen.getByText("T1, Table 2")).toBeInTheDocument();
        expect(screen.getByText("Kumar")).toBeInTheDocument();
        expect(screen.getByText("None")).toBeInTheDocument();
        expect(screen.queryByText("Inactive Sam")).not.toBeInTheDocument();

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

    it("integrates into OwnerLayout navbar and reflects live server-to-table assignments", async () => {
        axios.get.mockImplementation((url) => {
            if (url.includes("/staff")) {
                return Promise.resolve({
                    data: {
                        users: [
                            { id: 201, name: "Anita", role: "WAITER", isActive: true },
                            { id: 202, name: "Vikram", role: "WAITER", isActive: true },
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
            expect(screen.getByTestId("server-assignment-row-201")).toHaveTextContent("Table 1");
            expect(screen.getByTestId("server-assignment-row-201")).toHaveTextContent("Assigned");
            expect(screen.getByTestId("server-assignment-row-202")).toHaveTextContent("None");
            expect(screen.getByTestId("server-assignment-row-202")).toHaveTextContent("Unassigned");
        });
    });
});
