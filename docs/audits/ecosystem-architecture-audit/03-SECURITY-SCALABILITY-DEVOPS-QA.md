# Tiffzy Complete Ecosystem Architecture Audit — Security, Scalability, DevOps & QA

---

## 12. Security Audit

### Critical & High-Severity Findings (Evidence-Based)

| ID | Severity | Vulnerability | Concrete Evidence | Recommended Remediation |
|---|---|---|---|---|
| **SEC-01** | **CRITICAL** | Unauthenticated financial reports, cashier shifts, delivery, vendor onboarding, & legacy POS endpoints | `backend/src/routes/report.routes.js:42-358` (falls back to `x-restaurant-id`/query); `shift.routes.js:52-358`; `delivery.routes.js:18-45`; `vendor.routes.js:8-11`; `public.js:840-935` (`/menu`, `/orders`); `payment.routes.js:45-56` (`/refund`, `/settlements`, `/coupons/create`); `waitlist.routes.js:10-22`; `offlineSync.js:11` | Attach `requireStaffJwt` + `matchRestaurantParam` + role checks to every non-public route; deprecate/remove legacy unauthenticated `/menu` and `/orders` in `public.js`. |
| **SEC-02** | **CRITICAL** | Cashfree webhook signature verification bypass | `backend/src/routes/ppiWallet.routes.js:168-174` & `controllers/payment.controller.js:536-542`: `if (signature && timestamp)` skips verification when headers are omitted; `payment.controller.js` only enforces failure in `NODE_ENV=production`; `cashfree.service.js:493` uses `===` instead of `crypto.timingSafeEqual`. | Make `x-webhook-signature` and `x-webhook-timestamp` mandatory in all environments; reject missing/invalid signatures with `401` using `crypto.timingSafeEqual`. |
| **SEC-03** | **CRITICAL** | Unauthenticated Customer Order PII exposure & Supplier force-logout | `routes/customer.js:96-120` (`GET /customer/orders` falls back to `?phone=` without JWT); `customer.js:883-938` (`GET /r/:slug/orders` has no auth & references undefined `clientOperationId` at L898); `supplierAuth.routes.js:108-116` (`POST /supplier/logout` trusts `req.body.supplierId`). | Require Customer JWT on all `/customer/orders` & `/r/:slug/orders` reads; require Supplier JWT on `/supplier/logout`. |
| **SEC-04** | **HIGH** | Unauthenticated Socket.IO room joins & cross-tenant `/staff` query fallback | `realtime/socketServer.js:325-419` (root `/` `join_restaurant_room`, `join_supplier_room`, `join_table_room`, `join_customer_room`, `customer:logout` have no JWT/ownership check); `socketServer.js:89-94` (`/staff` falls back to `handshake.query.restaurantId`). | Enforce JWT authentication and strict tenant/actor ownership on all Socket.IO room joins and actions; remove `handshake.query.restaurantId` fallback. |
| **SEC-05** | **HIGH** | Overly broad Supplier RBAC & cross-tenant asset deletion | `routes/supplierProduct.routes.js:11,36-54` & `supplierProfile.routes.js:10` allow `"STAFF"`, `"USER"` roles; `routes/owner.js:324-340` (`DELETE /owner/:restaurantId/assets`) does not validate `key` prefix belongs to `restaurantId`; `server.js:369-402` omits `/uploads/presign` from `isSensitiveOwnerRoute`. | Restrict supplier routes strictly to `SUPPLIER`/`SUPER_ADMIN`; enforce `public/restaurants/${restaurantId}/` prefix on `DELETE /assets`; add `/uploads` to `isSensitiveOwnerRoute`. |
| **SEC-06** | **HIGH** | Stored XSS risk via SVG uploads | `services/storageService.js:10` and `services/uploadService.js:12` allow `image/svg+xml` served directly from `/uploads/` (`server.js:361-365`). *(Note: `reviewPhotoService.js` already blocks SVG via magic-byte inspection.)* | Disallow `image/svg+xml` for user/restaurant uploads or serve with `Content-Security-Policy: sandbox` & `Content-Disposition: attachment`. |
| **SEC-07** | **MEDIUM** | In-memory, IP-spoofable rate limiter & missing `sessionVersion` check on supplier refresh | `middleware/rateLimiter.js:10-33` (in-memory `Map`, trusts `x-forwarded-for`, no eviction); `routes/supplierAuth.routes.js:67-88` (does not verify supplier `isActive` or `sessionVersion` on refresh); `app.js:20` (`JWT_SECRET \|\| "secret"`). | Move rate limiting to Redis; configure Fastify `trustProxy`; check `isActive` + `sessionVersion` on supplier token refresh; delete legacy `app.js`. |

---

## 13. Scalability Audit (Target: 100,000 Restaurants)

Evaluating the current codebase against **100,000 restaurants** (and millions of concurrent diners/staff/orders):

1. **Single-Node In-Memory State (Blocker)**:
   - `realtime/socketServer.js` & `presenceManager.js` use local process memory (`Map`s and `setTimeout`), meaning horizontal scaling behind a load balancer will break WebSocket room broadcasts and presence tracking without `@socket.io/redis-adapter` + Redis.
   - `middleware/rateLimiter.js` uses a local `Map` with no TTL cleanup (memory leak risk under high cardinality IPs).
2. **Database Bottlenecks**:
   - `backend/src/prisma.js` uses a single `PrismaClient` with default pool settings and no PgBouncer / RDS Proxy or read-replica routing for heavy analytics (`reportService.js`, `superAdmin.js`, `reviewService.js`).
   - Missing indexes on `order_items` (`orderId`, `menuItemId`) and `customer_notifications` (`customerId`).
   - Single PostgreSQL database holding all 106 tables across 3 domains will hit write-lock contention during peak meal hours at 100k-restaurant scale.
3. **Synchronous Request-Path Work**:
   - No background job queue (BullMQ / SQS): FCM pushes, Nodemailer emails, WhatsApp OTPs, and PDF/CSV report exports run inline inside HTTP request handlers.
   - `owner.js` (`5,761` lines) and `reportService.js` execute large un-cached aggregation queries synchronously.
4. **File Storage**:
   - S3 (`s3StorageService.js`) scales well in `NODE_ENV=production`, but `localStorageService.js` (`backend/uploads/`) will break multi-instance deployments if `NODE_ENV` is misconfigured.

---

## 14. Infrastructure & DevOps Audit

| Area | Current State | Gaps for 3-Backend Scale |
|---|---|---|
| **Compute & Runtime** | Single AWS EC2 running `tiffzy.service` (systemd, `node src/server.js` on `:3000`) behind Nginx (`api.tiffzy.com`); staging on `:3100` (`staging-api.tiffzy.com`). `backend/Dockerfile` uses `node:22-alpine` while CI uses Node `20`. | Single point of failure (no auto-scaling group / ECS / EKS); Node version mismatch (`20` vs `22`) between CI and Dockerfile. |
| **Database Hosting** | PostgreSQL (`DATABASE_URL`); pre-deploy `pg_dump` in `.github/workflows/deploy.yml:151-165`. | No automated scheduled backups/PITR config in repo; no PgBouncer/RDS Proxy; no read replicas. |
| **Frontend Hosting** | Vercel (`frontend/vercel.json`) with `ignoreCommand` gating production builds on `[deploy prod]` and rewriting `/api/*` to `https://api.tiffzy.com/$1`. | Vercel rewrite assumes a **single** backend origin (`api.tiffzy.com`); splitting into 3 backends requires path-based routing at an API Gateway or per-domain env vars. |
| **CI/CD** | `.github/workflows/ci.yml` (Backend Postgres 16 + Frontend Vitest/Vite + Android Gradle) + `deploy.yml` (manual `workflow_dispatch` to EC2) + `deploy-staging.yml`. | Monolithic CI & single EC2 deploy script; needs independent build/deploy pipelines per backend service. |
| **Observability** | Fastify Pino stdout logs -> `journald`; `/health` endpoint checks `SELECT 1`. | No centralized log aggregation (CloudWatch Logs/ELK), no APM/tracing (OpenTelemetry), no Prometheus/Grafana metrics, no alerting. |

---

## 15. QA & Testing Audit

| Test Suite | Location | Count | Status in CI | Gaps & Missing Coverage |
|---|---|---|---|---|
| **Backend Tests** | `backend/src/tests/*.test.js` | 108 files | Run in `ci.yml` (Postgres 16) | Missing security regression tests for unauthenticated routes (`report.routes.js`, `shift.routes.js`, `delivery.routes.js`), webhook signature bypasses, and Socket.IO room authorization. |
| **Legacy Backend Scripts** | `backend/test/*.js` | 6 files | **Not run in CI** | Unmaintained standalone scripts (`floorPlanTest.js`, `inventoryTest.js`, etc.). |
| **Frontend Tests** | `frontend/src/__tests__/*.test.*` | 145 files | Run in `ci.yml` (Vitest) | Occasional timing flakiness observed in `ownerAuditLogs.test.jsx` (`URL.revokeObjectURL` under CI load). |
| **Android Unit Tests** | `app/src/test/...` | 4 files | Run in `ci.yml` | Low coverage of ViewModels/Repositories (`OrdersViewModel`, `CheckoutRepository`, `AuthViewModel`). |
| **Android Instrumented / E2E** | `app/src/androidTest/` | 1 file | **Not run in CI** | No automated Playwright E2E or Espresso UI tests running in CI. |
