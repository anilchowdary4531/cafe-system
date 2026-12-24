import bcrypt from "bcryptjs";
import prisma from "../prisma.js";
import { requestAuthOtp, verifyAuthOtp } from "./authOtpService.js";
import { getPhoneVariants, isValidMobilePhone, normalizePhone } from "./phoneService.js";
import { sendEmailOtp } from "./emailService.js";

const isValidEmail = (raw) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(raw || "").trim());

export const SHOP_APPROVAL_STATUSES = {
  DRAFT: "DRAFT",
  PENDING_APPROVAL: "PENDING_APPROVAL",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
  SUSPENDED: "SUSPENDED",
};

const DEFAULT_SHOP_CATEGORIES = [
  { name: "Grocery", slug: "grocery", sortOrder: 1, requiredDocuments: ["OWNER_ID", "FSSAI"] },
  { name: "Fruits & Vegetables", slug: "fruits-vegetables", sortOrder: 2, requiredDocuments: ["OWNER_ID"] },
  { name: "Pharmacy", slug: "pharmacy", sortOrder: 3, requiredDocuments: ["OWNER_ID", "DRUG_LICENSE"] },
  { name: "Stationery", slug: "stationery", sortOrder: 4, requiredDocuments: ["OWNER_ID", "BUSINESS_REG"] },
  { name: "Electronics", slug: "electronics", sortOrder: 5, requiredDocuments: ["OWNER_ID", "BUSINESS_REG", "GST_CERT"] },
  { name: "Household", slug: "household", sortOrder: 6, requiredDocuments: ["OWNER_ID", "BUSINESS_REG"] },
  { name: "General Store", slug: "general-store", sortOrder: 7, requiredDocuments: ["OWNER_ID"] },
  { name: "Other", slug: "other", sortOrder: 8, requiredDocuments: ["OWNER_ID"] },
];

const slugify = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export async function ensureDefaultShopCategories(db = prisma) {
  const existingCount = await db.shopCategory.count();
  if (existingCount >= DEFAULT_SHOP_CATEGORIES.length) return;
  for (const cat of DEFAULT_SHOP_CATEGORIES) {
    await db.shopCategory.upsert({
      where: { slug: cat.slug },
      update: {},
      create: {
        name: cat.name,
        slug: cat.slug,
        requiredDocuments: cat.requiredDocuments,
        sortOrder: cat.sortOrder,
        isActive: true,
      },
    });
  }
}

export async function listShopCategories(db = prisma, { includeInactive = false } = {}) {
  await ensureDefaultShopCategories(db);
  return db.shopCategory.findMany({
    where: includeInactive ? {} : { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

export async function createShopCategory(db = prisma, payload = {}) {
  const name = String(payload.name || "").trim();
  if (!name) {
    const err = new Error("Category name is required");
    err.statusCode = 400;
    throw err;
  }
  const slug = slugify(payload.slug || name);
  const existing = await db.shopCategory.findFirst({
    where: { OR: [{ name }, { slug }] },
  });
  if (existing) {
    const err = new Error("Shop category already exists");
    err.statusCode = 409;
    throw err;
  }
  return db.shopCategory.create({
    data: {
      name,
      slug,
      description: payload.description ? String(payload.description).trim() : null,
      requiredDocuments: Array.isArray(payload.requiredDocuments) ? payload.requiredDocuments : ["OWNER_ID"],
      sortOrder: Number(payload.sortOrder || 0),
      isActive: payload.isActive !== false,
    },
  });
}

export function validateShopCoordinates(latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    const err = new Error("Valid GPS latitude and longitude are required");
    err.statusCode = 400;
    throw err;
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180 || (lat === 0 && lng === 0)) {
    const err = new Error("GPS coordinates are out of valid bounds");
    err.statusCode = 400;
    throw err;
  }
  return { lat, lng };
}

export function validateShopAddress(address = {}) {
  const addressLine1 = String(address.addressLine1 || "").trim();
  const city = String(address.city || "").trim();
  const state = String(address.state || "").trim();
  const pincode = String(address.pincode || "").trim();
  const country = String(address.country || "India").trim();

  if (!addressLine1 || !city || !state || !pincode) {
    const err = new Error("Address line 1, city, state, and pincode are required");
    err.statusCode = 400;
    throw err;
  }
  if (!/^[A-Za-z0-9\s-]{4,12}$/.test(pincode)) {
    const err = new Error("Invalid pincode format");
    err.statusCode = 400;
    throw err;
  }
  const { lat, lng } = validateShopCoordinates(address.latitude, address.longitude);
  return {
    branchName: String(address.branchName || "Main Branch").trim(),
    addressLine1,
    addressLine2: address.addressLine2 ? String(address.addressLine2).trim() : null,
    city,
    state,
    country,
    pincode,
    latitude: lat,
    longitude: lng,
    isPrimary: true,
  };
}

export async function requestShopRegistrationOtp({ email, phone }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPhone = normalizePhone(phone || "");

  if (!cleanEmail || !isValidEmail(cleanEmail)) {
    const err = new Error("Valid email address is required");
    err.statusCode = 400;
    throw err;
  }
  if (!cleanPhone || !isValidMobilePhone(cleanPhone)) {
    const err = new Error("Valid mobile phone number is required");
    err.statusCode = 400;
    throw err;
  }

  // Check if an account already exists with this email/phone (prevent silent duplicate creation)
  const existingUser = await prisma.user.findFirst({
    where: {
      OR: [{ email: cleanEmail }, { phone: { in: getPhoneVariants(cleanPhone) } }],
    },
    select: { id: true, role: true },
  });
  if (existingUser) {
    const err = new Error("An account with this email or phone already exists. Please log in first to register a shop.");
    err.statusCode = 409;
    err.code = "EXISTING_ACCOUNT_LOGIN_REQUIRED";
    throw err;
  }

  const otpRes = await requestAuthOtp({
    prisma,
    phone: cleanEmail,
    actorType: "SHOP_REGISTRATION",
  });
  if (!otpRes?.ok) {
    const err = new Error(otpRes?.payload?.message || "Failed to generate OTP");
    err.statusCode = otpRes?.status || 429;
    throw err;
  }

  // Best-effort email dispatch using existing emailService
  try {
    await sendEmailOtp({ to: cleanEmail, otp: otpRes.code });
  } catch {
    // Non-fatal in dev/test when SMTP is not configured
  }

  return {
    message: `Verification OTP sent to ${cleanEmail}`,
    expiresInSeconds: otpRes.expiresAt ? Math.max(60, Math.floor((new Date(otpRes.expiresAt).getTime() - Date.now()) / 1000)) : 300,
    ...(process.env.NODE_ENV !== "production" ? { otpDebug: otpRes.code } : {}),
  };
}

export async function verifyShopRegistrationOtp({ email, phone, otp }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPhone = normalizePhone(phone || "");
  if (!cleanEmail || !cleanPhone) {
    const err = new Error("Email and phone are required");
    err.statusCode = 400;
    throw err;
  }

  const verifyRes = await verifyAuthOtp({
    prisma,
    phone: cleanEmail,
    actorType: "SHOP_REGISTRATION",
    otp,
  });
  if (!verifyRes?.ok) {
    const err = new Error(verifyRes?.payload?.message || "Invalid or expired OTP");
    err.statusCode = verifyRes?.status || 400;
    throw err;
  }

  return {
    verified: true,
    email: cleanEmail,
    phone: cleanPhone,
  };
}

/**
 * Resolve exact shop owner identity from authenticated JWT (never trusts client-supplied owner IDs).
 */
export async function resolveAuthenticatedShopOwner(jwtUser, body = {}) {
  if (!jwtUser) {
    const err = new Error("Authentication required");
    err.statusCode = 401;
    throw err;
  }

  // Case A: Authenticated Supplier adding a Retail Shop
  if (String(jwtUser.role || "").toUpperCase() === "SUPPLIER") {
    const supplierId = Number(jwtUser.supplierId || 0);
    if (!supplierId) {
      const err = new Error("Invalid supplier token");
      err.statusCode = 401;
      throw err;
    }
    const supplier = await prisma.supplier.findUnique({
      where: { id: supplierId },
      select: { id: true, status: true, isVerified: true },
    });
    if (!supplier || !supplier.isVerified || supplier.status !== "ACTIVE") {
      const err = new Error("Supplier account must be active and verified");
      err.statusCode = 403;
      throw err;
    }
    return { ownerSupplierId: supplier.id, ownerUserId: null };
  }

  // Case B: Existing authenticated MERCHANT User adding another shop
  if (String(jwtUser.role || "").toUpperCase() === "MERCHANT") {
    const userId = Number(jwtUser.id || 0);
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, isActive: true, role: true },
    });
    if (!user || !user.isActive || String(user.role || "").toUpperCase() !== "MERCHANT") {
      const err = new Error("Merchant account is not active");
      err.statusCode = 403;
      throw err;
    }
    return { ownerSupplierId: null, ownerUserId: user.id };
  }

  // Case C: Newly OTP-verified Shop Owner registering their first shop
  if (jwtUser.purpose === "SHOP_REGISTRATION") {
    const ownerName = String(body.ownerName || "").trim();
    const password = String(body.password || "").trim();
    const email = String(jwtUser.email || "").trim().toLowerCase();
    const phone = normalizePhone(jwtUser.phone || "");

    if (!ownerName) {
      const err = new Error("Owner full name is required");
      err.statusCode = 400;
      throw err;
    }
    if (!password || password.length < 6) {
      const err = new Error("Password must be at least 6 characters");
      err.statusCode = 400;
      throw err;
    }

    const existing = await prisma.user.findFirst({
      where: { OR: [{ email }, { phone: { in: getPhoneVariants(phone) } }] },
      select: { id: true },
    });
    if (existing) {
      const err = new Error("An account with this email or phone already exists");
      err.statusCode = 409;
      throw err;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    return {
      ownerSupplierId: null,
      createMerchantUser: {
        name: ownerName,
        email,
        phone,
        password: passwordHash,
        role: "MERCHANT",
        isActive: true,
      },
    };
  }

  const err = new Error("Account role is not permitted to register a retail shop");
  err.statusCode = 403;
  throw err;
}

export async function createShopApplication({ jwtUser, payload = {} }) {
  const clientRequestId = payload.clientRequestId ? String(payload.clientRequestId).trim() : null;
  if (clientRequestId) {
    const existingByClientReq = await prisma.merchantShop.findUnique({
      where: { clientRequestId },
      include: { addresses: true, documents: true, category: true },
    });
    if (existingByClientReq) {
      const role = String(jwtUser?.role || "").toUpperCase();
      const ownsExisting =
        (role === "SUPPLIER" && existingByClientReq.ownerSupplierId === Number(jwtUser?.supplierId)) ||
        (role === "MERCHANT" && existingByClientReq.ownerUserId === Number(jwtUser?.id || jwtUser?.userId)) ||
        (jwtUser?.purpose === "SHOP_REGISTRATION" &&
          existingByClientReq.contactEmail === String(jwtUser?.email || "").trim().toLowerCase());
      if (ownsExisting) return { shop: existingByClientReq, deduplicated: true };
    }
  }

  const ownerResolution = await resolveAuthenticatedShopOwner(jwtUser, payload);

  const shopName = String(payload.shopName || "").trim();
  const ownerName = String(payload.ownerName || "").trim();
  const contactEmail = String(payload.contactEmail || jwtUser?.email || "").trim().toLowerCase();
  const contactPhone = normalizePhone(payload.contactPhone || jwtUser?.phone || "");
  const categoryId = Number(payload.categoryId || 0);

  if (!shopName || !ownerName) {
    const err = new Error("Shop name and owner name are required");
    err.statusCode = 400;
    throw err;
  }
  if (!isValidEmail(contactEmail) || !isValidMobilePhone(contactPhone)) {
    const err = new Error("Valid business contact email and mobile phone are required");
    err.statusCode = 400;
    throw err;
  }

  await ensureDefaultShopCategories(prisma);
  const category = await prisma.shopCategory.findUnique({ where: { id: categoryId } });
  if (!category || !category.isActive) {
    const err = new Error("Invalid or inactive shop category");
    err.statusCode = 400;
    throw err;
  }

  const addressData = validateShopAddress(payload.address || {});
  const documentsInput = Array.isArray(payload.documents) ? payload.documents : [];
  const validDocs = documentsInput
    .filter((d) => d?.storageKey && String(d.storageKey).startsWith("shop-kyc-private/"))
    .map((d) => ({
      docType: String(d.docType || "OTHER").toUpperCase(),
      fileName: String(d.fileName || "document"),
      storageKey: String(d.storageKey),
      mimeType: String(d.mimeType || "application/pdf"),
      fileSize: Number(d.fileSize || 0),
    }));

  const submitNow = payload.submit !== false;
  if (submitNow) {
    const requiredDocs = Array.isArray(category.requiredDocuments) ? category.requiredDocuments : [];
    const uploadedTypes = new Set(validDocs.map((d) => d.docType));
    const missingDocs = requiredDocs.filter((reqDoc) => !uploadedTypes.has(reqDoc));
    if (missingDocs.length > 0) {
      const err = new Error(`Missing required documents for ${category.name}: ${missingDocs.join(", ")}`);
      err.statusCode = 400;
      throw err;
    }
  }

  const baseSlug = slugify(shopName) || "shop";
  const uniqueSlug = `${baseSlug}-${Date.now().toString(36)}`;

  return prisma.$transaction(async (tx) => {
    let ownerUserId = ownerResolution.ownerUserId || null;
    let createdUser = null;

    if (ownerResolution.createMerchantUser) {
      createdUser = await tx.user.create({
        data: ownerResolution.createMerchantUser,
      });
      ownerUserId = createdUser.id;
    }

    const initialStatus = submitNow ? SHOP_APPROVAL_STATUSES.PENDING_APPROVAL : SHOP_APPROVAL_STATUSES.DRAFT;

    const shop = await tx.merchantShop.create({
      data: {
        ownerSupplierId: ownerResolution.ownerSupplierId || null,
        ownerUserId,
        ownerName,
        shopName,
        slug: uniqueSlug,
        description: payload.description ? String(payload.description).trim() : null,
        categoryId: category.id,
        contactPhone,
        contactEmail,
        gstNumber: payload.gstNumber ? String(payload.gstNumber).trim().toUpperCase() : null,
        businessRegistrationNo: payload.businessRegistrationNo ? String(payload.businessRegistrationNo).trim() : null,
        licenseNumber: payload.licenseNumber ? String(payload.licenseNumber).trim() : null,
        bankAccountNumber: payload.bankAccountNumber ? String(payload.bankAccountNumber).trim() : null,
        bankIfscCode: payload.bankIfscCode ? String(payload.bankIfscCode).trim().toUpperCase() : null,
        bankAccountName: payload.bankAccountName ? String(payload.bankAccountName).trim() : null,
        approvalStatus: initialStatus,
        submittedAt: submitNow ? new Date() : null,
        isActive: false,
        clientRequestId,
        addresses: { create: [addressData] },
        ...(validDocs.length > 0 ? { documents: { create: validDocs } } : {}),
      },
      include: {
        category: true,
        addresses: true,
        documents: true,
      },
    });

    if (submitNow) {
      await tx.shopApprovalLog.create({
        data: {
          shopId: shop.id,
          actorUserId: ownerUserId || ownerResolution.ownerSupplierId || 0,
          action: "SUBMIT",
          previousStatus: SHOP_APPROVAL_STATUSES.DRAFT,
          newStatus: SHOP_APPROVAL_STATUSES.PENDING_APPROVAL,
          reason: "Initial shop application submitted",
        },
      });
    }

    return { shop, createdUser, deduplicated: false };
  });
}

export async function getMyShops(jwtUser) {
  const role = String(jwtUser?.role || "").toUpperCase();
  let where = null;
  if (role === "SUPPLIER" && jwtUser?.supplierId) {
    where = { ownerSupplierId: Number(jwtUser.supplierId) };
  } else if (role === "MERCHANT" && jwtUser?.id) {
    where = { ownerUserId: Number(jwtUser.id) };
  } else {
    const err = new Error("Forbidden");
    err.statusCode = 403;
    throw err;
  }

  return prisma.merchantShop.findMany({
    where,
    include: {
      category: true,
      addresses: { orderBy: { isPrimary: "desc" } },
      documents: { orderBy: { uploadedAt: "desc" } },
      approvalLogs: { orderBy: { createdAt: "desc" }, take: 10 },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function getOwnedShopById(shopId, jwtUser) {
  const id = Number(shopId);
  if (!id) {
    const err = new Error("Invalid shop ID");
    err.statusCode = 400;
    throw err;
  }

  const shop = await prisma.merchantShop.findUnique({
    where: { id },
    include: {
      category: true,
      addresses: { orderBy: { isPrimary: "desc" } },
      documents: { orderBy: { uploadedAt: "desc" } },
      approvalLogs: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
  if (!shop) {
    const err = new Error("Shop not found");
    err.statusCode = 404;
    throw err;
  }

  const role = String(jwtUser?.role || "").toUpperCase();
  const isOwnerSupplier = role === "SUPPLIER" && shop.ownerSupplierId === Number(jwtUser.supplierId);
  const isOwnerUser = role === "MERCHANT" && shop.ownerUserId === Number(jwtUser.id);
  const isSuperAdmin = role === "SUPER_ADMIN";

  if (!isOwnerSupplier && !isOwnerUser && !isSuperAdmin) {
    const err = new Error("Access denied");
    err.statusCode = 403;
    throw err;
  }
  return shop;
}

export async function listShopApplicationsAdmin(query = {}) {
  const page = Math.max(Number(query.page || 1), 1);
  const limit = Math.min(Math.max(Number(query.limit || 20), 1), 100);
  const status = query.status ? String(query.status).trim().toUpperCase() : null;
  const search = String(query.search || "").trim();
  const categoryId = query.categoryId ? Number(query.categoryId) : null;

  const where = {
    ...(status ? { approvalStatus: status } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(search
      ? {
          OR: [
            { shopName: { contains: search, mode: "insensitive" } },
            { ownerName: { contains: search, mode: "insensitive" } },
            { contactEmail: { contains: search, mode: "insensitive" } },
            { contactPhone: { contains: search } },
          ],
        }
      : {}),
  };

  const [total, shops, countsRaw] = await Promise.all([
    prisma.merchantShop.count({ where }),
    prisma.merchantShop.findMany({
      where,
      orderBy: [{ submittedAt: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      include: {
        category: true,
        addresses: { where: { isPrimary: true }, take: 1 },
        documents: true,
        reviewedByUser: { select: { id: true, name: true, email: true } },
      },
    }),
    prisma.merchantShop.groupBy({
      by: ["approvalStatus"],
      _count: { _all: true },
    }),
  ]);

  const statusCounts = {
    PENDING_APPROVAL: 0,
    APPROVED: 0,
    REJECTED: 0,
    SUSPENDED: 0,
    DRAFT: 0,
  };
  for (const row of countsRaw) {
    statusCounts[row.approvalStatus] = Number(row._count?._all || 0);
  }

  return {
    shops,
    statusCounts,
    pagination: { page, limit, total, totalPages: Math.max(Math.ceil(total / limit), 1) },
  };
}

export async function reviewShopApplicationAdmin({ shopId, adminUser, action, reason }) {
  const id = Number(shopId);
  const normalizedAction = String(action || "").trim().toUpperCase();
  const cleanReason = reason ? String(reason).trim() : null;

  const transitionMap = {
    APPROVE: { nextStatus: SHOP_APPROVAL_STATUSES.APPROVED, isActive: true, requireReason: false },
    REJECT: { nextStatus: SHOP_APPROVAL_STATUSES.REJECTED, isActive: false, requireReason: true },
    SUSPEND: { nextStatus: SHOP_APPROVAL_STATUSES.SUSPENDED, isActive: false, requireReason: true },
    REACTIVATE: { nextStatus: SHOP_APPROVAL_STATUSES.APPROVED, isActive: true, requireReason: false },
  };

  const rule = transitionMap[normalizedAction];
  if (!rule) {
    const err = new Error("Invalid review action. Expected APPROVE, REJECT, SUSPEND, or REACTIVATE.");
    err.statusCode = 400;
    throw err;
  }
  if (rule.requireReason && !cleanReason) {
    const err = new Error(`Reason is required for ${normalizedAction}`);
    err.statusCode = 400;
    throw err;
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.merchantShop.findUnique({ where: { id } });
    if (!existing) {
      const err = new Error("Shop application not found");
      err.statusCode = 404;
      throw err;
    }

    if (normalizedAction === "APPROVE" && existing.approvalStatus === SHOP_APPROVAL_STATUSES.SUSPENDED) {
      const err = new Error("Suspended shops must be reactivated explicitly");
      err.statusCode = 400;
      throw err;
    }

    const updated = await tx.merchantShop.update({
      where: { id },
      data: {
        approvalStatus: rule.nextStatus,
        isActive: rule.isActive,
        reviewedByUserId: Number(adminUser.id),
        reviewedAt: new Date(),
        ...(normalizedAction === "REJECT" ? { rejectionReason: cleanReason } : {}),
        ...(normalizedAction === "SUSPEND" ? { suspensionReason: cleanReason } : {}),
        ...(normalizedAction === "APPROVE" || normalizedAction === "REACTIVATE"
          ? { rejectionReason: null, suspensionReason: null }
          : {}),
      },
      include: {
        category: true,
        addresses: true,
        documents: true,
        reviewedByUser: { select: { id: true, name: true, email: true } },
      },
    });

    await tx.shopApprovalLog.create({
      data: {
        shopId: id,
        actorUserId: Number(adminUser.id),
        action: normalizedAction,
        previousStatus: existing.approvalStatus,
        newStatus: rule.nextStatus,
        reason: cleanReason,
      },
    });

    return updated;
  });
}
