import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AuthProvider, { useAuth } from "../context/AuthContext";
import { CartProvider, useCart } from "../context/CartContext";
import { UnifiedCartProvider, useUnifiedCart } from "../context/UnifiedCartContext";
import UnifiedCartButton from "../components/cart/UnifiedCartButton";
import UnifiedCartDrawer from "../components/cart/UnifiedCartDrawer";
import { api } from "../utils/apiClient";

function CartIsolationHarness() {
  const { customer, user, loginCustomer, logoutCustomer, login, logout } = useAuth();
  const { addToCart } = useCart();
  const {
    totalItemCount,
    combinedSubtotal,
    drawerOpen,
    openDrawer,
    addRetailItem,
  } = useUnifiedCart();

  return (
    <div>
      <div data-testid="identity">{user?.name || customer?.name || "guest"}</div>
      <div data-testid="count">{totalItemCount}</div>
      <div data-testid="subtotal">{combinedSubtotal}</div>
      <div data-testid="drawer-state">{drawerOpen ? "open" : "closed"}</div>
      <UnifiedCartButton />
      <button type="button" onClick={openDrawer}>Open Drawer</button>
      <button
        type="button"
        onClick={() =>
          addToCart({ id: 1, name: "Biryani", price: 250, restaurantName: "Cafe King" })
        }
      >
        Add Food
      </button>
      <button
        type="button"
        onClick={() =>
          addRetailItem({ id: 101, productName: "Rice", sellingPrice: 120, unit: "kg", availableQuantity: 5 }, { id: 7, shopName: "Mart" }, 2)
        }
      >
        Add Retail
      </button>
      <button
        type="button"
        onClick={() =>
          loginCustomer({ id: 10, name: "Customer A", phone: "9000000001", token: "tok-a" })
        }
      >
        Login Customer A
      </button>
      <button
        type="button"
        onClick={() =>
          loginCustomer({ id: 20, name: "Customer B", phone: "9000000002", token: "tok-b" })
        }
      >
        Login Customer B
      </button>
      <button
        type="button"
        onClick={() =>
          login({ user: { id: 50, name: "Owner A", role: "OWNER", restaurantId: 5 }, token: "owner-tok" })
        }
      >
        Login Owner A
      </button>
      <button type="button" onClick={logoutCustomer}>Logout Customer</button>
      <button type="button" onClick={() => logout()}>Logout Staff</button>
      <UnifiedCartDrawer />
    </div>
  );
}

describe("Cart Logout Clearing & Cross-Account Isolation", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("clears Food, Retail, Supplies carts and closes drawer on customer logout, restores on re-login, and isolates Customer B", async () => {
    let activeToken = null;
    vi.spyOn(api, "get").mockImplementation((url) => {
      const tok = localStorage.getItem("customerToken");
      activeToken = tok;
      if (url === "/api/customer/supply-cart") {
        if (tok === "tok-a") {
          return Promise.resolve({
            data: {
              items: [{ id: 1, productId: 201, productName: "Oil 5L", supplierName: "Deccan", unit: "CAN", moq: 1, quantity: 2, finalPrice: 600, itemTotal: 1200 }],
              subtotal: 1200,
            },
          });
        }
        if (tok === "tok-b") {
          return Promise.resolve({
            data: {
              items: [{ id: 2, productId: 202, productName: "Salt 1kg", supplierName: "Deccan", unit: "PACK", moq: 1, quantity: 1, finalPrice: 50, itemTotal: 50 }],
              subtotal: 50,
            },
          });
        }
      }
      return Promise.resolve({ data: { items: [] } });
    });

    const { unmount } = render(
      <MemoryRouter>
        <AuthProvider>
          <CartProvider>
            <UnifiedCartProvider>
              <CartIsolationHarness />
            </UnifiedCartProvider>
          </CartProvider>
        </AuthProvider>
      </MemoryRouter>
    );

    // 1. Login Customer A -> restores backend supplies cart (2 items, ₹1200)
    fireEvent.click(screen.getByText("Login Customer A"));
    await waitFor(() => expect(screen.getByTestId("count").textContent).toBe("2"));
    expect(screen.getByTestId("subtotal").textContent).toBe("1200");

    // Add Food (1 x ₹250) + Retail (2 x ₹120 = ₹240) -> 5 items, ₹1690
    fireEvent.click(screen.getByText("Add Food"));
    fireEvent.click(screen.getByText("Add Retail"));
    await waitFor(() => {
      expect(screen.getByTestId("count").textContent).toBe("5");
      expect(screen.getByTestId("subtotal").textContent).toBe("1690");
    });

    // Open drawer, then logout Customer A -> drawer closes & cart resets to 0 / ₹0
    fireEvent.click(screen.getByText("Open Drawer"));
    expect(screen.getByTestId("drawer-state").textContent).toBe("open");

    fireEvent.click(screen.getByText("Logout Customer"));
    await waitFor(() => {
      expect(screen.getByTestId("identity").textContent).toBe("guest");
      expect(screen.getByTestId("count").textContent).toBe("0");
      expect(screen.getByTestId("subtotal").textContent).toBe("0");
      expect(screen.getByTestId("drawer-state").textContent).toBe("closed");
    });

    // 2. Simulate browser refresh after logout -> cart remains empty (0 / ₹0)
    unmount();
    render(
      <MemoryRouter>
        <AuthProvider>
          <CartProvider>
            <UnifiedCartProvider>
              <CartIsolationHarness />
            </UnifiedCartProvider>
          </CartProvider>
        </AuthProvider>
      </MemoryRouter>
    );
    expect(screen.getByTestId("count").textContent).toBe("0");
    expect(screen.getByTestId("subtotal").textContent).toBe("0");

    // 3. Login Customer B -> sees ONLY Customer B's cart (1 item, ₹50), never A's cart
    fireEvent.click(screen.getByText("Login Customer B"));
    await waitFor(() => {
      expect(screen.getByTestId("identity").textContent).toBe("Customer B");
      expect(screen.getByTestId("count").textContent).toBe("1");
      expect(screen.getByTestId("subtotal").textContent).toBe("50");
    });

    // 4. Logout B and re-login Customer A -> restores A's backend supplies cart (2) + A's account-scoped retail (2) + food (1) = 5 items, ₹1690
    fireEvent.click(screen.getByText("Logout Customer"));
    await waitFor(() => expect(screen.getByTestId("count").textContent).toBe("0"));
    fireEvent.click(screen.getByText("Login Customer A"));
    await waitFor(() => {
      expect(screen.getByTestId("count").textContent).toBe("5");
      expect(screen.getByTestId("subtotal").textContent).toBe("1690");
    });
    expect(activeToken).toBe("tok-a");
  });

  it("ignores delayed API responses resolving after logout and clears staff/owner cart on staff logout", async () => {
    let resolveDelayed;
    vi.spyOn(api, "get").mockImplementation((url) => {
      if (url === "/api/supply-cart") {
        return new Promise((resolve) => {
          resolveDelayed = resolve;
        });
      }
      if (url === "/api/customer/supply-cart") {
        return Promise.resolve({
          data: {
            items: [{ id: 9, productId: 205, productName: "Tea", supplierName: "S", unit: "KG", moq: 1, quantity: 1, finalPrice: 300, itemTotal: 300 }],
            subtotal: 300,
          },
        });
      }
      return Promise.resolve({ data: { items: [] } });
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <CartProvider>
            <UnifiedCartProvider>
              <CartIsolationHarness />
            </UnifiedCartProvider>
          </CartProvider>
        </AuthProvider>
      </MemoryRouter>
    );

    // Owner logs in, triggers /api/supply-cart, then logs out BEFORE delayed response arrives
    fireEvent.click(screen.getByText("Login Owner A"));
    await waitFor(() => expect(typeof resolveDelayed).toBe("function"));

    await act(async () => {
      fireEvent.click(screen.getByText("Logout Staff"));
    });

    // Now resolve the stale delayed owner cart response -> MUST NOT repopulate cart!
    await act(async () => {
      resolveDelayed({
        data: {
          items: [{ id: 99, productId: 300, productName: "Owner Bulk", supplierName: "S", unit: "BAG", moq: 1, quantity: 4, finalPrice: 500, itemTotal: 2000 }],
        },
      });
    });

    expect(screen.getByTestId("count").textContent).toBe("0");
    expect(screen.getByTestId("subtotal").textContent).toBe("0");

    // Customer logs in after owner logout -> sees only customer's own cart
    fireEvent.click(screen.getByText("Login Customer A"));
    await waitFor(() => {
      expect(screen.getByTestId("count").textContent).toBe("1");
      expect(screen.getByTestId("subtotal").textContent).toBe("300");
    });
  });

  it("shows empty cart if auth tokens are cleared while stale cart keys remain in localStorage, and syncs navbar button", () => {
    localStorage.setItem("cafe_system:cart:online", JSON.stringify([{ id: 1, name: "Stale Item", price: 2, quantity: 1 }]));
    localStorage.setItem("tiffzy_retail_cart", JSON.stringify([{ productId: 5, name: "Stale Retail", price: 50, quantity: 1 }]));
    localStorage.setItem("tiffzy_supplies_guest_cart", JSON.stringify([{ productId: 9, name: "Stale Supply", price: 100, quantity: 1 }]));

    render(
      <MemoryRouter>
        <AuthProvider>
          <CartProvider>
            <UnifiedCartProvider>
              <CartIsolationHarness />
            </UnifiedCartProvider>
          </CartProvider>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId("identity").textContent).toBe("guest");
    expect(screen.getByTestId("count").textContent).toBe("0");
    expect(screen.getByTestId("subtotal").textContent).toBe("0");
    expect(screen.getByRole("button", { name: /Open Tiffzy Cart \(0 items\)/i })).toBeInTheDocument();
  });
});
