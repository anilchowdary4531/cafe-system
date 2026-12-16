import { describe, it, expect } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import KitchenServiceQueue from "../components/server/KitchenServiceQueue";

describe("KitchenServiceQueue — Table-Level Grouping", () => {
  it("1 & 3: Groups 3 separate orders (BH-1002, BH-1003, BH-1004) at Table A2 into ONE Table A2 card with 3 Active Orders and 3 items", () => {
    render(
      <KitchenServiceQueue
        activeTab="ALL"
        serviceQueueData={{
          readyItems: [],
          outForServiceItems: [],
          recentlyDeliveredItems: [],
          allItems: [
            {
              id: 4408,
              kotItemId: 4408,
              kotId: 2907,
              kotNo: "KOT-106",
              orderId: 9497,
              orderNo: "BH-202612100715-A2-1004",
              restaurantId: 5,
              tableId: 13,
              tableNo: "A2",
              itemName: "Latte",
              qty: 1,
              status: "PENDING",
              printStatus: "FAILED",
            },
            {
              id: 4407,
              kotItemId: 4407,
              kotId: 2906,
              kotNo: "KOT-105",
              orderId: 9496,
              orderNo: "BH-202612100712-A2-1003",
              restaurantId: 5,
              tableId: 13,
              tableNo: "A2",
              itemName: "Latte",
              qty: 1,
              status: "PENDING",
              printStatus: "FAILED",
            },
            {
              id: 4406,
              kotItemId: 4406,
              kotId: 2905,
              kotNo: "KOT-104",
              orderId: 9495,
              orderNo: "BH-202612100712-A2-1002",
              restaurantId: 5,
              tableId: 13,
              tableNo: "A2",
              itemName: "Latte",
              qty: 1,
              status: "PENDING",
              printStatus: "FAILED",
            },
          ],
        }}
      />
    );

    const cards = screen.getAllByTestId(/^service-queue-group-/);
    // Filter out count badges (service-queue-group-count-...)
    const tableCards = cards.filter((el) => !el.getAttribute("data-testid").startsWith("service-queue-group-count-"));
    expect(tableCards).toHaveLength(1);

    const groupA2 = screen.getByTestId("service-queue-group-5::tid-13");
    expect(within(groupA2).getByText("Table A2")).toBeInTheDocument();
    expect(within(groupA2).getByText("3 Active Orders")).toBeInTheDocument();
    expect(within(groupA2).getByText("3 items")).toBeInTheDocument();

    expect(within(groupA2).getByText("KOT-106")).toBeInTheDocument();
    expect(within(groupA2).getByText("Order #BH-202612100715-A2-1004")).toBeInTheDocument();
    expect(within(groupA2).getByText("KOT-105")).toBeInTheDocument();
    expect(within(groupA2).getByText("Order #BH-202612100712-A2-1003")).toBeInTheDocument();
    expect(within(groupA2).getByText("KOT-104")).toBeInTheDocument();
    expect(within(groupA2).getByText("Order #BH-202612100712-A2-1002")).toBeInTheDocument();
  });

  it("2: Renders TWO separate table cards for items from two different tables (A1 and A2)", () => {
    render(
      <KitchenServiceQueue
        activeTab="ALL"
        serviceQueueData={{
          readyItems: [],
          outForServiceItems: [],
          recentlyDeliveredItems: [],
          allItems: [
            {
              id: 1,
              kotItemId: 1,
              kotId: 10,
              kotNo: "KOT-101",
              orderId: 501,
              orderNo: "ORD-501",
              restaurantId: 5,
              tableId: 12,
              tableNo: "A1",
              itemName: "Espresso",
              qty: 1,
              status: "PENDING",
            },
            {
              id: 2,
              kotItemId: 2,
              kotId: 11,
              kotNo: "KOT-102",
              orderId: 502,
              orderNo: "ORD-502",
              restaurantId: 5,
              tableId: 13,
              tableNo: "A2",
              itemName: "Brownie",
              qty: 1,
              status: "READY",
            },
          ],
        }}
      />
    );

    const groupA1 = screen.getByTestId("service-queue-group-5::tid-12");
    const groupA2 = screen.getByTestId("service-queue-group-5::tid-13");
    expect(within(groupA1).getByText("Espresso")).toBeInTheDocument();
    expect(within(groupA1).queryByText("Brownie")).not.toBeInTheDocument();
    expect(within(groupA2).getByText("Brownie")).toBeInTheDocument();
    expect(within(groupA2).queryByText("Espresso")).not.toBeInTheDocument();
  });

  it("4 & 5: Supports partial delivery and moves delivered items to Recently Delivered", () => {
    const deliveredItem = {
      id: 201,
      kotItemId: 201,
      kotId: 30,
      kotNo: "KOT-201",
      orderId: 700,
      orderNo: "ORD-700",
      restaurantId: 5,
      tableId: 13,
      tableNo: "A2",
      itemName: "Espresso",
      qty: 1,
      status: "SERVED",
      deliveryStatus: "DELIVERED",
      deliveredByName: "Bean House Owner",
      deliveredAt: new Date().toISOString(),
      kot: { order: { status: "PARTIALLY_DELIVERED" } },
    };
    const pendingItem = {
      id: 202,
      kotItemId: 202,
      kotId: 30,
      kotNo: "KOT-201",
      orderId: 700,
      orderNo: "ORD-700",
      restaurantId: 5,
      tableId: 13,
      tableNo: "A2",
      itemName: "Latte",
      qty: 1,
      status: "PENDING",
      kot: { order: { status: "PARTIALLY_DELIVERED" } },
    };

    render(
      <KitchenServiceQueue
        serviceQueueData={{
          readyItems: [],
          outForServiceItems: [],
          recentlyDeliveredItems: [deliveredItem],
          allItems: [deliveredItem, pendingItem],
        }}
      />
    );

    expect(screen.getByTestId("service-queue-summary-counts").textContent).toContain("1 Active Order • 1 Active Kitchen Item • 1 Table");
    fireEvent.click(screen.getByTestId("service-queue-tab-delivered"));
    const deliveredGroup = screen.getByTestId("service-queue-group-5::tid-13");
    expect(within(deliveredGroup).getByText("Espresso")).toBeInTheDocument();
    expect(within(deliveredGroup).getByText(/Delivered by: Bean House Owner/i)).toBeInTheDocument();
  });

  it("6: Deduplicates duplicate item records after refresh or socket reconnection", () => {
    const item = {
      id: 901,
      kotItemId: 901,
      kotId: 40,
      kotNo: "KOT-40",
      orderId: 800,
      orderNo: "ORD-800",
      restaurantId: 5,
      tableId: 13,
      tableNo: "A2",
      itemName: "Latte",
      qty: 1,
      status: "READY",
    };

    render(
      <KitchenServiceQueue
        activeTab="READY"
        serviceQueueData={{
          readyItems: [item, { ...item }],
          outForServiceItems: [],
          recentlyDeliveredItems: [],
          allItems: [item, { ...item }],
        }}
      />
    );

    const group = screen.getByTestId("service-queue-group-5::tid-13");
    expect(within(group).getByText("1 item")).toBeInTheDocument();
    expect(within(group).getAllByText("Latte")).toHaveLength(1);
  });
});
