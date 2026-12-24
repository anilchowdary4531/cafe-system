import prisma from "../prisma.js";

export function authorizeRoles(...allowedRoles) {
    return async function (req, reply) {
        try {
            await req.jwtVerify();
        } catch {
            return reply.code(401).send({ error: "Unauthorized", message: "Invalid or missing token" });
        }

        const user = req.user || req.staffActor;
        if (!user || !user.role) {
            return reply.code(403).send({ error: "Forbidden", message: "User role missing" });
        }

        const userRole = String(user.role).toUpperCase();
        const hasAccess = allowedRoles.some((role) => String(role).toUpperCase() === userRole);

        if (!hasAccess) {
            return reply.code(403).send({
                error: "Forbidden",
                message: `Role ${userRole} is not authorized for this resource`,
            });
        }

        if (userRole === "SUPPLIER") {
            if (user.isRefresh) {
                return reply.code(401).send({ error: "Unauthorized", message: "Refresh token cannot be used as access token" });
            }
            const supplierId = Number(user.supplierId || 0);
            if (!supplierId) {
                return reply.code(401).send({ error: "Unauthorized", message: "Supplier identity missing in token" });
            }
            const supplier = await prisma.supplier.findUnique({
                where: { id: supplierId },
                select: { id: true, status: true, isVerified: true, sessionVersion: true },
            });
            if (!supplier || !supplier.isVerified || supplier.status !== "ACTIVE") {
                return reply.code(403).send({ error: "Forbidden", message: "Supplier account is not active" });
            }
            if (user.sessionVersion !== undefined && Number(supplier.sessionVersion) !== Number(user.sessionVersion)) {
                return reply.code(401).send({
                    error: "Unauthorized",
                    code: "SESSION_VERSION_MISMATCH",
                    message: "Session has expired or been logged out",
                });
            }
        }
    };
}

export default authorizeRoles;
