/**
 * Groups active Live Orders by restaurant ID and table ID/number while keeping
 * takeaway/delivery orders separate and preserving individual order & KOT records.
 */
export const isNonTableFulfillmentOrder = (order) => {
  const source = String(order?.orderSource || order?.fulfillment || "").trim().toUpperCase();
  const tableNo = String(order?.tableNo || "").trim();
  if (["PICKUP", "TAKEAWAY", "DELIVERY"].includes(source) && (!tableNo || tableNo === "--")) {
    return true;
  }
  return !tableNo || tableNo === "--";
};

export const getOrderItemQuantity = (order) => {
  const items = Array.isArray(order?.items) ? order.items : [];
  if (items.length === 0) return 0;
  return items.reduce((sum, item) => sum + Math.max(1, Number(item?.qty ?? item?.quantity ?? 1)), 0);
};

export const resolveGroupAggregateStatus = (orders = []) => {
  const statuses = orders.map((o) => String(o?.status || "PLACED").trim().toUpperCase());
  const unique = Array.from(new Set(statuses));
  if (unique.length === 0) return "PLACED";
  if (unique.length === 1) return unique[0];
  if (unique.some((s) => s === "PARTIALLY_DELIVERED" || s === "DELIVERED" || s === "SERVED")) {
    return "PARTIALLY_DELIVERED";
  }
  if (unique.includes("READY")) return "READY";
  if (unique.includes("PREPARING")) return "PREPARING";
  return "MIXED";
};

export const groupLiveOrdersByTable = (
  orders = [],
  { fallbackRestaurantId = null, getOrderTotal = (o) => Number(o?.total || 0) } = {}
) => {
  const seenOrderIds = new Set();
  const groupsMap = new Map();

  for (const order of Array.isArray(orders) ? orders : []) {
    if (!order) continue;
    const oid = order.id ? Number(order.id) : null;
    if (oid) {
      if (seenOrderIds.has(oid)) continue;
      seenOrderIds.add(oid);
    }

    const rid = Number(order.restaurantId || fallbackRestaurantId || 0);
    const nonTable = isNonTableFulfillmentOrder(order);
    const rawTableNo = String(order.tableNo || "").trim();
    const tableIdPart = order.tableId ? `id:${Number(order.tableId)}` : `no:${rawTableNo.toLowerCase()}`;

    const groupKey = nonTable
      ? `rest:${rid}::nontable::${oid || Math.random()}`
      : `rest:${rid}::table::${tableIdPart}`;

    if (!groupsMap.has(groupKey)) {
      const sourceLabel = String(order.orderSource || order.fulfillment || "").trim().toUpperCase();
      const label = nonTable
        ? sourceLabel === "DELIVERY"
          ? "Delivery Order"
          : "Takeaway Order"
        : `Table ${rawTableNo}`;
      groupsMap.set(groupKey, {
        groupKey,
        restaurantId: rid || null,
        tableId: order.tableId ? Number(order.tableId) : null,
        tableNo: nonTable ? null : rawTableNo,
        label,
        isTableGroup: !nonTable,
        orders: [],
        orderCount: 0,
        totalItemCount: 0,
        combinedTotal: 0,
        latestSortTime: 0,
      });
    }

    const group = groupsMap.get(groupKey);
    group.orders.push(order);
    group.orderCount += 1;
    group.totalItemCount += getOrderItemQuantity(order);
    group.combinedTotal += Number(getOrderTotal(order) || 0);
    const sortTime = Number(order.sortTime || new Date(order.createdAt || 0).getTime() || 0);
    if (sortTime > group.latestSortTime) {
      group.latestSortTime = sortTime;
    }
  }

  return Array.from(groupsMap.values())
    .map((group) => ({
      ...group,
      orders: [...group.orders].sort(
        (a, b) => Number(b.sortTime || 0) - Number(a.sortTime || 0) || Number(b.id || 0) - Number(a.id || 0)
      ),
      status: resolveGroupAggregateStatus(group.orders),
    }))
    .sort((a, b) => b.latestSortTime - a.latestSortTime);
};
