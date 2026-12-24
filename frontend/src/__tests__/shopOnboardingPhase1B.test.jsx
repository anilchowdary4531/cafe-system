import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import ShopRegistration from "../pages/shop/ShopRegistration";
import ShopPendingApproval from "../pages/shop/ShopPendingApproval";
import ShopRejected from "../pages/shop/ShopRejected";
import ShopSuspended from "../pages/shop/ShopSuspended";
import SuperAdminShopApplications from "../pages/super-admin/SuperAdminShopApplications";
import SupplierProtectedRoute from "../routes/SupplierProtectedRoute";
import { api } from "../utils/apiClient";
import { writeStaffSession } from "../utils/staffSessionStorage";

vi.mock("../components/MapLocationPicker", () => ({
  default: ({ onSelectLocation }) => (
    <button
      type="button"
      onClick={() => onSelectLocation({ lat: 17.385, lng: 78.4867 })}
    >
      Pick Mock GPS
    </button>
  ),
}));

vi.mock("../components/super-admin/SuperAdminSidebar", () => ({
  default: () => <aside data-testid="sa-sidebar" />,
}));

describe("Phase 1B — Retail Shop Registration, Status Pages & Super Admin Review", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("walks through ShopRegistration 6-step wizard and submits application", async () => {
    const getSpy = vi.spyOn(api, "get").mockImplementation((url) => {
      if (url === "/api/shop/categories") {
        return Promise.resolve({
          data: {
            categories: [
              { id: "cat-1", name: "Grocery", slug: "grocery", requiredDocuments: ["OWNER_ID"] },
            ],
          },
        });
      }
      if (url === "/api/shop/my-shops") {
        return Promise.resolve({ data: { shops: [] } });
      }
      return Promise.resolve({ data: {} });
    });

    const postSpy = vi.spyOn(api, "post").mockImplementation((url) => {
      if (url === "/api/shop/auth/send-otp") {
        return Promise.resolve({ data: { message: "Sent", otpDebug: "654321" } });
      }
      if (url === "/api/shop/auth/verify-otp") {
        return Promise.resolve({ data: { verified: true, registrationToken: "reg-jwt-1" } });
      }
      if (url.startsWith("/api/shop/documents/upload")) {
        return Promise.resolve({
          data: {
            document: {
              docType: "OWNER_ID",
              fileName: "id.png",
              storageKey: "shop-kyc-private/id.png",
              mimeType: "image/png",
              fileSize: 120,
            },
          },
        });
      }
      if (url === "/api/shop/register") {
        return Promise.resolve({
          data: {
            shop: { id: "shop-1", shopName: "Sri Kirana", approvalStatus: "PENDING_APPROVAL" },
            session: { token: "merchant-jwt", user: { id: 10, role: "MERCHANT", name: "Ramesh" } },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter initialEntries={["/shop/register"]}>
        <Routes>
          <Route path="/shop/register" element={<ShopRegistration />} />
          <Route path="/shop/pending-approval" element={<div>Pending Screen</div>} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => expect(getSpy).toHaveBeenCalledWith("/api/shop/categories"));

    // Step 1: Owner details
    fireEvent.change(screen.getByPlaceholderText("e.g. Ramesh Kumar"), { target: { value: "Ramesh Kumar" } });
    fireEvent.change(screen.getByPlaceholderText("9876543210"), { target: { value: "9876543210" } });
    fireEvent.change(screen.getByPlaceholderText("owner@myshop.com"), { target: { value: "ramesh@shop.com" } });
    fireEvent.change(screen.getByPlaceholderText("Minimum 6 characters"), { target: { value: "Secret@123" } });
    fireEvent.click(screen.getByRole("button", { name: /Next/i }));

    // Step 2: OTP
    fireEvent.click(screen.getByRole("button", { name: /Send OTP/i }));
    await waitFor(() => expect(screen.getByPlaceholderText("6-digit OTP")).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText("6-digit OTP"), { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: /Verify & Continue/i }));

    // Step 3: Shop details
    await waitFor(() => expect(screen.getByPlaceholderText("e.g. Sri Lakshmi Super Market")).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText("e.g. Sri Lakshmi Super Market"), {
      target: { value: "Sri Kirana" },
    });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "cat-1" } });
    fireEvent.click(screen.getByRole("button", { name: /Next/i }));

    // Step 4: Address & GPS
    fireEvent.change(screen.getByPlaceholderText("Door No, Street, Landmark"), {
      target: { value: "12 MG Road" },
    });
    fireEvent.change(screen.getByPlaceholderText("Hyderabad"), { target: { value: "Hyderabad" } });
    fireEvent.change(screen.getByPlaceholderText("Telangana"), { target: { value: "Telangana" } });
    fireEvent.change(screen.getByPlaceholderText("500001"), { target: { value: "500001" } });
    fireEvent.click(screen.getByRole("button", { name: /Pick Mock GPS/i }));
    fireEvent.click(screen.getByRole("button", { name: /Next/i }));

    // Step 5: Document Upload
    const fileInput = document.querySelector('input[type="file"]');
    const file = new File(["png"], "id.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText(/OWNER_ID uploaded/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Next/i }));

    // Step 6: Review & Submit
    await waitFor(() => expect(screen.getByRole("button", { name: /Submit Application/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Submit Application/i }));

    await waitFor(() => expect(screen.getByText("Pending Screen")).toBeInTheDocument());
    expect(postSpy).toHaveBeenCalledWith(
      "/api/shop/register",
      expect.objectContaining({ shopName: "Sri Kirana", categoryId: "cat-1", submit: true }),
      expect.any(Object)
    );
  });

  it("renders Pending, Rejected, and Suspended status pages and SuperAdminShopApplications", async () => {
    vi.spyOn(api, "get").mockImplementation((url) => {
      if (url === "/api/shop/my-shops") {
        return Promise.resolve({
          data: {
            shops: [
              { id: "s1", shopName: "Pending Mart", approvalStatus: "PENDING_APPROVAL", category: { name: "Grocery" } },
              { id: "s2", shopName: "Rejected Mart", approvalStatus: "REJECTED", rejectionReason: "Blurry ID" },
              { id: "s3", shopName: "Suspended Mart", approvalStatus: "SUSPENDED", rejectionReason: "Audit hold" },
            ],
          },
        });
      }
      if (url === "/super-admin/shops") {
        return Promise.resolve({
          data: {
            shops: [
              {
                id: "s1",
                shopName: "Pending Mart",
                approvalStatus: "PENDING_APPROVAL",
                contactPhone: "9876543210",
                createdAt: new Date().toISOString(),
                category: { name: "Grocery" },
                ownerUser: { name: "Ramesh" },
              },
            ],
            statusCounts: { PENDING_APPROVAL: 1 },
          },
        });
      }
      if (url === "/super-admin/shops/s1") {
        return Promise.resolve({
          data: {
            shop: {
              id: "s1",
              shopName: "Pending Mart",
              approvalStatus: "PENDING_APPROVAL",
              category: { name: "Grocery" },
              addresses: [{ addressLine1: "12 MG Rd", city: "Hyd", state: "TS", pincode: "500001", latitude: 17.3, longitude: 78.4 }],
              documents: [{ id: "d1", docType: "OWNER_ID", fileName: "id.png" }],
            },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    const postSpy = vi.spyOn(api, "post").mockResolvedValue({ data: { shop: { id: "s1", approvalStatus: "APPROVED" } } });

    const { unmount: u1 } = render(
      <MemoryRouter>
        <ShopPendingApproval />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText("Pending Mart")).toBeInTheDocument());
    u1();

    const { unmount: u2 } = render(
      <MemoryRouter>
        <ShopRejected />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText(/Blurry ID/)).toBeInTheDocument());
    u2();

    const { unmount: u3 } = render(
      <MemoryRouter>
        <ShopSuspended />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText(/Audit hold/)).toBeInTheDocument());
    u3();

    render(
      <MemoryRouter>
        <SuperAdminShopApplications />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText("Pending Mart")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Inspect/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Approve Shop/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Approve Shop/i }));
    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith("/super-admin/shops/s1/review", expect.objectContaining({ action: "APPROVE" }))
    );
  });

  it("allows MERCHANT staff session on SupplierProtectedRoute when allowMerchant is enabled", () => {
    writeStaffSession({
      token: "merchant-token",
      user: { id: 10, role: "MERCHANT", name: "Merchant Owner" },
      scope: "local",
    });

    render(
      <MemoryRouter initialEntries={["/shop/profile"]}>
        <Routes>
          <Route
            path="/shop/profile"
            element={
              <SupplierProtectedRoute allowMerchant>
                <div>Merchant Protected Content</div>
              </SupplierProtectedRoute>
            }
          />
          <Route path="/supplier/login" element={<div>Supplier Login</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText("Merchant Protected Content")).toBeInTheDocument();
  });
});
