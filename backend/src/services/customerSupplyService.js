import prisma from "../prisma.js";
import { getSupplierProductById, validateSupplyOrderQuantity } from "./supplierProductService.js";

const round2 = (n) => Number(Number(n || 0).toFixed(2));

export async function getCustomerSupplyCart(customerAccountId) {
  const cid = Number(customerAccountId || 0);
  if (!cid) {
    const err = new Error("Valid customerAccountId is required");
    err.statusCode = 400;
    throw err;
  }

  let cart = await prisma.customerSupplyCart.findUnique({
    where: { customerAccountId: cid },
    include: {
      items: {
        include: {
          product: {
            include: {
              supplier: { include: { profile: true, addresses: { take: 1 } } },
              images: { orderBy: { priority: "asc" }, take: 1 },
              inventory: true,
            },
          },
        },
        orderBy: { id: "asc" },
      },
    },
  });

  if (!cart) {
    cart = await prisma.customerSupplyCart.create({
      data: { customerAccountId: cid },
      include: { items: true },
    });
  }

  const mappedItems = (cart.items || []).map((item) => {
    const unitPrice = round2(item.unitPrice);
    const finalPrice = round2(item.finalPrice);
    const quantity = Number(item.quantity);
    return {
      id: item.id,
      productId: item.productId,
      supplierId: item.product?.supplierId || null,
      supplierName: item.product?.supplier?.profile?.businessName || `Supplier #${item.product?.supplierId || ""}`,
      productName: item.product?.name || "Supply Product",
      unit: item.product?.unit || "UNIT",
      moq: item.product?.moq || 1,
      availableStock: item.product?.inventory?.availableStock ?? 0,
      primaryImage: item.product?.images?.[0]?.imageUrl || "",
      quantity,
      unitPrice,
      discount: round2(item.discount),
      finalPrice,
      itemTotal: round2(finalPrice * quantity),
    };
  });

  const subtotal = round2(mappedItems.reduce((sum, i) => sum + i.itemTotal, 0));
  return {
    id: cart.id,
    customerAccountId: cid,
    items: mappedItems,
    itemCount: mappedItems.length,
    subtotal,
  };
}

export async function updateCustomerSupplyCartItem(customerAccountId, productIdOrItemId, rawQuantity) {
  const cid = Number(customerAccountId || 0);
  if (!cid) {
    const err = new Error("Valid customerAccountId is required");
    err.statusCode = 400;
    throw err;
  }

  const qty = Number(rawQuantity);
  if (!Number.isFinite(qty) || qty < 0) {
    const err = new Error("Valid non-negative quantity is required");
    err.statusCode = 400;
    throw err;
  }

  let cart = await prisma.customerSupplyCart.findUnique({ where: { customerAccountId: cid } });
  if (!cart) {
    cart = await prisma.customerSupplyCart.create({ data: { customerAccountId: cid } });
  }

  const targetId = Number(productIdOrItemId || 0);
  if (!targetId) {
    const err = new Error("Valid productId is required");
    err.statusCode = 400;
    throw err;
  }

  const existingItem = await prisma.customerSupplyCartItem.findFirst({
    where: {
      cartId: cart.id,
      OR: [{ id: targetId }, { productId: targetId }],
    },
  });
  const productId = existingItem ? existingItem.productId : targetId;

  if (qty <= 0) {
    await prisma.customerSupplyCartItem.deleteMany({
      where: { cartId: cart.id, productId },
    });
    return getCustomerSupplyCart(cid);
  }

  const product = await getSupplierProductById(productId);
  validateSupplyOrderQuantity(product, qty, { enforceMoq: false });

  await prisma.customerSupplyCartItem.upsert({
    where: { cartId_productId: { cartId: cart.id, productId } },
    update: {
      quantity: qty,
      unitPrice: product.basePrice,
      discount: product.discountAmount || 0,
      finalPrice: product.finalPrice,
    },
    create: {
      cartId: cart.id,
      productId,
      quantity: qty,
      unitPrice: product.basePrice,
      discount: product.discountAmount || 0,
      finalPrice: product.finalPrice,
    },
  });

  return getCustomerSupplyCart(cid);
}

export async function placeCustomerSupplyOrders(customerAccountId, { deliveryAddress, notes, paymentMode = "CASH_ON_DELIVERY" } = {}) {
  const cid = Number(customerAccountId || 0);
  if (!cid) {
    const err = new Error("Valid customerAccountId is required");
    err.statusCode = 400;
    throw err;
  }

  const normalizedMode = String(paymentMode || "CASH_ON_DELIVERY").trim().toUpperCase();
  if (normalizedMode !== "CASHFREE" && normalizedMode !== "CASH_ON_DELIVERY") {
    const err = new Error("Unsupported payment mode. Allowed: CASHFREE, CASH_ON_DELIVERY");
    err.statusCode = 400;
    throw err;
  }

  const cleanAddress = String(deliveryAddress || "").trim();
  if (!cleanAddress || cleanAddress.length < 5) {
    const err = new Error("Valid deliveryAddress is required");
    err.statusCode = 400;
    throw err;
  }

  const cart = await getCustomerSupplyCart(cid);
  if (!cart.items || cart.items.length === 0) {
    const err = new Error("Your supplies cart is empty");
    err.statusCode = 400;
    throw err;
  }

  return prisma.$transaction(async (tx) => {
    // Revalidate every item's price, MOQ, and lock SupplyInventory row atomically
    const validatedItems = [];
    for (const item of cart.items) {
      const fresh = await getSupplierProductById(item.productId);
      if (fresh.status !== "APPROVED" || !fresh.availability || fresh.isDeleted) {
        const err = new Error(`${fresh.name} is no longer available`);
        err.statusCode = 400;
        throw err;
      }
      if (item.quantity < 1) {
        const err = new Error(`Minimum order quantity for ${fresh.name} is 1 ${fresh.unit}`);
        err.statusCode = 400;
        throw err;
      }

      const lockedInv = await tx.$queryRaw`
        SELECT id, available_stock, reserved_stock
        FROM supply_inventories
        WHERE product_id = ${fresh.id}
        FOR UPDATE
      `;
      const avail = lockedInv.length > 0 ? Number(lockedInv[0].available_stock) : 0;
      if (item.quantity > avail) {
        const err = new Error(`Insufficient stock for ${fresh.name} (available: ${avail})`);
        err.statusCode = 400;
        throw err;
      }

      await tx.supplyInventory.update({
        where: { productId: fresh.id },
        data: {
          availableStock: { decrement: item.quantity },
          reservedStock: { increment: item.quantity },
        },
      });

      validatedItems.push({
        productId: fresh.id,
        supplierId: fresh.supplierId,
        productName: fresh.name,
        unit: fresh.unit,
        quantity: item.quantity,
        unitPrice: round2(fresh.basePrice),
        discount: round2(fresh.discountAmount || 0),
        finalPrice: round2(fresh.finalPrice),
        totalPrice: round2(fresh.finalPrice * item.quantity),
      });
    }

    // Group by supplierId
    const bySupplier = new Map();
    for (const vi of validatedItems) {
      const list = bySupplier.get(vi.supplierId) || [];
      list.push(vi);
      bySupplier.set(vi.supplierId, list);
    }

    const createdOrders = [];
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
      createdOrders.push(order);
    }

    await tx.customerSupplyCartItem.deleteMany({
      where: { cartId: cart.id },
    });

    return { orders: createdOrders };
  });
}

export async function listCustomerSupplyOrders(customerAccountId) {
  const cid = Number(customerAccountId || 0);
  if (!cid) {
    const err = new Error("Valid customerAccountId is required");
    err.statusCode = 400;
    throw err;
  }

  return prisma.customerSupplyOrder.findMany({
    where: { customerAccountId: cid },
    include: { items: true },
    orderBy: { createdAt: "desc" },
  });
}

export async function cancelCustomerSupplyOrder(customerAccountId, orderId) {
  const cid = Number(customerAccountId || 0);
  const oid = Number(orderId || 0);
  if (!cid || !oid) {
    const err = new Error("Valid customerAccountId and orderId are required");
    err.statusCode = 400;
    throw err;
  }

  return prisma.$transaction(async (tx) => {
    const order = await tx.customerSupplyOrder.findFirst({
      where: { id: oid, customerAccountId: cid },
      include: { items: true },
    });
    if (!order) {
      const err = new Error("Order not found");
      err.statusCode = 404;
      throw err;
    }
    if (order.status !== "PLACED" && order.status !== "CONFIRMED") {
      const err = new Error(`Order in status ${order.status} cannot be cancelled`);
      err.statusCode = 400;
      throw err;
    }

    for (const item of order.items) {
      if (item.productId) {
        await tx.supplyInventory.updateMany({
          where: { productId: item.productId },
          data: {
            availableStock: { increment: item.quantity },
            reservedStock: { decrement: item.quantity },
          },
        });
      }
    }

    return tx.customerSupplyOrder.update({
      where: { id: order.id },
      data: {
        status: "CANCELLED",
        paymentStatus: order.paymentStatus === "PAID" ? "REFUNDED" : order.paymentStatus,
      },
      include: { items: true },
    });
  });
}
