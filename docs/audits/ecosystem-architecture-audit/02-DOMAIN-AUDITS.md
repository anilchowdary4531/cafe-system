# Tiffzy Complete Ecosystem Architecture Audit — Domain & Cross-Platform Audits

---

## 8. Customer Platform Audit

### Implemented
- **Auth & Profiles**: OTP (`POST /customer/send-otp`, `/verify-otp`), signup/password login, Google OAuth, account deletion OTP flow, profile & multi-address CRUD (`frontend/src/pages/Profile.jsx`, `app/.../ui/auth/`, `ui/customer/profile/`).
- **Discovery, Search & Menus**: Nearby restaurants (`GET /api/restaurants/nearby`, `MapScreen.kt`, `MapLibre`), catalog search (`GET /catalog/search`), public/QR/digital menus (`RestaurantMenu.jsx`, `CustomerQrLandingPage.jsx`, `CustomerDigitalMenuPage.jsx`, `MenuScreen.kt`).
- **Cart, Checkout & Payments**: Unified checkout preview (`POST /customer/checkout/preview`), order placement (`POST /r/:slug/order`, `/api/public/qr/order`), Cashfree PG & Razorpay & Wallet & PayLater (`CheckoutScreen.kt`, `Cart.jsx`).
- **Wallet & PPI**: Internal ledger wallet (`wallet.routes.js`, `WalletScreen.kt`) + Cashfree PPI wallet (`ppiWallet.routes.js`).
- **Order Tracking & Reviews**: Live order status via Socket.IO (`order_status_update`, `TrackOrderPage.jsx`, `OrderTrackingScreen.kt`), verified per-item reviews with photo uploads, edit support, and menu rating sheets (`reviews.js`, `OrderReviewScreen.kt`, `MenuItemReviewsSheet.kt`).
- **Notifications, Loyalty, Offers & Reservations**: In-app + FCM + preferences (`notification.routes.js`, `NotificationsScreen.kt`), loyalty points (`CustomerLoyaltySection.jsx`), offers (`CustomerOffersSection.jsx`), reservations (`CustomerReservationsSection.jsx`).

### Incomplete / Missing / Duplicated
- **Incomplete (Android)**: `PayLaterDetailScreen.kt:64` has `onRepayClick = { /* TODO: Implement repayment flow */ }`; `RestaurantDetailScreen.kt` is bypassed in `NavGraph.kt:454-465` (redirects straight to `MenuScreen`); `EditProfileScreen.kt` saves avatar URI only locally in `ProfileExtrasDataStore` without uploading to backend.
- **Duplicated (Web)**: Unused legacy pages (`pages/Menu.jsx`, `pages/customer/CartPage.jsx`, `pages/customer/MenuPage.jsx`, `pages/customer/SuccessPage.jsx`) alongside active pages.
- **Missing**: Dedicated in-app Customer Support / Helpdesk ticketing backend (only static `HelpCenter.jsx` / `ContactUs.jsx` exist).

---

## 9. Restaurant Management Audit

### Implemented Workflows
- **Onboarding & Multi-Branch**: Super Admin restaurant creation (`SuperAdminCreateRestaurant.jsx`), branches (`Branch` model), Cashfree Easy Split vendor onboarding (`vendor.routes.js`).
- **Menu, POS & Billing**: `MenuStudio.jsx` (variants, modifiers, discounts, dietary types, station mapping), `NewOrder.jsx` (POS billing desk), `TableSessions` (move, merge, split, transfer items, split bills in `tableSessions.js`), Cashier Shifts & Day Closing (`shift.routes.js`).
- **Order Lifecycle & KOT Generation**: `orderService.js` + `kotService.js` manage `PLACED -> ACCEPTED -> PREPARING -> READY -> DELIVERED / CANCELLED` (and `PARTIALLY_DELIVERED`). `kotService.js` generates per-station KOTs (`KitchenOrderTicket`, `KitchenOrderTicketItem`) with idempotency keys and ESC/POS thermal printing (`escposService.js`).
- **Table-Based Grouping**: Canonical grouping in `frontend/src/utils/tableGrouping.js`, `kitchenTableGrouping.js`, and `liveOrderGrouping.js`, synced via `TableStateContext.jsx` and `localStorage` (`tiffzy_table_groups_updated`).
- **Print-Based Serving Mode (`printServingMode`)**: Toggled in `OwnerKitchenLive.jsx`, consumed by `Kitchen.jsx`, `KitchenChefDetail.jsx`, and `Server.jsx` via kitchen config and `StaffSocketContext.jsx`.
- **Chef, Server & Role Stations**: Dedicated views for Senior Chef (`Kitchen.jsx`), Chef Detail (`KitchenChefDetail.jsx`), Server/Waiter (`Server.jsx`), Steward (`StewardStation.jsx`), Cashier (`CashierStation.jsx`), Cleaner (`CleanerStation.jsx`), Swiper (`SwiperStation.jsx`).
- **Realtime & Auto-Refresh**: `StaffSocketContext.jsx` connects to `/staff` namespace for `table:updated`, `order:updated`, `kot:created`, `kot:updated`, supplemented by `setInterval` polling in `OwnerKitchenLive.jsx`, `Kitchen.jsx`, `SeniorChefDashboard.jsx`, and `OwnerAnalytics.jsx`.
- **Notification Deduplication**: `notificationService.js` enforces `idempotencyKey` (`@unique` on `Notification`), plus client-side toast deduplication tested in `serverStationNotificationDeduplication.test.jsx`.

### Incomplete / Missing / Duplicated
- **Android Staff Gap**: 6 staff screens in `app/.../ui/payment/` (`KitchenDisplayScreen`, `MenuManagementScreen`, `InventoryScreen`, `DeliveryManagementScreen`, `OffersManagementScreen`, `RestaurantSettlementScreen`) are **not wired** in `NavGraph.kt`.
- **Duplicated Web Owner Pages**: `frontend/src/pages/owner/` (10 files) is completely dead code; active pages live in `frontend/src/pages/admin/`.
- **Security Gaps**: `report.routes.js`, `shift.routes.js`, `delivery.routes.js`, `waitlist.routes.js` (`/waitlist*`), and `offlineSync.js` (`/sync/batch`) expose restaurant operations without JWT auth.

---

## 10. Supply Chain Audit

### Implemented
- **Supplier Portal**: Registration/OTP/login (`supplierAuth.routes.js`), profile & addresses (`supplierProfile.routes.js`), product catalogue & stock (`supplierProduct.routes.js`, `SupplierDashboard.jsx`).
- **Marketplace & Procurement**: B2B marketplace browsing, cart, supply orders, negotiations & real-time chat (`supplyChat.routes.js`), Purchase Requests, GRNs, Purchase Invoices, Purchase Returns, Supplier Payments (`supplyMarketplace.routes.js`, 23 sub-modules under `OwnerSupplyChainIntelligence.jsx`).
- **Restaurant Inventory & Recipes**: `RawMaterial`, `Recipe`, `RecipeItem`, `StockMovement`, `StorageLocation`, `StockTransfer`, `PhysicalStockCount` (`inventory.js`, `supplyMarketplace.routes.js`).
- **Super Admin Supply Oversight**: `superAdminSupply.routes.js` + `SuperAdminSupplyChain.jsx` (suppliers, categories, products, orders, settlements).

### Partially Implemented / Missing / Issues
- **Tight Coupling Between Restaurant Inventory & B2B Supply**: `RawMaterial` and `Recipe` are restaurant operational models (used for POS stock deduction) but are heavily intertwined with `supplyMarketplace.routes.js` (GRN, PO, Invoices).
- **Overly Broad Supplier RBAC**: `supplierProduct.routes.js` and `supplierProfile.routes.js` allow `"STAFF"` and `"USER"` roles to access supplier endpoints.
- **Unauthenticated Supplier Logout**: `POST /supplier/logout` accepts `supplierId` from `req.body` without JWT verification.
- **Dead Frontend Code**: `OwnerSupplyChain.jsx` (1,371 lines) and `OwnerSupplyMarketplace.jsx` are unused/unrouted.

---

## 11. Cross-Platform Dependency Report

| Interaction | Current Coupling | Recommended Target Pattern |
|---|---|---|
| **Customer Order Placement -> Restaurant POS/KDS** | Customer route (`customer.js`) directly calls `orderService`, `kotService`, `tableSessionService` in-process and writes to `orders`/`kitchen_order_tickets`. | **Sync REST API** (`POST /internal/orders` on Restaurant Backend) for immediate order acceptance + **Async Event** (`order.created`) for downstream analytics/notifications. |
| **Order Status (`DELIVERED`) -> Customer Tracking & Reviews** | `orderService.js` / `kotService.js` directly call `reviewNotificationService` and emit Socket.IO events. | **Async Event** (`order.status_changed`, `order.delivered`) via message broker consumed by Customer Backend (notifications + review eligibility). |
| **Customer Wallet / Payments -> Restaurant Settlement** | `payment.controller.js` / `walletService.js` directly update `Order.paymentStatus` and `TableSession`. | **Shared Payment Service / REST + Async Webhook Events** (`payment.captured`, `payment.refunded`) with idempotent consumers. |
| **GRN / Supply Order Received -> Restaurant RawMaterial Stock** | `supplyMarketplaceService` directly writes `RawMaterial` & `StockMovement` in the same DB transaction. | **Async Event** (`supply.grn_received`) published by Supply Chain Backend and consumed by Restaurant Backend to increment `RawMaterial` stock. |
| **Cross-Actor Notifications & Auth** | `notificationService.js` writes to shared `notifications` table; `authInterceptor.js` already isolates `customerToken`, `supplierToken`, and `staffToken`. | **Shared Notification Service** (REST + event consumer) and **Shared/Federated JWT Identity** with strict `aud`/`scope` claims per backend. |
