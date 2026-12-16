import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi, beforeEach } from "vitest";
import axios from "axios";
import OwnerTables from "../pages/admin/OwnerTables";

vi.mock("axios", () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
        put: vi.fn(),
        delete: vi.fn(),
    },
}));

vi.mock("../components/OwnerMenuButton", () => ({
    default: () => <button data-testid="owner-menu-button">Menu</button>,
}));

vi.mock("../context/StaffSocketContext", () => ({
    useStaffSocket: () => ({ socket: null }),
}));

vi.mock("../context/CanonicalTablesContext", () => ({
    useCanonicalTables: () => ({
        tables: [],
        refreshTables: vi.fn(),
    }),
}));

vi.mock("../utils/offline/offlineDb", () => ({
    cacheTablesOffline: vi.fn(),
    getOfflineTables: vi.fn().mockResolvedValue(null),
    getPendingOfflineOperations: vi.fn().mockResolvedValue([]),
}));

vi.mock("../utils/toast", () => ({
    showToast: vi.fn(),
}));

describe("OwnerTables — 90-Minute Occupancy Alert UI", () => {
    const now = Date.now();
    const opened45MinAgo = new Date(now - 45 * 60 * 1000).toISOString();
    const opened95MinAgo = new Date(now - 95 * 60 * 1000).toISOString();

    const makeMockResponses = ({ t3AcknowledgedAt = null, t3Active = true } = {}) => {
        const tables = [
            {
                id: 1,
                tableNo: "T1",
                seats: 4,
                section: "Main Floor",
                isActive: true,
                isOccupied: true,
                status: "OCCUPIED",
                occupiedSince: opened45MinAgo,
                activeOrders: [],
            },
            {
                id: 3,
                tableNo: "T3",
                seats: 4,
                section: "Main Floor",
                isActive: t3Active,
                isOccupied: t3Active,
                status: t3Active ? "OCCUPIED" : "AVAILABLE",
                occupiedSince: t3Active ? opened95MinAgo : null,
                occupancyAlertAcknowledgedAt: t3AcknowledgedAt,
                activeOrders: [],
            },
        ];

        const sessions = [
            {
                id: 101,
                tableId: 1,
                tableNo: "T1",
                status: "OPEN",
                guestCount: 2,
                total: 300,
                openedAt: opened45MinAgo,
                occupancyAlertTriggeredAt: null,
                occupancyAlertAcknowledgedAt: null,
            },
            ...(t3Active
                ? [
                      {
                          id: 103,
                          tableId: 3,
                          tableNo: "T3",
                          status: "OPEN",
                          guestCount: 4,
                          total: 850,
                          openedAt: opened95MinAgo,
                          occupancyAlertTriggeredAt: new Date(now - 5 * 60 * 1000).toISOString(),
                          occupancyAlertAcknowledgedAt: t3AcknowledgedAt,
                      },
                  ]
                : []),
        ];

        axios.get.mockImplementation((url) => {
            if (url.includes("/tables/sessions/active")) {
                return Promise.resolve({ data: { success: true, sessions } });
            }
            if (url.includes("/tables")) {
                return Promise.resolve({ data: tables });
            }
            if (url.includes("/reservations")) {
                return Promise.resolve({ data: { reservations: [] } });
            }
            if (url.includes("/staff")) {
                return Promise.resolve({ data: [] });
            }
            return Promise.resolve({ data: [] });
        });
    };

    beforeEach(() => {
        vi.clearAllMocks();
        localStorage.setItem("user", JSON.stringify({ id: 1, role: "OWNER", restaurantId: 1 }));
        localStorage.setItem("token", "test-token");
    });

    it("1. Shows LONG OCCUPANCY badge and Acknowledge button only for tables >= 90 min, and clears warning on Acknowledge while keeping table occupied", async () => {
        makeMockResponses();
        axios.post.mockResolvedValueOnce({
            data: {
                success: true,
                occupancyAlertAcknowledgedAt: new Date().toISOString(),
            },
        });

        render(
            <MemoryRouter>
                <OwnerTables />
            </MemoryRouter>
        );

        // T1 (< 90 min) has no alert; T3 (95 min) shows LONG OCCUPANCY badge and 1 hr 35 min
        expect(await screen.findByTestId("long-occupancy-badge-3")).toBeInTheDocument();
        expect(screen.queryByTestId("long-occupancy-badge-1")).not.toBeInTheDocument();
        expect(screen.getAllByText("1 hr 35 min").length).toBeGreaterThan(0);

        const ackBtn = screen.getByRole("button", { name: "Acknowledge" });
        fireEvent.click(ackBtn);

        await waitFor(() => {
            expect(axios.post).toHaveBeenCalledWith(
                expect.stringContaining("/owner/1/tables/3/occupancy-alert/acknowledge"),
                { sessionId: 103 },
                expect.any(Object)
            );
        });

        // Red warning clears, but table remains Running/Occupied with elapsed timer visible
        await waitFor(() => {
            expect(screen.queryByTestId("long-occupancy-badge-3")).not.toBeInTheDocument();
        });
        expect(screen.getAllByText("1 hr 35 min").length).toBeGreaterThan(0);
        expect(screen.getAllByText("Running").length).toBe(2);
    });

    it("2. Free Table from occupancy alert requires confirmation and marks table Available", async () => {
        makeMockResponses();
        const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
        axios.post.mockResolvedValueOnce({ data: { success: true } });

        render(
            <MemoryRouter>
                <OwnerTables />
            </MemoryRouter>
        );

        expect(await screen.findByTestId("long-occupancy-badge-3")).toBeInTheDocument();

        // Update mock for post-clear reload
        makeMockResponses({ t3Active: false });

        const freeBtn = screen.getByRole("button", { name: "Free Table" });
        fireEvent.click(freeBtn);

        expect(confirmSpy).toHaveBeenCalled();
        await waitFor(() => {
            expect(axios.post).toHaveBeenCalledWith(
                expect.stringContaining("/owner/1/tables/3/clear"),
                expect.objectContaining({ force: false })
            );
        });

        await waitFor(() => {
            expect(screen.queryByTestId("long-occupancy-badge-3")).not.toBeInTheDocument();
            expect(screen.getAllByText("Available").length).toBeGreaterThan(0);
        });

        confirmSpy.mockRestore();
    });
});
