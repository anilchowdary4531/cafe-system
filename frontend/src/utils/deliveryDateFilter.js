export const DEFAULT_DELIVERY_TIMEZONE = "Asia/Kolkata";

export const DELIVERY_DATE_FILTER_OPTIONS = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7d", label: "Last 7 Days" },
  { id: "30d", label: "Last 30 Days" },
  { id: "specific", label: "Specific Date" },
  { id: "custom", label: "Custom Range" },
];

export const DEFAULT_DELIVERED_DATE_FILTER = {
  range: "today",
  date: "",
  from: "",
  to: "",
};

export const getDateKeyInTimezone = (dateInput, timezone = DEFAULT_DELIVERY_TIMEZONE) => {
  if (!dateInput) return null;
  try {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(d.getTime())) return null;
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(d);
  } catch {
    return null;
  }
};

export const shiftDateKey = (dateKey, deltaDays) => {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const [y, m, d] = dateKey.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return shifted.toISOString().slice(0, 10);
};

export const formatDateKeyDisplay = (dateKey, timezone = DEFAULT_DELIVERY_TIMEZONE) => {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey || "";
  try {
    const [y, m, d] = dateKey.split("-").map(Number);
    const utcMidday = new Date(Date.UTC(y, m - 1, d, 6, 30, 0));
    return utcMidday.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: timezone,
    });
  } catch {
    return dateKey;
  }
};

export const formatDeliveredDateTime = (iso, timezone = DEFAULT_DELIVERY_TIMEZONE) => {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    const datePart = d.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: timezone,
    });
    const timePart = d.toLocaleTimeString("en-IN", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: timezone,
    });
    return `${datePart}, ${timePart}`;
  } catch {
    return "—";
  }
};

export const matchesDeliveredDateFilter = (
  item,
  filter = DEFAULT_DELIVERED_DATE_FILTER,
  timezone = DEFAULT_DELIVERY_TIMEZONE,
  now = new Date()
) => {
  // Strictly use actual item delivery timestamp; never fall back to order/KOT/prep timestamps.
  const itemDateKey = getDateKeyInTimezone(item?.deliveredAt, timezone);
  if (!itemDateKey) return false;

  const range = String(filter?.range || "today").toLowerCase();
  const todayKey = getDateKeyInTimezone(now, timezone);

  if (range === "today") {
    return itemDateKey === todayKey;
  }
  if (range === "yesterday") {
    const yesterdayKey = shiftDateKey(todayKey, -1);
    return itemDateKey === yesterdayKey;
  }
  if (range === "7d") {
    const startKey = shiftDateKey(todayKey, -7);
    return itemDateKey >= startKey && itemDateKey <= todayKey;
  }
  if (range === "30d") {
    const startKey = shiftDateKey(todayKey, -30);
    return itemDateKey >= startKey && itemDateKey <= todayKey;
  }
  if (range === "specific") {
    const target = String(filter?.date || "").trim();
    if (!target) return false;
    return itemDateKey === target;
  }
  if (range === "custom") {
    const from = String(filter?.from || "").trim();
    const to = String(filter?.to || "").trim();
    if (!from && !to) return false;
    if (from && to) {
      const minKey = from <= to ? from : to;
      const maxKey = from <= to ? to : from;
      return itemDateKey >= minKey && itemDateKey <= maxKey;
    }
    if (from) return itemDateKey >= from;
    return itemDateKey <= to;
  }
  return itemDateKey === todayKey;
};

export const getDeliveredFilterLabel = (
  filter = DEFAULT_DELIVERED_DATE_FILTER,
  timezone = DEFAULT_DELIVERY_TIMEZONE
) => {
  const range = String(filter?.range || "today").toLowerCase();
  if (range === "today") return "Today";
  if (range === "yesterday") return "Yesterday";
  if (range === "7d") return "Last 7 Days";
  if (range === "30d") return "Last 30 Days";
  if (range === "specific") {
    return filter?.date ? formatDateKeyDisplay(filter.date, timezone) : "Select a date";
  }
  if (range === "custom") {
    const from = filter?.from ? formatDateKeyDisplay(filter.from, timezone) : "";
    const to = filter?.to ? formatDateKeyDisplay(filter.to, timezone) : "";
    if (from && to) return `${from} – ${to}`;
    if (from) return `From ${from}`;
    if (to) return `Until ${to}`;
    return "Select date range";
  }
  return "Today";
};
