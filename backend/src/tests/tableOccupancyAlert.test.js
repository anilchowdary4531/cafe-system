import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import fastifyJwt from "@fastify/jwt";
import prisma from "../prisma.js";
import ownerRoutes from "../routes/owner.js";
import { NOTIFICATION_TYPES } from "../constants/notificationTypes.js";

test("Owner Tables — Automatic 90-Minute Table Occupancy Alert Lifecycle", async (t) => {
  const timestamp = Date.now();
  const restaurant = await prisma.restaurant.create({
    data: {
      name: `Occupancy Alert Rest ${timestamp}`,
      slug: `occ-alert-rest-${timestamp}`,
      timezone: "Asia/Kolkata",
    },
  });

  const ownerUser = await prisma.user.create({
    data: {
      restaurantId: restaurant.id,
      email: `owner-occ-${timestamp}@test.com`,
      name: "Occupancy Owner",
      password: "hashed-password",
      role: "OWNER",
    },
  });

  const tableT3 = await prisma.diningTable.create({
    data: {
      restaurantId: restaurant.id,
      tableNo: "T3",
      seats: 4,
      section: "Main Floor",
    },
  });

  const app = Fastify();
  await app.register(fastifyJwt, { secret: "test-occ-alert-secret-12345" });
  await ownerRoutes(app, { prisma });
  await app.ready();

  const token = app.jwt.sign({
    id: ownerUser.id,
    role: "OWNER",
    restaurantId: restaurant.id,
  });
  const headers = { authorization: `Bearer ${token}` };

  t.after(async () => {
    try {
      await prisma.notification.deleteMany({ where: { restaurantId: restaurant.id } });
      await prisma.tableOperationLog.deleteMany({ where: { restaurantId: restaurant.id } });
      await prisma.tableSession.deleteMany({ where: { restaurantId: restaurant.id } });
      await prisma.diningTable.deleteMany({ where: { restaurantId: restaurant.id } });
      await prisma.user.deleteMany({ where: { restaurantId: restaurant.id } });
      await prisma.restaurant.deleteMany({ where: { id: restaurant.id } });
      await app.close();
    } catch (e) {
      console.error("Cleanup error:", e);
    }
  });

  let session1;

  await t.test("1. Table occupied for less than 90 minutes: no alert and no notification", async () => {
    session1 = await prisma.tableSession.create({
      data: {
        restaurantId: restaurant.id,
        tableId: tableT3.id,
        tableNo: tableT3.tableNo,
        status: "OPEN",
        openedAt: new Date(Date.now() - 45 * 60 * 1000), // 45 mins ago
      },
    });

    const res = await app.inject({
      method: "GET",
      url: `/owner/${restaurant.id}/tables`,
      headers,
    });
    assert.equal(res.statusCode, 200);
    const tables = JSON.parse(res.payload);
    const t3 = tables.find((tbl) => tbl.id === tableT3.id);

    assert.equal(t3.isOccupied, true);
    assert.equal(t3.isLongOccupancy, false);
    assert.equal(t3.occupancyAlertActive, false);

    const notifs = await prisma.notification.findMany({
      where: { restaurantId: restaurant.id, notificationType: NOTIFICATION_TYPES.LONG_OCCUPANCY_ALERT },
    });
    assert.equal(notifs.length, 0);
  });

  await t.test("2. Table reaches 90+ minutes: alert activates and creates single Owner notification", async () => {
    await prisma.tableSession.update({
      where: { id: session1.id },
      data: { openedAt: new Date(Date.now() - 95 * 60 * 1000) }, // 95 mins ago
    });

    // Simulate concurrent polls from multiple browser tabs
    const [res1, res2] = await Promise.all([
      app.inject({ method: "GET", url: `/owner/${restaurant.id}/tables`, headers }),
      app.inject({ method: "GET", url: `/owner/${restaurant.id}/tables`, headers }),
    ]);

    assert.equal(res1.statusCode, 200);
    assert.equal(res2.statusCode, 200);

    const t3 = JSON.parse(res1.payload).find((tbl) => tbl.id === tableT3.id);
    assert.equal(t3.isLongOccupancy, true);
    assert.equal(t3.occupancyAlertActive, true);
    assert.ok(t3.session.elapsedMinutes >= 95);
    assert.ok(t3.session.occupancyAlertTriggeredAt);

    const notifs = await prisma.notification.findMany({
      where: { restaurantId: restaurant.id, notificationType: NOTIFICATION_TYPES.LONG_OCCUPANCY_ALERT },
    });
    assert.equal(notifs.length, 1);
    assert.equal(
      notifs[0].message,
      "Long Occupancy Alert: Table T3 has been occupied for more than 90 minutes. Please check the table."
    );
  });

  await t.test("3. Page refresh after alert: warning remains and no duplicate notification is created", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/owner/${restaurant.id}/tables`,
      headers,
    });
    assert.equal(res.statusCode, 200);
    const t3 = JSON.parse(res.payload).find((tbl) => tbl.id === tableT3.id);
    assert.equal(t3.occupancyAlertActive, true);

    const notifs = await prisma.notification.findMany({
      where: { restaurantId: restaurant.id, notificationType: NOTIFICATION_TYPES.LONG_OCCUPANCY_ALERT },
    });
    assert.equal(notifs.length, 1);
  });

  await t.test("4 & 5. Owner acknowledges alert: warning clears, table stays OCCUPIED, and refresh does not recreate alert", async () => {
    const ackRes = await app.inject({
      method: "POST",
      url: `/owner/${restaurant.id}/tables/${tableT3.id}/occupancy-alert/acknowledge`,
      headers,
      payload: { sessionId: session1.id },
    });
    assert.equal(ackRes.statusCode, 200);
    const ackData = JSON.parse(ackRes.payload);
    assert.equal(ackData.success, true);
    assert.ok(ackData.occupancyAlertAcknowledgedAt);

    // Refresh tables after acknowledgement
    const res = await app.inject({
      method: "GET",
      url: `/owner/${restaurant.id}/tables`,
      headers,
    });
    assert.equal(res.statusCode, 200);
    const t3 = JSON.parse(res.payload).find((tbl) => tbl.id === tableT3.id);
    assert.equal(t3.isOccupied, true);
    assert.equal(t3.status, "OCCUPIED");
    assert.equal(t3.occupancyAlertActive, false);
    assert.ok(t3.occupancyAlertAcknowledgedAt);
    assert.ok(t3.occupiedSince); // Timer still intact

    // Still only 1 notification
    const notifs = await prisma.notification.findMany({
      where: { restaurantId: restaurant.id, notificationType: NOTIFICATION_TYPES.LONG_OCCUPANCY_ALERT },
    });
    assert.equal(notifs.length, 1);
  });

  await t.test("6 & 9. Free Table closes session, sets AVAILABLE, and closed session generates no further alerts", async () => {
    const clearRes = await app.inject({
      method: "POST",
      url: `/owner/${restaurant.id}/tables/${tableT3.id}/clear`,
      headers,
      payload: { force: true, reason: "Customer left table" },
    });
    assert.equal(clearRes.statusCode, 200);

    const res = await app.inject({
      method: "GET",
      url: `/owner/${restaurant.id}/tables`,
      headers,
    });
    const t3 = JSON.parse(res.payload).find((tbl) => tbl.id === tableT3.id);
    assert.equal(t3.isOccupied, false);
    assert.equal(t3.status, "AVAILABLE");
    assert.equal(t3.occupiedSince, null);
    assert.equal(t3.activeSession, null);

    // Confirm session1 is CLOSED in DB
    const closedSession = await prisma.tableSession.findUnique({ where: { id: session1.id } });
    assert.equal(closedSession.status, "CLOSED");
    assert.ok(closedSession.closedAt);
  });

  await t.test("7. New session starts a fresh 90-minute monitoring cycle", async () => {
    const session2 = await prisma.tableSession.create({
      data: {
        restaurantId: restaurant.id,
        tableId: tableT3.id,
        tableNo: tableT3.tableNo,
        status: "OPEN",
        openedAt: new Date(Date.now() - 10 * 60 * 1000), // 10 mins ago
      },
    });

    const res = await app.inject({
      method: "GET",
      url: `/owner/${restaurant.id}/tables`,
      headers,
    });
    const t3 = JSON.parse(res.payload).find((tbl) => tbl.id === tableT3.id);
    assert.equal(t3.isOccupied, true);
    assert.equal(t3.occupancyAlertActive, false);
    assert.equal(t3.session.id, session2.id);
    assert.equal(t3.session.occupancyAlertAcknowledgedAt, null);
    assert.equal(t3.session.occupancyAlertTriggeredAt, null);
  });
});
