import prisma from "../prisma.js";

export const BUSINESS_MODES = {
  WHOLESALE_SUPPLIER: "WHOLESALE_SUPPLIER",
  RETAIL_SHOP: "RETAIL_SHOP",
};

/**
 * Resolve authorized partner business modes strictly from verified DB identity.
 * Never trusts client-supplied role/mode flags or assumes Supplier.id === User.id.
 * RETAIL_SHOP is granted ONLY when the authenticated owner has at least one APPROVED & active MerchantShop.
 */
export async function resolvePartnerCapabilities(jwtUser) {
  if (!jwtUser || jwtUser.type === "customer") {
    const err = new Error("Customer accounts cannot access partner business modes");
    err.statusCode = 403;
    throw err;
  }

  if (jwtUser.isRefresh) {
    const err = new Error("Refresh token cannot be used to access partner capabilities");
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

    const supplier = await prisma.supplier.findUnique({
      where: { id: supplierId },
      select: { id: true, status: true, isVerified: true, sessionVersion: true },
    });

    if (!supplier || !supplier.isVerified || supplier.status !== "ACTIVE") {
      const err = new Error("Supplier account is not active");
      err.statusCode = 403;
      throw err;
    }

    if (jwtUser.sessionVersion !== undefined && Number(supplier.sessionVersion) !== Number(jwtUser.sessionVersion)) {
      const err = new Error("Session has expired or been logged out");
      err.statusCode = 401;
      throw err;
    }

    const shops = await prisma.merchantShop.findMany({
      where: { ownerSupplierId: supplier.id },
      select: { id: true, shopName: true, slug: true, approvalStatus: true, isActive: true, rejectionReason: true, suspensionReason: true },
      orderBy: { createdAt: "desc" },
    });

    const approvedShops = shops.filter((s) => s.approvalStatus === "APPROVED" && s.isActive);
    const authorizedModes = [
      BUSINESS_MODES.WHOLESALE_SUPPLIER,
      ...(approvedShops.length > 0 ? [BUSINESS_MODES.RETAIL_SHOP] : []),
    ];

    return {
      identityType: "SUPPLIER",
      supplierId: supplier.id,
      shopIds: approvedShops.map((s) => s.id),
      shops: approvedShops,
      allShopsCount: shops.length,
      latestShop: shops[0] || null,
      authorizedModes,
      defaultMode: BUSINESS_MODES.WHOLESALE_SUPPLIER,
    };
  }

  if (role === "MERCHANT") {
    const userId = Number(jwtUser.id || 0);
    if (!userId) {
      const err = new Error("Merchant identity missing in token");
      err.statusCode = 401;
      throw err;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, isActive: true, sessionVersion: true },
    });

    if (!user || !user.isActive || String(user.role || "").toUpperCase() !== "MERCHANT") {
      const err = new Error("Merchant account is not active");
      err.statusCode = 403;
      throw err;
    }

    if (jwtUser.sessionVersion !== undefined && Number(user.sessionVersion) !== Number(jwtUser.sessionVersion)) {
      const err = new Error("Session has expired or been logged out");
      err.statusCode = 401;
      throw err;
    }

    const shops = await prisma.merchantShop.findMany({
      where: { ownerUserId: user.id },
      select: { id: true, shopName: true, slug: true, approvalStatus: true, isActive: true, rejectionReason: true, suspensionReason: true },
      orderBy: { createdAt: "desc" },
    });

    const approvedShops = shops.filter((s) => s.approvalStatus === "APPROVED" && s.isActive);
    const authorizedModes = approvedShops.length > 0 ? [BUSINESS_MODES.RETAIL_SHOP] : [];

    return {
      identityType: "MERCHANT",
      userId: user.id,
      supplierId: null,
      shopIds: approvedShops.map((s) => s.id),
      shops: approvedShops,
      allShopsCount: shops.length,
      latestShop: shops[0] || null,
      authorizedModes,
      defaultMode: approvedShops.length > 0 ? BUSINESS_MODES.RETAIL_SHOP : null,
    };
  }

  if (role === "SUPER_ADMIN") {
    const userId = Number(jwtUser.id || 0);
    if (!userId) {
      const err = new Error("Admin identity missing in token");
      err.statusCode = 401;
      throw err;
    }

    const adminUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, isActive: true, sessionVersion: true },
    });

    if (!adminUser || !adminUser.isActive || String(adminUser.role || "").toUpperCase() !== "SUPER_ADMIN") {
      const err = new Error("Super Admin access required");
      err.statusCode = 403;
      throw err;
    }

    return {
      identityType: "SUPER_ADMIN",
      supplierId: null,
      shopIds: [],
      shops: [],
      authorizedModes: [BUSINESS_MODES.WHOLESALE_SUPPLIER],
      defaultMode: BUSINESS_MODES.WHOLESALE_SUPPLIER,
    };
  }

  const err = new Error("Account is not authorized for Partner Portal access");
  err.statusCode = 403;
  throw err;
}

export default async function partnerRoutes(app) {
  const capabilitiesHandler = async (req, reply) => {
    try {
      await req.jwtVerify();
    } catch {
      return reply.code(401).send({ error: "Unauthorized", message: "Invalid or missing token" });
    }

    try {
      const capabilities = await resolvePartnerCapabilities(req.user);
      return reply.code(200).send(capabilities);
    } catch (err) {
      return reply.code(err.statusCode || 500).send({
        error: err.statusCode === 401 ? "Unauthorized" : "Forbidden",
        message: err.message || "Failed to resolve partner capabilities",
      });
    }
  };

  app.get("/partner/capabilities", capabilitiesHandler);
  app.get("/api/partner/capabilities", capabilitiesHandler);
  app.get("/api/v1/partner/capabilities", capabilitiesHandler);
}
