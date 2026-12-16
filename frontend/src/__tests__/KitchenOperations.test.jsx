import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OwnerKitchenLive from "../pages/admin/OwnerKitchenLive";
import { api } from "../utils/apiClient";

vi.mock("../utils/apiClient", () => ({
    api: {
        get: vi.fn().mockImplementation((url) => {
            if (url.includes("/orders/live")) {
                return Promise.resolve({
                    data: {
                        orders: [
                            {
                                id: 1025,
                                orderNo: "ORD-1025",
                                tableNo: "12",
                                customerName: "Rahul",
                                status: "PREPARING",
                                total: 450,
                                items: [{ itemName: "Cold Coffee", qty: 2, total: 240 }],
                                kots: [{ kotNo: "KOT-1025" }],
                            },
                        ],
                    },
                });
            }
            if (url.includes("/kots")) {
                return Promise.resolve({
                    data: {
                        kots: [
                            {
                                id: 1025,
                                kotNo: "KOT-1025",
                                orderId: 1025,
                                status: "PREPARING",
                                createdBy: "Ramesh",
                                createdAt: new Date().toISOString(),
                                order: { orderNo: "ORD-1025", tableNo: "12" },
                                items: [{ itemName: "Cold Coffee", qty: 2 }],
                            },
                        ],
                    },
                });
            }
            if (url.includes("/stations")) {
                return Promise.resolve({ data: { stations: [{ id: 1, name: "Main Kitchen" }] } });
            }
            if (url.includes("/printers")) {
                return Promise.resolve({
                    data: {
                        printers: [{ id: 1, name: "Kitchen Printer 01", isActive: true, interfaceType: "ESC/POS Network" }],
                    },
                });
            }
            if (url.includes("/kitchen/config")) {
                return Promise.resolve({
                    data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", handsFreeMode: false, defaultPrepMinutes: 15 },
                });
            }
            return Promise.resolve({ data: [] });
        }),
        post: vi.fn().mockResolvedValue({ data: { success: true } }),
        put: vi.fn().mockResolvedValue({ data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", handsFreeMode: true, defaultPrepMinutes: 15 } }),
    },
}));

vi.mock("../context/AuthContext", () => ({
    useAuth: () => ({
        user: { restaurantId: 1, role: "OWNER" },
    }),
}));

vi.mock("../context/StaffSocketContext.jsx", () => ({
    useStaffSocket: () => ({
        socket: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
        connected: true,
    }),
}));

describe("Unified Kitchen Operations Page", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("renders page header and main navigation tabs", async () => {
        render(
            <MemoryRouter initialEntries={["/owner/kitchen"]}>
                <OwnerKitchenLive />
            </MemoryRouter>
        );

        expect(screen.getByText(/Kitchen Operations/i)).toBeInTheDocument();
        expect(screen.getByText(/Overview/i)).toBeInTheDocument();
        expect(screen.getByText(/Live KOTs/i)).toBeInTheDocument();
        expect(screen.getByText(/KOT Audit Trail/i)).toBeInTheDocument();
        expect(screen.getByText(/Hardware & Print Logs/i)).toBeInTheDocument();
    });

    it("switches tabs when clicked", async () => {
        render(
            <MemoryRouter initialEntries={["/owner/kitchen"]}>
                <OwnerKitchenLive />
            </MemoryRouter>
        );

        fireEvent.click(screen.getByText(/Live KOTs/i));
        expect(screen.getByPlaceholderText(/Search order #, table, customer, or KOT #.../i)).toBeInTheDocument();

        fireEvent.click(screen.getByText(/KOT Audit Trail/i));
        expect(screen.getByPlaceholderText(/Search KOT #, Order #, Table, or Item.../i)).toBeInTheDocument();

        fireEvent.click(screen.getByText(/Hardware & Print Logs/i));
        expect(screen.getByText(/Registered Hardware Devices/i)).toBeInTheDocument();
    });

    it("does not render Quick Status Mode or Hands-Free Mode on Overview and renders Print-Based Order Serving Mode toggle", async () => {
        render(
            <MemoryRouter initialEntries={["/owner/kitchen?tab=overview"]}>
                <OwnerKitchenLive />
            </MemoryRouter>
        );

        const printToggle = await screen.findByTestId("print-serving-mode-toggle");
        expect(printToggle).toBeInTheDocument();
        expect(screen.queryByTestId("hands-free-mode-toggle")).not.toBeInTheDocument();
        expect(screen.queryByText(/Hands-Free Mode/i)).not.toBeInTheDocument();
        expect(screen.queryByTestId("quick-status-mode-toggle")).not.toBeInTheDocument();
        expect(screen.queryByText(/Quick Status Mode/i)).not.toBeInTheDocument();
    });

    it("transitions an order PLACED -> PREPARING -> READY via backend API and moves columns without changing status on mode toggle", async () => {
        const placedOrder = {
            id: 2001,
            orderNo: "ORD-2001",
            tableNo: "T5",
            customerName: "Asha",
            status: "PLACED",
            total: 320,
            items: [{ itemName: "Masala Dosa", qty: 2, total: 320 }],
            kots: [{ kotNo: "KOT-2001" }],
        };

        api.get.mockImplementation((url) => {
            if (url.includes("/orders/live")) {
                return Promise.resolve({ data: { orders: [placedOrder] } });
            }
            if (url.includes("/kots")) {
                return Promise.resolve({ data: { kots: [] } });
            }
            if (url.includes("/stations")) {
                return Promise.resolve({ data: { stations: [{ id: 1, name: "Main Kitchen" }] } });
            }
            if (url.includes("/printers")) {
                return Promise.resolve({ data: { printers: [] } });
            }
            if (url.includes("/kitchen/config")) {
                return Promise.resolve({
                    data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", handsFreeMode: false, defaultPrepMinutes: 15 },
                });
            }
            return Promise.resolve({ data: [] });
        });

        render(
            <MemoryRouter initialEntries={["/owner/kitchen?tab=overview"]}>
                <OwnerKitchenLive />
            </MemoryRouter>
        );

        // Enable Print-Based Serving Mode on Overview -> must NOT change order status
        const toggle = await screen.findByTestId("print-serving-mode-toggle");
        api.put.mockResolvedValueOnce({
            data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", printServingMode: true, defaultPrepMinutes: 15 },
        });
        fireEvent.click(toggle);
        await waitFor(() => {
            expect(toggle).toHaveAttribute("aria-checked", "true");
        });
        expect(api.put).not.toHaveBeenCalledWith(expect.stringContaining("/orders/"), expect.anything());

        fireEvent.click(screen.getByText(/Live KOTs/i));
        expect(await screen.findByText("ORD-2001")).toBeInTheDocument();

        // Order is in PLACED and shows "Start Preparing"
        const startBtn = screen.getByRole("button", { name: /Start Preparing/i });
        expect(screen.getByText("PLACED (1)")).toBeInTheDocument();
        expect(screen.getByText("PREPARING (0)")).toBeInTheDocument();

        // Click "Start Preparing" -> calls PUT /owner/1/orders/2001/status with { status: "PREPARING" }
        const preparingOrder = { ...placedOrder, status: "PREPARING" };
        api.put.mockResolvedValueOnce({ data: { message: "Order status updated", order: preparingOrder } });

        fireEvent.click(startBtn);

        await waitFor(() => {
            expect(api.put).toHaveBeenCalledWith("/owner/1/orders/2001/status", { status: "PREPARING" });
        });

        // Order moves to PREPARING column and button becomes "Mark Ready"
        expect(await screen.findByRole("button", { name: /Mark Ready/i })).toBeInTheDocument();
        expect(screen.getByText("PLACED (0)")).toBeInTheDocument();
        expect(screen.getByText("PREPARING (1)")).toBeInTheDocument();

        // Click "Mark Ready" -> calls PUT /owner/1/orders/2001/status with { status: "READY" }
        const readyOrder = { ...placedOrder, status: "READY" };
        api.put.mockResolvedValueOnce({ data: { message: "Order status updated", order: readyOrder } });

        fireEvent.click(screen.getByRole("button", { name: /Mark Ready/i }));

        await waitFor(() => {
            expect(api.put).toHaveBeenCalledWith("/owner/1/orders/2001/status", { status: "READY" });
        });

        expect(await screen.findByRole("button", { name: /Mark Delivered/i })).toBeInTheDocument();
        expect(screen.getByText("PREPARING (0)")).toBeInTheDocument();
        expect(screen.getByText("READY (1)")).toBeInTheDocument();
    });

    it("prevents duplicate clicks and keeps previous status when order status API fails", async () => {
        const placedOrder = {
            id: 2002,
            orderNo: "ORD-2002",
            tableNo: "T6",
            customerName: "Vikram",
            status: "PLACED",
            total: 180,
            items: [{ itemName: "Filter Coffee", qty: 1, total: 180 }],
            kots: [{ kotNo: "KOT-2002" }],
        };

        api.get.mockImplementation((url) => {
            if (url.includes("/orders/live")) {
                return Promise.resolve({ data: { orders: [placedOrder] } });
            }
            if (url.includes("/kitchen/config")) {
                return Promise.resolve({
                    data: { ok: true, mode: "DISPATCHER", scope: "ITEMS", handsFreeMode: false, defaultPrepMinutes: 15 },
                });
            }
            return Promise.resolve({ data: { kots: [], stations: [], printers: [] } });
        });

        let rejectPut;
        api.put.mockImplementationOnce(
            () =>
                new Promise((_, reject) => {
                    rejectPut = reject;
                })
        );

        render(
            <MemoryRouter initialEntries={["/owner/kitchen?tab=live"]}>
                <OwnerKitchenLive />
            </MemoryRouter>
        );

        expect(await screen.findByText("ORD-2002")).toBeInTheDocument();
        const startBtn = screen.getByRole("button", { name: /Start Preparing/i });

        // Rapid double click
        fireEvent.click(startBtn);
        fireEvent.click(startBtn);

        expect(api.put).toHaveBeenCalledTimes(1);
        expect(startBtn).toBeDisabled();

        // Reject API call -> order must remain in PLACED
        rejectPut({ response: { data: { message: "Backend status error" } } });

        expect(await screen.findByText("Backend status error")).toBeInTheDocument();
        expect(screen.getByText("PLACED (1)")).toBeInTheDocument();
        expect(screen.getByText("PREPARING (0)")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Start Preparing/i })).not.toBeDisabled();
    });
});
