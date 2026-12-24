import {
  adjustShopInventory,
  getShopInventoryList,
  getShopInventorySummary,
  getShopProductInventory,
  listInventoryTransactions,
  setOpeningStock,
} from "../services/shopInventoryService.js";

function handleError(reply, err, fallback = "Inventory request failed") {
  const status = Number(err?.statusCode || err?.status || 500);
  if (status >= 500) console.error("[shopInventoryRoutes]", err);
  return reply.code(status).send({
    error: status === 401 ? "Unauthorized" : status === 403 ? "Forbidden" : "Error",
    message: err?.message || fallback,
    ...(err?.code ? { code: err.code } : {}),
  });
}

async function requireJwt(req, reply) {
  try {
    await req.jwtVerify();
    return true;
  } catch {
    reply.code(401).send({ error: "Unauthorized", message: "Authentication required" });
    return false;
  }
}

export default async function shopInventoryRoutes(app) {
  // Inventory Summary & Low-Stock Alerts (registered before :productId param routes)
  const summaryHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const result = await getShopInventorySummary({
        jwtUser: req.user,
        shopId: req.params.shopId,
      });
      return reply.code(200).send(result);
    } catch (err) {
      return handleError(reply, err, "Failed to load inventory summary");
    }
  };
  app.get("/shop/:shopId/inventory/summary", summaryHandler);
  app.get("/api/shop/:shopId/inventory/summary", summaryHandler);

  // Shop-wide Transaction History (registered before :productId param routes)
  const shopTransactionsHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const result = await listInventoryTransactions({
        jwtUser: req.user,
        shopId: req.params.shopId,
        query: req.query || {},
      });
      return reply.code(200).send(result);
    } catch (err) {
      return handleError(reply, err, "Failed to load inventory transactions");
    }
  };
  app.get("/shop/:shopId/inventory/transactions", shopTransactionsHandler);
  app.get("/api/shop/:shopId/inventory/transactions", shopTransactionsHandler);

  // List Shop Inventory
  const listHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const result = await getShopInventoryList({
        jwtUser: req.user,
        shopId: req.params.shopId,
        query: req.query || {},
      });
      return reply.code(200).send(result);
    } catch (err) {
      return handleError(reply, err, "Failed to load shop inventory");
    }
  };
  app.get("/shop/:shopId/inventory", listHandler);
  app.get("/api/shop/:shopId/inventory", listHandler);

  // Get Single Product Inventory
  const getOneHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const item = await getShopProductInventory({
        jwtUser: req.user,
        shopId: req.params.shopId,
        productId: req.params.productId,
      });
      return reply.code(200).send({ item });
    } catch (err) {
      return handleError(reply, err, "Failed to load product inventory");
    }
  };
  app.get("/shop/:shopId/inventory/:productId", getOneHandler);
  app.get("/api/shop/:shopId/inventory/:productId", getOneHandler);

  // Record Opening Stock
  const openingStockHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const result = await setOpeningStock({
        jwtUser: req.user,
        shopId: req.params.shopId,
        productId: req.params.productId,
        payload: req.body || {},
      });
      return reply.code(result.deduplicated ? 200 : 201).send(result);
    } catch (err) {
      return handleError(reply, err, "Failed to set opening stock");
    }
  };
  app.post("/shop/:shopId/inventory/:productId/opening-stock", openingStockHandler);
  app.post("/api/shop/:shopId/inventory/:productId/opening-stock", openingStockHandler);

  // Adjust Stock (STOCK_ADDED, STOCK_REMOVED, DAMAGED, EXPIRED, MANUAL_CORRECTION)
  const adjustHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const result = await adjustShopInventory({
        jwtUser: req.user,
        shopId: req.params.shopId,
        productId: req.params.productId,
        payload: req.body || {},
      });
      return reply.code(200).send(result);
    } catch (err) {
      return handleError(reply, err, "Failed to adjust stock");
    }
  };
  app.post("/shop/:shopId/inventory/:productId/adjust", adjustHandler);
  app.post("/api/shop/:shopId/inventory/:productId/adjust", adjustHandler);

  // Product-level Transaction History
  const productTransactionsHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const result = await listInventoryTransactions({
        jwtUser: req.user,
        shopId: req.params.shopId,
        productId: req.params.productId,
        query: req.query || {},
      });
      return reply.code(200).send(result);
    } catch (err) {
      return handleError(reply, err, "Failed to load product transactions");
    }
  };
  app.get("/shop/:shopId/inventory/:productId/transactions", productTransactionsHandler);
  app.get("/api/shop/:shopId/inventory/:productId/transactions", productTransactionsHandler);
}
