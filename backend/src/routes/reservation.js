import prisma from "../prisma.js";
import { requireStaffJwt } from "../services/staffAuthService.js";
import {
    getReservationsController,
    checkAvailabilityController,
    createReservationController,
    getReservationByIdController,
    updateReservationController,
    checkInReservationController,
    seatReservationController,
    cancelReservationController,
    noShowReservationController,
} from "../controllers/reservationController.js";

const RESERVATION_READ_ROLES = [
    "OWNER",
    "MANAGER",
    "SUPER_ADMIN",
    "WAITER",
    "CHEF",
    "CASHIER",
    "STEWARD",
    "STAFF",
];

const RESERVATION_MANAGE_ROLES = [
    "OWNER",
    "MANAGER",
    "SUPER_ADMIN",
    "WAITER",
    "CASHIER",
    "STEWARD",
    "STAFF",
];

async function requireReservationReadAuth(req, reply) {
    const actor = await requireStaffJwt(req, reply, {
        prisma,
        allowedRoles: RESERVATION_READ_ROLES,
        matchRestaurantParam: "restaurantId",
    });
    if (!actor) return reply;
    req.staffActor = actor;
    return null;
}

async function requireReservationManageAuth(req, reply) {
    const actor = await requireStaffJwt(req, reply, {
        prisma,
        allowedRoles: RESERVATION_MANAGE_ROLES,
        matchRestaurantParam: "restaurantId",
    });
    if (!actor) return reply;
    req.staffActor = actor;
    return null;
}

export default async function reservationRoutes(fastify) {
    // List & Search (Read-only)
    fastify.get("/reservations", { preHandler: [requireReservationReadAuth] }, getReservationsController);
    fastify.get("/owner/:restaurantId/reservations", { preHandler: [requireReservationReadAuth] }, getReservationsController);

    // Availability Check (Read-only)
    fastify.get("/reservations/availability", { preHandler: [requireReservationReadAuth] }, checkAvailabilityController);
    fastify.get("/owner/:restaurantId/reservations/availability", { preHandler: [requireReservationReadAuth] }, checkAvailabilityController);

    // Create (Manage)
    fastify.post("/reservations", { preHandler: [requireReservationManageAuth] }, createReservationController);
    fastify.post("/owner/:restaurantId/reservations", { preHandler: [requireReservationManageAuth] }, createReservationController);

    // Single Details & Edit
    fastify.get("/reservations/:id", { preHandler: [requireReservationReadAuth] }, getReservationByIdController);
    fastify.get("/owner/:restaurantId/reservations/:id", { preHandler: [requireReservationReadAuth] }, getReservationByIdController);

    fastify.put("/reservations/:id", { preHandler: [requireReservationManageAuth] }, updateReservationController);
    fastify.put("/owner/:restaurantId/reservations/:id", { preHandler: [requireReservationManageAuth] }, updateReservationController);

    // Lifecycle Actions (Manage)
    fastify.post("/reservations/:id/check-in", { preHandler: [requireReservationManageAuth] }, checkInReservationController);
    fastify.post("/owner/:restaurantId/reservations/:id/check-in", { preHandler: [requireReservationManageAuth] }, checkInReservationController);

    fastify.post("/reservations/:id/seat", { preHandler: [requireReservationManageAuth] }, seatReservationController);
    fastify.post("/owner/:restaurantId/reservations/:id/seat", { preHandler: [requireReservationManageAuth] }, seatReservationController);

    fastify.post("/reservations/:id/cancel", { preHandler: [requireReservationManageAuth] }, cancelReservationController);
    fastify.post("/owner/:restaurantId/reservations/:id/cancel", { preHandler: [requireReservationManageAuth] }, cancelReservationController);

    fastify.post("/reservations/:id/no-show", { preHandler: [requireReservationManageAuth] }, noShowReservationController);
    fastify.post("/owner/:restaurantId/reservations/:id/no-show", { preHandler: [requireReservationManageAuth] }, noShowReservationController);
}
