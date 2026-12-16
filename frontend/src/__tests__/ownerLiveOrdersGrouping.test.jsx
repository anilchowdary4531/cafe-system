import { describe, it, expect } from "vitest";
import { groupLiveOrdersByTable } from "../utils/liveOrderGrouping";

describe("Owner Panel Live Orders — Table Grouping", () => {
  const sampleOrders = [
    {
      id: 9497,
      orderNo: "BH-202612100715-A2-1004",
      restaurantId: 5,
      tableId: 2,
      tableNo: "A2",
      status: "READY",
      paymentStatus: "PAID",
      total: 170,
      createdAt: "2026-12-10T01:45:31.572Z",
      items: [{ id: 1, itemName: "Latte", qty: 1, total: 170 }],
    },
    {
      id: 9496,
      orderNo: "BH-202612100712-A2-1003",
      restaurantId: 5,
      tableId: 2,
      tableNo: "A2",
      status: "PREPARING",
      paymentStatus: "PENDING",
      total: 170,
      createdAt: "2026-12-10T01:42:25.603Z",
      items: [{ id: 2, itemName: "Latte", qty: 1, total: 170 }],
    },
    {
      id: 9495,
      orderNo: "BH-202612100712-A2-1002",
      restaurantId: 5,
      tableId: 2,
      tableNo: "A2",
      status: "DELIVERED",
      paymentStatus: "PAID",
      total: 170,
      createdAt: "2026-12-10T01:42:15.801Z",
      items: [{ id: 3, itemName: "Latte", qty: 1, total: 170 }],
    },
  ];

  it("groups three separate orders for Table A2 into one group while preserving individual order records", () => {
    const groups = groupLiveOrdersByTable(sampleOrders, { fallbackRestaurantId: 5 });
    expect(groups).toHaveLength(1);

    const a2 = groups[0];
    expect(a2.label).toBe("Table A2");
    expect(a2.orderCount).toBe(3);
    expect(a2.totalItemCount).toBe(3);
    expect(a2.combinedTotal).toBe(510);
    expect(a2.status).toBe("PARTIALLY_DELIVERED");
    expect(a2.orders.map((o) => o.id)).toEqual([9497, 9496, 9495]);
  });

  it("updates existing Table A2 group when a new order arrives and keeps Table A3 separate", () => {
    const updatedOrders = [
      ...sampleOrders,
      {
        id: 9498,
        orderNo: "BH-1005",
        restaurantId: 5,
        tableId: 2,
        tableNo: "A2",
        status: "PLACED",
        total: 170,
        createdAt: "2026-12-10T01:46:00.000Z",
        items: [{ id: 4, itemName: "Latte", qty: 1, total: 170 }],
      },
      {
        id: 9499,
        orderNo: "BH-1006",
        restaurantId: 5,
        tableId: 3,
        tableNo: "A3",
        status: "PREPARING",
        total: 250,
        createdAt: "2026-12-10T01:46:10.000Z",
        items: [{ id: 5, itemName: "Pasta", qty: 2, total: 250 }],
      },
    ];

    const groups = groupLiveOrdersByTable(updatedOrders, { fallbackRestaurantId: 5 });
    expect(groups).toHaveLength(2);

    const a3 = groups.find((g) => g.tableNo === "A3");
    const a2 = groups.find((g) => g.tableNo === "A2");
    expect(a2.orderCount).toBe(4);
    expect(a2.totalItemCount).toBe(4);
    expect(a2.combinedTotal).toBe(680);
    expect(a3.orderCount).toBe(1);
    expect(a3.totalItemCount).toBe(2);
    expect(a3.combinedTotal).toBe(250);
  });

  it("never groups different restaurants together and keeps takeaway/delivery orders separate", () => {
    const mixed = [
      { id: 1, restaurantId: 5, tableId: 2, tableNo: "A2", total: 100, items: [{ qty: 1 }] },
      { id: 2, restaurantId: 6, tableId: 2, tableNo: "A2", total: 200, items: [{ qty: 1 }] },
      { id: 3, restaurantId: 5, orderSource: "PICKUP", tableNo: null, total: 150, items: [{ qty: 1 }] },
      { id: 4, restaurantId: 5, orderSource: "DELIVERY", tableNo: null, total: 300, items: [{ qty: 2 }] },
    ];

    const groups = groupLiveOrdersByTable(mixed);
    expect(groups).toHaveLength(4);
    expect(groups.some((g) => g.label === "Takeaway Order")).toBe(true);
    expect(groups.some((g) => g.label === "Delivery Order")).toBe(true);
  });
});
