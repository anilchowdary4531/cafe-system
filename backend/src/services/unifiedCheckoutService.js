import prisma from "../prisma.js";
import { getSupplierProductById } from "./supplierProductService.js";

const round2 = (n) => Number(Number(n || 0).toFixed(2));

export async function validateUnifiedCheckout({ retailItems = [], supplyItems = [] }) {
  const validatedRetail = [];
  for (const raw of retailItems) {
    const productId = Number(raw?.productId || 0);
    const qty = Number(raw?.quantity || 0);
    if (!productId || !Number.isFinite(qty) || qty <= 0) {
      const err = new Error("Invalid retail cart item");
      err.statusCode = 400;
      throw err;
    }

    const product = await prisma.shopProduct.findFirst({
      where: { id: productId, isActive: true, isDeleted: false },
      include: {
        shop: { select: { id: true, shopName: true, approvalStatus: true, isActive: true } },
        inventory: true,
      },
    });
    if (!product || !product.shop || product.shop.approvalStatus !== "APPROVED" || !product.shop.isActive) {
      const err = new Error("One or more retail products are unavailable");
      err.statusCode = 400;
      throw err;
    }

    const onHand = product.inventory ? Number(product.inventory.quantityOnHand) : 0;
    const reserved = product.inventory ? Number(product.inventory.reservedQuantity) : 0;
    const avail = Math.max(0, Number((onHand - reserved).toFixed(3)));
    if (qty > avail) {
      const err = new Error(`Insufficient stock for ${product.productName} (available: ${avail})`);
      err.statusCode = 400;
      throw err;
    }

    const unitPrice = round2(product.sellingPrice);
    validatedRetail.push({
      productId: product.id,
      shopId: product.shop.id,
      shopName: product.shop.shopName,
      productName: product.productName,
      unit: product.unit,
      quantity: qty,
      unitPrice,
      totalPrice: round2(unitPrice * qty),
    });
  }

  const validatedSupplies = [];
  for (const raw of supplyItems) {
    const productId = Number(raw?.productId || 0);
    const qty = Number(raw?.quantity || 0);
    if (!productId || !Number.isFinite(qty) || qty <= 0) {
      const err = new Error("Invalid supply cart item");
      err.statusCode = 400;
      throw err;
    }

    const fresh = await getSupplierProductById(productId);
    if (fresh.status !== "APPROVED" || !fresh.availability || fresh.isDeleted) {
      const err = new Error(`${fresh.name} is no longer available`);
      err.statusCode = 400;
      throw err;
    }
    if (qty < 1) {
      const err = new Error(`Minimum order quantity for ${fresh.name} is 1 ${fresh.unit}`);
      err.statusCode = 400;
      throw err;
    }
    if (qty > Number(fresh.availableStock || 0)) {
      const err = new Error(`Insufficient stock for ${fresh.name} (available: ${fresh.availableStock})`);
      err.statusCode = 400;
      throw err;
    }

    validatedSupplies.push({
      productId: fresh.id,
      supplierId: fresh.supplierId,
      supplierName: fresh.supplier?.profile?.businessName || `Supplier #${fresh.supplierId}`,
      productName: fresh.name,
      unit: fresh.unit,
      moq: fresh.moq,
      quantity: qty,
      unitPrice: round2(fresh.basePrice),
      discount: round2(fresh.discountAmount || 0),
      finalPrice: round2(fresh.finalPrice),
      totalPrice: round2(fresh.finalPrice * qty),
    });
  }

  const retailSubtotal = round2(validatedRetail.reduce((s, i) => s + i.totalPrice, 0));
  const suppliesSubtotal = round2(validatedSupplies.reduce((s, i) => s + i.totalPrice, 0));

  return {
    retailItems: validatedRetail,
    supplyItems: validatedSupplies,
    retailSubtotal,
    suppliesSubtotal,
    grandTotal: round2(retailSubtotal + suppliesSubtotal),
  };
}

export async function executeUnifiedCheckout({
  customerAccountId,
  retailItems = [],
  supplyItems = [],
  deliveryAddress,
  notes,
  paymentMode = "CASH_ON_DELIVERY",
  clientRequestId = null,
}) {
  const cid = Number(customerAccountId || 0);
  if (!cid) {
    const err = new Error("Customer authentication required");
    err.statusCode = 401;
    throw err;
  }

  if ((!retailItems || retailItems.length === 0) && (!supplyItems || supplyItems.length === 0)) {
    const err = new Error("At least one retail or supplies item is required for checkout");
    err.statusCode = 400;
    throw err;
  }

  const cleanAddress = String(deliveryAddress || "").trim();
  if (!cleanAddress || cleanAddress.length < 5) {
    const err = new Error("Valid deliveryAddress is required");
    err.statusCode = 400;
    throw err;
  }

  const normalizedMode = String(paymentMode || "CASH_ON_DELIVERY").trim().toUpperCase();
  if (normalizedMode !== "CASHFREE" && normalizedMode !== "CASH_ON_DELIVERY") {
    const err = new Error("Unsupported payment mode");
    err.statusCode = 400;
    throw err;
  }

  const cleanReqId = clientRequestId ? String(clientRequestId).trim() : null;
  if (cleanReqId) {
    const [existingShop, existingSupply] = await Promise.all([
      prisma.shopOrder.findMany({
        where: { customerAccountId: cid, clientRequestId: { startsWith: `${cleanReqId}:shop:` } },
        include: { items: true },
      }),
      prisma.customerSupplyOrder.findMany({
        where: { customerAccountId: cid, clientRequestId: { startsWith: `${cleanReqId}:sup:` } },
        include: { items: true },
      }),
    ]);
    if (existingShop.length > 0 || existingSupply.length > 0) {
      return {
        deduplicated: true,
        shopOrders: existingShop,
        supplyOrders: existingSupply,
      };
    }
  }

  const validated = await validateUnifiedCheckout({ retailItems, supplyItems });

  return prisma.$transaction(async (tx) => {
    // 1. Retail Shop Orders grouped by shopId
    const byShop = new Map();
    for (const ri of validated.retailItems) {
      const locked = await tx.$queryRaw`
        SELECT id, quantity_on_hand, reserved_quantity
        FROM shop_inventories
        WHERE shop_id = ${ri.shopId} AND product_id = ${ri.productId}
        FOR UPDATE
      `;
      const onHand = locked.length > 0 ? Number(locked[0].quantity_on_hand) : 0;
      const reserved = locked.length > 0 ? Number(locked[0].reserved_quantity) : 0;
      const avail = Math.max(0, Number((onHand - reserved).toFixed(3)));
      if (ri.quantity > avail) {
        const err = new Error(`Insufficient stock for ${ri.productName} (available: ${avail})`);
        err.statusCode = 400;
        throw err;
      }

      await tx.shopInventory.update({
        where: { productId: ri.productId },
        data: {
          reservedQuantity: { increment: ri.quantity },
          isAvailable: avail - ri.quantity > 0,
        },
      });

      const list = byShop.get(ri.shopId) || [];
      list.push(ri);
      byShop.set(ri.shopId, list);
    }

    const shopOrders = [];
    for (const [shopId, items] of byShop.entries()) {
      const subtotal = round2(items.reduce((s, i) => s + i.totalPrice, 0));
      const orderNo = `SHP-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      const order = await tx.shopOrder.create({
        data: {
          orderNo,
          shopId,
          customerAccountId: cid,
          subtotal,
          taxAmount: 0,
          deliveryFee: 0,
          totalAmount: subtotal,
          status: "PLACED",
          paymentStatus: "PENDING",
          paymentMode: normalizedMode,
          clientRequestId: cleanReqId ? `${cleanReqId}:shop:${shopId}` : null,
          deliveryAddress: cleanAddress,
          notes: notes ? String(notes).trim() : null,
          items: {
            create: items.map((i) => ({
              productId: i.productId,
              productName: i.productName,
              unit: i.unit,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
              totalPrice: i.totalPrice,
            })),
          },
        },
        include: { items: true },
      });
      shopOrders.push(order);
    }

    // 2. Customer Supply Orders grouped by supplierId
    const bySupplier = new Map();
    for (const si of validated.supplyItems) {
      const lockedInv = await tx.$queryRaw`
        SELECT id, available_stock
        FROM supply_inventories
        WHERE product_id = ${si.productId}
        FOR UPDATE
      `;
      const avail = lockedInv.length > 0 ? Number(lockedInv[0].available_stock) : 0;
      if (si.quantity > avail) {
        const err = new Error(`Insufficient stock for ${si.productName} (available: ${avail})`);
        err.statusCode = 400;
        throw err;
      }

      await tx.supplyInventory.update({
        where: { productId: si.productId },
        data: {
          availableStock: { decrement: si.quantity },
          reservedStock: { increment: si.quantity },
        },
      });

      const list = bySupplier.get(si.supplierId) || [];
      list.push(si);
      bySupplier.set(si.supplierId, list);
    }

    const supplyOrders = [];
    for (const [supplierId, items] of bySupplier.entries()) {
      const subtotal = round2(items.reduce((s, i) => s + i.unitPrice * i.quantity, 0));
      const discountAmount = round2(items.reduce((s, i) => s + i.discount * i.quantity, 0));
      const totalAmount = round2(items.reduce((s, i) => s + i.totalPrice, 0));
      const orderNo = `CSUP-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

      const order = await tx.customerSupplyOrder.create({
        data: {
          orderNo,
          customerAccountId: cid,
          supplierId,
          subtotal,
          discountAmount,
          taxAmount: 0,
          deliveryFee: 0,
          totalAmount,
          status: "PLACED",
          paymentStatus: "PENDING",
          paymentMode: normalizedMode,
          clientRequestId: cleanReqId ? `${cleanReqId}:sup:${supplierId}` : null,
          deliveryAddress: cleanAddress,
          notes: notes ? String(notes).trim() : null,
          items: {
            create: items.map((i) => ({
              productId: i.productId,
              productName: i.productName,
              unit: i.unit,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
              discount: i.discount,
              finalPrice: i.finalPrice,
              totalPrice: i.totalPrice,
            })),
          },
        },
        include: { items: true },
      });
      supplyOrders.push(order);
    }

    // Clear customer supply cart items
    if (supplyOrders.length > 0) {
      const cart = await tx.customerSupplyCart.findUnique({ where: { customerAccountId: cid } });
      if (cart) {
        await tx.customerSupplyCartItem.deleteMany({ where: { cartId: cart.id } });
      }
    }

    return {
      deduplicated: false,
      shopOrders,
      supplyOrders,
    };
  });
}

export async function listCustomerUnifiedOrders(customerAccountId) {
  const cid = Number(customerAccountId || 0);
  if (!cid) {
    const err = new Error("Customer authentication required");
    err.statusCode = 401;
    throw err;
  }

  const [shopOrders, supplyOrders] = await Promise.all([
    prisma.shopOrder.findMany({
      where: { customerAccountId: cid },
      include: { items: true, shop: { select: { id: true, shopName: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.customerSupplyOrder.findMany({
      where: { customerAccountId: cid },
      include: { items: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return { shopOrders, supplyOrders };
}
