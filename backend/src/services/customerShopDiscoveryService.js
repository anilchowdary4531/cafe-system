import fs from "node:fs";
import path from "node:path";
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import prisma from "../prisma.js";
import { getStorageDriver, getUploadsRoot } from "./storageService.js";
import { ensureDefaultShopCategories } from "./shopOnboardingService.js";

const DEFAULT_RADIUS_KM = 15;
const MAX_RADIUS_KM = 50;

export function validateCoordinates(latRaw, lngRaw, radiusRaw) {
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    const err = new Error("Valid latitude between -90 and 90 is required");
    err.statusCode = 400;
    throw err;
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    const err = new Error("Valid longitude between -180 and 180 is required");
    err.statusCode = 400;
    throw err;
  }
  let radiusKm = DEFAULT_RADIUS_KM;
  if (radiusRaw !== undefined && radiusRaw !== null && radiusRaw !== "") {
    radiusKm = Number(radiusRaw);
    if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > MAX_RADIUS_KM) {
      const err = new Error(`Radius must be between 0 and ${MAX_RADIUS_KM} km`);
      err.statusCode = 400;
      throw err;
    }
  }
  return { lat, lng, radiusKm };
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

function serializePublicShop(shop, distanceKm = null) {
  const primaryAddress = shop.addresses?.find((a) => a.isPrimary) || shop.addresses?.[0] || null;
  return {
    id: shop.id,
    shopName: shop.shopName,
    slug: shop.slug,
    description: shop.description || null,
    category: shop.category
      ? { id: shop.category.id, name: shop.category.name, slug: shop.category.slug }
      : null,
    address: primaryAddress
      ? {
          addressLine1: primaryAddress.addressLine1,
          addressLine2: primaryAddress.addressLine2 || null,
          city: primaryAddress.city,
          state: primaryAddress.state,
          pincode: primaryAddress.pincode,
          latitude: primaryAddress.latitude,
          longitude: primaryAddress.longitude,
        }
      : null,
    distanceKm,
    isAvailable: true,
    activeProductCount: shop._count?.products ?? undefined,
  };
}

function serializePublicProduct(product, shopId) {
  const inv = product.inventory;
  const onHand = inv ? Number(inv.quantityOnHand) : 0;
  const reserved = inv ? Number(inv.reservedQuantity) : 0;
  const threshold = inv ? Number(inv.lowStockThreshold) : 5;
  const availableQuantity = Math.max(0, Number((onHand - reserved).toFixed(3)));
  const isPurchasable = availableQuantity > 0;
  const stockStatus = !isPurchasable
    ? "OUT_OF_STOCK"
    : availableQuantity <= threshold
    ? "LOW_STOCK"
    : "IN_STOCK";

  return {
    id: product.id,
    shopId,
    productName: product.productName,
    slug: product.slug,
    description: product.description || null,
    brand: product.brand || null,
    unit: product.unit,
    sellingPrice: product.sellingPrice,
    mrp: product.mrp || null,
    category: product.category
      ? { id: product.category.id, name: product.category.name, slug: product.category.slug }
      : null,
    isAvailable: isPurchasable,
    isPurchasable,
    availableQuantity,
    stockStatus,
    images: (product.images || []).map((img) => ({
      id: img.id,
      isPrimary: img.isPrimary,
      sortOrder: img.sortOrder,
      url: `/api/customer/shops/${shopId}/products/${product.id}/images/${img.id}`,
    })),
  };
}

export async function listCustomerShopCategories() {
  await ensureDefaultShopCategories(prisma);
  return prisma.shopCategory.findMany({
    where: { isActive: true },
    select: { id: true, name: true, slug: true, description: true, sortOrder: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

export async function discoverNearbyShops(query = {}) {
  const { lat, lng, radiusKm } = validateCoordinates(query.lat, query.lng, query.radiusKm);
  const page = Math.max(1, Number.parseInt(query.page || "1", 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(query.limit || "20", 10) || 20));

  const latDelta = radiusKm / 111.045;
  const lngDelta = radiusKm / (111.32 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));

  const where = {
    approvalStatus: "APPROVED",
    isActive: true,
    products: {
      some: { isActive: true, isDeleted: false },
    },
    addresses: {
      some: {
        isPrimary: true,
        latitude: { gte: lat - latDelta, lte: lat + latDelta },
        longitude: { gte: lng - lngDelta, lte: lng + lngDelta },
      },
    },
  };

  if (query.categoryId) {
    const catId = Number(query.categoryId);
    if (Number.isInteger(catId) && catId > 0) where.categoryId = catId;
  }

  if (query.q && String(query.q).trim()) {
    const q = String(query.q).trim();
    where.OR = [
      { shopName: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
    ];
  }

  const candidates = await prisma.merchantShop.findMany({
    where,
    select: {
      id: true,
      shopName: true,
      slug: true,
      description: true,
      category: { select: { id: true, name: true, slug: true } },
      addresses: {
        where: { isPrimary: true },
        take: 1,
        select: {
          addressLine1: true,
          addressLine2: true,
          city: true,
          state: true,
          pincode: true,
          latitude: true,
          longitude: true,
          isPrimary: true,
        },
      },
      _count: {
        select: { products: { where: { isActive: true, isDeleted: false } } },
      },
    },
  });

  const withinRadius = candidates
    .map((shop) => {
      const addr = shop.addresses?.[0];
      if (!addr) return null;
      const dist = haversineKm(lat, lng, addr.latitude, addr.longitude);
      if (dist > radiusKm) return null;
      return serializePublicShop(shop, dist);
    })
    .filter(Boolean)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  const total = withinRadius.length;
  const paged = withinRadius.slice((page - 1) * limit, page * limit);

  return {
    shops: paged,
    center: { lat, lng, radiusKm },
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function searchCustomerShops(query = {}) {
  if (query.lat !== undefined && query.lng !== undefined && query.lat !== "" && query.lng !== "") {
    return discoverNearbyShops(query);
  }

  const page = Math.max(1, Number.parseInt(query.page || "1", 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(query.limit || "20", 10) || 20));
  const skip = (page - 1) * limit;

  const where = {
    approvalStatus: "APPROVED",
    isActive: true,
    products: {
      some: { isActive: true, isDeleted: false },
    },
  };

  if (query.categoryId) {
    const catId = Number(query.categoryId);
    if (Number.isInteger(catId) && catId > 0) where.categoryId = catId;
  }

  if (query.q && String(query.q).trim()) {
    const q = String(query.q).trim();
    where.OR = [
      { shopName: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.merchantShop.findMany({
      where,
      select: {
        id: true,
        shopName: true,
        slug: true,
        description: true,
        category: { select: { id: true, name: true, slug: true } },
        addresses: {
          where: { isPrimary: true },
          take: 1,
          select: {
            addressLine1: true,
            addressLine2: true,
            city: true,
            state: true,
            pincode: true,
            latitude: true,
            longitude: true,
            isPrimary: true,
          },
        },
        _count: {
          select: { products: { where: { isActive: true, isDeleted: false } } },
        },
      },
      orderBy: { shopName: "asc" },
      skip,
      take: limit,
    }),
    prisma.merchantShop.count({ where }),
  ]);

  return {
    shops: rows.map((s) => serializePublicShop(s, null)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

async function getApprovedPublicShopOrThrow(shopId) {
  const parsedId = Number(shopId || 0);
  if (!Number.isInteger(parsedId) || parsedId <= 0) {
    const err = new Error("Invalid shopId");
    err.statusCode = 400;
    throw err;
  }

  const shop = await prisma.merchantShop.findFirst({
    where: { id: parsedId, approvalStatus: "APPROVED", isActive: true },
    select: {
      id: true,
      shopName: true,
      slug: true,
      description: true,
      category: { select: { id: true, name: true, slug: true } },
      addresses: {
        where: { isPrimary: true },
        take: 1,
        select: {
          addressLine1: true,
          addressLine2: true,
          city: true,
          state: true,
          pincode: true,
          latitude: true,
          longitude: true,
          isPrimary: true,
        },
      },
      _count: {
        select: { products: { where: { isActive: true, isDeleted: false } } },
      },
    },
  });

  if (!shop) {
    const err = new Error("Retail shop not found");
    err.statusCode = 404;
    throw err;
  }

  return shop;
}

export async function getCustomerShopDetail(shopId, query = {}) {
  const shop = await getApprovedPublicShopOrThrow(shopId);
  let distanceKm = null;
  if (query.lat !== undefined && query.lng !== undefined && query.lat !== "" && query.lng !== "") {
    const { lat, lng } = validateCoordinates(query.lat, query.lng);
    const addr = shop.addresses?.[0];
    if (addr) distanceKm = haversineKm(lat, lng, addr.latitude, addr.longitude);
  }
  return serializePublicShop(shop, distanceKm);
}

export async function listCustomerShopProducts(shopId, query = {}) {
  const shop = await getApprovedPublicShopOrThrow(shopId);
  const page = Math.max(1, Number.parseInt(query.page || "1", 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(query.limit || "20", 10) || 20));
  const skip = (page - 1) * limit;

  const where = {
    shopId: shop.id,
    isActive: true,
    isDeleted: false,
  };

  if (query.categoryId) {
    const catId = Number(query.categoryId);
    if (Number.isInteger(catId) && catId > 0) where.categoryId = catId;
  }

  if (query.inStockOnly === "true") {
    where.inventory = { isAvailable: true };
  }

  if (query.q && String(query.q).trim()) {
    const q = String(query.q).trim();
    where.OR = [
      { productName: { contains: q, mode: "insensitive" } },
      { brand: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
    ];
  }

  let orderBy = { createdAt: "desc" };
  if (query.sortBy === "price_asc") orderBy = { sellingPrice: "asc" };
  else if (query.sortBy === "price_desc") orderBy = { sellingPrice: "desc" };
  else if (query.sortBy === "name_asc") orderBy = { productName: "asc" };

  const [rows, total] = await Promise.all([
    prisma.shopProduct.findMany({
      where,
      include: {
        category: { select: { id: true, name: true, slug: true } },
        inventory: { select: { quantityOnHand: true, reservedQuantity: true, lowStockThreshold: true } },
        images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { id: "asc" }] },
      },
      orderBy,
      skip,
      take: limit,
    }),
    prisma.shopProduct.count({ where }),
  ]);

  return {
    shop: serializePublicShop(shop),
    products: rows.map((p) => serializePublicProduct(p, shop.id)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getCustomerShopProductDetail(shopId, productId) {
  const shop = await getApprovedPublicShopOrThrow(shopId);
  const parsedProductId = Number(productId || 0);
  if (!Number.isInteger(parsedProductId) || parsedProductId <= 0) {
    const err = new Error("Invalid productId");
    err.statusCode = 400;
    throw err;
  }

  const product = await prisma.shopProduct.findFirst({
    where: {
      id: parsedProductId,
      shopId: shop.id,
      isActive: true,
      isDeleted: false,
    },
    include: {
      category: { select: { id: true, name: true, slug: true } },
      inventory: { select: { quantityOnHand: true, reservedQuantity: true, lowStockThreshold: true } },
      images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { id: "asc" }] },
    },
  });

  if (!product) {
    const err = new Error("Product not found in this shop");
    err.statusCode = 404;
    throw err;
  }

  return {
    shop: serializePublicShop(shop),
    product: serializePublicProduct(product, shop.id),
  };
}

export async function readPublicShopProductImage(shopId, productId, imageId) {
  const shop = await getApprovedPublicShopOrThrow(shopId);
  const parsedProductId = Number(productId || 0);
  const parsedImageId = Number(imageId || 0);
  if (!parsedProductId || !parsedImageId) {
    const err = new Error("Invalid image request");
    err.statusCode = 400;
    throw err;
  }

  const img = await prisma.shopProductImage.findFirst({
    where: {
      id: parsedImageId,
      productId: parsedProductId,
      product: { shopId: shop.id, isActive: true, isDeleted: false },
    },
  });

  if (!img) {
    const err = new Error("Product image not found");
    err.statusCode = 404;
    throw err;
  }

  const key = String(img.storageKey || "").replace(/^\/+/, "");
  if (!key || key.includes("..") || !key.startsWith("shop-products/")) {
    const err = new Error("Invalid image key");
    err.statusCode = 404;
    throw err;
  }

  const driver = getStorageDriver();
  const bucket = process.env.AWS_S3_BUCKET || process.env.S3_BUCKET || "";
  if (driver === "s3" && bucket) {
    const s3 = new S3Client({ region: process.env.AWS_REGION || "ap-south-1" });
    const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return { stream: res.Body, mimeType: img.mimeType };
  }

  const filePath = path.join(getUploadsRoot(), key);
  if (!fs.existsSync(filePath)) {
    const err = new Error("Image file not found");
    err.statusCode = 404;
    throw err;
  }

  return { stream: fs.createReadStream(filePath), mimeType: img.mimeType };
}
