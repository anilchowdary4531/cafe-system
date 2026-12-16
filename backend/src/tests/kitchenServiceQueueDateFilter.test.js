import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveDeliveryDateBounds, getKitchenServiceQueue } from "../services/kotService.js";

describe("Kitchen Service Queue — Recently Delivered Date Filtering (Asia/Kolkata)", () => {
  it("computes exact Asia/Kolkata midnight boundaries for today and yesterday", () => {
    // 2026-12-16 10:00:00 IST = 2026-12-16T04:30:00.000Z
    const now = new Date("2026-12-16T04:30:00.000Z");

    const todayBounds = resolveDeliveryDateBounds({ range: "today", timezone: "Asia/Kolkata", now });
    assert.equal(todayBounds.start.toISOString(), "2026-12-15T18:30:00.000Z");
    assert.equal(todayBounds.end.toISOString(), "2026-12-16T18:29:59.999Z");

    const yesterdayBounds = resolveDeliveryDateBounds({ range: "yesterday", timezone: "Asia/Kolkata", now });
    assert.equal(yesterdayBounds.start.toISOString(), "2026-12-14T18:30:00.000Z");
    assert.equal(yesterdayBounds.end.toISOString(), "2026-12-15T18:29:59.999Z");
  });

  it("handles midnight rollover in Asia/Kolkata (e.g. 2026-12-16T18:35:00Z is 2026-12-17 00:05 IST)", () => {
    const justAfterIstMidnight = new Date("2026-12-16T18:35:00.000Z");
    const todayBounds = resolveDeliveryDateBounds({ range: "today", timezone: "Asia/Kolkata", now: justAfterIstMidnight });
    assert.equal(todayBounds.start.toISOString(), "2026-12-16T18:30:00.000Z");
    assert.equal(todayBounds.end.toISOString(), "2026-12-17T18:29:59.999Z");
  });

  it("computes 7d, 30d, specific date, and custom range bounds in Asia/Kolkata", () => {
    const now = new Date("2026-12-16T04:30:00.000Z");

    const bounds7d = resolveDeliveryDateBounds({ range: "7d", timezone: "Asia/Kolkata", now });
    assert.equal(bounds7d.start.toISOString(), "2026-12-08T18:30:00.000Z");
    assert.equal(bounds7d.end.toISOString(), "2026-12-16T18:29:59.999Z");

    const bounds30d = resolveDeliveryDateBounds({ range: "30d", timezone: "Asia/Kolkata", now });
    assert.equal(bounds30d.start.toISOString(), "2026-11-15T18:30:00.000Z");
    assert.equal(bounds30d.end.toISOString(), "2026-12-16T18:29:59.999Z");

    const specificBounds = resolveDeliveryDateBounds({ range: "specific", date: "2026-12-10", timezone: "Asia/Kolkata", now });
    assert.equal(specificBounds.start.toISOString(), "2026-12-09T18:30:00.000Z");
    assert.equal(specificBounds.end.toISOString(), "2026-12-10T18:29:59.999Z");

    const customBounds = resolveDeliveryDateBounds({ range: "custom", from: "2026-12-01", to: "2026-12-05", timezone: "Asia/Kolkata", now });
    assert.equal(customBounds.start.toISOString(), "2026-11-30T18:30:00.000Z");
    assert.equal(customBounds.end.toISOString(), "2026-12-05T18:29:59.999Z");
  });

  it("getKitchenServiceQueue queries delivered items strictly by deliveredAt (not createdAt) and returns timezone", async () => {
    let capturedWhere = null;
    const mockPrisma = {
      restaurant: {
        findUnique: async () => ({ timezone: "Asia/Kolkata" }),
      },
      kitchenOrderTicketItem: {
        findMany: async ({ where }) => {
          capturedWhere = where;
          return [
            {
              id: 1,
              kotId: 10,
              itemName: "Latte",
              qty: 1,
              status: "SERVED",
              deliveredAt: new Date("2026-12-16T06:00:00.000Z"),
              createdAt: new Date("2026-12-10T06:00:00.000Z"),
              kot: { id: 10, kotNo: "KOT-10", orderId: 100, tableNo: "A1", status: "SERVED", order: { id: 100, orderNo: "ORD-100", status: "DELIVERED" } },
            },
          ];
        },
      },
    };

    const result = await getKitchenServiceQueue({
      prisma: mockPrisma,
      restaurantId: 5,
      deliveredRange: "specific",
      deliveredDate: "2026-12-16",
    });

    assert.equal(result.timezone, "Asia/Kolkata");
    assert.equal(result.recentlyDeliveredItems.length, 1);
    assert.equal(result.recentlyDeliveredItems[0].deliveredAt, "2026-12-16T06:00:00.000Z");

    const deliveredClause = capturedWhere.OR.find((c) => c.deliveredAt);
    assert.ok(deliveredClause, "Expected deliveredAt filter clause");
    assert.equal(deliveredClause.deliveredAt.gte.toISOString(), "2026-12-15T18:30:00.000Z");
    assert.equal(deliveredClause.deliveredAt.lte.toISOString(), "2026-12-16T18:29:59.999Z");
  });
});
