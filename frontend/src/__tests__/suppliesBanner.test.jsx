import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SuppliesHeroBanner from "../components/supplies/SuppliesHeroBanner";
import SuppliesBannerManagement from "../pages/super-admin/SuppliesBannerManagement";
import { SUPER_ADMIN_MENU_ITEMS } from "../components/super-admin/SuperAdminSidebar";
import { api } from "../utils/apiClient";

describe("Supplies Dynamic Promotional Banners & Super Admin Management", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders default hero when banners array is empty", () => {
    const onExploreClick = vi.fn();
    render(
      <MemoryRouter>
        <SuppliesHeroBanner banners={[]} loading={false} onExploreClick={onExploreClick} />
      </MemoryRouter>
    );

    expect(screen.getByText("Smarter sourcing for your restaurant business.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Previous banner/i })).not.toBeInTheDocument();
  });

  it("renders single active banner without carousel arrows and routes CTA", () => {
    const single = [
      {
        id: 1,
        title: "Save on Basmati Rice",
        subtitle: "WHOLESALE OFFER",
        description: "Direct mill pricing for restaurants",
        desktopImageUrl: "/uploads/public/rice-desktop.jpg",
        mobileImageUrl: "/uploads/public/rice-mobile.jpg",
        ctaLabel: "Shop Now",
        ctaUrl: "/supplies/product/201",
      },
    ];

    render(
      <MemoryRouter>
        <SuppliesHeroBanner banners={single} loading={false} onExploreClick={() => {}} />
      </MemoryRouter>
    );

    expect(screen.getByText("Save on Basmati Rice")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Shop Now/i })).toHaveAttribute("href", "/supplies/product/201");
    expect(screen.queryByRole("button", { name: /Previous banner/i })).not.toBeInTheDocument();
  });

  it("rotates between multiple active banners with Previous/Next controls", () => {
    const list = [
      {
        id: 1,
        title: "Banner One Headline",
        desktopImageUrl: "/uploads/b1.jpg",
        ctaLabel: "Explore Oils",
        ctaUrl: "/supplies/category/4",
      },
      {
        id: 2,
        title: "Banner Two Headline",
        desktopImageUrl: "/uploads/b2.jpg",
        ctaLabel: "Visit Supplier",
        ctaUrl: "/supplies/supplier/9",
      },
    ];

    render(
      <MemoryRouter>
        <SuppliesHeroBanner banners={list} loading={false} onExploreClick={() => {}} />
      </MemoryRouter>
    );

    expect(screen.getByText("Banner One Headline")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Next banner/i }));
    expect(screen.getByText("Banner Two Headline")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Previous banner/i }));
    expect(screen.getByText("Banner One Headline")).toBeInTheDocument();
  });

  it("registers Advertisement Banners in SuperAdminSidebar and supports CRUD in SuppliesBannerManagement", async () => {
    expect(SUPER_ADMIN_MENU_ITEMS.some((m) => m.to === "/super-admin/supplies-banners")).toBe(true);

    vi.spyOn(api, "get").mockImplementation((url) => {
      if (url === "/api/super-admin/supplies-banners") {
        return Promise.resolve({
          data: {
            banners: [
              {
                id: 11,
                title: "Existing Wholesale Promo",
                bannerType: "GENERAL",
                ctaLabel: "Shop Now",
                ctaUrl: "/supplies",
                desktopImageUrl: "/uploads/b11.jpg",
                displayOrder: 1,
                isActive: true,
              },
            ],
          },
        });
      }
      if (url === "/api/super-admin/supply/products") return Promise.resolve({ data: { products: [] } });
      if (url === "/api/super-admin/supply/categories") return Promise.resolve({ data: { categories: [] } });
      if (url === "/api/super-admin/supply/suppliers") return Promise.resolve({ data: { suppliers: [] } });
      return Promise.resolve({ data: {} });
    });

    const patchSpy = vi.spyOn(api, "patch").mockResolvedValue({ data: { banner: { id: 11, isActive: false } } });
    const deleteSpy = vi.spyOn(api, "delete").mockResolvedValue({ data: { deleted: true } });

    render(
      <MemoryRouter>
        <SuppliesBannerManagement />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText("Existing Wholesale Promo")).toBeInTheDocument());

    // Toggle active -> calls PATCH
    fireEvent.click(screen.getByRole("button", { name: /Deactivate/i }));
    await waitFor(() =>
      expect(patchSpy).toHaveBeenCalledWith("/api/super-admin/supplies-banners/11", { isActive: false })
    );

    // Delete with confirmation -> calls DELETE
    fireEvent.click(screen.getByRole("button", { name: /Delete Existing Wholesale Promo/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm/i }));
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith("/api/super-admin/supplies-banners/11"));
  });
});
