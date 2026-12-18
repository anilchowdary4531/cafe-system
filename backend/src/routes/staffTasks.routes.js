import { requireStaffJwt } from "../services/staffAuthService.js";
import { logAuditEvent } from "../services/auditLogService.js";
import { completeSessionAndReleaseTable } from "../services/tableSessionService.js";
import { syncParentOrderStatusFromKots, getCanonicalReadyItems, getKitchenServiceQueue, updateKotItemStatus, deliverReadyItemsForTable } from "../services/kotService.js";
import { createAndDispatchNotification, dispatchDesignationNotification } from "../services/notificationService.js";
import { NOTIFICATION_TYPES, RECIPIENT_TYPES } from "../constants/notificationTypes.js";
import { formatTableDisplayLabel } from "../utils/tableIdentity.js";
import {
  getActiveStaffByCapability,
  hasActiveCleaner,
  hasActiveSteward,
} from "../services/staffManagementService.js";

export default async function staffTaskRoutes(app, deps = {}) {
  const { prisma, realtime, STAFF_ALLOWED_ROLES } = deps || {};

  const requireStaff = async (req, reply) => {
    const actor = await requireStaffJwt(req, reply, { prisma, allowedRoles: STAFF_ALLOWED_ROLES });
    if (!actor) return reply;
    req.staffActor = actor;
    return null;
  };

  const getEffectiveRid = (req) => {
    return Number(
      req.query?.restaurantId ||
      req.body?.restaurantId ||
      req.staffActor?.restaurantId ||
      req.user?.restaurantId ||
      0
    );
  };

  /**
   * GET /api/v1/staff/capabilities
   * Fetch dynamic operational capabilities (cleaner, steward availability)
   */
  app.get("/api/v1/staff/capabilities", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const restaurantId = getEffectiveRid(req);
      if (!restaurantId) return reply.code(400).send({ message: "restaurantId required" });

      const capabilities = await getActiveStaffByCapability({ prisma, restaurantId });
      return reply.send({ success: true, capabilities });
    } catch (err) {
      req.log?.error?.(err, "Failed to get staff capabilities");
      return reply.code(500).send({ message: err.message || "Failed to fetch staff capabilities" });
    }
  });

  /**
   * GET /api/v1/staff/tasks
   * Fetch active, assigned, or pending tasks for staff workspace
   */
  app.get("/api/v1/staff/tasks", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const restaurantId = getEffectiveRid(req);
      if (!restaurantId) return reply.code(400).send({ message: "restaurantId required" });

      const { category, status, roleTarget, tableId, myTasksOnly } = req.query || {};
      const staffId = req.staffActor?.id || req.staffActor?.userId;

      const where = {
        restaurantId,
        ...(category ? { category: String(category).toUpperCase() } : {}),
        ...(roleTarget ? { roleTarget: { in: [String(roleTarget).toUpperCase(), "ALL"] } } : {}),
        ...(tableId ? { tableId: Number(tableId) } : {}),
      };

      if (status) {
        where.status = String(status).toUpperCase();
      }

      if (myTasksOnly === "true" && staffId) {
        where.assignedTo = Number(staffId);
      }

      const tasks = await prisma.staffTask.findMany({
        where,
        include: {
          assignedUser: { select: { id: true, name: true, role: true, designation: true } },
          requestedByUser: { select: { id: true, name: true, role: true, designation: true } },
          table: { select: { id: true, tableNo: true, section: true, cleaningStatus: true } },
        },
        orderBy: [
          { priority: "asc" },
          { createdAt: "desc" },
        ],
        take: 150,
      });

      return reply.send({ success: true, tasks });
    } catch (err) {
      req.log?.error?.(err, "Failed to get staff tasks");
      return reply.code(500).send({ message: err.message || "Failed to fetch staff tasks" });
    }
  });

  /**
   * POST /api/v1/staff/tasks/request
   * Create an assistance or service task (e.g. Call Steward, Call Cleaner, etc.)
   */
  app.post("/api/v1/staff/tasks/request", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const restaurantId = getEffectiveRid(req);
      if (!restaurantId) return reply.code(400).send({ message: "restaurantId required" });

      const {
        title,
        description = "",
        category = "SERVICE",
        taskType = "SERVICE",
        roleTarget = "STEWARD",
        priority = "MEDIUM",
        tableId = null,
        tableNo = null,
      } = req.body || {};

      if (!title) return reply.code(400).send({ message: "Task title is required" });

      const normCategory = String(category).toUpperCase();
      const normRoleTarget = String(roleTarget).toUpperCase();

      if (normCategory === "CLEANING" || normRoleTarget === "CLEANER") {
        const cleanerAvailable = await hasActiveCleaner({ prisma, restaurantId });
        if (!cleanerAvailable) {
          return reply.code(400).send({
            message: "No active Cleaner staff configured for this restaurant",
            code: "cleaner_unavailable",
          });
        }
      }

      if (normRoleTarget === "STEWARD") {
        const stewardAvailable = await hasActiveSteward({ prisma, restaurantId });
        if (!stewardAvailable) {
          return reply.code(400).send({
            message: "No active Steward staff configured for this restaurant",
            code: "steward_unavailable",
          });
        }
      }

      let resolvedTableId = tableId ? Number(tableId) : null;
      if (!resolvedTableId && tableNo) {
        const matching = await prisma.diningTable.findMany({
          where: { restaurantId, tableNo: String(tableNo).trim() },
          select: { id: true, section: true },
        });
        if (matching.length === 1) {
          resolvedTableId = matching[0].id;
        } else if (matching.length > 1 && section) {
          const matchWithSection = matching.find(
            (m) => String(m.section || "").trim().toLowerCase() === String(section).trim().toLowerCase()
          );
          if (matchWithSection) resolvedTableId = matchWithSection.id;
        }
      }

      const staffId = req.staffActor?.id || req.staffActor?.userId;

      const task = await prisma.staffTask.create({
        data: {
          restaurantId,
          title: String(title).trim(),
          description: description ? String(description).trim() : null,
          category: String(category).toUpperCase(),
          taskType: String(taskType).toUpperCase(),
          roleTarget: String(roleTarget).toUpperCase(),
          priority: String(priority).toUpperCase(),
          tableId: resolvedTableId,
          requestedByUserId: staffId ? Number(staffId) : null,
          status: "PENDING",
        },
        include: {
          table: { select: { id: true, tableNo: true, section: true, cleaningStatus: true } },
          requestedByUser: { select: { id: true, name: true, role: true, designation: true } },
        },
      });

      // Realtime notification & event emission over /staff
      const io = realtime?.io || null;
      const staff = realtime?.staff || null;
      const payload = {
        task,
        restaurantId,
        tableNo: task.table?.tableNo || tableNo || null,
        requestedByName: task.requestedByUser?.name || req.staffActor?.name || "Staff",
        timestamp: new Date().toISOString(),
      };

      if (staff) {
        if (task.roleTarget === "STEWARD" || task.category === "SERVICE" || task.category === "RUNNER") {
          staff.to(`restaurant_${restaurantId}`).emit("steward:assistance_requested", payload);
          staff.to(`restaurant:${restaurantId}`).emit("steward:assistance_requested", payload);
          staff.to(`restaurant_${restaurantId}`).emit("steward:task_created", payload);
          staff.to(`restaurant:${restaurantId}`).emit("steward:task_created", payload);
        }
        if (task.roleTarget === "CLEANER" || task.category === "CLEANING") {
          staff.to(`restaurant_${restaurantId}`).emit("cleaner:task_created", payload);
          staff.to(`restaurant:${restaurantId}`).emit("cleaner:task_created", payload);
          if (task.priority === "URGENT" || task.priority === "HIGH") {
            staff.to(`restaurant_${restaurantId}`).emit("cleaner:urgent_alert", payload);
            staff.to(`restaurant:${restaurantId}`).emit("cleaner:urgent_alert", payload);
          }
        }
        staff.to(`restaurant_${restaurantId}`).emit("task:assigned", payload);
        staff.to(`restaurant:${restaurantId}`).emit("task:assigned", payload);
      }

      // Persist and dispatch designation-based notification
      try {
        const targetRole = task.roleTarget === "CLEANER" ? "CLEANER" :
                           task.roleTarget === "STEWARD" ? "STEWARD" :
                           task.roleTarget === "CASHIER" ? "CASHIER" :
                           task.roleTarget === "SWIPER" ? "SWIPER" :
                           task.roleTarget === "WAITER" ? "WAITER" : null;
        if (targetRole) {
          const notifType = targetRole === "CLEANER" ? NOTIFICATION_TYPES.CLEANING_TASK :
                            targetRole === "STEWARD" ? NOTIFICATION_TYPES.STEWARD_TASK :
                            targetRole === "CASHIER" ? NOTIFICATION_TYPES.CASHIER_TASK :
                            targetRole === "SWIPER" ? NOTIFICATION_TYPES.SWIPER_TASK :
                            NOTIFICATION_TYPES.SYSTEM_ALERT;
          await dispatchDesignationNotification({
            prisma,
            realtime,
            restaurantId,
            targetDesignation: targetRole,
            notificationType: notifType,
            title: `📋 New Task: ${task.title}`,
            message: task.description || `${task.title} for Table ${payload.tableNo || "N/A"}`,
            data: {
              taskId: task.id,
              tableId: task.tableId,
              tableNo: payload.tableNo,
              priority: task.priority,
              category: task.category,
            },
          }).catch(() => {});
        }

        // Also notify OWNER of new staff task
        await dispatchDesignationNotification({
          prisma,
          realtime,
          restaurantId,
          targetDesignation: "OWNER",
          notificationType: NOTIFICATION_TYPES.SYSTEM_ALERT,
          title: `📋 Staff Task: ${task.title}`,
          message: `${task.requestedByUser?.name || "Staff"} requested ${task.title} (Target: ${task.roleTarget || "All"})`,
          data: {
            taskId: task.id,
            tableId: task.tableId,
            tableNo: payload.tableNo,
            roleTarget: task.roleTarget,
            priority: task.priority,
          },
        }).catch(() => {});
      } catch (_) {}

      return reply.code(201).send({ success: true, message: "Task request created successfully", task });
    } catch (err) {
      req.log?.error?.(err, "Failed to create task request");
      return reply.code(500).send({ message: err.message || "Failed to create task request" });
    }
  });

  /**
   * PUT /api/v1/staff/tasks/:taskId/accept
   * Staff member claims / accepts a task
   */
  app.put("/api/v1/staff/tasks/:taskId/accept", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const taskId = Number(req.params.taskId);
      if (!taskId) return reply.code(400).send({ message: "Invalid taskId" });

      const restaurantId = getEffectiveRid(req);
      const staffId = req.staffActor?.id || req.staffActor?.userId;
      const existing = await prisma.staffTask.findUnique({ where: { id: taskId } });
      if (!existing) return reply.code(404).send({ message: "Task not found" });

      if (restaurantId && existing.restaurantId !== restaurantId) {
        return reply.code(403).send({ message: "Forbidden: Task belongs to another restaurant" });
      }

      if (existing.status === "COMPLETED" || existing.isCompleted) {
        return reply.code(409).send({ message: "Task is already completed" });
      }

      if (existing.status !== "PENDING" && existing.assignedTo && existing.assignedTo !== Number(staffId)) {
        return reply.code(409).send({ message: "Task is already claimed by another staff member" });
      }

      if (existing.roleTarget === "CLEANER" || existing.category === "CLEANING") {
        const cleanerAvailable = await hasActiveCleaner({ prisma, restaurantId: existing.restaurantId });
        if (!cleanerAvailable) {
          return reply.code(400).send({
            message: "Cleaner capability is currently unavailable",
            code: "cleaner_unavailable",
          });
        }
      }

      if (existing.roleTarget === "STEWARD") {
        const stewardAvailable = await hasActiveSteward({ prisma, restaurantId: existing.restaurantId });
        if (!stewardAvailable) {
          return reply.code(400).send({
            message: "Steward capability is currently unavailable",
            code: "steward_unavailable",
          });
        }
      }

      const updated = await prisma.staffTask.update({
        where: { id: taskId },
        data: {
          status: "ACCEPTED",
          assignedTo: staffId ? Number(staffId) : existing.assignedTo,
        },
        include: {
          assignedUser: { select: { id: true, name: true, role: true, designation: true } },
          table: { select: { id: true, tableNo: true, section: true } },
        },
      });

      const staff = realtime?.staff || null;
      if (staff) {
        staff.to(`restaurant_${existing.restaurantId}`).emit("task:updated", { task: updated });
        staff.to(`restaurant:${existing.restaurantId}`).emit("task:updated", { task: updated });
      }

      return reply.send({ success: true, message: "Task accepted", task: updated });
    } catch (err) {
      return reply.code(500).send({ message: err.message || "Failed to accept task" });
    }
  });

  /**
   * PUT /api/v1/staff/tasks/:taskId/start
   * Staff member starts working on task (IN_PROGRESS)
   */
  app.put("/api/v1/staff/tasks/:taskId/start", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const taskId = Number(req.params.taskId);
      if (!taskId) return reply.code(400).send({ message: "Invalid taskId" });

      const restaurantId = getEffectiveRid(req);
      const existing = await prisma.staffTask.findUnique({ where: { id: taskId } });
      if (!existing) return reply.code(404).send({ message: "Task not found" });

      if (restaurantId && existing.restaurantId !== restaurantId) {
        return reply.code(403).send({ message: "Forbidden: Task belongs to another restaurant" });
      }

      if (existing.status === "COMPLETED" || existing.isCompleted) {
        return reply.code(409).send({ message: "Task is already completed" });
      }

      if (existing.roleTarget === "CLEANER" || existing.category === "CLEANING") {
        const cleanerAvailable = await hasActiveCleaner({ prisma, restaurantId: existing.restaurantId });
        if (!cleanerAvailable) {
          return reply.code(400).send({
            message: "Cleaner capability is currently unavailable",
            code: "cleaner_unavailable",
          });
        }
      }

      if (existing.roleTarget === "STEWARD") {
        const stewardAvailable = await hasActiveSteward({ prisma, restaurantId: existing.restaurantId });
        if (!stewardAvailable) {
          return reply.code(400).send({
            message: "Steward capability is currently unavailable",
            code: "steward_unavailable",
          });
        }
      }

      const updated = await prisma.staffTask.update({
        where: { id: taskId },
        data: {
          status: "IN_PROGRESS",
        },
        include: {
          assignedUser: { select: { id: true, name: true, role: true, designation: true } },
          table: { select: { id: true, tableNo: true, section: true } },
        },
      });

      const staff = realtime?.staff || null;
      if (staff) {
        staff.to(`restaurant_${existing.restaurantId}`).emit("task:updated", { task: updated });
        staff.to(`restaurant:${existing.restaurantId}`).emit("task:updated", { task: updated });
      }

      return reply.send({ success: true, message: "Task started", task: updated });
    } catch (err) {
      return reply.code(500).send({ message: err.message || "Failed to start task" });
    }
  });

  /**
   * PUT /api/v1/staff/tasks/:taskId/finish
   * Complete task. If it's a table cleaning task, mark table CLEAN and emit AVAILABLE!
   */
  app.put("/api/v1/staff/tasks/:taskId/finish", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const taskId = Number(req.params.taskId);
      if (!taskId) return reply.code(400).send({ message: "Invalid taskId" });

      const restaurantId = getEffectiveRid(req);
      const staffId = req.staffActor?.id || req.staffActor?.userId;
      const existing = await prisma.staffTask.findUnique({
        where: { id: taskId },
        include: { table: true },
      });
      if (!existing) return reply.code(404).send({ message: "Task not found" });

      if (restaurantId && existing.restaurantId !== restaurantId) {
        return reply.code(403).send({ message: "Forbidden: Task belongs to another restaurant" });
      }

      if (existing.status === "COMPLETED" || existing.isCompleted) {
        return reply.code(409).send({ message: "Task is already completed" });
      }

      const updated = await prisma.staffTask.update({
        where: { id: taskId },
        data: {
          status: "COMPLETED",
          isCompleted: true,
          completedAt: new Date(),
          completedBy: staffId ? Number(staffId) : null,
        },
        include: {
          assignedUser: { select: { id: true, name: true, role: true, designation: true } },
          table: { select: { id: true, tableNo: true, section: true, cleaningStatus: true } },
        },
      });

      const effectiveRid = existing.restaurantId;
      const io = realtime?.io || null;
      const staff = realtime?.staff || null;

      // Handle table sanitation completion
      if (existing.tableId) {
        // Check if there are other pending cleaning tasks for this table
        const remainingCleaning = await prisma.staffTask.count({
          where: {
            restaurantId: effectiveRid,
            tableId: existing.tableId,
            category: "CLEANING",
            isCompleted: false,
            id: { not: taskId },
          },
        });

        if (remainingCleaning === 0) {
          // Check if there is an active session on this table before resetting occupancy
          const activeSession = await prisma.tableSession.findFirst({
            where: {
              tableId: existing.tableId,
              status: { in: ["OPEN", "BILLING", "PAID"] },
            },
            include: {
              orders: {
                where: {
                  status: { notIn: ["CANCELLED", "COMPLETED"] },
                },
                select: { id: true, status: true },
              },
            },
          });

          const isStillOccupied = !!activeSession;

          // Mark Table CLEAN
          await prisma.diningTable.update({
            where: { id: existing.tableId },
            data: {
              cleaningStatus: "CLEAN",
              ...(isStillOccupied
                ? {}
                : {
                    assignedWaiterId: null,
                    assignedWaiterName: null,
                  }),
            },
          });

          const nowTimestamp = Date.now();
          const nowIso = new Date(nowTimestamp).toISOString();
          const tableClearPayload = isStillOccupied
            ? {
                type: "TABLE_UPDATED",
                restaurantId: effectiveRid,
                tableId: existing.tableId,
                id: existing.tableId,
                tableNo: existing.table?.tableNo,
                status: "OCCUPIED",
                cleaningStatus: "CLEAN",
                isOccupied: true,
                activeOrderCount: activeSession.orders?.length || 0,
                session: { id: activeSession.id, status: activeSession.status },
                activeSession: { id: activeSession.id, status: activeSession.status },
                version: nowTimestamp,
                updatedAt: nowIso,
              }
            : {
                type: "TABLE_UPDATED",
                restaurantId: effectiveRid,
                tableId: existing.tableId,
                id: existing.tableId,
                tableNo: existing.table?.tableNo,
                status: "AVAILABLE",
                cleaningStatus: "CLEAN",
                isOccupied: false,
                activeOrderCount: 0,
                activeOrders: [],
                activeOrderStatus: null,
                paymentStatus: null,
                occupiedSince: null,
                assignedServer: null,
                assignedServerId: null,
                assignedServerName: null,
                assignedWaiterId: null,
                assignedWaiterName: null,
                session: { status: "CLOSED" },
                activeSession: null,
                version: nowTimestamp,
                updatedAt: nowIso,
              };

          if (io) {
            io.to(`restaurant_${effectiveRid}`).emit("table:updated", tableClearPayload);
            io.to(`restaurant:${effectiveRid}`).emit("table:updated", tableClearPayload);
            io.to(`restaurant_${effectiveRid}`).emit("table:layout_updated", { restaurantId: effectiveRid });
            io.to(`restaurant:${effectiveRid}`).emit("table:layout_updated", { restaurantId: effectiveRid });
          }
          if (staff) {
            staff.to(`restaurant_${effectiveRid}`).emit("table:updated", tableClearPayload);
            staff.to(`restaurant:${effectiveRid}`).emit("table:updated", tableClearPayload);
            staff.to(`restaurant_${effectiveRid}`).emit("cleaner:table_cleaned", {
              tableId: existing.tableId,
              tableNo: existing.table?.tableNo,
              cleanedBy: req.staffActor?.name || "Cleaner",
              timestamp: nowIso,
            });
            staff.to(`restaurant:${effectiveRid}`).emit("cleaner:table_cleaned", {
              tableId: existing.tableId,
              tableNo: existing.table?.tableNo,
              cleanedBy: req.staffActor?.name || "Cleaner",
              timestamp: nowIso,
            });

            try {
              const displayLabel = formatTableDisplayLabel({
                section: existing.table?.section,
                tableNo: existing.table?.tableNo,
              });
              await dispatchDesignationNotification({
                prisma,
                realtime,
                restaurantId: effectiveRid,
                targetDesignation: "OWNER",
                notificationType: NOTIFICATION_TYPES.TABLE_CLEANED,
                title: `✨ ${displayLabel} Sanitized`,
                message: `${displayLabel} has been sanitized and is ready for guests.`,
                data: {
                  restaurantId: effectiveRid,
                  tableId: existing.tableId,
                  tableNo: existing.table?.tableNo,
                  section: existing.table?.section || null,
                  cleanedBy: req.staffActor?.name || "Cleaner",
                  timestamp: nowIso,
                },
              }).catch(() => {});
            } catch (_) {}
          }
        }
      }

      if (staff) {
        staff.to(`restaurant_${effectiveRid}`).emit("task:completed", { task: updated });
        staff.to(`restaurant:${effectiveRid}`).emit("task:completed", { task: updated });
        if (existing.roleTarget === "STEWARD") {
          staff.to(`restaurant_${effectiveRid}`).emit("steward:task_completed", { task: updated });
          staff.to(`restaurant:${effectiveRid}`).emit("steward:task_completed", { task: updated });
        }
      }

      return reply.send({ success: true, message: "Task completed successfully", task: updated });
    } catch (err) {
      req.log?.error?.(err, "Failed to complete task");
      return reply.code(500).send({ message: err.message || "Failed to complete task" });
    }
  });

  /**
   * POST /api/v1/staff/tables/:tableId/clean
   * Direct table sanitation endpoint for Cleaner Station.
   * Marks table CLEAN, completes any pending cleaning tasks, and emits realtime events.
   */
  const handleCleanTableDirect = async (req, reply) => {
    try {
      const tableId = Number(req.params.tableId);
      if (!tableId) return reply.code(400).send({ message: "Invalid tableId" });

      const restaurantId = getEffectiveRid(req);
      const staffId = req.staffActor?.id || req.staffActor?.userId;

      const table = await prisma.diningTable.findUnique({
        where: { id: tableId },
      });
      if (!table) return reply.code(404).send({ message: "Table not found" });

      if (restaurantId && table.restaurantId !== restaurantId) {
        return reply.code(403).send({ message: "Forbidden: Table belongs to another restaurant" });
      }

      // Check if there is an active session on this table before resetting occupancy
      const activeSession = await prisma.tableSession.findFirst({
        where: {
          tableId,
          status: { in: ["OPEN", "BILLING", "PAID"] },
        },
        include: {
          orders: {
            where: {
              status: { notIn: ["CANCELLED", "COMPLETED"] },
            },
            select: { id: true, status: true },
          },
        },
      });

      const isStillOccupied = !!activeSession;

      // Mark Table CLEAN
      const updatedTable = await prisma.diningTable.update({
        where: { id: tableId },
        data: {
          cleaningStatus: "CLEAN",
          ...(isStillOccupied
            ? {}
            : {
                assignedWaiterId: null,
                assignedWaiterName: null,
              }),
        },
      });

      // Complete any pending cleaning tasks for this table
      await prisma.staffTask.updateMany({
        where: {
          restaurantId: table.restaurantId,
          tableId,
          category: "CLEANING",
          isCompleted: false,
        },
        data: {
          status: "COMPLETED",
          isCompleted: true,
          completedAt: new Date(),
          completedBy: staffId ? Number(staffId) : null,
        },
      });

      const effectiveRid = table.restaurantId;
      const io = realtime?.io || null;
      const staff = realtime?.staff || null;
      const nowTimestamp = Date.now();
      const nowIso = new Date(nowTimestamp).toISOString();

      const tableClearPayload = isStillOccupied
        ? {
            type: "TABLE_UPDATED",
            restaurantId: effectiveRid,
            tableId: table.id,
            id: table.id,
            tableNo: table.tableNo,
            status: "OCCUPIED",
            cleaningStatus: "CLEAN",
            isOccupied: true,
            activeOrderCount: activeSession.orders?.length || 0,
            session: { id: activeSession.id, status: activeSession.status },
            activeSession: { id: activeSession.id, status: activeSession.status },
            version: nowTimestamp,
            updatedAt: nowIso,
          }
        : {
            type: "TABLE_UPDATED",
            restaurantId: effectiveRid,
            tableId: table.id,
            id: table.id,
            tableNo: table.tableNo,
            status: "AVAILABLE",
            cleaningStatus: "CLEAN",
            isOccupied: false,
            activeOrderCount: 0,
            activeOrders: [],
            activeOrderStatus: null,
            paymentStatus: null,
            occupiedSince: null,
            assignedServer: null,
            assignedServerId: null,
            assignedServerName: null,
            assignedWaiterId: null,
            assignedWaiterName: null,
            session: { status: "CLOSED" },
            activeSession: null,
            version: nowTimestamp,
            updatedAt: nowIso,
          };

      if (io) {
        io.to(`restaurant_${effectiveRid}`).emit("table:updated", tableClearPayload);
        io.to(`restaurant:${effectiveRid}`).emit("table:updated", tableClearPayload);
        io.to(`restaurant_${effectiveRid}`).emit("table:layout_updated", { restaurantId: effectiveRid });
        io.to(`restaurant:${effectiveRid}`).emit("table:layout_updated", { restaurantId: effectiveRid });
      }
      if (staff) {
        staff.to(`restaurant_${effectiveRid}`).emit("table:updated", tableClearPayload);
        staff.to(`restaurant:${effectiveRid}`).emit("table:updated", tableClearPayload);
        staff.to(`restaurant_${effectiveRid}`).emit("cleaner:table_cleaned", {
          tableId: table.id,
          tableNo: table.tableNo,
          cleanedBy: req.staffActor?.name || "Cleaner",
          timestamp: nowIso,
        });
        staff.to(`restaurant:${effectiveRid}`).emit("cleaner:table_cleaned", {
          tableId: table.id,
          tableNo: table.tableNo,
          cleanedBy: req.staffActor?.name || "Cleaner",
          timestamp: nowIso,
        });
        staff.to(`restaurant_${effectiveRid}`).emit("cleaner:task_completed", {
          tableId: table.id,
          tableNo: table.tableNo,
        });
        staff.to(`restaurant:${effectiveRid}`).emit("cleaner:task_completed", {
          tableId: table.id,
          tableNo: table.tableNo,
        });
      }

      // Persist and dispatch TABLE_CLEANED notification to OWNER & assigned waiter
      try {
        const displayLabel = formatTableDisplayLabel({
          section: table.section,
          tableNo: table.tableNo,
        });
        await dispatchDesignationNotification({
          prisma,
          realtime,
          restaurantId: effectiveRid,
          targetDesignation: "OWNER",
          notificationType: NOTIFICATION_TYPES.TABLE_CLEANED,
          title: `✨ ${displayLabel} Sanitized`,
          message: `${displayLabel} has been sanitized and is ready for guests.`,
          data: {
            restaurantId: effectiveRid,
            tableId: table.id,
            tableNo: table.tableNo,
            section: table.section || null,
            cleanedBy: req.staffActor?.name || "Cleaner",
            timestamp: nowIso,
          },
        }).catch(() => {});

        if (table.assignedWaiterId) {
          await createAndDispatchNotification({
            prisma,
            realtime,
            recipientType: RECIPIENT_TYPES.USER,
            recipientId: table.assignedWaiterId,
            restaurantId: effectiveRid,
            notificationType: NOTIFICATION_TYPES.TABLE_CLEANED,
            title: `✨ ${displayLabel} Sanitized`,
            message: `${displayLabel} has been cleaned and is ready for new guests.`,
            data: {
              restaurantId: effectiveRid,
              tableId: table.id,
              tableNo: table.tableNo,
              section: table.section || null,
            },
          }).catch(() => {});
        }
      } catch (_) {}

      await logAuditEvent({
        prisma,
        restaurantId: effectiveRid,
        actor: { id: staffId, name: req.staffActor?.name, role: req.staffActor?.role },
        action: "TABLE_SANITIZED_AND_CLEANED",
        entity: "DINING_TABLE",
        entityId: tableId,
        details: { tableNo: table.tableNo },
        req,
      });

      return reply.send({
        success: true,
        message: `Table ${table.tableNo} marked clean and available`,
        table: updatedTable,
      });
    } catch (err) {
      req.log?.error?.(err, "Failed to clean table");
      return reply.code(500).send({ message: err.message || "Failed to clean table" });
    }
  };

  app.post("/api/v1/staff/tables/:tableId/clean", { preHandler: requireStaff }, handleCleanTableDirect);
  app.put("/api/v1/staff/tables/:tableId/clean", { preHandler: requireStaff }, handleCleanTableDirect);

  /**
   * GET /api/v1/staff/food-runner-items
   * Fetch ready-to-run kitchen items for Stewards
   */
  app.get("/api/v1/staff/food-runner-items", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const restaurantId = getEffectiveRid(req);
      if (!restaurantId) return reply.code(400).send({ message: "restaurantId required" });

      const items = await getCanonicalReadyItems({ prisma, restaurantId });
      return reply.send({ success: true, ok: true, count: items.length, items });
    } catch (err) {
      return reply.code(500).send({ message: err.message || "Failed to fetch food runner items" });
    }
  });

  app.get("/api/v1/staff/ready-items", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const restaurantId = getEffectiveRid(req);
      if (!restaurantId) return reply.code(400).send({ message: "restaurantId required" });

      const items = await getCanonicalReadyItems({ prisma, restaurantId });
      return reply.send({ success: true, ok: true, count: items.length, items });
    } catch (err) {
      return reply.code(500).send({ message: err.message || "Failed to fetch ready items" });
    }
  });

  app.get("/api/v1/staff/kitchen-service-queue", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const restaurantId = getEffectiveRid(req);
      if (!restaurantId) return reply.code(400).send({ message: "restaurantId required" });

      const { deliveredRange, deliveredDate, deliveredFrom, deliveredTo } = req.query || {};
      const queue = await getKitchenServiceQueue({
        prisma,
        restaurantId,
        deliveredRange,
        deliveredDate,
        deliveredFrom,
        deliveredTo,
      });
      return reply.send({ success: true, ok: true, ...queue });
    } catch (err) {
      return reply.code(500).send({ message: err.message || "Failed to fetch kitchen service queue" });
    }
  });

  /**
   * PUT /api/v1/staff/food-runner-items/:itemId/pickup
   * Optional server pickup action: transitions item from READY -> OUT_FOR_SERVICE
   */
  app.put("/api/v1/staff/food-runner-items/:itemId/pickup", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const actorRole = String(req.staffActor?.role || req.user?.role || "").trim().toUpperCase();
      if (actorRole === "CHEF") {
        return reply.code(403).send({
          success: false,
          code: "FORBIDDEN_CHEF_PICKUP",
          message: "Chef roles cannot pick up items for table service. Only an authorized Server or Manager can perform this action.",
        });
      }

      const itemId = Number(req.params.itemId);
      if (!itemId) return reply.code(400).send({ message: "Invalid itemId" });

      const restaurantId = getEffectiveRid(req);
      const existing = await prisma.kitchenOrderTicketItem.findFirst({
        where: { id: itemId, ...(restaurantId ? { kot: { restaurantId } } : {}) },
        select: { id: true, kotId: true, status: true, kot: { select: { restaurantId: true, orderId: true } } },
      });
      if (!existing) {
        return reply.code(404).send({ message: "Item not found in this restaurant" });
      }

      const rid = restaurantId || Number(existing.kot?.restaurantId || 0);
      const actor = {
        userId: req.staffActor?.userId || req.user?.id || null,
        userName: req.staffActor?.name || req.staffActor?.userName || req.user?.name || "Server",
        role: actorRole,
      };

      const { kot, order } = await updateKotItemStatus({
        prisma,
        kotId: existing.kotId,
        itemId,
        restaurantId: rid,
        nextStatus: "OUT_FOR_SERVICE",
        actor,
      });

      const updatedItem = (kot?.items || []).find((it) => it.id === itemId);
      const io = app.io || req.server?.io;
      const staff = app.staff || req.server?.staff;
      const pickupPayload = {
        kotId: existing.kotId,
        itemId,
        status: "OUT_FOR_SERVICE",
        kot,
        item: updatedItem,
        orderId: kot?.orderId || existing.kot?.orderId || null,
      };
      if (staff) {
        staff.to(`restaurant_${rid}`).emit("server.item.picked_up", pickupPayload);
        staff.to(`restaurant:${rid}`).emit("server.item.picked_up", pickupPayload);
        staff.to(`restaurant_${rid}`).emit("kot:item_updated", pickupPayload);
        staff.to(`restaurant:${rid}`).emit("kot:item_updated", pickupPayload);
        staff.to(`restaurant_${rid}`).emit("kitchen:item_status_updated", pickupPayload);
        staff.to(`restaurant:${rid}`).emit("kitchen:item_status_updated", pickupPayload);
      }
      if (io) {
        io.to(`restaurant_${rid}`).emit("server.item.picked_up", pickupPayload);
        io.to(`restaurant:${rid}`).emit("server.item.picked_up", pickupPayload);
        io.to(`restaurant_${rid}`).emit("kot:item_updated", pickupPayload);
        io.to(`restaurant:${rid}`).emit("kot:item_updated", pickupPayload);
      }

      return reply.send({ success: true, ok: true, item: updatedItem, kot, order });
    } catch (err) {
      if (err?.status === 400 || err?.status === 409) {
        return reply.code(err.status).send({ success: false, code: err.code, message: err.message });
      }
      return reply.code(500).send({ message: err.message || "Failed to mark item out for service" });
    }
  });

  /**
   * PUT /api/v1/staff/food-runner-items/:itemId/delivered
   * Mark ready food item delivered by Server / Steward / Manager
   */
  app.put("/api/v1/staff/food-runner-items/:itemId/delivered", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const actorRole = String(req.staffActor?.role || req.user?.role || "").trim().toUpperCase();
      if (actorRole === "CHEF") {
        return reply.code(403).send({
          success: false,
          code: "FORBIDDEN_CHEF_DELIVERY",
          message: "Chef roles cannot confirm delivery. Only an authorized Server or Manager can mark items delivered.",
        });
      }

      const itemId = Number(req.params.itemId);
      if (!itemId) return reply.code(400).send({ message: "Invalid itemId" });

      const restaurantId = getEffectiveRid(req);
      const existing = await prisma.kitchenOrderTicketItem.findFirst({
        where: {
          id: itemId,
          ...(restaurantId ? { kot: { restaurantId } } : {}),
        },
        include: {
          kot: {
            include: {
              restaurant: {
                select: {
                  id: true,
                  kitchenPrintServingMode: true,
                },
              },
              tableSession: {
                select: {
                  id: true,
                  tableId: true,
                  tableNo: true,
                  table: {
                    select: { id: true, tableNo: true, section: true },
                  },
                },
              },
              order: {
                select: {
                  id: true,
                  orderNo: true,
                  tableNo: true,
                  tableSessionId: true,
                  tableSession: {
                    select: {
                      id: true,
                      tableId: true,
                      tableNo: true,
                      table: {
                        select: { id: true, tableNo: true, section: true },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      });

      if (!existing) {
        return reply.code(404).send({ message: "Item not found in this restaurant" });
      }

      const existingTable = existing.kot?.tableSession?.table || existing.kot?.order?.tableSession?.table || null;
      const existingTableId = existing.kot?.tableSession?.tableId || existingTable?.id || null;
      const existingSection = existingTable?.section || null;
      const existingTableNo = existingTable?.tableNo || existing.kot?.tableSession?.tableNo || existing.kot?.tableNo || existing.kot?.order?.tableNo || null;

      // Idempotency: If item is already SERVED or DELIVERED, treat as successful idempotent operation
      if (existing.status === "SERVED" || existing.status === "DELIVERED") {
        return reply.send({
          success: true,
          ok: true,
          message: `Item already marked ${existing.status}`,
          item: existing,
          kot: existing.kot,
          order: existing.kot?.order || null,
          tableId: existingTableId,
          tableNo: existingTableNo,
          section: existingSection,
          alreadyServed: true,
        });
      }

      if (
        existing.status === "CANCELLED" ||
        existing.kot?.status === "CANCELLED" ||
        existing.kot?.order?.status === "CANCELLED"
      ) {
        return reply.code(400).send({
          success: false,
          code: "item_cancelled",
          message: "Cannot deliver a cancelled item.",
        });
      }

      let isPrintServingMode = Boolean(existing.kot?.restaurant?.kitchenPrintServingMode);
      if (!isPrintServingMode && (existing.kot?.restaurantId || restaurantId) && typeof prisma.restaurant?.findUnique === "function") {
        const rest = await prisma.restaurant.findUnique({
          where: { id: Number(existing.kot?.restaurantId || restaurantId) },
          select: { kitchenPrintServingMode: true },
        }).catch(() => null);
        isPrintServingMode = Boolean(rest?.kitchenPrintServingMode);
      }

      const isItemReady =
        isPrintServingMode ||
        existing.status === "READY" ||
        existing.status === "OUT_FOR_SERVICE" ||
        existing.kot?.status === "READY" ||
        existing.kot?.order?.status === "READY";
      if (!isItemReady) {
        return reply.code(400).send({
          success: false,
          code: "item_not_ready",
          message: `Cannot deliver item with status '${existing.status}'. Item must be READY or OUT_FOR_SERVICE.`,
        });
      }

      const nowTimestamp = Date.now();
      const nowDate = new Date(nowTimestamp);
      const nowIso = nowDate.toISOString();
      const deliveredByUserId = Number(req.staffActor?.userId || req.user?.id || 0) || null;
      const deliveredByName = req.staffActor?.name || req.staffActor?.userName || req.user?.name || "Server";

      // Execute authoritative state mutations inside transaction
      const txResult = await prisma.$transaction(async (tx) => {
        const claim = await tx.kitchenOrderTicketItem.updateMany({
          where: {
            id: itemId,
            status: { notIn: ["SERVED", "DELIVERED", "CANCELLED"] },
          },
          data: {
            status: "SERVED",
            deliveredAt: nowDate,
            deliveredByUserId,
            deliveredByName,
          },
        });

        if (!claim?.count) {
          return { alreadyServedConcurrent: true };
        }

        const updated = await tx.kitchenOrderTicketItem.findUnique({
          where: { id: itemId },
          include: {
            kot: {
              include: {
                tableSession: {
                  select: {
                    id: true,
                    tableId: true,
                    tableNo: true,
                    table: {
                      select: { id: true, tableNo: true, section: true },
                    },
                  },
                },
                order: {
                  select: {
                    id: true,
                    orderNo: true,
                    tableNo: true,
                    tableSessionId: true,
                    tableSession: {
                      select: {
                        id: true,
                        tableId: true,
                        tableNo: true,
                        table: {
                          select: { id: true, tableNo: true, section: true },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        });

        // Synchronize KOT status if all items are now SERVED
        const kId = updated.kotId;
        const reloadedKot = await tx.kitchenOrderTicket.findUnique({
          where: { id: kId },
          include: { items: true, station: { include: { printer: true } } },
        });

        const activeItems = (reloadedKot?.items || []).filter((it) => it.status !== "CANCELLED");
        let autoKotStatus = reloadedKot?.status;
        if (activeItems.length > 0 && activeItems.every((it) => it.status === "SERVED" || it.status === "DELIVERED")) {
          autoKotStatus = "SERVED";
        } else if (activeItems.length > 0 && activeItems.every((it) => it.status === "READY" || it.status === "SERVED" || it.status === "DELIVERED")) {
          autoKotStatus = "READY";
        }

        let kotResult = reloadedKot;
        if (autoKotStatus && autoKotStatus !== reloadedKot.status) {
          kotResult = await tx.kitchenOrderTicket.update({
            where: { id: kId },
            data: { status: autoKotStatus },
            include: { items: true, station: { include: { printer: true } } },
          });
        }

        // Synchronize parent Order status from KOTs
        let orderResult = null;
        if (updated.kot?.orderId) {
          orderResult = await syncParentOrderStatusFromKots({
            prisma: tx,
            orderId: updated.kot.orderId,
          });
        }

        const resolvedTable = updated.kot?.tableSession?.table || updated.kot?.order?.tableSession?.table || null;
        const resolvedTid = updated.kot?.tableSession?.tableId || resolvedTable?.id || orderResult?.tableSession?.tableId || null;
        const resolvedSec = resolvedTable?.section || null;
        const resolvedTno = resolvedTable?.tableNo || updated.kot?.tableSession?.tableNo || updated.kot?.tableNo || updated.kot?.order?.tableNo || null;

        // Advance authoritative table/session timestamps for canonical sync
        if (resolvedTid) {
          await tx.diningTable.update({
            where: { id: resolvedTid },
            data: { updatedAt: new Date(nowTimestamp) },
          }).catch(() => {});
        }
        if (updated.kot?.tableSessionId) {
          await tx.tableSession.update({
            where: { id: updated.kot.tableSessionId },
            data: { updatedAt: new Date(nowTimestamp) },
          }).catch(() => {});
        }

        return {
          updatedItem: updated,
          finalKot: kotResult,
          updatedOrder: orderResult,
          kotTableId: resolvedTid,
          kotSection: resolvedSec,
          kotTableNo: resolvedTno,
        };
      });

      if (txResult?.alreadyServedConcurrent) {
        return reply.send({
          success: true,
          ok: true,
          message: "Item already marked SERVED",
          item: existing,
          kot: existing.kot,
          order: existing.kot?.order || null,
          tableId: existingTableId,
          tableNo: existingTableNo,
          section: existingSection,
          alreadyServed: true,
        });
      }

      const { updatedItem, finalKot, updatedOrder, kotTableId, kotSection, kotTableNo } = txResult;

      const staff = realtime?.staff || null;
      const io = realtime?.io || null;
      const rid = updatedItem.kot?.restaurantId || restaurantId;
      const tableLabel = formatTableDisplayLabel({ section: kotSection, tableNo: kotTableNo });

      if (rid) {
        const payload = {
          itemId,
          tableId: kotTableId,
          id: kotTableId,
          section: kotSection,
          tableNo: kotTableNo,
          deliveredBy: req.staffActor?.name || req.staffActor?.userName || "Steward",
          item: updatedItem,
          kot: finalKot,
          order: updatedOrder,
          version: nowTimestamp,
          updatedAt: nowIso,
        };

        const tableUpdatePayload = {
          restaurantId: rid,
          tableId: kotTableId,
          id: kotTableId,
          section: kotSection,
          tableNo: kotTableNo,
          status: updatedOrder?.status === "DELIVERED" ? "DELIVERED" : "OCCUPIED",
          activeOrderStatus:
            updatedOrder?.status === "DELIVERED"
              ? "DELIVERED"
              : updatedOrder?.status === "PARTIALLY_DELIVERED"
                ? "PARTIALLY_DELIVERED"
                : undefined,
          isOccupied: true,
          version: nowTimestamp,
          updatedAt: nowIso,
        };

        if (staff) {
          staff.to(`restaurant_${rid}`).emit("food:delivered", payload);
          staff.to(`restaurant:${rid}`).emit("food:delivered", payload);
          staff.to(`restaurant_${rid}`).emit("kot:item_updated", { kotId: updatedItem.kotId, itemId, status: "SERVED", kot: finalKot, item: updatedItem });
          staff.to(`restaurant:${rid}`).emit("kot:item_updated", { kotId: updatedItem.kotId, itemId, status: "SERVED", kot: finalKot, item: updatedItem });
          staff.to(`restaurant_${rid}`).emit("kitchen:item_status_updated", { kotId: updatedItem.kotId, itemId, status: "SERVED", kot: finalKot, item: updatedItem });
          staff.to(`restaurant:${rid}`).emit("kitchen:item_status_updated", { kotId: updatedItem.kotId, itemId, status: "SERVED", kot: finalKot, item: updatedItem });
          staff.to(`restaurant_${rid}`).emit("kitchen:item_served", { kotId: updatedItem.kotId, itemId, status: "SERVED", kot: finalKot, item: updatedItem });
          staff.to(`restaurant:${rid}`).emit("kitchen:item_served", { kotId: updatedItem.kotId, itemId, status: "SERVED", kot: finalKot, item: updatedItem });
          staff.to(`restaurant_${rid}`).emit("server.item.delivered", { kotId: updatedItem.kotId, itemId, status: "DELIVERED", kot: finalKot, item: updatedItem, orderId: updatedOrder?.id || updatedItem.kot?.orderId || null });
          staff.to(`restaurant:${rid}`).emit("server.item.delivered", { kotId: updatedItem.kotId, itemId, status: "DELIVERED", kot: finalKot, item: updatedItem, orderId: updatedOrder?.id || updatedItem.kot?.orderId || null });
          staff.to(`restaurant_${rid}`).emit("kot:status_updated", finalKot);
          staff.to(`restaurant:${rid}`).emit("kot:status_updated", finalKot);
          if (updatedOrder) {
            staff.to(`restaurant_${rid}`).emit("order:updated", updatedOrder);
            staff.to(`restaurant:${rid}`).emit("order:updated", updatedOrder);
            staff.to(`restaurant_${rid}`).emit("order:status_updated", updatedOrder);
            staff.to(`restaurant:${rid}`).emit("order:status_updated", updatedOrder);
            staff.to(`restaurant_${rid}`).emit("order.status.updated", { orderId: updatedOrder.id, status: updatedOrder.status, order: updatedOrder });
            staff.to(`restaurant:${rid}`).emit("order.status.updated", { orderId: updatedOrder.id, status: updatedOrder.status, order: updatedOrder });
          }
          if (kotTableNo || kotTableId) {
            staff.to(`restaurant_${rid}`).emit("table:updated", tableUpdatePayload);
            staff.to(`restaurant:${rid}`).emit("table:updated", tableUpdatePayload);
            staff.to(`restaurant_${rid}`).emit("table.status.updated", tableUpdatePayload);
            staff.to(`restaurant:${rid}`).emit("table.status.updated", tableUpdatePayload);
          }
        }

        if (io) {
          io.to(`restaurant_${rid}`).emit("food:delivered", payload);
          io.to(`restaurant:${rid}`).emit("food:delivered", payload);
          io.to(`restaurant_${rid}`).emit("kot:item_updated", { kotId: updatedItem.kotId, itemId, status: "SERVED", kot: finalKot, item: updatedItem });
          io.to(`restaurant:${rid}`).emit("kot:item_updated", { kotId: updatedItem.kotId, itemId, status: "SERVED", kot: finalKot, item: updatedItem });
          io.to(`restaurant_${rid}`).emit("kitchen:item_status_updated", { kotId: updatedItem.kotId, itemId, status: "SERVED", kot: finalKot, item: updatedItem });
          io.to(`restaurant:${rid}`).emit("kitchen:item_status_updated", { kotId: updatedItem.kotId, itemId, status: "SERVED", kot: finalKot, item: updatedItem });
          io.to(`restaurant_${rid}`).emit("kitchen:item_served", { kotId: updatedItem.kotId, itemId, status: "SERVED", kot: finalKot, item: updatedItem });
          io.to(`restaurant:${rid}`).emit("kitchen:item_served", { kotId: updatedItem.kotId, itemId, status: "SERVED", kot: finalKot, item: updatedItem });
          io.to(`restaurant_${rid}`).emit("server.item.delivered", { kotId: updatedItem.kotId, itemId, status: "DELIVERED", kot: finalKot, item: updatedItem, orderId: updatedOrder?.id || updatedItem.kot?.orderId || null });
          io.to(`restaurant:${rid}`).emit("server.item.delivered", { kotId: updatedItem.kotId, itemId, status: "DELIVERED", kot: finalKot, item: updatedItem, orderId: updatedOrder?.id || updatedItem.kot?.orderId || null });
          io.to(`restaurant_${rid}`).emit("kot:status_updated", finalKot);
          io.to(`restaurant:${rid}`).emit("kot:status_updated", finalKot);
          if (updatedOrder) {
            io.to(`restaurant_${rid}`).emit("order:updated", updatedOrder);
            io.to(`restaurant:${rid}`).emit("order:updated", updatedOrder);
            io.to(`restaurant_${rid}`).emit("order:status_updated", updatedOrder);
            io.to(`restaurant:${rid}`).emit("order:status_updated", updatedOrder);
            io.to(`restaurant_${rid}`).emit("order.status.updated", { orderId: updatedOrder.id, status: updatedOrder.status, order: updatedOrder });
            io.to(`restaurant:${rid}`).emit("order.status.updated", { orderId: updatedOrder.id, status: updatedOrder.status, order: updatedOrder });
            if (updatedOrder.customerId) {
              io.to(`customer_${updatedOrder.customerId}`).emit("order:updated", updatedOrder);
              io.to(`customer:${updatedOrder.customerId}`).emit("order:updated", updatedOrder);
              io.to(`customer_${updatedOrder.customerId}`).emit("order:status_updated", updatedOrder);
              io.to(`customer:${updatedOrder.customerId}`).emit("order:status_updated", updatedOrder);
              io.to(`customer_${updatedOrder.customerId}`).emit("order.status.updated", { orderId: updatedOrder.id, status: updatedOrder.status, order: updatedOrder });
              io.to(`customer:${updatedOrder.customerId}`).emit("order.status.updated", { orderId: updatedOrder.id, status: updatedOrder.status, order: updatedOrder });
            }
          }
          if (kotTableNo || kotTableId) {
            io.to(`restaurant_${rid}`).emit("table:updated", tableUpdatePayload);
            io.to(`restaurant:${rid}`).emit("table:updated", tableUpdatePayload);
            io.to(`restaurant_${rid}`).emit("table.status.updated", tableUpdatePayload);
            io.to(`restaurant:${rid}`).emit("table.status.updated", tableUpdatePayload);
          }
        }

        // Phase 2.C: Dispatch persistent server delivery notification
        try {
          let waiterId = Number(updatedItem.kot?.waiterId || 0);
          if (!waiterId && updatedItem.kot?.tableSessionId) {
            const sess = await prisma.tableSession.findUnique({
              where: { id: updatedItem.kot.tableSessionId },
              select: { waiterId: true },
            });
            if (sess?.waiterId) waiterId = Number(sess.waiterId);
          }
          if (!waiterId && kotTableId && rid) {
            const dt = await prisma.diningTable.findUnique({
              where: { id: Number(kotTableId) },
              select: { assignedWaiterId: true },
            });
            if (dt?.assignedWaiterId) waiterId = Number(dt.assignedWaiterId);
          }
          if (!waiterId && kotTableNo && rid) {
            const matching = await prisma.diningTable.findMany({
              where: { restaurantId: rid, tableNo: String(kotTableNo).trim() },
              select: { assignedWaiterId: true, section: true },
            });
            let dt = null;
            if (matching.length === 1) {
              dt = matching[0];
            } else if (matching.length > 1 && kotSection) {
              dt = matching.find(
                (m) => String(m.section || "").trim().toLowerCase() === String(kotSection).trim().toLowerCase()
              );
            }
            if (dt?.assignedWaiterId) waiterId = Number(dt.assignedWaiterId);
          }
          if (!waiterId) {
            waiterId = Number(req.staffActor?.userId || 0);
          }

          if (waiterId && rid) {
            await createAndDispatchNotification({
              prisma,
              realtime: { io, staff },
              recipientType: RECIPIENT_TYPES.USER,
              recipientId: waiterId,
              orderId: updatedItem.kot?.orderId ? Number(updatedItem.kot.orderId) : null,
              restaurantId: rid,
              notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
              title: `Food Delivered — ${tableLabel}`,
              message: `${updatedItem.itemName || "Food item"} delivered to ${tableLabel}.`,
              idempotencyKey: `food_served_${rid}_${itemId}_${waiterId}_SERVED`,
              data: {
                restaurantId: rid,
                orderId: updatedItem.kot?.orderId ? Number(updatedItem.kot.orderId) : null,
                kotId: Number(updatedItem.kotId),
                kotItemId: Number(itemId),
                tableId: kotTableId,
                section: kotSection,
                tableSessionId: updatedItem.kot?.tableSessionId ? Number(updatedItem.kot.tableSessionId) : null,
                tableNo: kotTableNo,
                recipientId: waiterId,
              },
            }).catch((e) => console.warn("[staffTasks] Food delivered notification error:", e?.message));
          } else if (rid) {
            // Role-level notification to all servers when no specific server is assigned
            await createAndDispatchNotification({
              prisma,
              realtime: { io, staff },
              recipientType: RECIPIENT_TYPES.WAITER,
              recipientId: rid,
              orderId: updatedItem.kot?.orderId ? Number(updatedItem.kot.orderId) : null,
              restaurantId: rid,
              notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
              title: `Food Delivered — ${tableLabel}`,
              message: `${updatedItem.itemName || "Food item"} delivered to ${tableLabel}.`,
              idempotencyKey: `food_served_waiter_${rid}_${itemId}_SERVED`,
              data: {
                restaurantId: rid,
                orderId: updatedItem.kot?.orderId ? Number(updatedItem.kot.orderId) : null,
                kotId: Number(updatedItem.kotId),
                kotItemId: Number(itemId),
                tableId: kotTableId,
                section: kotSection,
                tableSessionId: updatedItem.kot?.tableSessionId ? Number(updatedItem.kot.tableSessionId) : null,
                tableNo: kotTableNo,
              },
            }).catch((e) => console.warn("[staffTasks] Role food delivered notification error:", e?.message));
          }

          const actingUserId = Number(req.staffActor?.userId || 0);
          if (actingUserId && actingUserId !== waiterId && rid) {
            await createAndDispatchNotification({
              prisma,
              realtime: { io, staff },
              recipientType: RECIPIENT_TYPES.USER,
              recipientId: actingUserId,
              orderId: updatedItem.kot?.orderId ? Number(updatedItem.kot.orderId) : null,
              restaurantId: rid,
              notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
              title: `Food Delivered — ${tableLabel}`,
              message: `${updatedItem.itemName || "Food item"} delivered to ${tableLabel}.`,
              idempotencyKey: `food_served_${rid}_${itemId}_act_${actingUserId}_SERVED`,
              data: {
                restaurantId: rid,
                orderId: updatedItem.kot?.orderId ? Number(updatedItem.kot.orderId) : null,
                kotId: Number(updatedItem.kotId),
                kotItemId: Number(itemId),
                tableId: kotTableId,
                section: kotSection,
                tableSessionId: updatedItem.kot?.tableSessionId ? Number(updatedItem.kot.tableSessionId) : null,
                tableNo: kotTableNo,
                recipientId: actingUserId,
              },
            }).catch((e) => console.warn("[staffTasks] Acting server delivery notification error:", e?.message));
          }

          // Also dispatch persistent delivery notification for Restaurant / Owner
          if (rid) {
            await createAndDispatchNotification({
              prisma,
              realtime: { io, staff },
              recipientType: RECIPIENT_TYPES.RESTAURANT,
              recipientId: rid,
              orderId: updatedItem.kot?.orderId ? Number(updatedItem.kot.orderId) : null,
              restaurantId: rid,
              notificationType: NOTIFICATION_TYPES.ORDER_DELIVERED,
              title: `Food Delivered — ${tableLabel}`,
              message: `${updatedItem.itemName || "Food item"} delivered to ${tableLabel}.`,
              idempotencyKey: `food_served_rest_${rid}_${itemId}_SERVED`,
              data: {
                restaurantId: rid,
                orderId: updatedItem.kot?.orderId ? Number(updatedItem.kot.orderId) : null,
                kotId: Number(updatedItem.kotId),
                kotItemId: Number(itemId),
                tableId: kotTableId ? Number(kotTableId) : null,
                tableNo: kotTableNo ? String(kotTableNo) : null,
                section: kotSection,
                tableSessionId: updatedItem.kot?.tableSessionId ? Number(updatedItem.kot.tableSessionId) : null,
              },
            }).catch((e) => console.warn("[staffTasks] Restaurant food delivered notification error:", e?.message));
          }
        } catch (notifErr) {
          console.warn("[staffTasks] Failed to dispatch food delivered notification:", notifErr?.message);
        }
      }

      return reply.send({
        success: true,
        ok: true,
        message: "Item delivered to table",
        item: updatedItem,
        kot: finalKot,
        order: updatedOrder,
        tableId: kotTableId,
        tableNo: kotTableNo,
        section: kotSection,
        alreadyServed: false,
      });
    } catch (err) {
      return reply.code(500).send({ message: err.message || "Failed to mark item delivered" });
    }
  });

  /**
   * PUT /api/v1/staff/tables/:tableId/deliver-all
   * Atomically and idempotently deliver all READY / OUT_FOR_SERVICE items for a table
   */
  app.put("/api/v1/staff/tables/:tableId/deliver-all", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const tableId = Number(req.params.tableId);
      const restaurantId = getEffectiveRid(req);
      const actor = {
        userId: req.staffActor?.userId || req.user?.id || null,
        userName: req.staffActor?.name || req.staffActor?.userName || req.user?.name || "Server",
        role: req.staffActor?.role || req.user?.role || "",
      };
      const itemIds = Array.isArray(req.body?.itemIds) ? req.body.itemIds : null;

      const result = await deliverReadyItemsForTable({
        prisma,
        restaurantId,
        tableId,
        itemIds,
        actor,
        realtime: {
          io: realtime?.io || app.io || req.server?.io || null,
          staff: realtime?.staff || app.staff || req.server?.staff || null,
        },
      });

      return reply.send(result);
    } catch (err) {
      if (err?.status === 400 || err?.status === 403 || err?.status === 404) {
        return reply.code(err.status).send({ success: false, code: err.code, message: err.message });
      }
      return reply.code(500).send({ message: err.message || "Failed to mark all items delivered" });
    }
  });

  /**
   * POST /api/v1/staff/cashier/discount-request
   * Cashier requests discount -> creates approval alert for Manager
   */
  app.post("/api/v1/staff/cashier/discount-request", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const restaurantId = getEffectiveRid(req);
      const { orderId, tableSessionId, discountAmount, discountReason, tableNo } = req.body || {};

      if (!restaurantId || (!orderId && !tableSessionId)) {
        return reply.code(400).send({ message: "restaurantId and orderId or tableSessionId are required" });
      }

      const disc = Math.max(0, Number(discountAmount || 0));
      if (disc <= 0) {
        return reply.code(400).send({ message: "Discount amount must be greater than zero" });
      }

      const cashierName = req.staffActor?.name || "Cashier";
      const cashierId = req.staffActor?.id || req.staffActor?.userId;

      // Broadcast approval request over /staff socket to managers
      const staff = realtime?.staff || null;
      const approvalPayload = {
        requestId: `DISC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        restaurantId,
        orderId: orderId ? Number(orderId) : null,
        tableSessionId: tableSessionId ? Number(tableSessionId) : null,
        tableNo: tableNo || null,
        discountAmount: disc,
        discountReason: discountReason || "Cashier requested manual discount",
        cashierId,
        cashierName,
        createdAt: new Date().toISOString(),
      };

      if (staff) {
        staff.to(`restaurant_${restaurantId}`).emit("manager:approval_requested", approvalPayload);
        staff.to(`restaurant:${restaurantId}`).emit("manager:approval_requested", approvalPayload);
      }

      return reply.send({
        success: true,
        message: "Discount approval request dispatched to Manager. Waiting for approval.",
        request: approvalPayload,
      });
    } catch (err) {
      return reply.code(500).send({ message: err.message || "Failed to request discount" });
    }
  });

  /**
   * PUT /api/v1/staff/tasks/:taskId/report-issue
   * Steward or Cleaner reports maintenance, damage, spill, or customer issue on a task/table
   */
  app.put("/api/v1/staff/tasks/:taskId/report-issue", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const taskId = Number(req.params.taskId);
      if (!taskId) return reply.code(400).send({ message: "Invalid taskId" });

      const restaurantId = getEffectiveRid(req);
      const staffId = req.staffActor?.id || req.staffActor?.userId;
      const staffName = req.staffActor?.name || req.staffActor?.userName || "Staff";
      const { issueDescription, priority = "HIGH" } = req.body || {};

      if (!issueDescription) {
        return reply.code(400).send({ message: "Issue description is required" });
      }

      const existing = await prisma.staffTask.findUnique({
        where: { id: taskId },
        include: { table: true },
      });
      if (!existing) return reply.code(404).send({ message: "Task not found" });

      if (restaurantId && existing.restaurantId !== restaurantId) {
        return reply.code(403).send({ message: "Forbidden: Task belongs to another restaurant" });
      }

      const updated = await prisma.staffTask.update({
        where: { id: taskId },
        data: {
          priority: String(priority).toUpperCase(),
          description: existing.description
            ? `${existing.description}\n[ISSUE REPORTED by ${staffName}]: ${issueDescription}`
            : `[ISSUE REPORTED by ${staffName}]: ${issueDescription}`,
        },
        include: {
          assignedUser: { select: { id: true, name: true, role: true, designation: true } },
          table: { select: { id: true, tableNo: true, section: true, cleaningStatus: true } },
        },
      });

      const effectiveRid = existing.restaurantId;
      const staff = realtime?.staff || null;
      if (staff) {
        const payload = {
          taskId,
          restaurantId: effectiveRid,
          tableId: existing.tableId,
          tableNo: existing.table?.tableNo,
          issueDescription,
          reportedBy: staffName,
          timestamp: new Date().toISOString(),
        };
        staff.to(`restaurant_${effectiveRid}`).emit("task:issue_reported", payload);
        staff.to(`restaurant:${effectiveRid}`).emit("task:issue_reported", payload);
        staff.to(`restaurant_${effectiveRid}`).emit("task:updated", { task: updated });
        staff.to(`restaurant:${effectiveRid}`).emit("task:updated", { task: updated });
      }

      await logAuditEvent({
        prisma,
        restaurantId: effectiveRid,
        actor: { id: staffId, name: staffName, role: req.staffActor?.role },
        action: "STAFF_TASK_ISSUE_REPORTED",
        entity: "STAFF_TASK",
        entityId: taskId,
        details: { issueDescription, tableId: existing.tableId },
        req,
      });

      return reply.send({ success: true, message: "Issue reported successfully", task: updated });
    } catch (err) {
      return reply.code(500).send({ message: err.message || "Failed to report issue" });
    }
  });

  /**
   * POST /api/v1/staff/billing/settle
   * Dedicated authoritative settlement endpoint for Cashier & Swiper.
   * Calculates bill amount strictly on backend.
   * Records payment, updates CashierShift / cash movements if cash,
   * updates orders to PAID, and releases table into strict DIRTY sanitation.
   */
  app.post("/api/v1/staff/billing/settle", { preHandler: requireStaff }, async (req, reply) => {
    try {
      const restaurantId = getEffectiveRid(req);
      if (!restaurantId) return reply.code(400).send({ message: "restaurantId required" });

      const actorRole = String(req.staffActor?.role || "").toUpperCase();
      const billingAllowedRoles = ["CASHIER", "SWIPER", "SERVER", "WAITER", "MANAGER", "OWNER", "STAFF"];
      if (!billingAllowedRoles.includes(actorRole)) {
        return reply.code(403).send({ message: "Your designation is not authorized to settle payments" });
      }

      const {
        orderId,
        tableId,
        tableNo,
        tableSessionId,
        paymentMethod = "CASH",
        shiftId,
        splitBreakdown,
      } = req.body || {};

      if (!orderId && !tableId && !tableSessionId && !tableNo) {
        return reply.code(400).send({ message: "Order ID, tableSessionId, or table identifier is required" });
      }

      // Swiper authorization: Cannot change prices or apply discounts
      if (actorRole === "SWIPER" && (req.body?.discountAmount || req.body?.customAmount)) {
        return reply.code(403).send({ message: "Swiper runner cannot alter bill amounts or apply discounts" });
      }

      // 1. Transaction to atomically fetch, validate authoritative bill amount, create payment, and update shift
      const result = await prisma.$transaction(async (tx) => {
        let targetOrder = null;
        let targetSession = null;

        if (orderId) {
          targetOrder = await tx.order.findUnique({
            where: { id: Number(orderId) },
            include: { items: true, tableSession: true },
          });
          if (!targetOrder || Number(targetOrder.restaurantId) !== Number(restaurantId)) {
            const err = new Error("Order not found or restaurant mismatch");
            err.code = "order_not_found";
            throw err;
          }
          if (targetOrder.paymentStatus === "PAID" || targetOrder.paymentStatus === "SUCCESS") {
            const err = new Error("Order has already been paid and settled");
            err.code = "already_paid";
            throw err;
          }
          if (targetOrder.tableSession) {
            targetSession = targetOrder.tableSession;
          }
        }

        if (!targetSession && tableSessionId) {
          targetSession = await tx.tableSession.findUnique({
            where: { id: Number(tableSessionId) },
            include: {
              orders: {
                where: { status: { not: "CANCELLED" } },
                include: { items: true },
              },
            },
          });
        }

        if (!targetSession && tableId) {
          targetSession = await tx.tableSession.findFirst({
            where: {
              tableId: Number(tableId),
              restaurantId: Number(restaurantId),
              status: { in: ["OPEN", "BILLING", "PAID"] },
            },
            include: {
              orders: {
                where: { status: { not: "CANCELLED" } },
                include: { items: true },
              },
            },
            orderBy: { openedAt: "desc" },
          });
        }

        if (!targetOrder && targetSession?.orders?.length > 0) {
          targetOrder = targetSession.orders.find(
            (o) => o.paymentStatus !== "PAID" && o.paymentStatus !== "SUCCESS"
          ) || targetSession.orders[0];
        }

        // 2. Authoritative Bill Amount Calculation
        let authoritativeTotal = 0;
        if (targetSession && Number(targetSession.total) > 0) {
          authoritativeTotal = Number(targetSession.total);
        } else if (targetOrder && Number(targetOrder.total) > 0) {
          authoritativeTotal = Number(targetOrder.total);
        } else {
          const itemsToSum = targetOrder?.items || [];
          if (itemsToSum.length > 0) {
            authoritativeTotal = itemsToSum.reduce(
              (sum, it) => sum + (Number(it.price || 0) * Number(it.qty || 1)),
              0
            );
          }
        }

        if (authoritativeTotal <= 0) {
          const err = new Error("AUTHORITATIVE BILL AMOUNT CANNOT BE ₹0 for active orders");
          err.code = "invalid_authoritative_total";
          throw err;
        }

        // 3. Amount mismatch check if client passed explicit amount
        const clientAmount = Number(req.body?.amount ?? authoritativeTotal);
        if (Math.abs(clientAmount - authoritativeTotal) > 0.05 && !splitBreakdown) {
          const err = new Error(`Payment amount mismatch: Authoritative total is ₹${authoritativeTotal}, received ₹${clientAmount}`);
          err.code = "amount_mismatch";
          err.authoritativeTotal = authoritativeTotal;
          throw err;
        }

        // 4. Resolve Active Cashier Shift
        const normMethod = String(paymentMethod || "CASH").toUpperCase();
        let effectiveShiftId = shiftId ? Number(shiftId) : null;
        if (!effectiveShiftId) {
          const activeShift = await tx.cashierShift.findFirst({
            where: { restaurantId: Number(restaurantId), status: "OPEN" },
            orderBy: { openedAt: "desc" },
          });
          if (activeShift) effectiveShiftId = activeShift.id;
        }

        const staffId = req.staffActor?.id || req.staffActor?.userId;
        const staffName = req.staffActor?.name || req.staffActor?.userName || "Staff";

        // 5. Create authoritative Payment record
        const payment = await tx.payment.create({
          data: {
            restaurantId: Number(restaurantId),
            orderId: targetOrder?.id || null,
            tableSessionId: targetSession?.id || targetOrder?.tableSessionId || null,
            amountSubunit: Math.round(authoritativeTotal * 100),
            currency: "INR",
            method: normMethod,
            status: "SUCCESS",
            provider: normMethod.includes("ONLINE") ? "CASHFREE" : "OFFLINE",
            performedByName: staffName,
            shiftId: effectiveShiftId,
          },
        });

        // 6. Record Cash Sale / Movement if cash
        if (normMethod.includes("CASH") && effectiveShiftId) {
          await tx.cashMovement.create({
            data: {
              shiftId: effectiveShiftId,
              restaurantId: Number(restaurantId),
              type: "CASH_SALE",
              amount: authoritativeTotal,
              reason: `Bill Settlement #${payment.id} for Table ${targetOrder?.tableNo || targetSession?.tableNo || ""}`,
              paymentId: payment.id,
              performedByUserId: staffId ? Number(staffId) : null,
              performedByName: staffName,
            },
          });

          const movements = await tx.cashMovement.findMany({
            where: { shiftId: effectiveShiftId },
            select: { type: true, amount: true },
          });
          let exp = 0;
          for (const m of movements) {
            if (["OPENING_CASH", "CASH_SALE", "CASH_IN"].includes(m.type)) exp += Number(m.amount || 0);
            else if (["CASH_REFUND", "CASH_OUT"].includes(m.type)) exp -= Number(m.amount || 0);
          }
          await tx.cashierShift.update({
            where: { id: effectiveShiftId },
            data: { expectedCash: Math.max(0, exp) },
          });
        }

        // 7. Mark Order(s) PAID
        if (targetOrder) {
          await tx.order.update({
            where: { id: targetOrder.id },
            data: {
              paymentStatus: "SUCCESS",
              paymentMode: normMethod,
              total: authoritativeTotal,
            },
          });
        }

        if (targetSession?.id) {
          await tx.order.updateMany({
            where: {
              tableSessionId: targetSession.id,
              status: { not: "CANCELLED" },
            },
            data: {
              paymentStatus: "SUCCESS",
              paymentMode: normMethod,
            },
          });
        }

        // Atomically complete session and release table inside the transaction
        const effectiveSessionId = targetSession?.id || targetOrder?.tableSessionId;
        const completionResult = await completeSessionAndReleaseTable({
          prisma: tx,
          tableSessionId: effectiveSessionId,
          orderId: targetOrder?.id,
          tableNo: targetOrder?.tableNo || targetSession?.tableNo,
          restaurantId,
          paymentMode: req.body?.paymentMethod || "CASH",
          realtime,
          actor: req.staffActor,
        });

        return {
          payment,
          authoritativeTotal,
          targetOrder,
          targetSession,
          effectiveShiftId,
          completionResult,
        };
      });

      // 8. Completed atomically inside transaction
      const { targetOrder, targetSession, authoritativeTotal, payment, effectiveShiftId, completionResult } = result;
      const effectiveSessionId = targetSession?.id || targetOrder?.tableSessionId;

      // 9. Emit realtime events
      const io = realtime?.io || null;
      const staff = realtime?.staff || null;
      const finalTableNo = targetOrder?.tableNo || targetSession?.tableNo || tableNo || null;

      const paymentEventPayload = {
        restaurantId,
        tableNo: finalTableNo,
        orderId: targetOrder?.id,
        tableSessionId: effectiveSessionId,
        paymentId: payment.id,
        status: "SUCCESS",
        amount: authoritativeTotal,
        paymentMode: req.body?.paymentMethod || "CASH",
        settledBy: req.staffActor?.name || "Staff",
        timestamp: new Date().toISOString(),
      };

      if (io) {
        io.to(`restaurant_${restaurantId}`).emit("payment:updated", paymentEventPayload);
        io.to(`restaurant:${restaurantId}`).emit("payment:updated", paymentEventPayload);
      }
      if (staff) {
        staff.to(`restaurant_${restaurantId}`).emit("payment:updated", paymentEventPayload);
        staff.to(`restaurant:${restaurantId}`).emit("payment:updated", paymentEventPayload);
        if (effectiveShiftId) {
          staff.to(`restaurant_${restaurantId}`).emit("shift:updated", { shiftId: effectiveShiftId });
          staff.to(`restaurant:${restaurantId}`).emit("shift:updated", { shiftId: effectiveShiftId });
        }
      }

      return reply.send({
        success: true,
        verified: true,
        message: `Bill of ₹${authoritativeTotal} successfully settled via ${req.body?.paymentMethod || "CASH"}. Table is queued for sanitation.`,
        payment,
        authoritativeTotal,
        tableNo,
        orderId: targetOrder?.id,
        completionResult,
      });
    } catch (err) {
      req.log?.error?.(err, "Failed to settle bill");
      const code = err?.code || "";
      const status = code === "amount_mismatch" || code === "invalid_authoritative_total" || code === "already_paid" ? 400 : (code === "order_not_found" ? 404 : 500);
      return reply.code(status).send({
        success: false,
        message: err.message || "Failed to settle payment",
        code: err.code || "settlement_failed",
        authoritativeTotal: err.authoritativeTotal,
      });
    }
  });
}
