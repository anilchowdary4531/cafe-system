import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import React from "react";
import { MemoryRouter } from "react-router-dom";
import Kitchen from "../pages/Kitchen";
import { api } from "../utils/apiClient";

vi.mock("../context/AuthContext", () => ({
    useAuth: () => ({
        user: { id: 10, role: "CHEF", designation: "Senior Chef", restaurantId: 1, restaurant: { id: 1, name: "Cafe King" } },
        logout: vi.fn(),
    }),
}));

vi.mock("../context/StaffSocketContext", () => ({
    useStaffSocket: () => ({ socket: null, connected: true, error: null }),
}));

vi.mock("../utils/apiClient", () => ({
    api: {
        get: vi.fn(),
        post: vi.fn(),
        put: vi.fn(),
    },
}));

vi.mock("../utils/toast", () => ({
    showToast: vi.fn(),
}));

vi.mock("../utils/soundPlayer", () => ({
    playNotificationSound: vi.fn(),
}));

const sampleChefs = [
    { chefId: 21, chefName: "Chef Aarav", designation: "Line Chef", assigned: 2, preparing: 1, ready: 1, capacity: 10 },
    { chefId: 22, chefName: "Chef Meera", designation: "Tandoor Chef", assigned: 1, preparing: 1, ready: 0, capacity: 10 },
];

const sampleKots = [
    {
        id: 100,
        kotNo: "KOT-100",
        orderId: 500,
        tableNo: "T1",
        status: "PRINT_FAILED",
        priority: "HIGH",
        stationId: 1,
        stationName: "Main Kitchen",
        createdAt: new Date().toISOString(),
        items: [
            { id: 1, itemName: "Paneer Tikka", qty: 1, status: "PENDING", assignedChefId: null },
            { id: 2, itemName: "Butter Naan", qty: 2, status: "PENDING", assignedChefId: null },
        ],
    },
];

function setupMocks({ kots = sampleKots, chefs = sampleChefs } = {}) {
    api.get.mockImplementation((url) => {
        if (url.includes("/stations")) return Promise.resolve({ data: { stations: [{ id: 1, name: "Main Kitchen" }] } });
        if (url.includes("/kots")) return Promise.resolve({ data: { kots } });
        if (url.includes("/kitchen/config")) return Promise.resolve({ data: { ok: true, mode: "DISPATCHER", scope: "ITEMS" } });
        if (url.includes("/kitchen/workload")) return Promise.resolve({ data: { ok: true, chefs } });
        if (url.includes("/kitchen/history")) return Promise.resolve({ data: { ok: true, items: [], groupedByDate: [], summary: { completedItems: 0 }, pagination: { page: 1, totalPages: 1, hasMore: false } } });
        if (url.includes("/notifications/unread-count")) return Promise.resolve({ data: { success: true, count: 0 } });
        return Promise.resolve({ data: {} });
    });
}

describe("Kitchen Page Controls Audit", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("counts PRINT_FAILED in New Orders KPI and shows 0/0 Capacity when no chefs exist", async () => {
        setupMocks({ chefs: [] });
        render(
            <MemoryRouter initialEntries={["/kitchen"]}>
                <Kitchen />
            </MemoryRouter>
        );

        expect(await screen.findByText("KOT-100")).toBeInTheDocument();
        expect(screen.getByText("0/0")).toBeInTheDocument();
        expect(screen.getByText("3 pending items")).toBeInTheDocument();
    });

    it("Select All, Bulk Dispatch error preserves selection, and individual Dispatch prevents duplicate clicks and prunes stale selection", async () => {
        setupMocks();
        render(
            <MemoryRouter initialEntries={["/kitchen"]}>
                <Kitchen />
            </MemoryRouter>
        );

        expect(await screen.findByText("KOT-100")).toBeInTheDocument();

        // Bulk Dispatch initially disabled
        const bulkBtn = screen.getByRole("button", { name: /BULK DISPATCH \(0\)/i });
        expect(bulkBtn).toBeDisabled();

        // Select All selects both items
        fireEvent.click(screen.getByRole("button", { name: /Select All/i }));
        expect(screen.getByRole("button", { name: /BULK DISPATCH \(2\)/i })).toBeDisabled();

        // Select target chef -> Bulk Dispatch enabled
        const chefSelect = screen.getByDisplayValue("Select Target Chef...");
        fireEvent.change(chefSelect, { target: { value: "21" } });
        const enabledBulkBtn = screen.getByRole("button", { name: /BULK DISPATCH \(2\)/i });
        expect(enabledBulkBtn).not.toBeDisabled();

        // Failed Bulk Dispatch must NOT clear selection or chef
        api.post.mockRejectedValueOnce(new Error("Network error"));
        fireEvent.click(enabledBulkBtn);
        await waitFor(() => {
            expect(api.post).toHaveBeenCalledWith("/owner/1/kitchen/items/bulk-assign", { itemIds: [1, 2], chefId: 21 });
        });
        expect(screen.getByRole("button", { name: /BULK DISPATCH \(2\)/i })).toBeInTheDocument();
        expect(chefSelect.value).toBe("21");

        // Individual Dispatch with in-flight lock prevents duplicate calls & prunes item 1 from selectedUnassignedItemIds
        let resolveAssign;
        api.post.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    resolveAssign = resolve;
                })
        );
        const dispatchBtns = screen.getAllByRole("button", { name: /^Dispatch$/i });
        fireEvent.click(dispatchBtns[0]);
        // Second click while in-flight is ignored because button is disabled
        fireEvent.click(dispatchBtns[0]);
        expect(api.post).toHaveBeenCalledTimes(2); // 1 bulk + 1 single

        // Resolve single assign & return updated kots with item 1 assigned
        setupMocks({
            kots: [
                {
                    ...sampleKots[0],
                    items: [
                        { id: 1, itemName: "Paneer Tikka", qty: 1, status: "PENDING", assignedChefId: 21, assignedChefName: "Chef Aarav" },
                        { id: 2, itemName: "Butter Naan", qty: 2, status: "PENDING", assignedChefId: null },
                    ],
                },
            ],
        });
        resolveAssign({ data: { ok: true, item: { id: 1, assignedChefName: "Chef Aarav" } } });

        await waitFor(() => {
            expect(screen.getByRole("button", { name: /BULK DISPATCH \(1\)/i })).toBeInTheDocument();
        });
    });

    it("renders KDS error banner with Retry button and re-fetches on click", async () => {
        api.get.mockImplementation((url) => {
            if (url.includes("/kots")) return Promise.reject({ response: { data: { message: "KDS unreachable" } } });
            return Promise.resolve({ data: { ok: true, chefs: [], stations: [], items: [], groupedByDate: [] } });
        });

        render(
            <MemoryRouter initialEntries={["/kitchen"]}>
                <Kitchen />
            </MemoryRouter>
        );

        const alert = await screen.findByRole("alert");
        expect(alert).toHaveTextContent("KDS unreachable");

        setupMocks();
        fireEvent.click(screen.getByRole("button", { name: /Retry/i }));
        expect(await screen.findByText("KOT-100")).toBeInTheDocument();
    });

    it("covers Select All, Deselect All, row checkbox toggle, chef change, bulk dispatch duplicate-click lock, and bulk dispatch success", async () => {
        setupMocks();
        render(
            <MemoryRouter initialEntries={["/kitchen"]}>
                <Kitchen />
            </MemoryRouter>
        );

        expect(await screen.findByText("KOT-100")).toBeInTheDocument();

        // 1. Click Select All -> all row checkboxes checked & count = 2
        fireEvent.click(screen.getByRole("button", { name: /Select All/i }));
        expect(screen.getByRole("button", { name: /BULK DISPATCH \(2\)/i })).toBeInTheDocument();
        screen.getAllByLabelText("Select Paneer Tikka").forEach((cb) => expect(cb).toBeChecked());
        screen.getAllByLabelText("Select Butter Naan").forEach((cb) => expect(cb).toBeChecked());

        // 2. Deselect All clears all checkboxes & count = 0
        fireEvent.click(screen.getByRole("button", { name: /Deselect All/i }));
        expect(screen.getByRole("button", { name: /BULK DISPATCH \(0\)/i })).toBeDisabled();
        screen.getAllByLabelText("Select Paneer Tikka").forEach((cb) => expect(cb).not.toBeChecked());

        // 3. Select All again, then uncheck one item -> count = 1
        fireEvent.click(screen.getByRole("button", { name: /Select All/i }));
        fireEvent.click(screen.getAllByLabelText("Select Paneer Tikka")[0]);
        expect(screen.getByRole("button", { name: /BULK DISPATCH \(1\)/i })).toBeDisabled();

        // 4. Select chef 21, then change to chef 22 -> dropdown retains selection
        const chefSelect = screen.getByDisplayValue("Select Target Chef...");
        fireEvent.change(chefSelect, { target: { value: "21" } });
        expect(chefSelect.value).toBe("21");
        fireEvent.change(chefSelect, { target: { value: "22" } });
        expect(chefSelect.value).toBe("22");

        const bulkBtn = screen.getByRole("button", { name: /BULK DISPATCH \(1\)/i });
        expect(bulkBtn).not.toBeDisabled();

        // 5. Bulk Dispatch duplicate-click prevention & success flow
        let resolveBulk;
        api.post.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    resolveBulk = resolve;
                })
        );
        fireEvent.click(bulkBtn);
        fireEvent.click(bulkBtn);
        expect(api.post).toHaveBeenCalledTimes(1);
        expect(api.post).toHaveBeenCalledWith("/owner/1/kitchen/items/bulk-assign", { itemIds: [2], chefId: 22 });

        setupMocks({
            kots: [
                {
                    ...sampleKots[0],
                    items: [
                        { id: 1, itemName: "Paneer Tikka", qty: 1, status: "PENDING", assignedChefId: null },
                        { id: 2, itemName: "Butter Naan", qty: 2, status: "PENDING", assignedChefId: 22, assignedChefName: "Chef Meera" },
                    ],
                },
            ],
        });
        resolveBulk({ data: { ok: true, count: 1 } });

        await waitFor(() => {
            expect(screen.getByRole("button", { name: /BULK DISPATCH \(0\)/i })).toBeDisabled();
        });
        expect(chefSelect.value).toBe("");
        expect(screen.getByText("1 items")).toBeInTheDocument();
    });
});
