import {
  cancelCustomerSupplyOrder,
  getCustomerSupplyCart,
  listCustomerSupplyOrders,
  placeCustomerSupplyOrders,
  updateCustomerSupplyCartItem,
} from "../services/customerSupplyService.js";

function handleError(reply, err, fallback = "Customer supply request failed") {
  const status = Number(err?.statusCode || err?.status || 500);
  if (status >= 500) console.error("[customerSupplyRoutes]", err);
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
    reply.code(401).send({ error: "Unauthorized", message: "Customer identity missing in token" });
    return null;
  }

  return customerAccountId;
}

export default async function customerSupplyRoutes(app) {
  app.get("/api/customer/supply-cart", async (req, reply) => {
    const cid = await requireCustomerActor(req, reply);
    if (!cid) return;
    try {
      const cart = await getCustomerSupplyCart(cid);
      return reply.code(200).send(cart);
    } catch (err) {
      return handleError(reply, err, "Failed to load customer supplies cart");
    }
  });

  app.post("/api/customer/supply-cart/items", async (req, reply) => {
    const cid = await requireCustomerActor(req, reply);
    if (!cid) return;
    try {
      const targetId = req.body?.productId || req.body?.id;
      const quantity = req.body?.quantity ?? 1;
      if (!Number.isFinite(Number(quantity)) || Number(quantity) <= 0) {
        return reply.code(400).send({ error: "Error", message: "Quantity must be at least 1" });
      }
      const cart = await updateCustomerSupplyCartItem(cid, targetId, quantity);
      return reply.code(200).send(cart);
    } catch (err) {
      return handleError(reply, err, "Failed to update supplies cart");
    }
  });

  app.put("/api/customer/supply-cart/items/:id", async (req, reply) => {
    const cid = await requireCustomerActor(req, reply);
    if (!cid) return;
    try {
      const cart = await updateCustomerSupplyCartItem(cid, req.params.id, req.body?.quantity);
      return reply.code(200).send(cart);
    } catch (err) {
      return handleError(reply, err, "Failed to update supplies cart item");
    }
  });

  app.delete("/api/customer/supply-cart/items/:id", async (req, reply) => {
    const cid = await requireCustomerActor(req, reply);
    if (!cid) return;
    try {
      const cart = await updateCustomerSupplyCartItem(cid, req.params.id, 0);
      return reply.code(200).send(cart);
    } catch (err) {
      return handleError(reply, err, "Failed to remove supplies cart item");
    }
  });

  app.post("/api/customer/supply-orders", async (req, reply) => {
    const cid = await requireCustomerActor(req, reply);
    if (!cid) return;
    try {
      const result = await placeCustomerSupplyOrders(cid, req.body || {});
      return reply.code(201).send(result);
    } catch (err) {
      return handleError(reply, err, "Failed to place customer supplies order");
    }
  });

  app.get("/api/customer/supply-orders", async (req, reply) => {
    const cid = await requireCustomerActor(req, reply);
    if (!cid) return;
    try {
      const orders = await listCustomerSupplyOrders(cid);
      return reply.code(200).send({ orders });
    } catch (err) {
      return handleError(reply, err, "Failed to load customer supplies orders");
    }
  });

  app.post("/api/customer/supply-orders/:orderId/cancel", async (req, reply) => {
    const cid = await requireCustomerActor(req, reply);
    if (!cid) return;
    try {
      const order = await cancelCustomerSupplyOrder(cid, req.params.orderId);
      return reply.code(200).send({ order });
    } catch (err) {
      return handleError(reply, err, "Failed to cancel customer supplies order");
    }
  });
}
