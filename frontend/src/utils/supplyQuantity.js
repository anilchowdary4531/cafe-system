export const DISCRETE_SUPPLY_UNITS = new Set([
  "PACK",
  "PIECE",
  "BOX",
  "TIN",
  "BAG",
  "CASE",
  "BOTTLE",
  "CAN",
  "JAR",
  "DOZEN",
  "UNIT",
  "CARTON",
  "TRAY",
  "ROLL",
]);

const round2 = (n) => Number(Number(n || 0).toFixed(2));

export function isDiscreteSupplyUnit(unit) {
  return DISCRETE_SUPPLY_UNITS.has(String(unit || "UNIT").toUpperCase());
}

export function getSupplyStep(product) {
  const inc = Number(product?.quantityIncrement || 1);
  return inc > 0 ? inc : 1;
}

export function validateSupplyQuantity(product, rawQty, { minQty = 1 } = {}) {
  const unit = product?.unit || "UNIT";
  const effectiveMin = Math.max(1, Number(minQty || 1));
  const availableStock = Number(product?.availableStock ?? 0);
  const step = getSupplyStep(product);

  if (availableStock <= 0 || availableStock < effectiveMin) {
    return {
      valid: false,
      quantity: effectiveMin,
      error: `Out of stock (available: ${availableStock} ${unit})`,
    };
  }

  const qty = Number(rawQty);
  if (rawQty === "" || rawQty === null || rawQty === undefined || !Number.isFinite(qty) || qty <= 0) {
    return {
      valid: false,
      quantity: qty,
      error: `Enter a valid quantity (minimum ${effectiveMin} ${unit})`,
    };
  }

  if (isDiscreteSupplyUnit(unit) && !Number.isInteger(qty)) {
    return {
      valid: false,
      quantity: qty,
      error: `Decimal quantities are not allowed for ${unit}. Enter a whole number.`,
    };
  }

  if (qty < effectiveMin) {
    return {
      valid: false,
      quantity: qty,
      error: `Minimum order quantity is ${effectiveMin} ${unit}`,
    };
  }

  const steps = (qty - effectiveMin) / step;
  if (Math.abs(Math.round(steps) - steps) > 1e-6) {
    return {
      valid: false,
      quantity: qty,
      error: `Quantity must be in increments of ${step} ${unit} from ${effectiveMin}`,
    };
  }

  if (qty > availableStock) {
    return {
      valid: false,
      quantity: qty,
      error: `Only ${availableStock} ${unit} available in stock`,
    };
  }

  return { valid: true, quantity: qty, error: "" };
}

export function computeSupplyPricing(product, rawQty) {
  const qty = Math.max(0, Number(rawQty || 0));
  const normalUnitPrice = round2(product?.finalPrice || 0);
  const originalUnitPrice = round2(
    product?.priceWithTax && product.priceWithTax > normalUnitPrice
      ? product.priceWithTax
      : normalUnitPrice + Number(product?.discountAmount || 0)
  );

  const tiers = Array.isArray(product?.bulkTiers)
    ? [...product.bulkTiers]
        .filter((t) => Number(t?.minQuantity) > 0 && Number(t?.unitPrice) >= 0)
        .sort((a, b) => Number(a.minQuantity) - Number(b.minQuantity))
    : [];

  let appliedTier = null;
  for (const tier of tiers) {
    if (qty >= Number(tier.minQuantity)) {
      appliedTier = tier;
    }
  }

  const unitPrice = appliedTier ? round2(appliedTier.unitPrice) : normalUnitPrice;
  const discountPerUnit = round2(Math.max(0, originalUnitPrice - unitPrice));
  const subtotal = round2(unitPrice * qty);
  const totalSavings = round2(discountPerUnit * qty);

  return {
    unitPrice,
    originalUnitPrice,
    discountPerUnit,
    subtotal,
    totalSavings,
    appliedTier,
    tiers,
  };
}
