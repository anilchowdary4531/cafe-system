import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import bcrypt from "bcryptjs";
import prisma from "../prisma.js";
import customerShopRoutes from "../routes/customerShop.routes.js";

describe("Phase 3A — Customer Retail Shop Discovery & Product Search (PostgreSQL)", () => {
  let app;
  let merchantUser;
  let groceryCategoryId;
  let pharmacyCategoryId;
  let shopNear;
  let shopFar;
  let shopPending;
  let shopNoProducts;
  let prodInStock;
  let prodZeroStock;
  let prodInactive;
  let prodFar;

  before(async () => {
    app = Fastify();
    await customerShopRoutes(app);

    const passwordHash = await bcrypt.hash("TestPass@123", 10);
    merchantUser = await prisma.user.create({
      data: {
        name: "Phase3A Shop Owner",
        email: `phase3a-owner-${Date.now()}@tiffzy.test`,
        password: passwordHash,
        role: "MERCHANT",
        isActive: true,
      },
    });

    const catGrocery = await prisma.shopCategory.upsert({
      where: { slug: "grocery" },
      update: {},
      create: { name: "Grocery", slug: "grocery", requiredDocuments: ["OWNER_ID"], sortOrder: 1 },
    });
    const catPharmacy = await prisma.shopCategory.upsert({
      where: { slug: "pharmacy" },
      update: {},
      create: { name: "Pharmacy", slug: "pharmacy", requiredDocuments: ["OWNER_ID"], sortOrder: 3 },
    });
    groceryCategoryId = catGrocery.id;
    pharmacyCategoryId = catPharmacy.id;

    // 1. Approved & active shop near Hyderabad (17.3850, 78.4867)
    shopNear = await prisma.merchantShop.create({
      data: {
        ownerUserId: merchantUser.id,
        ownerName: merchantUser.name,
        shopName: "Charminar Fresh Mart",
        slug: `p3a-near-${Date.now()}`,
        categoryId: groceryCategoryId,
        contactPhone: "9876522221",
        contactEmail: merchantUser.email,
        gstNumber: "36ABCDE1234F1Z5",
        approvalStatus: "APPROVED",
        isActive: true,
        addresses: {
          create: {
            addressLine1: "10 Charminar Rd",
            city: "Hyderabad",
            state: "Telangana",
            pincode: "500002",
            latitude: 17.386,
            longitude: 78.487,
            isPrimary: true,
          },
        },
      },
    });

    // 2. Approved & active shop ~45km away
    shopFar = await prisma.merchantShop.create({
      data: {
        ownerUserId: merchantUser.id,
        ownerName: merchantUser.name,
        shopName: "Far MedPlus",
        slug: `p3a-far-${Date.now()}`,
        categoryId: pharmacyCategoryId,
        contactPhone: "9876522222",
        contactEmail: merchantUser.email,
        approvalStatus: "APPROVED",
        isActive: true,
        addresses: {
          create: {
            addressLine1: "Highway 44",
            city: "Shadnagar",
            state: "Telangana",
            pincode: "509216",
            latitude: 17.07,
            longitude: 78.2,
            isPrimary: true,
          },
        },
      },
    });

    // 3. Pending shop (must NEVER appear in discovery)
    shopPending = await prisma.merchantShop.create({
      data: {
        ownerUserId: merchantUser.id,
        ownerName: merchantUser.name,
        shopName: "Secret Pending Shop",
        slug: `p3a-pend-${Date.now()}`,
        categoryId: groceryCategoryId,
        contactPhone: "9876522223",
        contactEmail: merchantUser.email,
        approvalStatus: "PENDING_APPROVAL",
        isActive: false,
        addresses: {
          create: {
            addressLine1: "11 Charminar Rd",
            city: "Hyderabad",
            state: "Telangana",
            pincode: "500002",
            latitude: 17.385,
            longitude: 78.486,
            isPrimary: true,
          },
        },
      },
    });

    // 4. Approved shop with ZERO active products (must NOT appear in discovery)
    shopNoProducts = await prisma.merchantShop.create({
      data: {
        ownerUserId: merchantUser.id,
        ownerName: merchantUser.name,
        shopName: "Empty Catalogue Shop",
        slug: `p3a-empty-${Date.now()}`,
        categoryId: groceryCategoryId,
        contactPhone: "9876522224",
        contactEmail: merchantUser.email,
        approvalStatus: "APPROVED",
        isActive: true,
        addresses: {
          create: {
            addressLine1: "12 Charminar Rd",
            city: "Hyderabad",
            state: "Telangana",
            pincode: "500002",
            latitude: 17.385,
            longitude: 78.486,
            isPrimary: true,
          },
        },
      },
    });

    prodInStock = await prisma.shopProduct.create({
      data: {
        shopId: shopNear.id,
        productName: "Farm Fresh Milk 1L",
        slug: `milk-${Date.now()}`,
        sku: "MILK-1L",
        unit: "LITER",
        sellingPrice: 64,
        mrp: 70,
        isActive: true,
        inventory: {
          create: {
            shopId: shopNear.id,
            quantityOnHand: 20,
            reservedQuantity: 2,
            lowStockThreshold: 5,
            isAvailable: true,
          },
        },
      },
    });

    prodZeroStock = await prisma.shopProduct.create({
      data: {
        shopId: shopNear.id,
        productName: "Sold Out Bread",
        slug: `bread-${Date.now()}`,
        sku: "BREAD-1",
        unit: "PACK",
        sellingPrice: 40,
        isActive: true,
        inventory: {
          create: {
            shopId: shopNear.id,
            quantityOnHand: 0,
            reservedQuantity: 0,
            lowStockThreshold: 5,
            isAvailable: false,
          },
        },
      },
    });

    prodInactive = await prisma.shopProduct.create({
      data: {
        shopId: shopNear.id,
        productName: "Hidden Inactive Item",
        slug: `hid-${Date.now()}`,
        sku: "HID-1",
        unit: "PIECE",
        sellingPrice: 100,
        isActive: false,
      },
    });

    prodFar = await prisma.shopProduct.create({
      data: {
        shopId: shopFar.id,
        productName: "Vitamin C Tablets",
        slug: `vitc-${Date.now()}`,
        sku: "VITC-1",
        unit: "PACK",
        sellingPrice: 120,
        isActive: true,
        inventory: {
          create: {
            shopId: shopFar.id,
            quantityOnHand: 15,
            reservedQuantity: 0,
            lowStockThreshold: 3,
            isAvailable: true,
          },
        },
      },
    });
  });

  after(async () => {
    const shopIds = [shopNear?.id, shopFar?.id, shopPending?.id, shopNoProducts?.id].filter(Boolean);
    await prisma.shopInventory.deleteMany({ where: { shopId: { in: shopIds } } });
    await prisma.shopProduct.deleteMany({ where: { shopId: { in: shopIds } } });
    await prisma.shopAddress.deleteMany({ where: { shopId: { in: shopIds } } });
    await prisma.merchantShop.deleteMany({ where: { id: { in: shopIds } } });
    await prisma.user.deleteMany({ where: { email: { contains: "phase3a-" } } });
    await app.close();
  });

  it("discovers nearby approved shops with active catalogues within radius and hides private fields", async () => {
    const badCoords = await app.inject({
      method: "GET",
      url: "/api/customer/shops/nearby?lat=120&lng=78.48",
    });
    assert.equal(badCoords.statusCode, 400);

    const nearbyRes = await app.inject({
      method: "GET",
      url: "/api/customer/shops/nearby?lat=17.385&lng=78.4867&radiusKm=10",
    });
    assert.equal(nearbyRes.statusCode, 200);
    const body = nearbyRes.json();
    const ids = body.shops.map((s) => s.id);
    assert.ok(ids.includes(shopNear.id));
    assert.ok(!ids.includes(shopFar.id));
    assert.ok(!ids.includes(shopPending.id));
    assert.ok(!ids.includes(shopNoProducts.id));

    // Never leaks private KYC / owner details
    const shopObj = body.shops.find((s) => s.id === shopNear.id);
    assert.equal(shopObj.gstNumber, undefined);
    assert.equal(shopObj.ownerUserId, undefined);
    assert.ok(shopObj.distanceKm >= 0 && shopObj.distanceKm < 2);
  });

  it("filters shops by category and search query", async () => {
    const catRes = await app.inject({
      method: "GET",
      url: `/api/customer/shops/search?categoryId=${pharmacyCategoryId}&q=Far`,
    });
    assert.equal(catRes.statusCode, 200);
    assert.equal(catRes.json().shops.length, 1);
    assert.equal(catRes.json().shops[0].id, shopFar.id);
  });

  it("lists shop products with accurate stock availability, rejects cross-shop access, and hides pending shops", async () => {
    // Pending shop returns 404
    const pendingRes = await app.inject({
      method: "GET",
      url: `/api/customer/shops/${shopPending.id}/products`,
    });
    assert.equal(pendingRes.statusCode, 404);

    // List products for shopNear: shows active items (both in-stock and out-of-stock) but NOT inactive items
    const listRes = await app.inject({
      method: "GET",
      url: `/api/customer/shops/${shopNear.id}/products?sortBy=price_asc`,
    });
    assert.equal(listRes.statusCode, 200);
    const prods = listRes.json().products;
    const prodIds = prods.map((p) => p.id);
    assert.ok(prodIds.includes(prodInStock.id));
    assert.ok(prodIds.includes(prodZeroStock.id));
    assert.ok(!prodIds.includes(prodInactive.id));

    const milk = prods.find((p) => p.id === prodInStock.id);
    assert.equal(milk.isPurchasable, true);
    assert.equal(milk.availableQuantity, 18); // 20 onHand - 2 reserved

    const bread = prods.find((p) => p.id === prodZeroStock.id);
    assert.equal(bread.isPurchasable, false);
    assert.equal(bread.stockStatus, "OUT_OF_STOCK");

    // inStockOnly=true excludes zero-stock bread
    const inStockRes = await app.inject({
      method: "GET",
      url: `/api/customer/shops/${shopNear.id}/products?inStockOnly=true`,
    });
    assert.equal(inStockRes.statusCode, 200);
    assert.ok(!inStockRes.json().products.some((p) => p.id === prodZeroStock.id));

    // Cross-shop product detail rejected with 404
    const crossProd = await app.inject({
      method: "GET",
      url: `/api/customer/shops/${shopNear.id}/products/${prodFar.id}`,
    });
    assert.equal(crossProd.statusCode, 404);

    // Valid product detail returns 200
    const detailRes = await app.inject({
      method: "GET",
      url: `/api/customer/shops/${shopNear.id}/products/${prodInStock.id}`,
    });
    assert.equal(detailRes.statusCode, 200);
    assert.equal(detailRes.json().product.productName, "Farm Fresh Milk 1L");
  });
});
