import {
  discoverNearbyShops,
  getCustomerShopDetail,
  getCustomerShopProductDetail,
  listCustomerShopCategories,
  listCustomerShopProducts,
  readPublicShopProductImage,
  searchCustomerShops,
} from "../services/customerShopDiscoveryService.js";

function handleError(reply, err, fallback = "Discovery request failed") {
  const status = Number(err?.statusCode || err?.status || 500);
  if (status >= 500) console.error("[customerShopRoutes]", err);
  return reply.code(status).send({
    error: status === 400 ? "Bad Request" : status === 404 ? "Not Found" : "Error",
    message: err?.message || fallback,
  });
}

export default async function customerShopRoutes(app) {
  app.get("/api/customer/shops/categories", async (_req, reply) => {
    try {
      const categories = await listCustomerShopCategories();
      return reply.code(200).send({ categories });
    } catch (err) {
      return handleError(reply, err, "Failed to load shop categories");
    }
  });

  app.get("/api/customer/shops/nearby", async (req, reply) => {
    try {
      const res = await discoverNearbyShops(req.query || {});
      return reply.code(200).send(res);
    } catch (err) {
      return handleError(reply, err, "Failed to discover nearby shops");
    }
  });

  app.get("/api/customer/shops/search", async (req, reply) => {
    try {
      const res = await searchCustomerShops(req.query || {});
      return reply.code(200).send(res);
    } catch (err) {
      return handleError(reply, err, "Failed to search shops");
    }
  });

  app.get("/api/customer/shops/:shopId", async (req, reply) => {
    try {
      const shop = await getCustomerShopDetail(req.params.shopId, req.query || {});
      return reply.code(200).send({ shop });
    } catch (err) {
      return handleError(reply, err, "Failed to load shop details");
    }
  });

  app.get("/api/customer/shops/:shopId/products", async (req, reply) => {
    try {
      const res = await listCustomerShopProducts(req.params.shopId, req.query || {});
      return reply.code(200).send(res);
    } catch (err) {
      return handleError(reply, err, "Failed to load shop products");
    }
  });

  app.get("/api/customer/shops/:shopId/products/:productId", async (req, reply) => {
    try {
      const res = await getCustomerShopProductDetail(req.params.shopId, req.params.productId);
      return reply.code(200).send(res);
    } catch (err) {
      return handleError(reply, err, "Failed to load product details");
    }
  });

  app.get("/api/customer/shops/:shopId/products/:productId/images/:imageId", async (req, reply) => {
    try {
      const { stream, mimeType } = await readPublicShopProductImage(
        req.params.shopId,
        req.params.productId,
        req.params.imageId
      );
      reply.header("Content-Type", mimeType || "image/jpeg");
      reply.header("Cache-Control", "public, max-age=300");
      return reply.send(stream);
    } catch (err) {
      return handleError(reply, err, "Failed to load product image");
    }
  });
}
