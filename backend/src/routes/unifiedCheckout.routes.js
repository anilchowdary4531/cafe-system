import {
  executeUnifiedCheckout,
  listCustomerUnifiedOrders,
  validateUnifiedCheckout,
} from "../services/unifiedCheckoutService.js";

function handleError(reply, err, fallback = "Unified checkout request failed") {
  const status = Number(err?.statusCode || err?.status || 500);
  if (status >= 500) console.error("[unifiedCheckoutRoutes]", err);
  return reply.code(status).send({
    error: status === 401 ? "Unauthorized" : status === 403 ? "Forbidden" : "Error",
    message: err?.message || fallback,
  });
}

async function requireCustomerActor(req, reply) {
  try {
    await req.jwtVerify();
  } catch {
    reply.code(401).send({ error: "Unauthorized", message: "Customer authentication required" });
    return null;
  }
  if (String(req.user?.type || "") !== "customer") {
    reply.code(403).send({ error: "Forbidden", message: "Customer account required" });
    return null;
  }
  const customerAccountId = Number(req.user?.customerAccountId || req.user?.id || 0);
  if (!customerAccountId) {
    reply.code(401).send({ error: "Unauthorized", message: "Customer identity missing" });
    return null;
  }
  return customerAccountId;
}

export default async function unifiedCheckoutRoutes(app) {
  app.post("/api/customer/unified-checkout/validate", async (req, reply) => {
    const cid = await requireCustomerActor(req, reply);
    if (!cid) return;
    try {
      const result = await validateUnifiedCheckout(req.body || {});
      return reply.code(200).send(result);
    } catch (err) {
      return handleError(reply, err, "Failed to validate unified cart");
    }
  });

  app.post("/api/customer/unified-checkout", async (req, reply) => {
    const cid = await requireCustomerActor(req, reply);
    if (!cid) return;
    try {
      const result = await executeUnifiedCheckout({
        customerAccountId: cid,
        ...(req.body || {}),
      });
      return reply.code(result.deduplicated ? 200 : 201).send(result);
    } catch (err) {
      return handleError(reply, err, "Failed to execute unified checkout");
    }
  });

  app.get("/api/customer/unified-orders", async (req, reply) => {
    const cid = await requireCustomerActor(req, reply);
    if (!cid) return;
    try {
      const result = await listCustomerUnifiedOrders(cid);
      return reply.code(200).send(result);
    } catch (err) {
      return handleError(reply, err, "Failed to load unified orders");
    }
  });
}
