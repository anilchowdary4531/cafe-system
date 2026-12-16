import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import KitchenServiceQueue from "../components/server/KitchenServiceQueue";
import { buildKitchenSlipMarkup } from "../utils/receiptPrinter";

describe("Print-Based Order Serving Mode — Slip Markup & Server Queue Grouping", () => {
  it("builds a compact kitchen order slip with restaurant, order, table, items, instructions, and prep status", () => {
    const markup = buildKitchenSlipMarkup({
      restaurantName: "Bean House",
      kot: {
        id: 55,
        kotNo: "KOT-55",
        tableNo: "A1",
        createdAt: "2026-12-09T10:00:00.000Z",
        notes: "Serve hot",
        items: [
          { itemName: "Chicken Biryani", qty: 2, status: "READY", notes: "Less spicy" },
          { itemName: "Butter Naan", qty: 3, status: "PREPARING" },
        ],
      },
      order: { orderNo: "ORD-102", tableNo: "A1" },
    });

    expect(markup).toContain("Bean House");
    expect(markup).toContain("#ORD-102");
    expect(markup).toContain("A1");
    expect(markup).toContain("2x Chicken Biryani");
    expect(markup).toContain("Less spicy");
    expect(markup).toContain("READY");
    expect(markup).toContain("3x Butter Naan");
    expect(markup).toContain("PREPARING");
    expect(markup).toContain("Serve hot");
  });

  it("groups ready items by order and table in KitchenServiceQueue and supports per-item Mark Served", () => {
    const onMarkServed = vi.fn();
    render(
      <KitchenServiceQueue
        serviceQueueData={{
          readyItems: [
            { id: 1, kotItemId: 1, orderId: 102, orderNo: "102", tableNo: "A1", itemName: "Chicken Biryani", qty: 1, status: "READY" },
            { id: 2, kotItemId: 2, orderId: 102, orderNo: "102", tableNo: "A1", itemName: "Butter Naan", qty: 2, status: "READY" },
          ],
          outForServiceItems: [],
          recentlyDeliveredItems: [],
          allItems: [],
        }}
        onMarkServed={onMarkServed}
      />
    );

    expect(screen.getByTestId("service-queue-group-r::tno-a1")).toBeInTheDocument();
    expect(screen.getAllByText("Order #102")).toHaveLength(2);
    expect(screen.getByText("2 items")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("mark-served-btn-1"));
    expect(onMarkServed).toHaveBeenCalledTimes(1);
    expect(onMarkServed.mock.calls[0][0].id).toBe(1);
  });
});
