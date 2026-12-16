export function resolveKdsStage(kot) {
  const st = String(kot?.status || "").trim().toUpperCase();
  if (["ARCHIVED", "SERVED", "DELIVERED", "CANCELLED"].includes(st)) {
    return "ARCHIVED";
  }
  if (st === "READY") {
    return "DONE";
  }
  if (st === "PREPARING" || st === "READY_ESTIMATED") {
    return "COOKING";
  }

  const items = Array.isArray(kot?.items) ? kot.items : [];
  const activeItems = items.filter((it) => String(it?.status || "").toUpperCase() !== "CANCELLED");
  if (activeItems.length > 0) {
    if (activeItems.every((it) => String(it?.status || "").toUpperCase() === "READY")) {
      return "DONE";
    }
    if (activeItems.some((it) => String(it?.status || "").toUpperCase() === "PREPARING")) {
      return "COOKING";
    }
  }

  if (["PENDING", "ACCEPTED", "PRINTED", "PRINT_FAILED"].includes(st)) {
    return "NEW";
  }
  return "NEW";
}

export function resolvePrintState(kot) {
  const printStatus = String(kot?.printStatus || "").trim().toUpperCase();
  const kotStatus = String(kot?.status || "").trim().toUpperCase();
  if (printStatus === "FAILED" || printStatus === "PRINT_FAILED" || kotStatus === "PRINT_FAILED") {
    return "FAILED";
  }
  if (Boolean(kot?.printed) || printStatus === "PRINTED") {
    return "PRINTED";
  }
  return "NOT_PRINTED";
}

export function resolveKotTableIdentity(kot, fallbackRestaurantId = 0) {
  const restId = Number(kot?.restaurantId || fallbackRestaurantId || 0) || "r";
  const tableId =
    kot?.tableId ||
    kot?.tableSession?.tableId ||
    kot?.tableSession?.table?.id ||
    kot?.order?.tableSession?.tableId ||
    kot?.order?.tableSession?.table?.id ||
    null;

  const rawTableNo = String(
    kot?.tableSession?.table?.tableNo ||
      kot?.order?.tableSession?.table?.tableNo ||
      kot?.tableNo ||
      kot?.order?.tableNo ||
      ""
  ).trim();

  const normalizedNo = rawTableNo.toLowerCase();
  const key = tableId
    ? `${restId}::tid-${Number(tableId)}`
    : normalizedNo && normalizedNo !== "n/a"
      ? `${restId}::tno-${normalizedNo}`
      : `${restId}::takeaway-${kot?.id || "0"}`;

  const displayLabel =
    rawTableNo && normalizedNo !== "n/a"
      ? /^table\s+/i.test(rawTableNo)
        ? rawTableNo.toUpperCase()
        : `TABLE ${rawTableNo.toUpperCase()}`
      : "TAKEAWAY";

  return {
    key,
    restaurantId: restId,
    tableId: tableId ? Number(tableId) : null,
    tableNo: rawTableNo || "Takeaway",
    displayLabel,
    section:
      kot?.section ||
      kot?.tableSession?.table?.section ||
      kot?.order?.tableSession?.table?.section ||
      null,
  };
}

export function groupKotsByTable(kots = [], fallbackRestaurantId = 0) {
  const seenIds = new Set();
  const groupsMap = new Map();

  for (const kot of kots || []) {
    const id = Number(kot?.id || 0);
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);

    const identity = resolveKotTableIdentity(kot, fallbackRestaurantId);
    if (!groupsMap.has(identity.key)) {
      groupsMap.set(identity.key, {
        ...identity,
        kots: [],
        totalItems: 0,
        newCount: 0,
        cookingCount: 0,
        doneCount: 0,
        archivedCount: 0,
      });
    }

    const grp = groupsMap.get(identity.key);
    grp.kots.push(kot);
    grp.totalItems += Array.isArray(kot.items) ? kot.items.length : 0;

    const stage = resolveKdsStage(kot);
    if (stage === "NEW") grp.newCount += 1;
    else if (stage === "COOKING") grp.cookingCount += 1;
    else if (stage === "DONE") grp.doneCount += 1;
    else if (stage === "ARCHIVED") grp.archivedCount += 1;
  }

  return Array.from(groupsMap.values()).map((grp) => {
    const stationMap = new Map();
    for (const kot of grp.kots) {
      const rawStation = String(kot?.station?.name || kot?.stationName || "").trim();
      const stationKey = rawStation ? rawStation.toLowerCase() : "__unassigned__";
      if (!stationMap.has(stationKey)) {
        stationMap.set(stationKey, {
          key: stationKey,
          stationName: rawStation || null,
          kots: [],
        });
      }
      stationMap.get(stationKey).kots.push(kot);
    }

    const namedStations = Array.from(stationMap.values()).filter((s) => Boolean(s.stationName));
    const singleStationName =
      stationMap.size === 1 && namedStations.length === 1
        ? namedStations[0].stationName
        : null;

    return {
      ...grp,
      singleStationName,
      stationSubgroups: Array.from(stationMap.values()),
    };
  });
}

export function formatElapsedTime(createdAt, nowMs) {
  if (!createdAt) return "0m";
  const ts = new Date(createdAt).getTime();
  if (!Number.isFinite(ts)) return "0m";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

export function extractItemModifiers(selectedModifiers) {
  if (!selectedModifiers) return [];
  let parsed = selectedModifiers;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return parsed.trim() ? [parsed.trim()] : [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((mod) => {
      if (typeof mod === "string") return mod.trim();
      if (mod && typeof mod === "object") {
        return String(mod.name || mod.label || mod.modifierName || "").trim();
      }
      return "";
    })
    .filter(Boolean);
}
