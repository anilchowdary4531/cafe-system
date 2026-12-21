import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SuperAdminSidebar, { SUPER_ADMIN_MENU_ITEMS } from "../components/super-admin/SuperAdminSidebar";
import OwnerMenuReviews from "../pages/admin/OwnerMenuReviews";
import SuperAdminMenuRatings from "../pages/super-admin/SuperAdminMenuRatings";
import * as reviewService from "../services/reviewService";

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 10, role: "OWNER", restaurantId: 1 },
    activeRestaurantId: 1,
    logout: vi.fn(),
  }),
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }) => <div data-testid="chart">{children}</div>,
  AreaChart: ({ children }) => <div>{children}</div>,
  Area: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
  CartesianGrid: () => null,
}));

describe("Tiffzy Review & Rating Frontend Panels", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("places Menu & Ratings below Restaurant Profile Page and above Customer Wallet Ledger in Super Admin sidebar", () => {
    const keys = SUPER_ADMIN_MENU_ITEMS.map((item) => item.key);
    const profileIdx = keys.indexOf("restaurant-profile");
    const menuRatingsIdx = keys.indexOf("menu-ratings");
    const walletsIdx = keys.indexOf("wallets");

    expect(profileIdx).toBeGreaterThan(-1);
    expect(menuRatingsIdx).toBe(profileIdx + 1);
    expect(walletsIdx).toBe(menuRatingsIdx + 1);

    render(
      <MemoryRouter>
        <SuperAdminSidebar open={true} setOpen={vi.fn()} currentKey="menu-ratings" />
      </MemoryRouter>
    );
    expect(screen.getByText("Menu & Ratings")).toBeInTheDocument();
  });

  it("renders Owner Menu Ratings & Reviews dashboard with verified reviews and reply/report actions", async () => {
    vi.spyOn(reviewService, "getOwnerReviewAnalytics").mockResolvedValue({
      kpis: {
        totalMenuItems: 12,
        totalReviews: 24,
        overallFoodRating: 4.5,
        itemsWithReviewsCount: 8,
        itemsWithoutReviewsCount: 4,
      },
      distribution: { 1: 1, 2: 1, 3: 2, 4: 5, 5: 15 },
      percentages: { 1: 4.2, 2: 4.2, 3: 8.3, 4: 20.8, 5: 62.5 },
      trends: [],
      highlights: {
        highestRatedDishes: [{ id: 101, name: "Chicken Biryani", rating: 4.8, reviewCount: 15 }],
        lowestRatedDishes: [{ id: 102, name: "Cold Coffee", rating: 3.1, reviewCount: 4 }],
        mostReviewedDishes: [{ id: 101, name: "Chicken Biryani", rating: 4.8, reviewCount: 15 }],
        itemsWithoutReviews: [{ id: 103, name: "Masala Papad", rating: 0, reviewCount: 0 }],
      },
      menuItems: [{ id: 101, name: "Chicken Biryani", reviewCount: 15 }],
      reviews: [
        {
          id: 1,
          menuItemName: "Chicken Biryani",
          customerName: "Anil K.",
          foodRating: 5,
          title: "Delicious!",
          description: "Best biryani in town.",
          isVerifiedPurchase: true,
          moderationStatus: "PUBLISHED",
          images: [],
          createdAt: new Date().toISOString(),
        },
      ],
      pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
    });

    render(
      <MemoryRouter>
        <OwnerMenuReviews />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Menu Ratings & Reviews")).toBeInTheDocument();
      expect(screen.getByText("4.50")).toBeInTheDocument();
      expect(screen.getByText("Delicious!")).toBeInTheDocument();
      expect(screen.getByText("Verified Purchase")).toBeInTheDocument();
      expect(screen.getByText("Reply")).toBeInTheDocument();
      expect(screen.getByText("Report")).toBeInTheDocument();
    });
  });

  it("renders Super Admin Menu & Ratings Intelligence dashboard", async () => {
    vi.spyOn(reviewService, "getSuperAdminReviewAnalytics").mockResolvedValue({
      kpis: {
        totalRestaurants: 5,
        totalMenuItems: 40,
        totalVerifiedReviews: 120,
        overallPlatformRating: 4.42,
        itemsWithoutReviewsCount: 10,
      },
      trends: [],
      highlights: {
        highestRatedItems: [],
        lowestRatedItems: [],
        mostReviewedItems: [],
        topRestaurants: [],
      },
      categories: ["Biryani"],
      menuItemsTable: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
      crossRestaurantComparisons: [],
    });

    render(
      <MemoryRouter>
        <SuperAdminMenuRatings />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Menu & Ratings Intelligence")).toBeInTheDocument();
      expect(screen.getByText("4.42 ★")).toBeInTheDocument();
      expect(screen.getByText("Global Analytics")).toBeInTheDocument();
      expect(screen.getByText("Review Moderation")).toBeInTheDocument();
    });
  });

  it("displays an explicit error state instead of misleading zero-value KPIs when analytics API fails", async () => {
    vi.spyOn(reviewService, "getSuperAdminReviewAnalytics").mockRejectedValue({
      response: { data: { message: "Route GET:/super-admin/reviews/analytics not found" } },
    });

    render(
      <MemoryRouter>
        <SuperAdminMenuRatings />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Route GET:/super-admin/reviews/analytics not found")).toBeInTheDocument();
      expect(screen.queryByText("Registered Restaurants")).not.toBeInTheDocument();
    });
  });
});
