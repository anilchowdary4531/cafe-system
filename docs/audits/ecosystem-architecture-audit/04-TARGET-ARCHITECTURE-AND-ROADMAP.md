# Tiffzy Complete Ecosystem Architecture Audit — Target Architecture, Roadmap & Risk Register

---

## 16. Proposed Three-Backend Architecture

```mermaid
flowchart TB
  subgraph Clients
    AND["Android App"]
    WEB["Web SPA (Customer / Owner / KDS / Supply / SuperAdmin)"]
  end

  GW["API Gateway / Edge Router (Kong / AWS ALB / API Gateway)"]

  subgraph Backends["Three Independent Backends"]
    B_CUST["Tiffzy Customer Backend"]
    B_REST["Tiffzy Restaurant Management Backend"]
    B_SUP["Tiffzy Supply Chain Backend"]
  end

  subgraph SharedInfra["Shared Infrastructure"]
    REDIS[("Redis Cluster (Rate Limit, Socket.IO Adapter, Cache)")]
    MQ["Event Bus / Queue (SQS+SNS / Kafka / BullMQ)"]
    S3["AWS S3 + CloudFront"]
    PAY["Payment & Webhook Service (Cashfree / Razorpay)"]
    NOTIF["Notification Worker (FCM / Email / MSG91)"]
  end

  subgraph DBs["Databases (Target Stage 4)"]
    DB_CUST[("Customer DB")]
    DB_REST[("Restaurant DB")]
    DB_SUP[("Supply Chain DB")]
  end

  AND & WEB --> GW
  GW --> B_CUST & B_REST & B_SUP
  B_CUST <-->|"Sync REST (Order Submit)"| B_REST
  B_CUST & B_REST & B_SUP <--> MQ
  B_CUST & B_REST & B_SUP --> REDIS
  B_CUST & B_REST & B_SUP --> S3
  B_CUST --> DB_CUST
  B_REST --> DB_REST
  B_SUP --> DB_SUP
  MQ --> NOTIF
  PAY --> MQ
```

### A. Tiffzy Customer Backend
- **Responsibilities**: Customer auth/OTP/Google OAuth, profiles & addresses, restaurant discovery & search, public/QR menu read-models, cart & checkout preview, order placement proxy, Cashfree PG/PPI & Wallet ledger, order tracking, verified reviews & ratings, loyalty/promotions, customer notifications.
- **Files to Migrate**: `routes/customer.js`, `wallet.routes.js`, `ppiWallet.routes.js`, `restaurantLocation.routes.js`, `reviews.js` (customer/public parts), `public.js` (catalog/restaurants/banners), `qr.routes.js` (public QR/digital-menu); services `customer*`, `walletService.js`, `cashfreePpiService.js`, `reviewService.js`, `ratingEngineService.js`, `reviewPhotoService.js`, `restaurantLocationService.js`.
- **Owned Tables (12)**: `customer_accounts`, `customer_addresses`, `customer_otps`, `wallets`, `wallet_ledgers`, `wallet_topups`, `menu_item_reviews`, `review_images`, `review_moderation_logs`, `review_reports`, `loyalty_accounts`, `loyalty_transactions`.

### B. Tiffzy Restaurant Management Backend
- **Responsibilities**: Restaurant onboarding & branches, staff auth/RBAC/shifts/attendance/tasks, menu studio, POS billing & table sessions (move/merge/split), order lifecycle, KDS & KOT generation, print-based serving mode, ESC/POS printing, cashier shifts & day close, delivery partners & tracking, restaurant raw-material inventory & recipes, operational & financial reporting.
- **Files to Migrate**: `routes/owner.js` (decomposed into domain routers), `kitchen.js`, `staff.js`, `staffManagement.js`, `staffTasks.routes.js`, `tableSessions.js`, `reservation.js`, `waitlist.routes.js`, `delivery.routes.js`, `shift.routes.js`, `report.routes.js`, `offlineSync.js`, `vendor.routes.js`, `inventory.js`, `qr.routes.js` (owner QR config), `auth.js`, `public.js` (`POST /login`).
- **Owned Tables (55)**: `restaurants`, `users`, `staff_*`, `branches`, `menu_items*`, `customers`, `orders*`, `dining_tables`, `table_sessions*`, `reservations`, `waitlists`, `printers`, `kitchen_*`, `kot_print_logs`, `payments`, `bill_splits*`, `pay_later_*`, `cashier_shifts`, `cash_movements`, `day_closings`, `expenses`, `promotions`, `coupons`, `loyalty_configs`, `delivery*`, `inventory_stocks`, `raw_materials`, `recipes*`, `stock_movements`, `storage_locations`, `stock_transfers`, `physical_stock_counts*`.

### C. Tiffzy Supply Chain Backend
- **Responsibilities**: Supplier onboarding/auth/profiles, B2B product catalogue & pricing/discounts, supply inventory & batches, marketplace cart/orders/fulfilment, negotiations & supply chat, purchase requests, GRNs, purchase invoices/returns, supplier payments & settlements, Super Admin supply oversight.
- **Files to Migrate**: `routes/supplierAuth.routes.js`, `supplierProfile.routes.js`, `supplierProduct.routes.js`, `supplyChat.routes.js`, `supplyMarketplace.routes.js` (decomposed), `superAdminSupply.routes.js`; services `supplier*`, `supply*`, `superAdminSupplyService.js`, `seedSupplyMarketplaceService.js`.
- **Owned Tables (31)**: `suppliers`, `supplier_profiles`, `supplier_addresses`, `supply_*`, `supplier_settlements*`, `purchase_requests`, `goods_receipt_*`, `purchase_returns`, `purchase_invoices*`, `supplier_payments`, `supplier_negotiations`, `negotiation_messages`.

### Shared Infrastructure
- **API Gateway**: Path-based routing (`/customer/*`, `/owner/*`, `/supply/*`) with centralized JWT validation, rate limiting, and CORS.
- **Redis Cluster**: Distributed rate limiting, Socket.IO Redis adapter, session/menu caching.
- **Message Broker (SQS/SNS or Kafka)**: Event-driven sync (`order.created`, `order.delivered`, `payment.captured`, `supply.grn_received`, `menu.updated`).
- **Shared Identity & Payment Contracts**: Standardized JWT claims (`sub`, `actorType`, `restaurantId`, `supplierId`, `sessionVersion`) and idempotent payment webhook dispatcher.

---

## 17. Database Separation Strategy (5 Stages)

1. **Stage 1 — Existing Shared Database**: Keep single PostgreSQL DB; add missing indexes (`order_items`, `customer_notifications`), configure RDS Proxy / PgBouncer, and remediate cross-domain SQL queries.
2. **Stage 2 — Clear Data Ownership**: Enforce module-level repository boundaries in code—each domain service only queries its own tables (cross-domain reads go through internal REST/service interfaces).
3. **Stage 3 — Separate Schemas & Permissions**: Partition tables into PostgreSQL schemas (`customer`, `restaurant`, `supply`, `shared`) with distinct DB roles (`svc_customer`, `svc_restaurant`, `svc_supply`) that have `SELECT/INSERT/UPDATE` only on their own schema. Replace cross-schema FKs with scalar IDs + event contracts.
4. **Stage 4 — Independent Databases**: Provision separate PostgreSQL instances (RDS) per backend (`tiffzy_customer_db`, `tiffzy_restaurant_db`, `tiffzy_supply_db`) using logical replication / dual-write verification + cutover per domain.
5. **Stage 5 — Event-Driven Synchronization**: Maintain eventual consistency via outbox pattern + message broker (e.g., `order.delivered` -> Customer DB review eligibility & loyalty; `supply.grn_received` -> Restaurant DB `raw_materials` stock; `menu.updated` -> Customer DB read-model cache).

---

## 18. Gradual Migration Roadmap (Safest Order)

| Phase | Scope | Key Actions & Rollback |
|---|---|---|
| **Phase 0: Security & Infra Hardening (Pre-requisite)** | Monolith | Fix all CRITICAL/HIGH security gaps (`SEC-01` to `SEC-06`), remove legacy `app.js` & dead routes/pages, add Redis rate-limiting + Socket.IO Redis adapter, add missing DB indexes. |
| **Phase 1: Extract Tiffzy Supply Chain** | Supply Chain | **Lowest risk** (separate `Supplier` auth & `supplierToken` scope). Extract `supplier*` & `supply*` routes into standalone service; bridge GRN -> `RawMaterial` via async event (`supply.grn_received`); route `/supplier/*`, `/marketplace/*`, `/supply-chat/*` at API Gateway. Rollback: flip Gateway route back to monolith. |
| **Phase 2: Extract Tiffzy Customer** | Customer | Extract `customer.js`, `wallet.routes.js`, `ppiWallet.routes.js`, `reviews.js` (customer/public), `restaurantLocation.routes.js`, public catalog. Sync REST call to Restaurant Backend for `POST /orders`; async event `order.status_changed` for tracking & review triggers. Rollback: Gateway route revert. |
| **Phase 3: Decompose & Scale Restaurant Management** | Restaurant Ops | Break up `owner.js` (5,761 lines) and `staffTasks.routes.js` (1,931 lines) into modular routers (POS, KDS/KOT, Tables, Staff, Reports); add read replicas for `report.routes.js`; wire or remove the 6 orphaned Android staff screens. |
| **Phase 4: Database Schema & Physical Split** | PostgreSQL | Execute Stages 3–5 (schema isolation -> separate RDS instances -> outbox/eventual consistency) with dual-write shadow verification before cutting over each DB. |

---

## 19. Risk Register

| Finding ID | Severity | Description | Evidence | Affected Module | Business Impact | Technical Impact | Recommended Action | Dependencies |
|---|---|---|---|---|---|---|---|---|
| **RISK-01** | **CRITICAL** | Unauthenticated financial, shift, delivery, & legacy menu/order endpoints | `report.routes.js:42-358`, `shift.routes.js:52-358`, `delivery.routes.js:18-45`, `public.js:840-935`, `vendor.routes.js:8-11`, `payment.routes.js:45-56` | Restaurant Ops, Payments | Unauthorized financial data access, cash shift tampering, menu defacement | Cross-tenant data leak via `x-restaurant-id` header/query fallback | Enforce `requireStaffJwt` + tenant & role guards immediately; remove legacy `/menu` & `/orders` | None (Do in Phase 0) |
| **RISK-02** | **CRITICAL** | Cashfree webhook signature verification can be skipped | `ppiWallet.routes.js:168-174`, `payment.controller.js:536-542`, `cashfree.service.js:493` | Customer Wallet & Payments | Forged wallet topups & fraudulent order payment confirmations | Missing signature headers bypass check; non-constant-time comparison | Require signature + timestamp headers in all envs; use `crypto.timingSafeEqual` | None (Do in Phase 0) |
| **RISK-03** | **CRITICAL** | Unauthenticated Customer order reads & Supplier force-logout | `customer.js:96-120, 883-938`, `supplierAuth.routes.js:108-116` | Customer & Supply Chain | Customer order PII leak via phone query; DoS on supplier sessions | Missing JWT verification on fallback paths | Require Customer JWT on all order endpoints; require Supplier JWT on logout | None (Do in Phase 0) |
| **RISK-04** | **HIGH** | Unauthenticated Socket.IO room joins & cross-tenant `/staff` fallback | `realtime/socketServer.js:89-94, 325-419` | Realtime / KDS / Customer | Anyone can eavesdrop on any restaurant's live orders or log out customers | Root `/` namespace has no auth; `/staff` trusts query `restaurantId` | Enforce JWT & ownership checks on all socket rooms | None (Do in Phase 0) |
| **RISK-05** | **HIGH** | Single-node in-memory state blocks horizontal scaling to 100k restaurants | `rateLimiter.js:10-33`, `socketServer.js`, `presenceManager.js` | Platform Scalability | Service crashes or inconsistent KDS/rate-limiting under multi-instance load | Memory leak in rate limiter; WebSockets cannot scale past 1 EC2 node | Introduce Redis for rate-limiting, Socket.IO adapter, and presence | AWS ElastiCache Redis |
| **RISK-06** | **HIGH** | Overly broad Supplier RBAC & unvalidated S3/local asset deletion | `supplierProduct.routes.js:11`, `supplierProfile.routes.js:10`, `owner.js:324-340`, `storageService.js:10` | Supply Chain, Owner Assets | Restaurant staff can mutate supplier catalog; cross-tenant file deletion; SVG XSS | Missing prefix check on `DELETE /assets`; SVG allowed in uploads | Lock supplier routes to `SUPPLIER`; validate key prefix; block SVG uploads | None (Do in Phase 0) |
| **RISK-07** | **MEDIUM** | Monolithic route god-files & missing DB indexes | `owner.js` (5,761 lines), `supplyMarketplace.routes.js` (3,467 lines), `order_items` / `customer_notifications` | Backend Maintainability & DB | Slower feature velocity & degraded query latency at scale | High merge-conflict rate; full table scans on unindexed FKs | Decompose god-files into domain controllers; add missing Prisma indexes | Phase 0 / Phase 3 |
| **RISK-08** | **MEDIUM** | Dead code & unwired Android screens create maintenance confusion | `frontend/src/pages/owner/*` (10 files), `app/.../ui/payment/*` (6 screens), `backend/src/app.js` | Frontend, Android, Backend | Engineers may edit dead files; bloated bundle size | Unused routes, duplicate controllers (`payment.controller.js` vs `paymentController.js`) | Archive/delete dead code after verification; decide fate of Android staff screens | Phase 0 |

---

## 20. Final Architectural Recommendations

1. **Do NOT split the backends before Phase 0 security & Redis hardening**: Extracting 3 services while unauthenticated routes (`report.routes.js`, `shift.routes.js`, `delivery.routes.js`), webhook bypasses, and in-memory Socket.IO/rate-limiters exist will multiply operational and security risk.
2. **Adopt an API Gateway + Strangler Fig pattern**: Keep `api.tiffzy.com` / `tiffzy.com` stable for Android and Web clients while routing `/supplier/*`, `/marketplace/*` (Phase 1) and `/customer/*`, `/api/wallet/*` (Phase 2) to the new independent backends behind the gateway.
3. **Standardize on Async Events + Idempotency Keys**: Tiffzy already uses `idempotencyKey` effectively in `Notification`, `WalletLedger`, `Payment`, and `StockMovement`. Extend this pattern with an outbox table + SQS/SNS (or Kafka) for all cross-backend state sync (`order.delivered`, `supply.grn_received`, `payment.captured`).
4. **Harden Database & DevOps for 100k Restaurants**: Add PgBouncer/RDS Proxy, read replicas for reporting, automated daily RDS snapshots/PITR, centralized CloudWatch/OpenTelemetry observability, and independent CI/CD pipelines per backend service.
