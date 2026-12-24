export const BUSINESS_MODES = {
  WHOLESALE_SUPPLIER: "WHOLESALE_SUPPLIER",
  RETAIL_SHOP: "RETAIL_SHOP",
};

export const BUSINESS_MODE_META = {
  [BUSINESS_MODES.WHOLESALE_SUPPLIER]: {
    id: BUSINESS_MODES.WHOLESALE_SUPPLIER,
    label: "Wholesale Supplier",
    shortLabel: "Wholesale",
    queryValue: "wholesale",
    subtitle: "SUPPLY",
  },
  [BUSINESS_MODES.RETAIL_SHOP]: {
    id: BUSINESS_MODES.RETAIL_SHOP,
    label: "Retail Shop",
    shortLabel: "Retail Shop",
    queryValue: "shop",
    subtitle: "RETAIL",
  },
};

export function normalizeBusinessMode(rawMode) {
  const val = String(rawMode || "").trim().toUpperCase();
  if (!val) return null;
  if (val === "WHOLESALE_SUPPLIER" || val === "WHOLESALE" || val === "SUPPLIER") {
    return BUSINESS_MODES.WHOLESALE_SUPPLIER;
  }
  if (val === "RETAIL_SHOP" || val === "RETAIL" || val === "SHOP") {
    return BUSINESS_MODES.RETAIL_SHOP;
  }
  return null;
}

export function resolveAuthorizedModes(capabilities) {
  const raw = Array.isArray(capabilities?.authorizedModes) ? capabilities.authorizedModes : [];
  const valid = raw
    .map((m) => normalizeBusinessMode(m))
    .filter((m, idx, arr) => m && arr.indexOf(m) === idx);
  return valid;
}

export function canAccessBusinessMode(authorizedModes, mode) {
  const normalized = normalizeBusinessMode(mode);
  if (!normalized || !Array.isArray(authorizedModes)) return false;
  return authorizedModes.includes(normalized);
}

export function resolveSafeBusinessMode(requestedMode, authorizedModes, defaultMode = BUSINESS_MODES.WHOLESALE_SUPPLIER) {
  const normalizedReq = normalizeBusinessMode(requestedMode);
  if (normalizedReq && canAccessBusinessMode(authorizedModes, normalizedReq)) {
    return { mode: normalizedReq, unauthorizedAttempt: false };
  }
  const fallback =
    (canAccessBusinessMode(authorizedModes, defaultMode) && defaultMode) ||
    authorizedModes[0] ||
    BUSINESS_MODES.WHOLESALE_SUPPLIER;

  return {
    mode: fallback,
    unauthorizedAttempt: Boolean(requestedMode && normalizedReq !== fallback),
  };
}
