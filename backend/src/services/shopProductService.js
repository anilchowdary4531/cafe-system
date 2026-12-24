import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import prisma from "../prisma.js";
import { getStorageDriver, getUploadsRoot } from "./storageService.js";
import { detectShopDocumentMime } from "./shopDocumentService.js";

export const MAX_SHOP_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_PRODUCT_IMAGE_MIMES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

export const ALLOWED_PRODUCT_UNITS = new Set([
  "PIECE",
  "KG",
  "GRAM",
  "LITER",
  "ML",
  "PACK",
  "BOX",
  "DOZEN",
]);

const DEFAULT_PRODUCT_CATEGORIES = [
  { name: "Fresh Produce", slug: "fresh-produce", sortOrder: 1 },
  { name: "Dairy & Eggs", slug: "dairy-eggs", sortOrder: 2 },
  { name: "Staples & Grains", slug: "staples-grains", sortOrder: 3 },
  { name: "Beverages", slug: "beverages", sortOrder: 4 },
  { name: "Snacks & Packaged", slug: "snacks-packaged", sortOrder: 5 },
  { name: "Personal Care", slug: "personal-care", sortOrder: 6 },
  { name: "Household Essentials", slug: "household-essentials", sortOrder: 7 },
  { name: "Pharmacy & Health", slug: "pharmacy-health", sortOrder: 8 },
  { name: "Stationery & Office", slug: "stationery-office", sortOrder: 9 },
  { name: "Electronics & Accessories", slug: "electronics-accessories", sortOrder: 10 },
  { name: "Other", slug: "other", sortOrder: 11 },
];

const slugify = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function getS3Client() {
  return new S3Client({ region: process.env.AWS_REGION || "ap-south-1" });
}

function getS3Bucket() {
  return process.env.AWS_S3_BUCKET || process.env.S3_BUCKET || "";
}

const safeProductImageKey = (key) => {
  const normalized = String(key || "").replace(/^\/+/, "");
  if (!normalized || normalized.includes("..") || !normalized.startsWith("shop-products/")) {
    return "";
  }
  return normalized;
};

export async function ensureDefaultShopProductCategories(db = prisma) {
  const count = await db.shopProductCategory.count();
  if (count >= DEFAULT_PRODUCT_CATEGORIES.length) return;
  for (const cat of DEFAULT_PRODUCT_CATEGORIES) {
    await db.shopProductCategory.upsert({
      where: { slug: cat.slug },
      update: {},
      create: {
        name: cat.name,
        slug: cat.slug,
        sortOrder: cat.sortOrder,
        isActive: true,
      },
    });
  }
}

export async function listShopProductCategories(db = prisma) {
  await ensureDefaultShopProductCategories(db);
  return db.shopProductCategory.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

function resolveOwnerWhereFromJwt(jwtUser) {
  if (!jwtUser || jwtUser.type === "customer") {
    const err = new Error("Partner authentication required");
    err.statusCode = 403;
    throw err;
  }
  if (jwtUser.isRefresh) {
    const err = new Error("Refresh token cannot be used for shop operations");
    err.statusCode = 401;
    throw err;
  }

  const role = String(jwtUser.role || "").toUpperCase();
  if (role === "SUPPLIER") {
    const supplierId = Number(jwtUser.supplierId || 0);
    if (!supplierId) {
      const err = new Error("Supplier identity missing in token");
      err.statusCode = 401;
      throw err;
    }
    return { role, ownerWhere: { ownerSupplierId: supplierId }, supplierId, userId: null };
  }

  if (role === "MERCHANT") {
    const userId = Number(jwtUser.id || jwtUser.userId || 0);
    if (!userId) {
      const err = new Error("Merchant identity missing in token");
      err.statusCode = 401;
      throw err;
    }
    return { role, ownerWhere: { ownerUserId: userId }, supplierId: null, userId };
  }

  const err = new Error("Only approved retail shop owners can manage retail products");
  err.statusCode = 403;
  throw err;
}

/**
 * List all APPROVED & active shops owned by the authenticated SUPPLIER or MERCHANT.
 */
export async function listOwnedApprovedShops(jwtUser) {
  const { ownerWhere } = resolveOwnerWhereFromJwt(jwtUser);
  return prisma.merchantShop.findMany({
    where: {
      ...ownerWhere,
      approvalStatus: "APPROVED",
      isActive: true,
    },
    include: {
      category: { select: { id: true, name: true, slug: true } },
      addresses: { where: { isPrimary: true }, take: 1 },
    },
    orderBy: [{ createdAt: "asc" }],
  });
}

/**
 * Verify that the authenticated partner owns the target shop AND that the shop is APPROVED & active.
 */
export async function resolveOwnedApprovedShop({ jwtUser, shopId }) {
  const { role, supplierId, userId } = resolveOwnerWhereFromJwt(jwtUser);
  const parsedShopId = Number(shopId || 0);
  if (!Number.isInteger(parsedShopId) || parsedShopId <= 0) {
    const err = new Error("Valid shopId is required");
    err.statusCode = 400;
    throw err;
  }

  const shop = await prisma.merchantShop.findUnique({
    where: { id: parsedShopId },
    include: { category: { select: { id: true, name: true, slug: true } } },
  });

  if (!shop) {
    const err = new Error("Shop not found");
    err.statusCode = 404;
    throw err;
  }

  const ownsShop =
    (role === "SUPPLIER" && shop.ownerSupplierId === supplierId) ||
    (role === "MERCHANT" && shop.ownerUserId === userId);

  if (!ownsShop) {
    const err = new Error("You do not have permission to access this shop");
    err.statusCode = 403;
    throw err;
  }

  if (shop.approvalStatus !== "APPROVED" || !shop.isActive) {
    const err = new Error(`Shop is ${shop.approvalStatus} and cannot manage retail products`);
    err.statusCode = 403;
    err.code = "SHOP_NOT_APPROVED";
    throw err;
  }

  return shop;
}

function validateProductPayload(payload = {}, { partial = false } = {}) {
  const data = {};

  if (!partial || payload.productName !== undefined) {
    const productName = String(payload.productName || "").trim();
    if (!productName || productName.length < 2 || productName.length > 160) {
      const err = new Error("Product name must be between 2 and 160 characters");
      err.statusCode = 400;
      throw err;
    }
    data.productName = productName;
  }

  if (!partial || payload.sku !== undefined) {
    const sku = String(payload.sku || "").trim().toUpperCase();
    if (!sku || sku.length < 2 || sku.length > 64 || !/^[A-Z0-9._-]+$/.test(sku)) {
      const err = new Error("SKU must be 2-64 alphanumeric characters (A-Z, 0-9, ., _, -)");
      err.statusCode = 400;
      throw err;
    }
    data.sku = sku;
  }

  if (!partial || payload.unit !== undefined) {
    const unit = String(payload.unit || "PIECE").trim().toUpperCase();
    if (!ALLOWED_PRODUCT_UNITS.has(unit)) {
      const err = new Error(`Unsupported unit. Allowed: ${Array.from(ALLOWED_PRODUCT_UNITS).join(", ")}`);
      err.statusCode = 400;
      throw err;
    }
    data.unit = unit;
  }

  if (!partial || payload.sellingPrice !== undefined) {
    const sellingPrice = Number(payload.sellingPrice);
    if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) {
      const err = new Error("Selling price must be greater than 0");
      err.statusCode = 400;
      throw err;
    }
    data.sellingPrice = Number(sellingPrice.toFixed(2));
  }

  if (payload.mrp !== undefined) {
    if (payload.mrp === null || payload.mrp === "") {
      data.mrp = null;
    } else {
      const mrp = Number(payload.mrp);
      if (!Number.isFinite(mrp) || mrp <= 0) {
        const err = new Error("MRP must be a positive number");
        err.statusCode = 400;
        throw err;
      }
      data.mrp = Number(mrp.toFixed(2));
    }
  }

  if (payload.taxRate !== undefined) {
    const taxRate = Number(payload.taxRate);
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      const err = new Error("Tax rate must be between 0 and 100");
      err.statusCode = 400;
      throw err;
    }
    data.taxRate = Number(taxRate.toFixed(2));
  }

  if (payload.isTaxInclusive !== undefined) {
    data.isTaxInclusive = Boolean(payload.isTaxInclusive);
  }

  if (payload.description !== undefined) {
    data.description = payload.description ? String(payload.description).trim() : null;
  }

  if (payload.brand !== undefined) {
    data.brand = payload.brand ? String(payload.brand).trim() : null;
  }

  if (payload.isActive !== undefined) {
    data.isActive = Boolean(payload.isActive);
  }

  if (payload.categoryId !== undefined) {
    data.categoryId = payload.categoryId ? Number(payload.categoryId) : null;
  }

  return data;
}

export async function createShopProduct({ jwtUser, shopId, payload = {} }) {
  const shop = await resolveOwnedApprovedShop({ jwtUser, shopId });
  const data = validateProductPayload(payload, { partial: false });

  if (data.mrp !== undefined && data.mrp !== null && data.mrp < data.sellingPrice) {
    const err = new Error("MRP cannot be less than selling price");
    err.statusCode = 400;
    throw err;
  }

  if (data.categoryId) {
    await ensureDefaultShopProductCategories(prisma);
    const cat = await prisma.shopProductCategory.findUnique({ where: { id: data.categoryId } });
    if (!cat || !cat.isActive) {
      const err = new Error("Invalid or inactive product category");
      err.statusCode = 400;
      throw err;
    }
  }

  const baseSlug = slugify(data.productName) || "product";
  const slug = `${baseSlug}-${crypto.randomBytes(3).toString("hex")}`;

  try {
    return await prisma.shopProduct.create({
      data: {
        shopId: shop.id,
        slug,
        ...data,
      },
      include: {
        category: true,
        images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { id: "asc" }] },
      },
    });
  } catch (err) {
    if (err?.code === "P2002") {
      const conflict = new Error("A product with this SKU already exists in your shop");
      conflict.statusCode = 409;
      conflict.code = "DUPLICATE_SKU";
      throw conflict;
    }
    throw err;
  }
}

export async function listShopProducts({ jwtUser, shopId, query = {} }) {
  const shop = await resolveOwnedApprovedShop({ jwtUser, shopId });

  const page = Math.max(1, Number.parseInt(query.page || "1", 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit || "20", 10) || 20));
  const skip = (page - 1) * limit;

  const where = {
    shopId: shop.id,
    isDeleted: false,
  };

  if (query.categoryId) {
    const catId = Number(query.categoryId);
    if (Number.isInteger(catId) && catId > 0) where.categoryId = catId;
  }

  if (query.isActive === "true") where.isActive = true;
  if (query.isActive === "false") where.isActive = false;

  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim();
    where.OR = [
      { productName: { contains: q, mode: "insensitive" } },
      { sku: { contains: q, mode: "insensitive" } },
      { brand: { contains: q, mode: "insensitive" } },
    ];
  }

  const allowedSort = new Set(["createdAt", "productName", "sellingPrice", "updatedAt"]);
  const sortBy = allowedSort.has(query.sortBy) ? query.sortBy : "createdAt";
  const sortDir = query.sortDir === "asc" ? "asc" : "desc";

  const [products, total] = await Promise.all([
    prisma.shopProduct.findMany({
      where,
      include: {
        category: true,
        images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { id: "asc" }] },
      },
      orderBy: { [sortBy]: sortDir },
      skip,
      take: limit,
    }),
    prisma.shopProduct.count({ where }),
  ]);

  return {
    shop,
    products,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getShopProductById({ jwtUser, shopId, productId }) {
  const shop = await resolveOwnedApprovedShop({ jwtUser, shopId });
  const parsedProductId = Number(productId || 0);
  if (!Number.isInteger(parsedProductId) || parsedProductId <= 0) {
    const err = new Error("Invalid productId");
    err.statusCode = 400;
    throw err;
  }

  const product = await prisma.shopProduct.findFirst({
    where: { id: parsedProductId, shopId: shop.id, isDeleted: false },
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

  return product;
}

export async function updateShopProduct({ jwtUser, shopId, productId, payload = {} }) {
  const existing = await getShopProductById({ jwtUser, shopId, productId });
  const data = validateProductPayload(payload, { partial: true });

  const effectivePrice = data.sellingPrice ?? existing.sellingPrice;
  const effectiveMrp = data.mrp !== undefined ? data.mrp : existing.mrp;
  if (effectiveMrp !== null && effectiveMrp !== undefined && effectiveMrp < effectivePrice) {
    const err = new Error("MRP cannot be less than selling price");
    err.statusCode = 400;
    throw err;
  }

  if (data.categoryId) {
    await ensureDefaultShopProductCategories(prisma);
    const cat = await prisma.shopProductCategory.findUnique({ where: { id: data.categoryId } });
    if (!cat || !cat.isActive) {
      const err = new Error("Invalid or inactive product category");
      err.statusCode = 400;
      throw err;
    }
  }

  try {
    return await prisma.shopProduct.update({
      where: { id: existing.id },
      data,
      include: {
        category: true,
        images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { id: "asc" }] },
      },
    });
  } catch (err) {
    if (err?.code === "P2002") {
      const conflict = new Error("A product with this SKU already exists in your shop");
      conflict.statusCode = 409;
      conflict.code = "DUPLICATE_SKU";
      throw conflict;
    }
    throw err;
  }
}

export async function toggleShopProductStatus({ jwtUser, shopId, productId, isActive }) {
  const existing = await getShopProductById({ jwtUser, shopId, productId });
  return prisma.shopProduct.update({
    where: { id: existing.id },
    data: { isActive: Boolean(isActive) },
    include: {
      category: true,
      images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { id: "asc" }] },
    },
  });
}

export async function deleteShopProduct({ jwtUser, shopId, productId }) {
  const existing = await getShopProductById({ jwtUser, shopId, productId });
  await prisma.shopProduct.update({
    where: { id: existing.id },
    data: { isDeleted: true, isActive: false },
  });
  return { deleted: true, id: existing.id };
}

export async function addShopProductImage({
  jwtUser,
  shopId,
  productId,
  buffer,
  declaredMimeType,
  isPrimary = false,
}) {
  const product = await getShopProductById({ jwtUser, shopId, productId });

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const err = new Error("Empty image upload is not allowed");
    err.statusCode = 400;
    throw err;
  }
  if (buffer.length > MAX_SHOP_PRODUCT_IMAGE_BYTES) {
    const err = new Error("Product image exceeds maximum 5 MB limit");
    err.statusCode = 400;
    throw err;
  }

  const detectedMime = detectShopDocumentMime(buffer);
  if (!detectedMime || !ALLOWED_PRODUCT_IMAGE_MIMES.has(detectedMime)) {
    const err = new Error("Invalid image content. Allowed formats: JPEG, PNG, WebP");
    err.statusCode = 400;
    throw err;
  }

  if (declaredMimeType) {
    const normalized = String(declaredMimeType).toLowerCase().split(";")[0].trim();
    if (normalized && normalized !== detectedMime) {
      const err = new Error("Image MIME type does not match actual file signature");
      err.statusCode = 400;
      throw err;
    }
  }

  const ext = ALLOWED_PRODUCT_IMAGE_MIMES.get(detectedMime);
  const storageKey = safeProductImageKey(`shop-products/${product.shopId}/${crypto.randomUUID()}.${ext}`);
  if (!storageKey) throw new Error("Failed to generate safe storage key");

  const driver = getStorageDriver();
  const bucket = getS3Bucket();
  if (driver === "s3" && bucket) {
    const s3 = getS3Client();
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: storageKey,
        Body: buffer,
        ContentType: detectedMime,
      })
    );
  } else {
    const targetPath = path.join(getUploadsRoot(), storageKey);
    await fsp.mkdir(path.dirname(targetPath), { recursive: true });
    await fsp.writeFile(targetPath, buffer);
  }

  const makePrimary = Boolean(isPrimary) || (product.images?.length || 0) === 0;
  const nextOrder = (product.images?.length || 0);

  return prisma.$transaction(async (tx) => {
    if (makePrimary) {
      await tx.shopProductImage.updateMany({
        where: { productId: product.id },
        data: { isPrimary: false },
      });
    }
    return tx.shopProductImage.create({
      data: {
        productId: product.id,
        storageKey,
        mimeType: detectedMime,
        fileSize: buffer.length,
        sortOrder: nextOrder,
        isPrimary: makePrimary,
      },
    });
  });
}

export async function removeShopProductImage({ jwtUser, shopId, productId, imageId }) {
  const product = await getShopProductById({ jwtUser, shopId, productId });
  const parsedImageId = Number(imageId || 0);
  const img = product.images?.find((i) => i.id === parsedImageId);
  if (!img) {
    const err = new Error("Product image not found");
    err.statusCode = 404;
    throw err;
  }

  await prisma.$transaction(async (tx) => {
    await tx.shopProductImage.delete({ where: { id: img.id } });
    if (img.isPrimary) {
      const nextImg = await tx.shopProductImage.findFirst({
        where: { productId: product.id },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      });
      if (nextImg) {
        await tx.shopProductImage.update({
          where: { id: nextImg.id },
          data: { isPrimary: true },
        });
      }
    }
  });

  // Best-effort storage cleanup
  const safeKey = safeProductImageKey(img.storageKey);
  if (safeKey) {
    const driver = getStorageDriver();
    const bucket = getS3Bucket();
    if (driver === "s3" && bucket) {
      await getS3Client()
        .send(new DeleteObjectCommand({ Bucket: bucket, Key: safeKey }))
        .catch(() => {});
    } else {
      await fsp.unlink(path.join(getUploadsRoot(), safeKey)).catch(() => {});
    }
  }

  return { removed: true, id: img.id };
}

export async function readShopProductImageStream({ jwtUser, shopId, productId, imageId }) {
  const product = await getShopProductById({ jwtUser, shopId, productId });
  const parsedImageId = Number(imageId || 0);
  const img = product.images?.find((i) => i.id === parsedImageId);
  if (!img) {
    const err = new Error("Product image not found");
    err.statusCode = 404;
    throw err;
  }

  const safeKey = safeProductImageKey(img.storageKey);
  if (!safeKey) {
    const err = new Error("Invalid image storage key");
    err.statusCode = 404;
    throw err;
  }

  const driver = getStorageDriver();
  const bucket = getS3Bucket();
  if (driver === "s3" && bucket) {
    const res = await getS3Client().send(new GetObjectCommand({ Bucket: bucket, Key: safeKey }));
    return { stream: res.Body, mimeType: img.mimeType };
  }

  const filePath = path.join(getUploadsRoot(), safeKey);
  if (!fs.existsSync(filePath)) {
    const err = new Error("Image file not found on storage");
    err.statusCode = 404;
    throw err;
  }

  return { stream: fs.createReadStream(filePath), mimeType: img.mimeType };
}
