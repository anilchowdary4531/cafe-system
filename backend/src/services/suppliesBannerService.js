import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import prisma from "../prisma.js";
import { buildS3PublicUrl, deleteObject, isS3Configured, putObject } from "./s3Service.js";
import { getUploadsRoot } from "./localStorageService.js";
import { logAuditEvent } from "./auditLogService.js";

export const ALLOWED_BANNER_TYPES = new Set(["PRODUCT", "CATEGORY", "SUPPLIER", "GENERAL"]);
export const MAX_BANNER_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const IMAGE_SIGNATURES = [
  {
    mime: "image/jpeg",
    ext: "jpg",
    match: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  },
  {
    mime: "image/png",
    ext: "png",
    match: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a,
  },
  {
    mime: "image/webp",
    ext: "webp",
    match: (buf) =>
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP",
  },
];

export function detectValidBannerImage(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const err = new Error("Image file is empty");
    err.statusCode = 400;
    throw err;
  }
  if (buffer.length > MAX_BANNER_IMAGE_BYTES) {
    const err = new Error("Banner image exceeds 5 MB limit");
    err.statusCode = 400;
    throw err;
  }

  // Reject SVG / HTML payloads explicitly
  const headText = buffer.subarray(0, 256).toString("utf8").trim().toLowerCase();
  if (headText.startsWith("<svg") || headText.startsWith("<!doctype") || headText.startsWith("<html") || headText.includes("<script")) {
    const err = new Error("HTML/SVG uploads are not permitted for banner images");
    err.statusCode = 400;
    throw err;
  }

  const matched = IMAGE_SIGNATURES.find((sig) => sig.match(buffer));
  if (!matched) {
    const err = new Error("Invalid image signature. Only JPEG, PNG, and WebP images are supported");
    err.statusCode = 400;
    throw err;
  }
  return matched;
}

export function validateSafeCtaUrl(rawUrl) {
  if (rawUrl === undefined || rawUrl === null || String(rawUrl).trim() === "") return null;
  const trimmed = String(rawUrl).trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    /[\r\n\0]/.test(trimmed) ||
    /^(javascript|data|vbscript):/i.test(trimmed)
  ) {
    const err = new Error("CTA URL must be a safe internal path starting with '/'");
    err.statusCode = 400;
    throw err;
  }
  return trimmed;
}

export function resolveBannerImageUrl(key) {
  const k = String(key || "").trim().replace(/^\/+/, "");
  if (!k) return "";
  if (/^https?:\/\//i.test(k)) return k;
  if (isS3Configured()) {
    return buildS3PublicUrl(k);
  }
  if (k.startsWith("uploads/")) return `/${k}`;
  return `/uploads/${k}`;
}

export async function uploadBannerImageBuffer({ buffer, variant = "desktop" }) {
  const { mime, ext } = detectValidBannerImage(buffer);
  const safeVariant = variant === "mobile" ? "mobile" : "desktop";
  const rand = crypto.randomBytes(8).toString("hex");
  const key = `public/supplies-banners/${safeVariant}-${Date.now()}-${rand}.${ext}`;

  if (String(process.env.NODE_ENV || "development").trim() === "production" && isS3Configured()) {
    await putObject({
      key,
      body: buffer,
      contentType: mime,
      cacheControl: "public, max-age=31536000, immutable",
    });
  } else {
    const fullPath = path.join(getUploadsRoot(), key);
    await fs.promises.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.promises.writeFile(fullPath, buffer);
  }

  return {
    key,
    url: resolveBannerImageUrl(key),
    mimeType: mime,
    size: buffer.length,
  };
}

export async function deleteBannerAssetByKey(key) {
  const safe = String(key || "").trim().replace(/^\/+/, "");
  if (!safe || safe.includes("..")) return;
  try {
    if (String(process.env.NODE_ENV || "development").trim() === "production" && isS3Configured()) {
      await deleteObject({ key: safe });
    } else {
      const fullPath = path.join(getUploadsRoot(), safe);
      await fs.promises.unlink(fullPath).catch(() => {});
    }
  } catch (err) {
    console.warn("[suppliesBannerService] Asset cleanup warning:", err?.message || err);
  }
}

function serializeBanner(b) {
  const resolvedCtaUrl =
    b.ctaUrl ||
    (b.bannerType === "PRODUCT" && b.linkedProductId
      ? `/supplies/product/${b.linkedProductId}`
      : b.bannerType === "CATEGORY" && b.linkedCategoryId
      ? `/supplies/category/${b.linkedCategoryId}`
      : b.bannerType === "SUPPLIER" && b.linkedSupplierId
      ? `/supplies/supplier/${b.linkedSupplierId}`
      : "/supplies");

  return {
    id: b.id,
    title: b.title,
    subtitle: b.subtitle || "",
    description: b.description || "",
    desktopImageKey: b.desktopImageKey,
    mobileImageKey: b.mobileImageKey || "",
    desktopImageUrl: resolveBannerImageUrl(b.desktopImageKey),
    mobileImageUrl: b.mobileImageKey ? resolveBannerImageUrl(b.mobileImageKey) : "",
    imageAltText: b.imageAltText || b.title,
    linkedProductId: b.linkedProductId || null,
    linkedCategoryId: b.linkedCategoryId || null,
    linkedSupplierId: b.linkedSupplierId || null,
    linkedProductName: b.linkedProduct?.name || null,
    linkedCategoryName: b.linkedCategory?.name || null,
    linkedSupplierName: b.linkedSupplier?.profile?.businessName || null,
    ctaLabel: b.ctaLabel || "Shop Now",
    ctaUrl: resolvedCtaUrl,
    bannerType: b.bannerType,
    displayOrder: b.displayOrder,
    isActive: b.isActive,
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
  };
}

async function validateBannerPayload(payload = {}, isUpdate = false, existing = null) {
  const bannerType = String(payload.bannerType ?? existing?.bannerType ?? "GENERAL").toUpperCase();
  if (!ALLOWED_BANNER_TYPES.has(bannerType)) {
    const err = new Error("Invalid bannerType. Must be PRODUCT, CATEGORY, SUPPLIER, or GENERAL");
    err.statusCode = 400;
    throw err;
  }

  const title = payload.title !== undefined ? String(payload.title || "").trim() : existing?.title;
  if (!title) {
    const err = new Error("Banner title is required");
    err.statusCode = 400;
    throw err;
  }

  const desktopImageKey =
    payload.desktopImageKey !== undefined
      ? String(payload.desktopImageKey || "").trim()
      : existing?.desktopImageKey;
  if (!desktopImageKey) {
    const err = new Error("Desktop banner image is required");
    err.statusCode = 400;
    throw err;
  }

  const mobileImageKey =
    payload.mobileImageKey !== undefined
      ? String(payload.mobileImageKey || "").trim() || null
      : existing?.mobileImageKey || null;

  const startsAt =
    payload.startsAt !== undefined
      ? payload.startsAt
        ? new Date(payload.startsAt)
        : null
      : existing?.startsAt || null;
  const endsAt =
    payload.endsAt !== undefined
      ? payload.endsAt
        ? new Date(payload.endsAt)
        : null
      : existing?.endsAt || null;

  if (startsAt && Number.isNaN(startsAt.getTime())) {
    const err = new Error("Invalid startsAt date");
    err.statusCode = 400;
    throw err;
  }
  if (endsAt && Number.isNaN(endsAt.getTime())) {
    const err = new Error("Invalid endsAt date");
    err.statusCode = 400;
    throw err;
  }
  if (startsAt && endsAt && endsAt < startsAt) {
    const err = new Error("End date must be after start date");
    err.statusCode = 400;
    throw err;
  }

  let linkedProductId = null;
  let linkedCategoryId = null;
  let linkedSupplierId = null;

  if (bannerType === "PRODUCT") {
    linkedProductId = Number(payload.linkedProductId ?? existing?.linkedProductId ?? 0) || null;
    if (!linkedProductId) {
      const err = new Error("linkedProductId is required for PRODUCT banners");
      err.statusCode = 400;
      throw err;
    }
    const prod = await prisma.supplyProduct.findUnique({
      where: { id: linkedProductId },
      include: { supplier: true },
    });
    if (!prod || prod.isDeleted || prod.status !== "APPROVED" || !prod.availability || prod.supplier?.status !== "ACTIVE") {
      const err = new Error("Linked wholesale product must be active, approved, and belong to an active supplier");
      err.statusCode = 400;
      throw err;
    }
  } else if (bannerType === "CATEGORY") {
    linkedCategoryId = Number(payload.linkedCategoryId ?? existing?.linkedCategoryId ?? 0) || null;
    if (!linkedCategoryId) {
      const err = new Error("linkedCategoryId is required for CATEGORY banners");
      err.statusCode = 400;
      throw err;
    }
    const cat = await prisma.supplyCategory.findUnique({ where: { id: linkedCategoryId } });
    if (!cat || !cat.isActive) {
      const err = new Error("Linked wholesale category must exist and be active");
      err.statusCode = 400;
      throw err;
    }
  } else if (bannerType === "SUPPLIER") {
    linkedSupplierId = Number(payload.linkedSupplierId ?? existing?.linkedSupplierId ?? 0) || null;
    if (!linkedSupplierId) {
      const err = new Error("linkedSupplierId is required for SUPPLIER banners");
      err.statusCode = 400;
      throw err;
    }
    const sup = await prisma.supplier.findUnique({ where: { id: linkedSupplierId } });
    if (!sup || sup.status !== "ACTIVE") {
      const err = new Error("Linked supplier must exist and be ACTIVE");
      err.statusCode = 400;
      throw err;
    }
  }

  const ctaUrl =
    payload.ctaUrl !== undefined
      ? validateSafeCtaUrl(payload.ctaUrl)
      : isUpdate
      ? existing?.ctaUrl || null
      : null;

  return {
    title,
    subtitle:
      payload.subtitle !== undefined
        ? String(payload.subtitle || "").trim() || null
        : existing?.subtitle || null,
    description:
      payload.description !== undefined
        ? String(payload.description || "").trim() || null
        : existing?.description || null,
    desktopImageKey,
    mobileImageKey,
    imageAltText:
      payload.imageAltText !== undefined
        ? String(payload.imageAltText || "").trim() || title
        : existing?.imageAltText || title,
    linkedProductId,
    linkedCategoryId,
    linkedSupplierId,
    ctaLabel:
      payload.ctaLabel !== undefined
        ? String(payload.ctaLabel || "").trim() || "Shop Now"
        : existing?.ctaLabel || "Shop Now",
    ctaUrl,
    bannerType,
    displayOrder:
      payload.displayOrder !== undefined
        ? Number(payload.displayOrder || 0)
        : Number(existing?.displayOrder || 0),
    isActive:
      payload.isActive !== undefined ? Boolean(payload.isActive) : existing ? existing.isActive : true,
    startsAt,
    endsAt,
  };
}

export async function listActivePublicSuppliesBanners(now = new Date()) {
  const banners = await prisma.suppliesBanner.findMany({
    where: {
      isActive: true,
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
      ],
    },
    include: {
      linkedProduct: { include: { supplier: true } },
      linkedCategory: true,
      linkedSupplier: { include: { profile: true } },
    },
    orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
  });

  const eligible = banners.filter((b) => {
    if (b.bannerType === "PRODUCT") {
      return (
        b.linkedProduct &&
        !b.linkedProduct.isDeleted &&
        b.linkedProduct.status === "APPROVED" &&
        b.linkedProduct.availability &&
        b.linkedProduct.supplier?.status === "ACTIVE"
      );
    }
    if (b.bannerType === "CATEGORY") {
      return b.linkedCategory && b.linkedCategory.isActive;
    }
    if (b.bannerType === "SUPPLIER") {
      return b.linkedSupplier && b.linkedSupplier.status === "ACTIVE";
    }
    return true;
  });

  return eligible.map(serializeBanner);
}

export async function listAllSuppliesBanners() {
  const banners = await prisma.suppliesBanner.findMany({
    include: {
      linkedProduct: { select: { id: true, name: true, status: true, availability: true } },
      linkedCategory: { select: { id: true, name: true, isActive: true } },
      linkedSupplier: { include: { profile: { select: { businessName: true } } } },
    },
    orderBy: [{ displayOrder: "asc" }, { id: "desc" }],
  });
  return banners.map(serializeBanner);
}

export async function createSuppliesBanner(payload, adminUser = null, req = null) {
  const data = await validateBannerPayload(payload, false, null);
  const created = await prisma.suppliesBanner.create({
    data: {
      ...data,
      createdByUserId: adminUser?.id ? Number(adminUser.id) : null,
      updatedByUserId: adminUser?.id ? Number(adminUser.id) : null,
    },
    include: {
      linkedProduct: true,
      linkedCategory: true,
      linkedSupplier: { include: { profile: true } },
    },
  });

  await logAuditEvent({
    prisma,
    actor: adminUser,
    action: "SUPPLIES_BANNER_CREATED",
    entity: "SuppliesBanner",
    entityId: String(created.id),
    details: { title: created.title, bannerType: created.bannerType, isActive: created.isActive },
    req,
  }).catch(() => {});

  return serializeBanner(created);
}

export async function updateSuppliesBanner(id, payload, adminUser = null, req = null) {
  const bannerId = Number(id || 0);
  if (!bannerId) {
    const err = new Error("Invalid banner ID");
    err.statusCode = 400;
    throw err;
  }

  const existing = await prisma.suppliesBanner.findUnique({ where: { id: bannerId } });
  if (!existing) {
    const err = new Error("Supplies banner not found");
    err.statusCode = 404;
    throw err;
  }

  const data = await validateBannerPayload(payload, true, existing);
  const updated = await prisma.suppliesBanner.update({
    where: { id: bannerId },
    data: {
      ...data,
      updatedByUserId: adminUser?.id ? Number(adminUser.id) : existing.updatedByUserId,
    },
    include: {
      linkedProduct: true,
      linkedCategory: true,
      linkedSupplier: { include: { profile: true } },
    },
  });

  // Clean up replaced images so no orphaned files remain
  if (existing.desktopImageKey && existing.desktopImageKey !== updated.desktopImageKey) {
    await deleteBannerAssetByKey(existing.desktopImageKey);
  }
  if (existing.mobileImageKey && existing.mobileImageKey !== updated.mobileImageKey) {
    await deleteBannerAssetByKey(existing.mobileImageKey);
  }

  await logAuditEvent({
    prisma,
    actor: adminUser,
    action: "SUPPLIES_BANNER_UPDATED",
    entity: "SuppliesBanner",
    entityId: String(updated.id),
    details: { title: updated.title, bannerType: updated.bannerType, isActive: updated.isActive },
    req,
  }).catch(() => {});

  return serializeBanner(updated);
}

export async function deleteSuppliesBanner(id, adminUser = null, req = null) {
  const bannerId = Number(id || 0);
  if (!bannerId) {
    const err = new Error("Invalid banner ID");
    err.statusCode = 400;
    throw err;
  }

  const existing = await prisma.suppliesBanner.findUnique({ where: { id: bannerId } });
  if (!existing) {
    const err = new Error("Supplies banner not found");
    err.statusCode = 404;
    throw err;
  }

  await prisma.suppliesBanner.delete({ where: { id: bannerId } });
  if (existing.desktopImageKey) await deleteBannerAssetByKey(existing.desktopImageKey);
  if (existing.mobileImageKey) await deleteBannerAssetByKey(existing.mobileImageKey);

  await logAuditEvent({
    prisma,
    actor: adminUser,
    action: "SUPPLIES_BANNER_DELETED",
    entity: "SuppliesBanner",
    entityId: String(bannerId),
    details: { title: existing.title },
    req,
  }).catch(() => {});

  return { deleted: true, id: bannerId };
}
