# Tiffzy Complete Ecosystem Architecture Audit — Executive Summary & Inventory

> **Audit Mode:** Strictly Read-Only  
> **Target Scale:** 100,000 Restaurants  
> **Target Architecture:** 3 Independent Backends (Tiffzy Customer, Tiffzy Restaurant Management, Tiffzy Supply Chain)  
> **Date:** 2026-12-23

---

## 1. Executive Summary

Tiffzy is currently implemented as a **single monolithic Fastify v4 + Prisma + PostgreSQL backend** (`backend/`), paired with a **single React 19 + Vite web SPA** (`frontend/` serving Customer Web, Owner Panel, KDS, Server/Staff Stations, Driver Portal, Supplier Portal, and Super Admin) and a **single Jetpack Compose Android app** (`app/` primarily Customer-facing, with 6 unwired Restaurant/Staff screens).

### Key Architectural Conclusions
1. **Rich Feature Coverage, High Monolith Coupling**: The codebase has 106 Prisma models, 39 route files (~700+ route registrations including `/api` and `/api/v1` aliases), 74 services, 32 controllers, 145 frontend test files, and 108 backend test files. However, business logic is heavily concentrated in oversized route files (`backend/src/routes/owner.js` at 5,761 lines, `supplyMarketplace.routes.js` at 3,467 lines, `staffTasks.routes.js` at 1,931 lines, `customer.js` at 1,591 lines, `superAdmin.js` at 1,478 lines).
2. **Critical Security Gaps Must Be Remediated Before Splitting**: Multiple operational and financial route files (`report.routes.js`, `shift.routes.js`, `delivery.routes.js`, `vendor.routes.js`, `payment.routes.js`, legacy `public.js` `/menu` & `/orders`, `waitlist.routes.js`, `offlineSync.js`) lack authentication middleware. Cashfree webhook verification in `ppiWallet.routes.js` and `payment.controller.js` can be bypassed by omitting signature headers. Root Socket.IO (`socketServer.js`) allows unauthenticated room joins.
3. **100,000-Restaurant Scalability Blockers**:
   - **No Redis**: Rate limiting (`middleware/rateLimiter.js`), Socket.IO rooms (`realtime/socketServer.js`), and customer presence (`realtime/presenceManager.js`) all rely on single-process in-memory `Map`s, preventing horizontal scaling.
   - **No Background Job Queue**: Notifications, FCM push, emails, and report exports run inline in HTTP request lifecycles.
   - **No Explicit DB Pool / Read-Replica Strategy**: `backend/src/prisma.js` uses default Prisma pooling against a single PostgreSQL instance.
4. **Cleanest Extraction Order**:
   - **1st: Tiffzy Supply Chain** (31 dedicated supply/procurement models, separate `Supplier` identity and `supplierToken` scope in `frontend/src/utils/authInterceptor.js`, minimal coupling to live POS/KDS).
   - **2nd: Tiffzy Customer** (12 customer-owned models + public read views of `MenuItem`/`Restaurant`, distinct `customerToken` scope, REST + async event bridge to Restaurant Management for order placement and status updates).
   - **3rd: Tiffzy Restaurant Management** (remaining 55 core operational models—POS, KDS, KOT, tables, shifts, staff, delivery—staying on the core until Supply Chain and Customer are cleanly extracted).

---

## 2. Repository Inventory

| Layer / System | Repository / Directory Path | Tech Stack | Current Role |
|---|---|---|---|
| **Monorepo Root** | `/Users/anilkumarthammineni/cafe-system` | Git monorepo | Hosts Backend, Web Frontend, Android App, CI/CD, and Deploy configs |
| **Backend API & Realtime** | `backend/src/` | Node.js (ESM), Fastify v4 (`4.29.1`), Prisma (`5.22.0`), Socket.IO (`4.8.3`), `@fastify/jwt`, `@fastify/multipart` | Single monolith serving Customer, Restaurant POS/KDS/Owner, Supply Chain, and Super Admin |
| **Database & Migrations** | `backend/prisma/` | PostgreSQL, Prisma Schema (106 models, 26 migrations) | Single shared database for all domains |
| **Web Frontend (All Portals)** | `frontend/src/` | React `19.2.5`, Vite `8.0.9`, Tailwind CSS `3.4.4`, Axios `1.15.1`, `socket.io-client` `4.8.3`, Recharts, MapLibre GL | Single SPA hosting Customer Web, Owner Panel, KDS, Server/Staff Stations, Driver Portal, Supplier Portal, Super Admin |
| **Android App** | `app/src/main/java/com/tiffzy/app/` | Kotlin `2.2.10`, Jetpack Compose (Material 3), Retrofit `2.11.0`, Coil `2.6.0`, Socket.IO `2.1.0`, Firebase Messaging, Cashfree SDK, Razorpay SDK | Customer Mobile App + 6 unwired Restaurant/Staff screens in `ui/payment/` |
| **CI/CD Workflows** | `.github/workflows/` | GitHub Actions (`ci.yml`, `deploy.yml`, `deploy-staging.yml`) | Automated testing (Postgres 16 + Node 20 + JDK 21), manual EC2 prod deploy, staging auto-deploy |
| **Deployment & Infra Configs** | `backend/Dockerfile`, `deploy/staging/`, `frontend/vercel.json` | Docker (`node:22-alpine`), systemd (`tiffzy`, `tiffzy-staging`), Nginx, Vercel | Production frontend on Vercel (`tiffzy.com`), production backend on AWS EC2 (`api.tiffzy.com`), staging on `staging-api.tiffzy.com` |
| **Third-Party Integrations** | `backend/src/services/` | Cashfree PG & PPI (`cashfree-pg`), Razorpay, AWS S3 (`@aws-sdk/client-s3`), MSG91 (OTP/WhatsApp), Nodemailer, Firebase FCM, ESC/POS (`escposService.js`), PDFKit | Payments, payouts/splits, storage, messaging, thermal printing, PDF invoices |

---

## 3. Existing Architecture Diagram

```mermaid
flowchart TB
  subgraph Clients
    AND["Android App (Customer + unwired Staff screens)"]
    WEB_CUST["Web: Customer Menu / QR / Profile"]
    WEB_REST["Web: Owner / POS / KDS / Server / Driver"]
    WEB_SUP["Web: Supplier Portal & Marketplace"]
    WEB_SA["Web: Super Admin Panel"]
  end

  subgraph Edge
    VERCEL["Vercel Edge (tiffzy.com) -> /api/* rewrite"]
    NGINX["EC2 Nginx (api.tiffzy.com -> localhost:3000)"]
  end

  subgraph Monolith["Single Fastify Monolith (backend/src/server.js)"]
    AUTH["Auth & RBAC (JWT + in-memory rateLimiter)"]
    ROUTES["39 Route Files (Customer + Restaurant + Supply + SuperAdmin)"]
    SERVICES["74 Services (Order, KOT, Billing, Cashfree, Wallet, Review, Supply)"]
    WS["Socket.IO (/ and /staff) + In-Memory PresenceManager"]
  end

  subgraph DataAndExternal["Shared Data & External Services"]
    PG[("Single PostgreSQL DB (106 Prisma Models)")]
    S3["AWS S3 / Local uploads/"]
    CF["Cashfree PG / Easy Split / PPI"]
    MSG["MSG91 / Nodemailer / FCM"]
  end

  AND --> NGINX
  WEB_CUST & WEB_REST & WEB_SUP & WEB_SA --> VERCEL --> NGINX
  NGINX --> AUTH --> ROUTES --> SERVICES
  ROUTES --> WS
  SERVICES --> PG
  SERVICES --> S3
  SERVICES --> CF
  SERVICES --> MSG
```

---

## 4. Backend Module Inventory (`backend/src/`)

| Category | Count | Key Files & Responsibilities | Architectural Observations |
|---|---|---|---|
| **Entrypoints** | 2 | `server.js` (active Fastify), `app.js` (legacy) | `app.js` has hardcoded `"secret"` JWT fallback and mounts duplicate `*.routes.js` files (`auth.routes.js`, `owner.routes.js`, `public.routes.js`). |
| **Routes** | 39 | `routes/index.js` mounts 33 active files; 6 are unmounted/legacy (`analytics.js`, `posOrders.js`, `coupon.routes.js`, `auth.routes.js`, `owner.routes.js`, `public.routes.js`). | `owner.js` (5,761 lines), `supplyMarketplace.routes.js` (3,467 lines), `staffTasks.routes.js` (1,931 lines), `customer.js` (1,591 lines), and `superAdmin.js` (1,478 lines) mix HTTP routing with direct Prisma queries. |
| **Controllers** | 32 | Domain controllers for orders, KOT, tables, split billing, payments, settlements, customer auth/profile/address, inventory, delivery, coupons, uploads. | Payment logic is split across `payment.controller.js` (Cashfree) and `paymentController.js` (Razorpay/Offline/PayLater). |
| **Services** | 74 | Core domain logic (`orderService.js`, `kotService.js`, `billingService.js`, `tableSessionService.js`, `walletService.js`, `reviewService.js`, `ratingEngineService.js`, `supplyMarketplaceService.js`, etc.). | Storage logic is fragmented across 5 files (`storageService.js`, `localStorageService.js`, `s3StorageService.js`, `s3Service.js`, `uploadService.js`) with duplicated `isAllowedImageType`. |
| **Middleware** | 7 | `auth.js`, `rbacGuard.js`, `roleGuard.js`, `rateLimiter.js`, `supplyAuth.js`, `paymentValidation.js`, `errorHandler.js`. | `rateLimiter.js` uses an unbounded in-memory `Map` and trusts `x-forwarded-for`. `server.js` has no global `setErrorHandler`. |
| **Realtime** | 2 | `socketServer.js`, `presenceManager.js` | Single-node in-memory state; root `/` namespace permits unauthenticated room joins; `/staff` falls back to handshake `query.restaurantId` if `actor.restaurantId` is unset. |
