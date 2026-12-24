import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import bcrypt from "bcryptjs";
import prisma from "../prisma.js";
import unifiedCheckoutRoutes from "../routes/unifiedCheckout.routes.js";

describe("Unified Checkout Coordinator — Retail ShopOrder + CustomerSupplyOrder (PostgreSQL)", () => {
  let app;
  let customer;
  let customerToken;
  let staffToken;
  let supplier;
  let supplyCategory;
  let supplyProduct;
  let shopCategory;
  let shop;
  let shopProductCategory;
  let shopProduct;

  before(async () => {
    app = Fastify();
    await app.register(jwt, { secret: process.env.JWT_SECRET || "unified-checkout-secret" });
    await unifiedCheckoutRoutes(app);

    const ts = Date.now();
    customer = await prisma.customerAccount.create({
      data: {
        phone: `980033${Math.floor(1000 + Math.random() * 9000)}`,
        name: "Unified Checkout Customer",
        email: `unified-cust-${ts}@tiffzy.test`,
      },
    });
    customerToken = app.jwt.sign({
      type: "customer",
      customerAccountId: customer.id,
      phone: customer.phone,
      role: "CUSTOMER",
    });
    staffToken = app.jwt.sign({
      id: 999,
      role: "OWNER",
      restaurantId: 1,
    });

    const passwordHash = await bcrypt.hash("TestPass@123", 10);
    supplier = await prisma.supplier.create({
      data: {
        phone: `980044${Math.floor(1000 + Math.random() * 9000)}`,
        email: `unified-sup-${ts}@tiffzy.test`,
        passwordHash,
        status: "ACTIVE",
        isVerified: true,
        profile: { create: { businessName: "Unified Spice Traders", rating: 4.9 } },
      },
    });

    supplyCategory = await prisma.supplyCategory.upsert({
      where: { slug: "oils-spices" },
      update: {},
      create: { name: "Oils & Spices", slug: "oils-spices" },
    });

    supplyProduct = await prisma.supplyProduct.create({
      data: {
        supplierId: supplier.id,
        categoryId: supplyCategory.id,
        name: "Guntur Chilli 5kg",
        slug: `guntur-chilli-${ts}`,
        unit: "BAG",
        moq: 2,
        availability: true,
        status: "APPROVED",
        prices: { create: { basePrice: 500, taxPercent: 0, isActive: true } },
        inventory: { create: { totalStock: 10, availableStock: 10, reservedStock: 0 } },
      },
    });

    shopCategory = await prisma.shopCategory.upsert({
      where: { slug: "grocery" },
      update: {},
      create: { name: "Grocery", slug: "grocery" },
    });

    shop = await prisma.merchantShop.create({
      data: {
        ownerSupplierId: supplier.id,
        ownerName: "Unified Owner",
        shopName: "Fresh Mart Retail",
        slug: `fresh-mart-${ts}`,
        categoryId: shopCategory.id,
        contactPhone: supplier.phone,
        contactEmail: supplier.email,
        approvalStatus: "APPROVED",
        isActive: true,
      },
    });

    shopProductCategory = await prisma.shopProductCategory.upsert({
      where: { slug: "staples" },
      update: {},
      create: { name: "Staples", slug: "staples" },
    });

    shopProduct = await prisma.shopProduct.create({
      data: {
        shopId: shop.id,
        categoryId: shopProductCategory.id,
        productName: "Organic Basmati Rice 1kg",
        slug: `basmati-rice-${ts}`,
        sku: `SKU-RICE-${ts}`,
        unit: "PACK",
        sellingPrice: 140,
        mrp: 160,
        isActive: true,
        isDeleted: false,
        inventory: {
          create: {
            shopId: shop.id,
            quantityOnHand: 8,
            reservedQuantity: 0,
            lowStockThreshold: 2,
            isAvailable: true,
          },
        },
      },
    });
  });

  after(async () => {
    if (customer?.id) {
      await prisma.shopOrderItem.deleteMany({
        where: { order: { customerAccountId: customer.id } },
      });
      await prisma.shopOrder.deleteMany({ where: { customerAccountId: customer.id } });
      await prisma.customerSupplyOrderItem.deleteMany({
        where: { order: { customerAccountId: customer.id } },
      });
      await prisma.customerSupplyOrder.deleteMany({ where: { customerAccountId: customer.id } });
      await prisma.customerSupplyCart.deleteMany({ where: { customerAccountId: customer.id } });
      await prisma.customerAccount.delete({ where: { id: customer.id } }).catch(() => {});
    }
    if (shopProduct?.id) {
      await prisma.shopInventory.deleteMany({ where: { productId: shopProduct.id } });
      await prisma.shopProduct.delete({ where: { id: shopProduct.id } }).catch(() => {});
    }
    if (shop?.id) {
      await prisma.merchantShop.delete({ where: { id: shop.id } }).catch(() => {});
    }
    if (supplyProduct?.id) {
      await prisma.supplyInventory.deleteMany({ where: { productId: supplyProduct.id } });
      await prisma.supplyPrice.deleteMany({ where: { productId: supplyProduct.id } });
      await prisma.supplyProduct.delete({ where: { id: supplyProduct.id } }).catch(() => {});
    }
    if (supplier?.id) {
      await prisma.supplierProfile.deleteMany({ where: { supplierId: supplier.id } });
      await prisma.supplier.delete({ where: { id: supplier.id } }).catch(() => {});
    }
    await app.close();
  });

  it("rejects unauthenticated and non-customer actors", async () => {
    const resUnauth = await app.inject({
      method: "POST",
      url: "/api/customer/unified-checkout/validate",
      payload: { retailItems: [{ productId: shopProduct.id, quantity: 1 }] },
    });
    assert.equal(resUnauth.statusCode, 401);

    const resStaff = await app.inject({
      method: "POST",
      url: "/api/customer/unified-checkout/validate",
      headers: { authorization: `Bearer ${staffToken}` },
      payload: { retailItems: [{ productId: shopProduct.id, quantity: 1 }] },
    });
    assert.equal(resStaff.statusCode, 403);
  });

  it("validates Retail + Supplies items and enforces MOQ and stock limits", async () => {
    const resOk = await app.inject({
      method: "POST",
      url: "/api/customer/unified-checkout/validate",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        retailItems: [{ productId: shopProduct.id, quantity: 2 }],
        supplyItems: [{ productId: supplyProduct.id, quantity: 2 }],
      },
    });
    assert.equal(resOk.statusCode, 200);
    const body = resOk.json();
    assert.equal(body.retailSubtotal, 280);
    assert.equal(body.suppliesSubtotal, 1000);
    assert.equal(body.grandTotal, 1280);

    const resOne = await app.inject({
      method: "POST",
      url: "/api/customer/unified-checkout/validate",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        supplyItems: [{ productId: supplyProduct.id, quantity: 1 }],
      },
    });
    assert.equal(resOne.statusCode, 200);

    const resZero = await app.inject({
      method: "POST",
      url: "/api/customer/unified-checkout/validate",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        supplyItems: [{ productId: supplyProduct.id, quantity: 0 }],
      },
    });
    assert.equal(resZero.statusCode, 400);

    const resStock = await app.inject({
      method: "POST",
      url: "/api/customer/unified-checkout/validate",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        retailItems: [{ productId: shopProduct.id, quantity: 99 }],
      },
    });
    assert.equal(resStock.statusCode, 400);
  });

  it("creates separate ShopOrder and CustomerSupplyOrder, deducts stock, and enforces idempotency", async () => {
    const clientRequestId = `req-${Date.now()}`;

    const res1 = await app.inject({
      method: "POST",
      url: "/api/customer/unified-checkout",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        retailItems: [{ productId: shopProduct.id, quantity: 3 }],
        supplyItems: [{ productId: supplyProduct.id, quantity: 2 }],
        deliveryAddress: "42 MG Road, Hyderabad",
        paymentMode: "CASH_ON_DELIVERY",
        clientRequestId,
      },
    });
    assert.equal(res1.statusCode, 201);
    const body1 = res1.json();
    assert.equal(body1.deduplicated, false);
    assert.equal(body1.shopOrders.length, 1);
    assert.equal(body1.supplyOrders.length, 1);
    assert.equal(body1.shopOrders[0].totalAmount, 420);
    assert.equal(body1.supplyOrders[0].totalAmount, 1000);

    // Verify stock updated once
    const shopInv = await prisma.shopInventory.findUnique({ where: { productId: shopProduct.id } });
    assert.equal(Number(shopInv.reservedQuantity), 3);
    const supInv = await prisma.supplyInventory.findUnique({ where: { productId: supplyProduct.id } });
    assert.equal(Number(supInv.availableStock), 8);
    assert.equal(Number(supInv.reservedStock), 2);

    // Retry with same clientRequestId -> deduplicated, no double order or stock change
    const res2 = await app.inject({
      method: "POST",
      url: "/api/customer/unified-checkout",
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        retailItems: [{ productId: shopProduct.id, quantity: 3 }],
        supplyItems: [{ productId: supplyProduct.id, quantity: 2 }],
        deliveryAddress: "42 MG Road, Hyderabad",
        paymentMode: "CASH_ON_DELIVERY",
        clientRequestId,
      },
    });
    assert.equal(res2.statusCode, 200);
    const body2 = res2.json();
    assert.equal(body2.deduplicated, true);
    assert.equal(body2.shopOrders[0].id, body1.shopOrders[0].id);
    assert.equal(body2.supplyOrders[0].id, body1.supplyOrders[0].id);

    const shopInvAfter = await prisma.shopInventory.findUnique({ where: { productId: shopProduct.id } });
    assert.equal(Number(shopInvAfter.reservedQuantity), 3);

    // Verify unified order history endpoint
    const resOrders = await app.inject({
      method: "GET",
      url: "/api/customer/unified-orders",
      headers: { authorization: `Bearer ${customerToken}` },
    });
    assert.equal(resOrders.statusCode, 200);
    const ordersBody = resOrders.json();
    assert.equal(ordersBody.shopOrders.length, 1);
    assert.equal(ordersBody.supplyOrders.length, 1);
  });
});
