import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import axios from "axios";
import AssignServerModal from "../components/AssignServerModal";
import TableOrderModal from "../components/TableOrderModal";

vi.mock("axios", () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
    },
}));

vi.mock("../utils/toast", () => ({
    showToast: vi.fn(),
}));

describe("Owner Panel Direct Table Ordering & Server Assignment", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe("AssignServerModal", () => {
        const staffList = [
            { id: 101, name: "Aarav", role: "WAITER", designation: "Server", isActive: true },
            { id: 102, name: "Meera", role: "WAITER", designation: "Server", isActive: true },
            { id: 103, name: "Vikram", role: "WAITER", designation: "Server", isActive: false },
            { id: 104, name: "Chef Raj", role: "CHEF", designation: "Chef", isActive: true },
        ];

        const tables = [
            { id: 1, tableNo: "1", section: "Main Floor", seats: 4, isOccupied: false, assignedWaiterId: null },
            { id: 2, tableNo: "2", section: "Main Floor", seats: 4, isOccupied: true, assignedWaiterId: 102, assignedWaiterName: "Meera" },
        ];

        it("renders server availability, workload, and disables inactive servers", async () => {
            const onAssign = vi.fn().mockResolvedValue(undefined);
            render(
                <AssignServerModal
                    isOpen={true}
                    onClose={vi.fn()}
                    table={tables[0]}
                    staffList={staffList}
                    tables={tables}
                    onAssign={onAssign}
                />
            );

            expect(screen.getByText("Assign Server to Table 1")).toBeInTheDocument();
            expect(screen.getByText("Aarav")).toBeInTheDocument();
            expect(screen.getByText("Available")).toBeInTheDocument();
            expect(screen.getByText("Meera")).toBeInTheDocument();
            expect(screen.getByText(/Assigned to T2/)).toBeInTheDocument();
            expect(screen.getByText("Vikram")).toBeInTheDocument();
            expect(screen.getByText("Unavailable (Inactive)")).toBeInTheDocument();

            // Chef should not be listed as a server
            expect(screen.queryByText("Chef Raj")).not.toBeInTheDocument();

            // Inactive server button is disabled
            const inactiveBtn = screen.getByTestId("server-option-103");
            expect(inactiveBtn).toBeDisabled();

            // Select Aarav and submit
            fireEvent.click(screen.getByTestId("server-option-101"));
            fireEvent.click(screen.getByRole("button", { name: "Assign Server" }));

            await waitFor(() => {
                expect(onAssign).toHaveBeenCalledWith(101, expect.objectContaining({ isReassignment: false }));
            });
        });

        it("requires explicit confirmation before overwriting an existing table assignment", async () => {
            const onAssign = vi.fn().mockResolvedValue(undefined);
            render(
                <AssignServerModal
                    isOpen={true}
                    onClose={vi.fn()}
                    table={tables[1]}
                    staffList={staffList}
                    tables={tables}
                    onAssign={onAssign}
                />
            );

            // Select Aarav to replace Meera on Table 2
            fireEvent.click(screen.getByTestId("server-option-101"));

            const submitBtn = screen.getByRole("button", { name: "Confirm Reassignment" });
            expect(submitBtn).toBeDisabled();

            // Check confirmation checkbox
            const checkbox = screen.getByRole("checkbox");
            fireEvent.click(checkbox);
            expect(submitBtn).not.toBeDisabled();

            fireEvent.click(submitBtn);
            await waitFor(() => {
                expect(onAssign).toHaveBeenCalledWith(
                    101,
                    expect.objectContaining({ isReassignment: true, previousWaiterId: 102 })
                );
            });
        });
    });

    describe("TableOrderModal", () => {
        const menuItems = [
            { id: 11, name: "Latte", category: "Coffee", price: 180, isAvailable: true },
            { id: 12, name: "Espresso", category: "Coffee", price: 120, isAvailable: true },
            { id: 13, name: "Sold Out Muffin", category: "Bakery", price: 90, isAvailable: false },
        ];

        it("loads menu, builds cart with Latte and Espresso, and submits KOT preserving occupied session", async () => {
            axios.get.mockResolvedValueOnce({ data: menuItems });
            axios.post.mockResolvedValueOnce({ data: { success: true, order: { id: 9001, orderNo: "ORD-9001" } } });

            const onOrderSuccess = vi.fn();
            const onClose = vi.fn();
            const occupiedTable = {
                id: 5,
                tableNo: "5",
                section: "Patio",
                seats: 4,
                isOccupied: true,
                assignedWaiterId: 101,
                assignedWaiterName: "Aarav",
                activeSession: { id: 777, waiterId: 101, waiterName: "Aarav" },
                activeOrders: [{ id: 800, orderNo: "ORD-800", status: "PREPARING", total: 200 }],
            };

            render(
                <TableOrderModal
                    isOpen={true}
                    onClose={onClose}
                    table={occupiedTable}
                    restaurantId={1}
                    onOrderSuccess={onOrderSuccess}
                />
            );

            await waitFor(() => {
                expect(screen.getByText("Latte")).toBeInTheDocument();
                expect(screen.getByText("Espresso")).toBeInTheDocument();
            });

            // Unavailable item is disabled
            expect(screen.getByText("Sold Out Muffin").closest("button")).toBeDisabled();

            // Add Latte and Espresso
            fireEvent.click(screen.getByText("Latte").closest("button"));
            fireEvent.click(screen.getByText("Espresso").closest("button"));
            fireEvent.click(screen.getByLabelText("Increase Latte quantity"));

            // Subtotal = 180 * 2 + 120 = 480.00
            expect(screen.getByText("₹480.00")).toBeInTheDocument();

            // Submit KOT
            fireEvent.click(screen.getByRole("button", { name: "Send KOT to Kitchen" }));

            await waitFor(() => {
                expect(axios.post).toHaveBeenCalledTimes(1);
            });

            const [, payload] = axios.post.mock.calls[0];
            expect(payload).toMatchObject({
                tableId: 5,
                tableNo: "5",
                tableSessionId: 777,
                waiterId: 101,
                waiterName: "Aarav",
                orderSource: "POS",
                fulfillment: "DINEIN",
                items: [
                    { menuItemId: 11, qty: 2, notes: null },
                    { menuItemId: 12, qty: 1, notes: null },
                ],
            });
            expect(payload.clientOperationId).toBeTruthy();
            expect(onOrderSuccess).toHaveBeenCalled();
            expect(onClose).toHaveBeenCalled();
        });

        it("preserves cart and reuses idempotency key on failed submission", async () => {
            axios.get.mockResolvedValueOnce({ data: menuItems });
            axios.post.mockRejectedValueOnce({ response: { data: { message: "Network timeout" } } });

            render(
                <TableOrderModal
                    isOpen={true}
                    onClose={vi.fn()}
                    table={{ id: 1, tableNo: "1", section: "Main Floor", seats: 4 }}
                    restaurantId={1}
                />
            );

            await waitFor(() => expect(screen.getByText("Latte")).toBeInTheDocument());
            fireEvent.click(screen.getByText("Latte").closest("button"));

            fireEvent.click(screen.getByRole("button", { name: "Send KOT to Kitchen" }));
            await waitFor(() => {
                expect(screen.getByText("Network timeout")).toBeInTheDocument();
            });

            const firstOpId = axios.post.mock.calls[0][1].clientOperationId;
            expect(screen.getAllByText("₹180.00").length).toBeGreaterThan(0);

            // Retry same order
            axios.post.mockResolvedValueOnce({ data: { success: true, order: { id: 9002 } } });
            fireEvent.click(screen.getByRole("button", { name: "Send KOT to Kitchen" }));

            await waitFor(() => expect(axios.post).toHaveBeenCalledTimes(2));
            expect(axios.post.mock.calls[1][1].clientOperationId).toBe(firstOpId);
        });

        it("renders individual active order cards with items, totals, and cancels only the selected order", async () => {
            axios.get.mockResolvedValueOnce({ data: menuItems });
            axios.post.mockResolvedValueOnce({
                data: {
                    success: true,
                    order: {
                        id: 1305,
                        orderNo: "CK-202612180313-3-1305",
                        status: "CANCELLED",
                        cancellationReason: "Customer changed order",
                    },
                },
            });

            const onOrderCancelled = vi.fn();
            const tableWithTwoOrders = {
                id: 3,
                tableNo: "3",
                section: "Main Floor",
                seats: 4,
                isOccupied: true,
                assignedWaiterId: 101,
                assignedWaiterName: "Aarav",
                activeOrders: [
                    {
                        id: 1305,
                        orderNo: "CK-202612180313-3-1305",
                        status: "PREPARING",
                        paymentStatus: "PENDING",
                        total: 294,
                        items: [
                            { id: 1, itemName: "Vankaya Baji", qty: 1 },
                            { id: 2, itemName: "Gold Flake King's Blue (10 pcs)", qty: 1 },
                        ],
                    },
                    {
                        id: 1306,
                        orderNo: "CK-202612180313-3-1306",
                        status: "PLACED",
                        paymentStatus: "PENDING",
                        total: 513.45,
                        items: [
                            { id: 3, itemName: "Marlboro Advance Compact (10 pcs)", qty: 1 },
                            { id: 4, itemName: "Gold Flake King's Blue (10 pcs)", qty: 1 },
                            { id: 5, itemName: "Gold Flake Filter (10 pcs)", qty: 1 },
                        ],
                    },
                ],
            };

            render(
                <TableOrderModal
                    isOpen={true}
                    onClose={vi.fn()}
                    table={tableWithTwoOrders}
                    restaurantId={1}
                    onOrderCancelled={onOrderCancelled}
                />
            );

            await waitFor(() => expect(screen.getByText("Latte")).toBeInTheDocument());

            // Both individual order cards, IDs, statuses, items, and totals are visible
            expect(screen.getByText("#CK-202612180313-3-1305")).toBeInTheDocument();
            expect(screen.getByText("#CK-202612180313-3-1306")).toBeInTheDocument();
            expect(screen.getByText("PREPARING")).toBeInTheDocument();
            expect(screen.getByText("PLACED")).toBeInTheDocument();
            expect(screen.getByText("1× Vankaya Baji")).toBeInTheDocument();
            expect(screen.getByText("1× Marlboro Advance Compact (10 pcs)")).toBeInTheDocument();
            expect(screen.getByText("₹294.00")).toBeInTheDocument();
            expect(screen.getByText("₹513.45")).toBeInTheDocument();
            // Combined active orders subtotal (294 + 513.45 = 807.45) appears in header and footer
            expect(screen.getAllByText("₹807.45").length).toBeGreaterThanOrEqual(2);

            // Cancel Order 1 only
            fireEvent.click(screen.getByRole("button", { name: "Cancel Order #CK-202612180313-3-1305" }));

            // Confirmation dialog opens with kitchen preparation warning
            expect(screen.getByText(/Kitchen preparation has already started \(PREPARING\)/i)).toBeInTheDocument();
            fireEvent.click(screen.getByRole("button", { name: "Customer changed order" }));
            fireEvent.click(screen.getByRole("button", { name: "Confirm Cancellation" }));

            await waitFor(() => {
                expect(axios.post).toHaveBeenCalledWith(
                    expect.stringContaining("/owner/1/orders/1305/cancel"),
                    { reason: "Customer changed order" }
                );
            });

            expect(onOrderCancelled).toHaveBeenCalledTimes(1);
            // Order 2 remains untouched in Active Placed Order(s), while Order 1 moves to Cancelled Order(s)
            expect(screen.getByTestId("active-order-card-1306")).toBeInTheDocument();
            expect(screen.queryByTestId("active-order-card-1305")).not.toBeInTheDocument();
            expect(screen.getByText("Cancelled Order(s)")).toBeInTheDocument();
        });

        it("hides Cancel Order button for PAID orders", async () => {
            axios.get.mockResolvedValueOnce({ data: menuItems });

            render(
                <TableOrderModal
                    isOpen={true}
                    onClose={vi.fn()}
                    table={{
                        id: 3,
                        tableNo: "3",
                        section: "Main Floor",
                        seats: 4,
                        activeOrders: [
                            {
                                id: 1400,
                                orderNo: "CK-PAID-1400",
                                status: "DELIVERED",
                                paymentStatus: "PAID",
                                total: 180,
                                items: [{ id: 1, itemName: "Latte", qty: 1 }],
                            },
                        ],
                    }}
                    restaurantId={1}
                />
            );

            await waitFor(() => expect(screen.getByText("#CK-PAID-1400")).toBeInTheDocument());
            expect(screen.queryByRole("button", { name: /Cancel Order/i })).not.toBeInTheDocument();
        });
    });
});
