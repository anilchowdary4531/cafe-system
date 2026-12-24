import prisma from "../prisma.js";
import {
  addShopProductImage,
  createShopProduct,
  deleteShopProduct,
  getShopProductById,
  listOwnedApprovedShops,
  listShopProductCategories,
  listShopProducts,
  readShopProductImageStream,
  removeShopProductImage,
  toggleShopProductStatus,
  updateShopProduct,
} from "../services/shopProductService.js";

function handleError(reply, err, fallback = "Request failed") {
  const status = Number(err?.statusCode || err?.status || 500);
  if (status >= 500) console.error("[shopProductRoutes]", err);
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

export default async function shopProductRoutes(app) {
  // Retail Product Categories (separated from ShopCategory business types)
  const categoriesHandler = async (_req, reply) => {
    try {
      const categories = await listShopProductCategories(prisma);
      return reply.code(200).send({ categories });
    } catch (err) {
      return handleError(reply, err, "Failed to load product categories");
    }
  };
  app.get("/shop/product-categories", categoriesHandler);
  app.get("/api/shop/product-categories", categoriesHandler);

  // Owned Approved Shops for Multi-Shop Context Selector
  const contextShopsHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const shops = await listOwnedApprovedShops(req.user);
      return reply.code(200).send({ shops });
    } catch (err) {
      return handleError(reply, err, "Failed to load authorized shops");
    }
  };
  app.get("/shop/context/shops", contextShopsHandler);
  app.get("/api/shop/context/shops", contextShopsHandler);

  // List Products for Selected Shop
  const listProductsHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const result = await listShopProducts({
        jwtUser: req.user,
        shopId: req.params.shopId,
        query: req.query || {},
      });
      return reply.code(200).send(result);
    } catch (err) {
      return handleError(reply, err, "Failed to list shop products");
    }
  };
  app.get("/shop/:shopId/products", listProductsHandler);
  app.get("/api/shop/:shopId/products", listProductsHandler);

  // Create Product
  const createProductHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const product = await createShopProduct({
        jwtUser: req.user,
        shopId: req.params.shopId,
        payload: req.body || {},
      });
      return reply.code(201).send({ product });
    } catch (err) {
      return handleError(reply, err, "Failed to create product");
    }
  };
  app.post("/shop/:shopId/products", createProductHandler);
  app.post("/api/shop/:shopId/products", createProductHandler);

  // Get Single Product
  const getProductHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const product = await getShopProductById({
        jwtUser: req.user,
        shopId: req.params.shopId,
        productId: req.params.productId,
      });
      return reply.code(200).send({ product });
    } catch (err) {
      return handleError(reply, err, "Failed to load product");
    }
  };
  app.get("/shop/:shopId/products/:productId", getProductHandler);
  app.get("/api/shop/:shopId/products/:productId", getProductHandler);

  // Update Product
  const updateProductHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const product = await updateShopProduct({
        jwtUser: req.user,
        shopId: req.params.shopId,
        productId: req.params.productId,
        payload: req.body || {},
      });
      return reply.code(200).send({ product });
    } catch (err) {
      return handleError(reply, err, "Failed to update product");
    }
  };
  app.put("/shop/:shopId/products/:productId", updateProductHandler);
  app.put("/api/shop/:shopId/products/:productId", updateProductHandler);

  // Activate / Deactivate Product
  const statusHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const product = await toggleShopProductStatus({
        jwtUser: req.user,
        shopId: req.params.shopId,
        productId: req.params.productId,
        isActive: req.body?.isActive,
      });
      return reply.code(200).send({ product });
    } catch (err) {
      return handleError(reply, err, "Failed to update product status");
    }
  };
  app.patch("/shop/:shopId/products/:productId/status", statusHandler);
  app.patch("/api/shop/:shopId/products/:productId/status", statusHandler);

  // Archive / Soft-Delete Product
  const deleteHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const result = await deleteShopProduct({
        jwtUser: req.user,
        shopId: req.params.shopId,
        productId: req.params.productId,
      });
      return reply.code(200).send(result);
    } catch (err) {
      return handleError(reply, err, "Failed to delete product");
    }
  };
  app.delete("/shop/:shopId/products/:productId", deleteHandler);
  app.delete("/api/shop/:shopId/products/:productId", deleteHandler);

  // Upload Product Image
  const uploadImageHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const file = await req.file();
      if (!file) return reply.code(400).send({ message: "Image file is required" });
      const buffer = await file.toBuffer();
      const image = await addShopProductImage({
        jwtUser: req.user,
        shopId: req.params.shopId,
        productId: req.params.productId,
        buffer,
        declaredMimeType: file.mimetype,
        isPrimary: req.query?.isPrimary === "true",
      });
      return reply.code(201).send({ image });
    } catch (err) {
      return handleError(reply, err, "Failed to upload product image");
    }
  };
  app.post("/shop/:shopId/products/:productId/images", uploadImageHandler);
  app.post("/api/shop/:shopId/products/:productId/images", uploadImageHandler);

  // Remove Product Image
  const removeImageHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const result = await removeShopProductImage({
        jwtUser: req.user,
        shopId: req.params.shopId,
        productId: req.params.productId,
        imageId: req.params.imageId,
      });
      return reply.code(200).send(result);
    } catch (err) {
      return handleError(reply, err, "Failed to remove product image");
    }
  };
  app.delete("/shop/:shopId/products/:productId/images/:imageId", removeImageHandler);
  app.delete("/api/shop/:shopId/products/:productId/images/:imageId", removeImageHandler);

  // Authenticated Product Image Stream
  const readImageHandler = async (req, reply) => {
    if (!(await requireJwt(req, reply))) return;
    try {
      const { stream, mimeType } = await readShopProductImageStream({
        jwtUser: req.user,
        shopId: req.params.shopId,
        productId: req.params.productId,
        imageId: req.params.imageId,
      });
      reply.header("Content-Type", mimeType || "image/jpeg");
      reply.header("Cache-Control", "private, max-age=300");
      return reply.send(stream);
    } catch (err) {
      return handleError(reply, err, "Failed to load product image");
    }
  };
  app.get("/shop/:shopId/products/:productId/images/:imageId", readImageHandler);
  app.get("/api/shop/:shopId/products/:productId/images/:imageId", readImageHandler);
}
