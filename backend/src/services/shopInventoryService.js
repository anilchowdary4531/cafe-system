import prisma from "../prisma.js";
import { resolveOwnedApprovedShop } from "./shopProductService.js";

export const INVENTORY_TX_TYPES = {
  OPENING_STOCK: "OPENING_STOCK",
  STOCK_ADDED: "STOCK_ADDED",
  STOCK_REMOVED: "STOCK_REMOVED",
  DAMAGED: "DAMAGED",
  EXPIRED: "EXPIRED",
  MANUAL_CORRECTION: "MANUAL_CORRECTION",
};

const ADJUSTABLE_TX_TYPES = new Set([
  INVENTORY_TX_TYPES.STOCK_ADDED,
  INVENTORY_TX_TYPES.STOCK_REMOVED,
  INVENTORY_TX_TYPES.DAMAGED,
  INVENTORY_TX_TYPES.EXPIRED,
  INVENTORY_TX_TYPES.MANUAL_CORRECTION,
]);

const round3 = (n) => Number(Number(n || 0).toFixed(3));

export function computeStockStatus(quantityOnHand, reservedQuantity, lowStockThreshold) {
  const onHand = round3(quantityOnHand);
  const reserved = round3(reservedQuantity);
  const threshold = round3(lowStockThreshold);
  const available = Math.max(0, round3(onHand - reserved));
  let stockStatus = "IN_STOCK";
  if (available <= 0) {
    stockStatus = "OUT_OF_STOCK";
  } else if (available <= threshold) {
    stockStatus = "LOW_STOCK";
  }
  return {
    quantityOnHand: onHand,
    reservedQuantity: reserved,
    availableQuantity: available,
    lowStockThreshold: threshold,
    stockStatus,
    isAvailable: available > 0,
  };
}

function serializeInventoryRow(product, inv) {
  const metrics = computeStockStatus(
    inv ? inv.quantityOnHand : 0,
    inv ? inv.reservedQuantity : 0,
    inv ? inv.lowStockThreshold : 5
  );
  return {
    inventoryId: inv?.id || null,
    shopId: product.shopId,
    productId: product.id,
    productName: product.productName,
    sku: product.sku,
    unit: product.unit,
    sellingPrice: product.sellingPrice,
    isActive: product.isActive,
    category: product.category || null,
    images: product.images || [],
    ...metrics,
    updatedAt: inv?.updatedAt || product.updatedAt,
  };
}

function serializeTransaction(tx) {
  return {
    id: tx.id,
    shopId: tx.shopId,
    productId: tx.productId,
    inventoryId: tx.inventoryId,
    transactionType: tx.transactionType,
    quantity: round3(tx.quantity),
    previousQuantity: round3(tx.previousQuantity),
    newQuantity: round3(tx.newQuantity),
    reason: tx.reason,
    notes: tx.notes || null,
    performedByUserId: tx.performedByUserId,
    actorType: tx.actorType,
    referenceId: tx.referenceId || null,
    clientRequestId: tx.clientRequestId || null,
    createdAt: tx.createdAt,
    product: tx.product
      ? {
          id: tx.product.id,
          productName: tx.product.productName,
          sku: tx.product.sku,
          unit: tx.product.unit,
        }
      : undefined,
  };
}

function resolveActor(jwtUser) {
  const role = String(jwtUser?.role || "").toUpperCase();
  if (role === "MERCHANT") {
    return { actorType: "MERCHANT", performedByUserId: Number(jwtUser.id || jwtUser.userId) || null };
  }
  return { actorType: "SUPPLIER", performedByUserId: null };
}

async function getActiveShopProduct(tx, shopId, productId) {
  const parsedId = Number(productId || 0);
  if (!Number.isInteger(parsedId) || parsedId <= 0) {
    const err = new Error("Valid productId is required");
    err.statusCode = 400;
    throw err;
  }
  const product = await tx.shopProduct.findFirst({
    where: { id: parsedId, shopId, isDeleted: false },
    include: {
      category: true,
      images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { id: "asc" }] },
    },
  });
  if (!product) {
    const err = new Error("Product not found in this shop");
    err.statusCode = 404;
    throw err;
  }
  if (!product.isActive) {
    const err = new Error("Inactive products cannot receive stock adjustments");
    err.statusCode = 400;
    err.code = "PRODUCT_INACTIVE";
    throw err;
  }
  return product;
}

export async function getShopInventoryList({ jwtUser, shopId, query = {} }) {
  const shop = await resolveOwnedApprovedShop({ jwtUser, shopId });

  const where = {
    shopId: shop.id,
    isDeleted: false,
  };
  if (query.categoryId) {
    const catId = Number(query.categoryId);
    if (Number.isInteger(catId) && catId > 0) where.categoryId = catId;
  }
  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim();
    where.OR = [
      { productName: { contains: q, mode: "insensitive" } },
      { sku: { contains: q, mode: "insensitive" } },
      { brand: { contains: q, mode: "insensitive" } },
    ];
  }

  const products = await prisma.shopProduct.findMany({
    where,
    include: {
      category: true,
      images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { id: "asc" }] },
      inventory: true,
    },
    orderBy: [{ createdAt: "desc" }],
  });

  let rows = products.map((p) => serializeInventoryRow(p, p.inventory));

  const statusFilter = String(query.stockStatus || "").toUpperCase();
  if (statusFilter === "IN_STOCK" || statusFilter === "LOW_STOCK" || statusFilter === "OUT_OF_STOCK") {
    rows = rows.filter((r) => r.stockStatus === statusFilter);
  } else if (statusFilter === "NEEDS_REPLENISHMENT") {
    rows = rows.filter((r) => r.stockStatus === "LOW_STOCK" || r.stockStatus === "OUT_OF_STOCK");
  }

  const page = Math.max(1, Number.parseInt(query.page || "1", 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit || "20", 10) || 20));
  const total = rows.length;
  const paged = rows.slice((page - 1) * limit, page * limit);

  return {
    shop,
    items: paged,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getShopProductInventory({ jwtUser, shopId, productId }) {
  const shop = await resolveOwnedApprovedShop({ jwtUser, shopId });
  const parsedId = Number(productId || 0);
  if (!Number.isInteger(parsedId) || parsedId <= 0) {
    const err = new Error("Valid productId is required");
    err.statusCode = 400;
    throw err;
  }
  const product = await prisma.shopProduct.findFirst({
    where: { id: parsedId, shopId: shop.id, isDeleted: false },
    include: {
      category: true,
      images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { id: "asc" }] },
      inventory: true,
    },
  });
  if (!product) {
    const err = new Error("Product not found in this shop");
    err.statusCode = 404;
    throw err;
  }
  return serializeInventoryRow(product, product.inventory);
}

export async function getShopInventorySummary({ jwtUser, shopId }) {
  const shop = await resolveOwnedApprovedShop({ jwtUser, shopId });
  const products = await prisma.shopProduct.findMany({
    where: { shopId: shop.id, isDeleted: false, isActive: true },
    include: {
      category: true,
      images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { id: "asc" }] },
      inventory: true,
    },
  });

  let inStockCount = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let totalUnitsOnHand = 0;
  let totalReservedUnits = 0;
  const lowStockAlerts = [];

  for (const p of products) {
    const row = serializeInventoryRow(p, p.inventory);
    totalUnitsOnHand = round3(totalUnitsOnHand + row.quantityOnHand);
    totalReservedUnits = round3(totalReservedUnits + row.reservedQuantity);
    if (row.stockStatus === "IN_STOCK") inStockCount += 1;
    else if (row.stockStatus === "LOW_STOCK") {
      lowStockCount += 1;
      lowStockAlerts.push(row);
    } else {
      outOfStockCount += 1;
      lowStockAlerts.push(row);
    }
  }

  return {
    shop,
    summary: {
      totalProducts: products.length,
      inStockCount,
      lowStockCount,
      outOfStockCount,
      needsReplenishmentCount: lowStockCount + outOfStockCount,
      totalUnitsOnHand,
      totalReservedUnits,
    },
    lowStockAlerts: lowStockAlerts.slice(0, 20),
  };
}

export async function setOpeningStock({ jwtUser, shopId, productId, payload = {} }) {
  const shop = await resolveOwnedApprovedShop({ jwtUser, shopId });
  const actor = resolveActor(jwtUser);

  const quantity = Number(payload.quantity);
  if (!Number.isFinite(quantity) || quantity < 0) {
    const err = new Error("Opening stock quantity must be 0 or greater");
    err.statusCode = 400;
    throw err;
  }

  const threshold = payload.lowStockThreshold !== undefined ? Number(payload.lowStockThreshold) : 5;
  if (!Number.isFinite(threshold) || threshold < 0) {
    const err = new Error("Low-stock threshold must be 0 or greater");
    err.statusCode = 400;
    throw err;
  }

  const clientRequestId = payload.clientRequestId ? String(payload.clientRequestId).trim() : null;
  const reason = String(payload.reason || "Initial opening stock").trim();
  const notes = payload.notes ? String(payload.notes).trim() : null;

  return prisma.$transaction(async (tx) => {
    const product = await getActiveShopProduct(tx, shop.id, productId);

    if (clientRequestId) {
      const existingTx = await tx.shopInventoryTransaction.findFirst({
        where: { shopId: shop.id, productId: product.id, clientRequestId },
      });
      if (existingTx) {
        const inv = await tx.shopInventory.findUnique({ where: { id: existingTx.inventoryId } });
        return {
          inventory: serializeInventoryRow(product, inv),
          transaction: serializeTransaction(existingTx),
          deduplicated: true,
        };
      }
    }

    // Lock existing inventory row if present
    const lockedRows = await tx.$queryRaw`
      SELECT id, quantity_on_hand, reserved_quantity
      FROM shop_inventories
      WHERE shop_id = ${shop.id} AND product_id = ${product.id}
      FOR UPDATE
    `;

    if (lockedRows.length > 0) {
      const txCount = await tx.shopInventoryTransaction.count({
        where: { shopId: shop.id, productId: product.id },
      });
      if (txCount > 0) {
        const err = new Error("Opening stock has already been recorded for this product. Use stock adjustment instead.");
        err.statusCode = 409;
        err.code = "OPENING_STOCK_ALREADY_SET";
        throw err;
      }
    }

    const qtyRounded = round3(quantity);
    const thresholdRounded = round3(threshold);
    const inv =
      lockedRows.length > 0
        ? await tx.shopInventory.update({
            where: { id: lockedRows[0].id },
            data: {
              quantityOnHand: qtyRounded,
              lowStockThreshold: thresholdRounded,
              isAvailable: qtyRounded > 0,
            },
          })
        : await tx.shopInventory.create({
            data: {
              shopId: shop.id,
              productId: product.id,
              quantityOnHand: qtyRounded,
              reservedQuantity: 0,
              lowStockThreshold: thresholdRounded,
              isAvailable: qtyRounded > 0,
            },
          });

    const txRecord = await tx.shopInventoryTransaction.create({
      data: {
        shopId: shop.id,
        productId: product.id,
        inventoryId: inv.id,
        transactionType: INVENTORY_TX_TYPES.OPENING_STOCK,
        quantity: qtyRounded,
        previousQuantity: 0,
        newQuantity: qtyRounded,
        reason,
        notes,
        performedByUserId: actor.performedByUserId,
        actorType: actor.actorType,
        referenceId: payload.referenceId ? String(payload.referenceId).trim() : null,
        clientRequestId,
      },
    });

    return {
      inventory: serializeInventoryRow(product, inv),
      transaction: serializeTransaction(txRecord),
      deduplicated: false,
    };
  });
}

export async function adjustShopInventory({ jwtUser, shopId, productId, payload = {} }) {
  const shop = await resolveOwnedApprovedShop({ jwtUser, shopId });
  const actor = resolveActor(jwtUser);

  const transactionType = String(payload.transactionType || "").trim().toUpperCase();
  if (!ADJUSTABLE_TX_TYPES.has(transactionType)) {
    const err = new Error(
      `Invalid transactionType. Allowed: ${Array.from(ADJUSTABLE_TX_TYPES).join(", ")}`
    );
    err.statusCode = 400;
    throw err;
  }

  const reason = String(payload.reason || "").trim();
  if (!reason || reason.length < 3) {
    const err = new Error("A reason (at least 3 characters) is required for every stock adjustment");
    err.statusCode = 400;
    throw err;
  }

  const clientRequestId = payload.clientRequestId ? String(payload.clientRequestId).trim() : null;
  const notes = payload.notes ? String(payload.notes).trim() : null;

  return prisma.$transaction(async (tx) => {
    const product = await getActiveShopProduct(tx, shop.id, productId);

    if (clientRequestId) {
      const existingTx = await tx.shopInventoryTransaction.findFirst({
        where: { shopId: shop.id, productId: product.id, clientRequestId },
      });
      if (existingTx) {
        const inv = await tx.shopInventory.findUnique({ where: { id: existingTx.inventoryId } });
        return {
          inventory: serializeInventoryRow(product, inv),
          transaction: serializeTransaction(existingTx),
          deduplicated: true,
        };
      }
    }

    // Ensure inventory row exists before acquiring FOR UPDATE lock
    await tx.$executeRaw`
      INSERT INTO shop_inventories (shop_id, product_id, quantity_on_hand, reserved_quantity, low_stock_threshold, is_available)
      VALUES (${shop.id}, ${product.id}, 0, 0, 5, false)
      ON CONFLICT (shop_id, product_id) DO NOTHING
    `;

    const locked = await tx.$queryRaw`
      SELECT id, quantity_on_hand, reserved_quantity, low_stock_threshold
      FROM shop_inventories
      WHERE shop_id = ${shop.id} AND product_id = ${product.id}
      FOR UPDATE
    `;
    const currentRow = locked[0];
    const previousQuantity = round3(currentRow.quantity_on_hand);
    const reservedQuantity = round3(currentRow.reserved_quantity);
    let threshold = round3(currentRow.low_stock_threshold);

    if (payload.lowStockThreshold !== undefined) {
      const nextThreshold = Number(payload.lowStockThreshold);
      if (!Number.isFinite(nextThreshold) || nextThreshold < 0) {
        const err = new Error("Low-stock threshold must be 0 or greater");
        err.statusCode = 400;
        throw err;
      }
      threshold = round3(nextThreshold);
    }

    let deltaQty;
    let newQuantity;

    if (transactionType === INVENTORY_TX_TYPES.MANUAL_CORRECTION) {
      if (payload.newQuantity !== undefined && payload.newQuantity !== null && payload.newQuantity !== "") {
        const target = Number(payload.newQuantity);
        if (!Number.isFinite(target) || target < 0) {
          const err = new Error("Corrected stock quantity must be 0 or greater");
          err.statusCode = 400;
          throw err;
        }
        newQuantity = round3(target);
        deltaQty = round3(Math.abs(newQuantity - previousQuantity));
      } else {
        const adj = Number(payload.quantity);
        if (!Number.isFinite(adj) || adj === 0) {
          const err = new Error("Correction quantity or newQuantity is required");
          err.statusCode = 400;
          throw err;
        }
        newQuantity = round3(previousQuantity + adj);
        deltaQty = round3(Math.abs(adj));
      }
    } else {
      const qty = Number(payload.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        const err = new Error("Adjustment quantity must be greater than 0");
        err.statusCode = 400;
        throw err;
      }
      deltaQty = round3(qty);
      if (transactionType === INVENTORY_TX_TYPES.STOCK_ADDED) {
        newQuantity = round3(previousQuantity + deltaQty);
      } else {
        // STOCK_REMOVED | DAMAGED | EXPIRED
        newQuantity = round3(previousQuantity - deltaQty);
      }
    }

    if (newQuantity < 0) {
      const err = new Error("Insufficient stock: quantity cannot become negative");
      err.statusCode = 400;
      err.code = "NEGATIVE_STOCK_NOT_ALLOWED";
      throw err;
    }

    if (newQuantity < reservedQuantity) {
      const err = new Error(
        `Cannot reduce stock below reserved quantity (${reservedQuantity})`
      );
      err.statusCode = 400;
      err.code = "RESERVED_STOCK_EXCEEDED";
      throw err;
    }

    const updatedInv = await tx.shopInventory.update({
      where: { id: currentRow.id },
      data: {
        quantityOnHand: newQuantity,
        lowStockThreshold: threshold,
        isAvailable: round3(newQuantity - reservedQuantity) > 0,
      },
    });

    const txRecord = await tx.shopInventoryTransaction.create({
      data: {
        shopId: shop.id,
        productId: product.id,
        inventoryId: updatedInv.id,
        transactionType,
        quantity: deltaQty,
        previousQuantity,
        newQuantity,
        reason,
        notes,
        performedByUserId: actor.performedByUserId,
        actorType: actor.actorType,
        referenceId: payload.referenceId ? String(payload.referenceId).trim() : null,
        clientRequestId,
      },
    });

    return {
      inventory: serializeInventoryRow(product, updatedInv),
      transaction: serializeTransaction(txRecord),
      deduplicated: false,
    };
  });
}

export async function listInventoryTransactions({ jwtUser, shopId, productId = null, query = {} }) {
  const shop = await resolveOwnedApprovedShop({ jwtUser, shopId });

  const where = { shopId: shop.id };
  if (productId !== null && productId !== undefined) {
    const parsedId = Number(productId);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      const err = new Error("Valid productId is required");
      err.statusCode = 400;
      throw err;
    }
    const product = await prisma.shopProduct.findFirst({
      where: { id: parsedId, shopId: shop.id, isDeleted: false },
      select: { id: true },
    });
    if (!product) {
      const err = new Error("Product not found in this shop");
      err.statusCode = 404;
      throw err;
    }
    where.productId = parsedId;
  }

  if (query.transactionType && String(query.transactionType).trim()) {
    where.transactionType = String(query.transactionType).trim().toUpperCase();
  }

  const page = Math.max(1, Number.parseInt(query.page || "1", 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit || "20", 10) || 20));
  const skip = (page - 1) * limit;

  const [transactions, total] = await Promise.all([
    prisma.shopInventoryTransaction.findMany({
      where,
      include: {
        product: { select: { id: true, productName: true, sku: true, unit: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip,
      take: limit,
    }),
    prisma.shopInventoryTransaction.count({ where }),
  ]);

  return {
    shop,
    transactions: transactions.map(serializeTransaction),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}
