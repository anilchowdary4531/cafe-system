import { getActiveStaffSession } from "./staffSessionStorage";

export const CART_RESET_EVENT = "tiffzy:cart:reset";
export const CART_ACCOUNT_CHANGE_EVENT = "tiffzy:cart:account-change";

const UNSCOPED_CART_KEYS = [
  "cafe_system:cart:online",
  "cafe_system:cart:table",
  "cafe_system:cart:online:guest",
  "tiffzy_retail_cart",
  "tiffzy_retail_cart:guest",
  "tiffzy_supplies_guest_cart",
];

export function getActiveCartAccountKey() {
  try {
    if (typeof window === "undefined") return "guest";
    const activeStaff = getActiveStaffSession();
    const staffToken = activeStaff?.token || null;
    const staffUser = activeStaff?.user || null;
    const role = String(staffUser?.role || "").toUpperCase();
    if (staffToken && ["OWNER", "MANAGER", "SUPER_ADMIN"].includes(role) && staffUser?.id) {
      return `staff:${staffUser.id}`;
    }

    const customerToken = localStorage.getItem("customerToken");
    if (customerToken) {
      try {
        const cust = JSON.parse(localStorage.getItem("customer") || "null");
        if (cust?.id) return `customer:${cust.id}`;
      } catch {
        // ignore parse errors
      }
      return "customer:active";
    }
    return "guest";
  } catch {
    return "guest";
  }
}

export function clearStaleGuestCartStorage() {
  try {
    if (typeof window === "undefined") return;
    for (const key of UNSCOPED_CART_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

export function resetAllClientCarts(scope = "all") {
  clearStaleGuestCartStorage();
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(CART_RESET_EVENT, { detail: { scope } }));
    }
  } catch {
    // ignore event errors
  }
}
