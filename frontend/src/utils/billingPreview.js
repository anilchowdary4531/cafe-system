const normalizeOrderType = (t) => {
  const norm = String(t || "").trim().toUpperCase();
  if (norm === "PICKUP" || norm === "TAKE_AWAY") return "TAKEAWAY";
  if (norm === "DINEIN" || norm === "TABLE") return "DINE_IN";
  return norm || "ALL";
};

const matchesOrderType = (appliesTo, currentOrderType = "ALL") => {
  if (!appliesTo) return true;
  const current = normalizeOrderType(currentOrderType);
  if (typeof appliesTo === "string") {
    const norm = normalizeOrderType(appliesTo);
    return norm === "ALL" || norm === current || current === "ALL";
  }
  if (Array.isArray(appliesTo)) {
    if (appliesTo.length === 0) return true;
    const upper = appliesTo.map((a) => normalizeOrderType(a));
    return upper.includes("ALL") || upper.includes(current) || current === "ALL";
  }
  return true;
};

const toSubunit = (rupees) => Math.round(Number(rupees || 0) * 100);
const fromSubunit = (subunit) => Math.round(subunit) / 100;
const percentOf = (amountSubunit, percent) => {
  const p = Number(percent || 0);
  if (!Number.isFinite(p) || p <= 0) return 0;
  return Math.round((Math.max(0, amountSubunit) * Math.round(p * 100)) / 10000);
};

export function computeFrontendBill({
  subtotal = 0,
  restaurant = null,
  billingConfig = null,
  orderType = "ALL",
  discount = 0,
} = {}) {
  const subtotalSubunit = Math.max(0, toSubunit(subtotal));
  const discountSubunit = Math.min(subtotalSubunit, Math.max(0, toSubunit(discount)));
  const netSubtotalSubunit = Math.max(0, subtotalSubunit - discountSubunit);

  let effectiveConfig = billingConfig ?? restaurant?.billingConfig ?? null;
  if (typeof effectiveConfig === "string") {
    try {
      effectiveConfig = JSON.parse(effectiveConfig);
    } catch {
      effectiveConfig = null;
    }
  }

  // Resolve taxes: billingConfig.taxes is authoritative when present (even if empty [])
  let resolvedTaxes = [];
  if (effectiveConfig && Array.isArray(effectiveConfig.taxes)) {
    resolvedTaxes = effectiveConfig.taxes;
  } else if (restaurant?.taxEnabled && Number(restaurant?.defaultTaxPercent ?? restaurant?.taxPercent ?? 0) > 0) {
    resolvedTaxes = [
      {
        name: "Tax",
        rate: Number(restaurant.defaultTaxPercent ?? restaurant.taxPercent ?? 0),
        type: "PERCENTAGE",
        isInclusive: String(restaurant.taxType || "EXCLUSIVE").toUpperCase() === "INCLUSIVE",
        isEnabled: true,
        appliesTo: ["ALL"],
      },
    ];
  }

  const activeTaxes = resolvedTaxes.filter(
    (t) => t && t.isEnabled !== false && matchesOrderType(t.appliesTo, orderType)
  );
  const inclusiveTaxes = activeTaxes.filter((t) => Boolean(t.isInclusive));
  const exclusiveTaxes = activeTaxes.filter((t) => !t.isInclusive);

  const taxSnapshots = [];
  let totalInclusiveTaxSubunit = 0;
  const totalInclusivePct = inclusiveTaxes.reduce(
    (sum, t) => sum + (String(t.type || "PERCENTAGE").toUpperCase() === "PERCENTAGE" ? Number(t.rate || 0) : 0),
    0
  );
  if (inclusiveTaxes.length > 0 && totalInclusivePct > 0) {
    const baseBeforeTax = Math.round(netSubtotalSubunit / (1 + totalInclusivePct / 100));
    totalInclusiveTaxSubunit = Math.max(0, netSubtotalSubunit - baseBeforeTax);
    inclusiveTaxes.forEach((t) => {
      const rate = Number(t.rate || 0);
      const part = Math.round((totalInclusiveTaxSubunit * rate) / totalInclusivePct);
      taxSnapshots.push({
        name: t.name || "Tax (Inclusive)",
        rate,
        type: t.type || "PERCENTAGE",
        isInclusive: true,
        amount: fromSubunit(part),
      });
    });
  }

  let totalExclusiveTaxSubunit = 0;
  exclusiveTaxes.forEach((t) => {
    const isFixed = String(t.type || "").toUpperCase() === "FIXED";
    const rate = Number(t.rate || 0);
    const amt = isFixed ? Math.max(0, toSubunit(rate)) : percentOf(netSubtotalSubunit, rate);
    totalExclusiveTaxSubunit += amt;
    if (amt > 0 || rate > 0) {
      taxSnapshots.push({
        name: t.name || "Tax",
        rate,
        type: t.type || "PERCENTAGE",
        isInclusive: false,
        amount: fromSubunit(amt),
      });
    }
  });

  // Resolve charges
  let resolvedCharges = [];
  if (effectiveConfig && Array.isArray(effectiveConfig.charges)) {
    resolvedCharges = effectiveConfig.charges;
  } else if (restaurant?.serviceChargeEnabled && Number(restaurant?.serviceChargePercent || 0) > 0) {
    resolvedCharges = [
      {
        name: "Service Charge",
        amount: Number(restaurant.serviceChargePercent),
        type: "PERCENTAGE",
        isEnabled: true,
        appliesTo: ["ALL"],
      },
    ];
  }

  const activeCharges = resolvedCharges.filter(
    (c) => c && c.isEnabled !== false && matchesOrderType(c.appliesTo, orderType)
  );
  const chargeSnapshots = [];
  let totalChargesSubunit = 0;
  activeCharges.forEach((c) => {
    const isPct = String(c.type || "FIXED").toUpperCase() === "PERCENTAGE";
    const val = Number(c.amount || 0);
    const amt = isPct ? percentOf(netSubtotalSubunit, val) : Math.max(0, toSubunit(val));
    totalChargesSubunit += amt;
    if (amt > 0 || val > 0) {
      chargeSnapshots.push({
        name: c.name || "Charge",
        type: c.type || "FIXED",
        rate: val,
        amount: fromSubunit(amt),
      });
    }
  });

  const preRoundSubunit = netSubtotalSubunit + totalExclusiveTaxSubunit + totalChargesSubunit;
  let roundOffSubunit = 0;
  let finalTotalSubunit = preRoundSubunit;
  if (effectiveConfig?.roundOff) {
    finalTotalSubunit = Math.round(preRoundSubunit / 100) * 100;
    roundOffSubunit = finalTotalSubunit - preRoundSubunit;
  }

  return {
    subtotal: fromSubunit(subtotalSubunit),
    discount: fromSubunit(discountSubunit),
    netSubtotal: fromSubunit(netSubtotalSubunit),
    tax: fromSubunit(totalInclusiveTaxSubunit + totalExclusiveTaxSubunit),
    exclusiveTax: fromSubunit(totalExclusiveTaxSubunit),
    inclusiveTax: fromSubunit(totalInclusiveTaxSubunit),
    taxes: taxSnapshots,
    charges: chargeSnapshots,
    serviceCharge: fromSubunit(totalChargesSubunit),
    roundOff: fromSubunit(roundOffSubunit),
    total: fromSubunit(finalTotalSubunit),
    hasInclusiveTax: inclusiveTaxes.length > 0 && totalInclusiveTaxSubunit > 0,
  };
}
