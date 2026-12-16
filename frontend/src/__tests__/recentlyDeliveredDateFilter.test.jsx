import React from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import KitchenServiceQueue from "../components/server/KitchenServiceQueue";
import { getDateKeyInTimezone, matchesDeliveredDateFilter } from "../utils/deliveryDateFilter";

describe("KitchenServiceQueue — Recently Delivered Date Filtering", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Fix "now" to 2026-12-16 16:45:00 IST (11:15:00Z)
    vi.setSystemTime(new Date("2026-12-16T11:15:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const todayItem = {
    id: 201,
    kotItemId: 201,
    kotId: 10,
    kotNo: "KOT-10",
    orderId: 1001,
    orderNo: "ORD-1001",
    tableId: 1,
    tableNo: "A1",
    itemName: "Latte",
    qty: 1,
    status: "SERVED",
    deliveredByName: "Server Sam",
    // Delivered today: 2026-12-16 14:30 IST
    deliveredAt: "2026-12-16T09:00:00.000Z",
    // Created 5 days ago — must NOT be used for filtering
    createdAt: "2026-12-11T09:00:00.000Z",
  };

  const yesterdayItem = {
    id: 202,
    kotItemId: 202,
    kotId: 11,
    kotNo: "KOT-11",
    orderId: 1002,
    orderNo: "ORD-1002",
    tableId: 2,
    tableNo: "A2",
    itemName: "Espresso",
    qty: 2,
    status: "SERVED",
    deliveredByName: "Server Sam",
    // Delivered yesterday: 2026-12-15 19:00 IST
    deliveredAt: "2026-12-15T13:30:00.000Z",
    // Created today in UTC/future — must NOT be used for filtering
    createdAt: "2026-12-16T10:00:00.000Z",
  };

  const fiveDaysAgoItem = {
    id: 203,
    kotItemId: 203,
    kotId: 12,
    kotNo: "KOT-12",
    orderId: 1003,
    orderNo: "ORD-1003",
    tableId: 3,
    tableNo: "B1",
    itemName: "Cappuccino",
    qty: 1,
    status: "DELIVERED",
    deliveredByName: "Server Priya",
    // Delivered 5 days ago: 2026-12-11 11:00 IST
    deliveredAt: "2026-12-11T05:30:00.000Z",
  };

  const twentyDaysAgoItem = {
    id: 204,
    kotItemId: 204,
    kotId: 13,
    kotNo: "KOT-13",
    orderId: 1004,
    orderNo: "ORD-1004",
    tableId: 4,
    tableNo: "B2",
    itemName: "Brownie",
    qty: 1,
    status: "SERVED",
    deliveredByName: "Server Priya",
    // Delivered 20 days ago: 2026-11-26 12:00 IST
    deliveredAt: "2026-11-26T06:30:00.000Z",
  };

  const readyItem = {
    id: 301,
    kotItemId: 301,
    kotId: 14,
    kotNo: "KOT-14",
    orderId: 1005,
    orderNo: "ORD-1005",
    tableId: 1,
    tableNo: "A1",
    itemName: "Masala Chai",
    qty: 1,
    status: "READY",
  };

  const outItem = {
    id: 302,
    kotItemId: 302,
    kotId: 15,
    kotNo: "KOT-15",
    orderId: 1006,
    orderNo: "ORD-1006",
    tableId: 1,
    tableNo: "A1",
    itemName: "Cold Coffee",
    qty: 1,
    status: "OUT_FOR_SERVICE",
  };

  const serviceQueueData = {
    timezone: "Asia/Kolkata",
    readyItems: [readyItem],
    outForServiceItems: [outItem],
    recentlyDeliveredItems: [todayItem, yesterdayItem, fiveDaysAgoItem, twentyDaysAgoItem],
    allItems: [readyItem, outItem, todayItem, yesterdayItem, fiveDaysAgoItem, twentyDaysAgoItem],
  };

  it("defaults Recently Delivered to Today, filters by deliveredAt, and shows delivery date & time", () => {
    render(<KitchenServiceQueue serviceQueueData={serviceQueueData} />);

    // Date filter should NOT appear on Ready to Serve tab
    expect(screen.queryByTestId("recently-delivered-date-filter")).not.toBeInTheDocument();

    // Switch to Recently Delivered
    fireEvent.click(screen.getByTestId("service-queue-tab-delivered"));

    expect(screen.getByTestId("recently-delivered-date-filter")).toBeInTheDocument();
    expect(screen.getByTestId("delivered-filter-option-today")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("delivered-active-filter-label")).toHaveTextContent("Showing: Today");

    // Tab count reflects Today's 1 delivered item
    expect(screen.getByTestId("service-queue-tab-delivered")).toHaveTextContent("Recently Delivered (1)");

    // Only Today's item (Latte) appears
    expect(screen.getByText("Latte")).toBeInTheDocument();
    expect(screen.queryByText("Espresso")).not.toBeInTheDocument();
    expect(screen.queryByText("Cappuccino")).not.toBeInTheDocument();
    expect(screen.queryByText("Brownie")).not.toBeInTheDocument();

    // Delivery date & time is displayed
    expect(screen.getByTestId("service-queue-delivered-at-201")).toHaveTextContent(/Delivered:.*16 Dec 2026/i);

    // Other tabs remain unaffected
    expect(screen.getByTestId("service-queue-tab-ready")).toHaveTextContent("Ready to Serve (1)");
    expect(screen.getByTestId("service-queue-tab-out_for_service")).toHaveTextContent("Out for Service (1)");
    expect(screen.getByTestId("service-queue-tab-all")).toHaveTextContent("All Kitchen Items (6)");
  });

  it("filters Yesterday, Last 7 Days, Last 30 Days, Specific Date, Custom Range, and handles empty range", () => {
    render(<KitchenServiceQueue serviceQueueData={serviceQueueData} />);
    fireEvent.click(screen.getByTestId("service-queue-tab-delivered"));

    // Yesterday -> Espresso
    fireEvent.click(screen.getByTestId("delivered-filter-option-yesterday"));
    expect(screen.getByTestId("delivered-active-filter-label")).toHaveTextContent("Showing: Yesterday");
    expect(screen.getByTestId("service-queue-tab-delivered")).toHaveTextContent("Recently Delivered (1)");
    expect(screen.getByText("Espresso")).toBeInTheDocument();
    expect(screen.queryByText("Latte")).not.toBeInTheDocument();

    // Last 7 Days -> Latte, Espresso, Cappuccino
    fireEvent.click(screen.getByTestId("delivered-filter-option-7d"));
    expect(screen.getByTestId("delivered-active-filter-label")).toHaveTextContent("Showing: Last 7 Days");
    expect(screen.getByTestId("service-queue-tab-delivered")).toHaveTextContent("Recently Delivered (3)");
    expect(screen.getByText("Latte")).toBeInTheDocument();
    expect(screen.getByText("Espresso")).toBeInTheDocument();
    expect(screen.getByText("Cappuccino")).toBeInTheDocument();
    expect(screen.queryByText("Brownie")).not.toBeInTheDocument();

    // Last 30 Days -> all 4
    fireEvent.click(screen.getByTestId("delivered-filter-option-30d"));
    expect(screen.getByTestId("service-queue-tab-delivered")).toHaveTextContent("Recently Delivered (4)");
    expect(screen.getByText("Brownie")).toBeInTheDocument();

    // Specific Date -> 2026-12-11 -> Cappuccino
    fireEvent.click(screen.getByTestId("delivered-filter-option-specific"));
    const specificInput = screen.getByTestId("delivered-specific-date-input");
    fireEvent.change(specificInput, { target: { value: "2026-12-11" } });
    expect(screen.getByTestId("service-queue-tab-delivered")).toHaveTextContent("Recently Delivered (1)");
    expect(screen.getByText("Cappuccino")).toBeInTheDocument();
    expect(screen.queryByText("Latte")).not.toBeInTheDocument();

    // Custom Range -> 2026-12-15 to 2026-12-16 -> Latte + Espresso
    fireEvent.click(screen.getByTestId("delivered-filter-option-custom"));
    fireEvent.change(screen.getByTestId("delivered-custom-from-input"), { target: { value: "2026-12-15" } });
    fireEvent.change(screen.getByTestId("delivered-custom-to-input"), { target: { value: "2026-12-16" } });
    expect(screen.getByTestId("service-queue-tab-delivered")).toHaveTextContent("Recently Delivered (2)");
    expect(screen.getByText("Latte")).toBeInTheDocument();
    expect(screen.getByText("Espresso")).toBeInTheDocument();
    expect(screen.queryByText("Cappuccino")).not.toBeInTheDocument();

    // Empty Custom Range -> 2026-11-01 to 2026-11-10 -> Empty state + Reset button
    fireEvent.change(screen.getByTestId("delivered-custom-from-input"), { target: { value: "2026-11-01" } });
    fireEvent.change(screen.getByTestId("delivered-custom-to-input"), { target: { value: "2026-11-10" } });
    expect(screen.getByTestId("service-queue-tab-delivered")).toHaveTextContent("Recently Delivered (0)");
    expect(screen.getByText(/No delivered items found for/i)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("reset-delivered-filter-today-btn"));
    expect(screen.getByTestId("delivered-filter-option-today")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Latte")).toBeInTheDocument();
  });

  it("handles Asia/Kolkata midnight boundaries accurately and never falls back to createdAt", () => {
    const now = new Date("2026-12-16T11:15:00.000Z"); // 2026-12-16 16:45 IST

    // 2026-12-15T18:35:00.000Z = 2026-12-16 00:05 IST (Today in IST!)
    expect(getDateKeyInTimezone("2026-12-15T18:35:00.000Z", "Asia/Kolkata")).toBe("2026-12-16");
    expect(
      matchesDeliveredDateFilter(
        { deliveredAt: "2026-12-15T18:35:00.000Z" },
        { range: "today" },
        "Asia/Kolkata",
        now
      )
    ).toBe(true);

    // 2026-12-15T18:25:00.000Z = 2026-12-15 23:55 IST (Yesterday in IST!)
    expect(getDateKeyInTimezone("2026-12-15T18:25:00.000Z", "Asia/Kolkata")).toBe("2026-12-15");
    expect(
      matchesDeliveredDateFilter(
        { deliveredAt: "2026-12-15T18:25:00.000Z" },
        { range: "today" },
        "Asia/Kolkata",
        now
      )
    ).toBe(false);
    expect(
      matchesDeliveredDateFilter(
        { deliveredAt: "2026-12-15T18:25:00.000Z" },
        { range: "yesterday" },
        "Asia/Kolkata",
        now
      )
    ).toBe(true);

    // Missing deliveredAt must never match even if createdAt is today
    expect(
      matchesDeliveredDateFilter(
        { deliveredAt: null, createdAt: "2026-12-16T10:00:00.000Z" },
        { range: "today" },
        "Asia/Kolkata",
        now
      )
    ).toBe(false);
  });
});
