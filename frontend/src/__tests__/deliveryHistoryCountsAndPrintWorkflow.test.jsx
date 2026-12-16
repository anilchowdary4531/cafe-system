import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ServerHistoryView from "../components/ServerHistoryView";
import KitchenServiceQueue from "../components/server/KitchenServiceQueue";

const mockApiGet = vi.fn();
const mockApiPut = vi.fn();

vi.mock("../utils/apiClient", () => ({
  api: {
    get: (...args) => mockApiGet(...args),
    put: (...args) => mockApiPut(...args),
    post: vi.fn(),
  },
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 19, name: "Bean House Owner", role: "OWNER", restaurantId: 5 },
    token: "mock-token",
  }),
}));

vi.mock("../context/StaffSocketContext", () => ({
  useStaffSocket: () => ({
    socket: {
      on: vi.fn(),
      off: vi.fn(),
    },
    isConnected: true,
  }),
}));

describe("Delivery History, Counts & Print-Based Workflow UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("ServerHistoryView omits serverId filter and renders owner-delivered items with Delivered by and DELIVERED status", async () => {
    mockApiGet.mockResolvedValueOnce({
      data: {
        ok: true,
        items: [
          {
            id: 4399,
            kotId: 2902,
            kotNo: "KOT-103",
            orderId: 9492,
            orderNo: "BH-202611301545-A1-1001",
            tableNo: "A1",
            name: "Latte",
            quantity: 1,
            status: "SERVED",
            deliveryStatus: "DELIVERED",
            deliveredByName: "Bean House Owner",
            serverName: "Bean House Owner",
            servedTime: "08:07 AM",
            dateKey: "2026-12-12",
            dateHeading: "TODAY • December 12, 2026",
          },
        ],
        groupedByDate: [
          {
            dateKey: "2026-12-12",
            dateHeading: "TODAY • December 12, 2026",
            items: [
              {
                id: 4399,
                kotId: 2902,
                kotNo: "KOT-103",
                orderId: 9492,
                orderNo: "BH-202611301545-A1-1001",
                tableNo: "A1",
                name: "Latte",
                quantity: 1,
                status: "SERVED",
                deliveryStatus: "DELIVERED",
                deliveredByName: "Bean House Owner",
                serverName: "Bean House Owner",
                servedTime: "08:07 AM",
                dateKey: "2026-12-12",
                dateHeading: "TODAY • December 12, 2026",
              },
            ],
          },
        ],
        summary: {
          totalServedItems: 1,
          totalServedKots: 1,
          totalServedOrders: 1,
          totalServedTables: 1,
        },
        pagination: { page: 1, limit: 20, totalCount: 1, totalPages: 1, hasMore: false },
      },
    });

    render(
      <MemoryRouter>
        <ServerHistoryView />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Latte")).toBeInTheDocument();
    });

    // Must NOT send serverId so owner & server deliveries are all included
    expect(mockApiGet).toHaveBeenCalledWith(
      "/owner/5/server/history",
      expect.objectContaining({
        params: expect.not.objectContaining({ serverId: expect.anything() }),
      })
    );

    expect(screen.getByText("DELIVERED")).toBeInTheDocument();
    expect(screen.getByText(/Delivered by: Bean House Owner/i)).toBeInTheDocument();
    expect(screen.getByText(/Delivered 08:07 AM/i)).toBeInTheDocument();
    expect(screen.getByText(/Order #BH-202611301545-A1-1001/i)).toBeInTheDocument();
  });

  it("KitchenServiceQueue counts 3 separate orders x 1 item on 1 table as 3 Active Orders, 3 Active Kitchen Items, 1 Table", () => {
    render(
      <KitchenServiceQueue
        serviceQueueData={{
          readyItems: [],
          outForServiceItems: [],
          recentlyDeliveredItems: [{ id: 99, kotId: 9, orderId: 90, tableNo: "A2", itemName: "Espresso", status: "SERVED", deliveredAt: new Date().toISOString() }],
          allItems: [
            { id: 1, kotId: 1, orderId: 101, tableNo: "A2", itemName: "Latte", status: "PENDING" },
            { id: 2, kotId: 2, orderId: 102, tableNo: "A2", itemName: "Latte", status: "PENDING" },
            { id: 3, kotId: 3, orderId: 103, tableNo: "A2", itemName: "Latte", status: "PENDING" },
            { id: 99, kotId: 9, orderId: 90, tableNo: "A2", itemName: "Espresso", status: "SERVED" },
          ],
        }}
      />
    );

    expect(screen.getByTestId("service-queue-summary-counts").textContent).toContain("3 Active Orders • 3 Active Kitchen Items • 1 Table");
    expect(screen.getByTestId("service-queue-scope-note").textContent).toContain("All Kitchen Items (4) includes 3 active + 1 recently delivered");
    expect(screen.getByTestId("switch-to-all-kitchen-items-btn").textContent).toContain("View 3 Active Kitchen Items");
  });

  it("KitchenServiceQueue counts 1 order x 3 items on 1 table as 1 Active Order, 3 Active Kitchen Items, 1 Table", () => {
    render(
      <KitchenServiceQueue
        serviceQueueData={{
          readyItems: [],
          outForServiceItems: [],
          recentlyDeliveredItems: [],
          allItems: [
            { id: 1, kotId: 1, orderId: 200, tableNo: "A1", itemName: "Latte", status: "PENDING" },
            { id: 2, kotId: 1, orderId: 200, tableNo: "A1", itemName: "Espresso", status: "PREPARING" },
            { id: 3, kotId: 1, orderId: 200, tableNo: "A1", itemName: "Brownie", status: "PENDING" },
          ],
        }}
      />
    );

    expect(screen.getByTestId("service-queue-summary-counts").textContent).toContain("1 Active Order • 3 Active Kitchen Items • 1 Table");
  });
});
