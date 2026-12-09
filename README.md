<div align="center">

<img src="https://img.shields.io/badge/APEX_PRECISION-MANUFACTURING_ERP-0284c7?style=for-the-badge&logo=datacamp&logoColor=white" alt="Apex Precision Manufacturing ERP" />

# ⚙️ Apex Precision — Enterprise Manufacturing ERP

**End-to-End Discrete Manufacturing, Quality Metrology, Logistics & Decimal-Safe Financial Reconciliation Platform**

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18.3-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Express-4.22-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)
[![Prisma](https://img.shields.io/badge/Prisma-5.22-2D3748?style=flat-square&logo=prisma&logoColor=white)](https://www.prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-ACID_Relational-4169E1?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Decimal.js](https://img.shields.io/badge/Arithmetic-Decimal.js_Precision-10B981?style=flat-square)](https://mikemcl.github.io/decimal.js/)
[![Vitest](https://img.shields.io/badge/Tests-Vitest_%2B_Supertest-6E9F18?style=flat-square&logo=vitest&logoColor=white)](https://vitest.dev/)

*From raw lead acquisition and CNC batch execution to strict quality reconciliation, gated consignment dispatch, GST-compliant invoicing, and idempotent cash-flow settlement — engineered around PostgreSQL ACID invariants.*

[Architecture](#-system-architecture) • [State & Invariants](#-domain-invariants--mathematical-rules) • [Schema Topology](#-relational-database-topology) • [RBAC Matrix](#-security--rbac-permission-matrix) • [API Reference](#-api-surface-21-route-modules) • [Quick Start](#-local-development--setup)

</div>

---

## ⚡ Executive Overview

**Apex Precision** is a full-stack, monorepo Manufacturing Resource Planning (ERP) platform engineered for precision engineering and discrete batch manufacturing operations. Rather than treating shop-floor output, quality inspection, dispatch, and financial ledgers as disconnected CRUD tables, the backend enforces **strict cross-module state invariants** inside **PostgreSQL ACID transactions** (`prisma.$transaction`) and **base-10 arbitrary-precision arithmetic** (`Decimal.js`).

### Core Engineering Pillars

| Pillar | Implementation Mechanism | Guarantee |
| :--- | :--- | :--- |
| **Zero-Float Financial Ledger** | `decimal.js` + PostgreSQL `DECIMAL(12, 2)` / `DECIMAL(5, 2)` | Eliminates IEEE-754 floating-point drift across line items, 18% GST, TDS, bank charges, and payroll |
| **Strict QC Reconciliation** | Server-side mathematical invariant in `routes/quality.ts` | Guarantees `Inspected == Approved + Rejected + Rework` and caps inspections at uninspected produced stock |
| **Quality-Gated Logistics** | Transactional stock reservation in `routes/delivery.ts` | Prevents dispatching uninspected, rejected, or over-allocated inventory beyond approved/ordered thresholds |
| **Idempotent Settlements** | Unique `idempotencyKey` constraint + atomic `PaymentAllocation` | Rejects duplicate payment replays (`409 Conflict`) and supports transactional payment reversals |
| **Defense-in-Depth RBAC** | 7 `Role` tiers × 47 `Permission` flags + department/facility scoping + `PermissionAuditLog` | Enforces middleware & service-layer authorization (`403 Forbidden`), invitation-only onboarding, and salary redaction |
| **Append-Only Audit Trail** | `ActivityLog` emitter across mutations & auth events | Persists actor, entity, action, details, timestamp, and client IP for forensic traceability |

---

## 🏛 System Architecture

Apex Precision uses an **npm workspaces monorepo** (`server` + `client`) designed to run either as a **unified full-stack Node/Express service** (serving the compiled Vite SPA from `client/dist` alongside `/api/*`) or as a **decoupled deployment** (Vercel SPA + Render Web Service & Managed PostgreSQL).

```mermaid
flowchart TB
    subgraph Client["Frontend SPA (React 18 + Vite + Tailwind CSS + Recharts)"]
        UI["20 Route Views<br/>(Dashboard, Manufacturing, QC, Delivery, Billing, Payments, Payroll...)"]
        AuthCtx["AuthContext<br/>JWT Bearer + Session Verification (/api/auth/me)"]
        ApiClient["apiRequest() & parseJsonSafe()<br/>VITE_API_URL or Vite /api Proxy"]
        UI --> AuthCtx --> ApiClient
    end

    subgraph Security["Express Middleware Pipeline (server/src/index.ts)"]
        Helmet["Helmet + CORS (credentials: true) + Morgan"]
        JWT["authenticateToken()<br/>JWT Verify + Active User Lookup"]
        RBAC["requirePermission() / requireRole()<br/>7 Roles × 21 Permissions"]
        Zod["Zod Schema Validation + Central Error Handler"]
        Helmet --> JWT --> RBAC --> Zod
    end

    subgraph Domain["21 REST Domain Modules (server/src/routes/*)"]
        CRM["CRM & Orders<br/>leads • clients • projects • retainers"]
        Shop["Shop Floor & Logistics<br/>production • quality • delivery"]
        Fin["Finance & HR<br/>invoices • payments • expenses • payroll • employees"]
        Ops["Telemetry & Exports<br/>dashboard • reports • export (CSV) • tasks • messages • email-logs • activity • settings"]
    end

    subgraph Data["PostgreSQL + Prisma ORM (30 Models, 18 Enums)"]
        TX["prisma.$transaction() ACID Boundaries"]
        Dec["Decimal.js Base-10 Engine"]
        Audit["Append-Only ActivityLog & SIMULATED EmailLog"]
        PG[(PostgreSQL Database)]
        TX --> PG
        Dec --> TX
        Audit --> PG
    end

    ApiClient -- "HTTPS / JSON (Bearer JWT)" --> Helmet
    Zod --> Domain
    Domain --> Data
```

---

## 🔄 End-to-End Manufacturing Lifecycle

Every record traces a continuous relational lineage from initial commercial inquiry to cash realization:

```mermaid
flowchart LR
    L["1. Lead<br/>LEAD-YYYY-XXXX"] -->|Atomic Convert<br/>Tx + Primary Contact| C["2. Client<br/>CLI-1XXX"]
    C --> P["3. Project Order<br/>PRJ-YYYY-XXX"]
    P -->|Batch Log<br/>Cap ≤ 115% Ordered| PR["4. ProductionRecord<br/>PRD-BATCH-XXXX"]
    PR -->|Strict Sum Check<br/>App + Rej + Rew == Insp| QC["5. QualityInspection<br/>QC-YYYY-XXXX"]
    QC -->|Approved Stock Gate<br/>ActiveDel ≤ Approved| D["6. Delivery<br/>DEL-YYYY-XXXX"]
    D -->|EmailLog SIMULATED| I["7. Tax Invoice<br/>INV-YYYY-XXXX"]
    I -->|Idempotent Key<br/>Net Cash + Allocation| PAY["8. Payment<br/>PAY-YYYY-XXXX"]
    PAY -.->|Audit Trail| LOG["ActivityLog"]
```

---

## 📐 Domain Invariants & Mathematical Rules

All mission-critical business rules are enforced **server-side** (with mirrored pre-flight validation in the React UI) so no client bypass or malformed API call can corrupt operational or financial state.

### 1. Production Overrun Cap (`server/src/routes/production.ts`)
* **Project State Guard:** Production batches cannot be logged for projects in `COMPLETED`, `CANCELLED`, or `ON_HOLD` states (`400 PROJECT_INACTIVE`).
* **115% Allowance Threshold:** Cumulative output accounts for standard setup/scrap allowance:
  $$\sum \text{ProducedQty}_{\text{existing}} + \text{ProducedQty}_{\text{new}} \le \operatorname{round}\left(\text{OrderedQty} \times 1.15\right)$$
  Violations fail with `400 OVERPRODUCTION_EXCEEDED`.
* **Automatic State Promotion:** Logging a valid batch atomically transitions projects from `PLANNING` or `APPROVED` into `IN_PRODUCTION`.

### 2. Strict Quality Metrology Reconciliation (`server/src/routes/quality.ts`)
* **Zero-Loss Accounting Equation:** Every unit entering inspection must be classified into exactly one outcome bucket:
  $$\text{InspectedQty} = \text{ApprovedQty} + \text{RejectedQty} + \text{ReworkQty}$$
  Any discrepancy returns `400 QC_RECONCILIATION_FAILED`.
* **Uninspected Stock Cap:**
  $$\text{InspectedQty}_{\text{new}} \le \max\left(0,\; \sum \text{ProducedQty} - \sum \text{InspectedQty}_{\text{previous}}\right)$$
  Prevents phantom inspections exceeding actual shop-floor output (`400 INSPECTION_LIMIT_EXCEEDED`).
* **Automatic State Promotion:** Recording `approvedQty > 0` on an `IN_PRODUCTION` project promotes its status to `READY_FOR_DELIVERY`.

### 3. Quality-Gated Consignment Dispatch (`server/src/routes/delivery.ts`)
* **Available Approved Inventory:** Only quality-approved units not already allocated to active (non-`CANCELLED`) deliveries may be dispatched:
  $$\text{AvailableToDeliver} = \max\left(0,\; \sum \text{ApprovedQty} - \sum_{\text{status} \ne \text{CANCELLED}} \text{DeliveryQty}\right)$$
  $$\text{DeliveryQty}_{\text{new}} \le \text{AvailableToDeliver} \quad \land \quad \left(\sum_{\text{status} \ne \text{CANCELLED}} \text{DeliveryQty} + \text{DeliveryQty}_{\text{new}}\right) \le \text{OrderedQty}$$
* **Transactional Side Effects:** Creating a delivery atomically updates `Project.status` (`PARTIALLY_DELIVERED` or `COMPLETED` when remaining quantity hits `0`) and emits a `SIMULATED` dispatch advice record to `EmailLog`.

### 4. Decimal-Safe GST Invoicing (`server/src/routes/invoices.ts`)
All monetary math runs through `decimal.js` and persists rounded `toFixed(2)` strings into PostgreSQL `DECIMAL(12, 2)`:
$$\text{LineTotal}_i = \text{Qty}_i \times \text{UnitPrice}_i, \qquad \text{Subtotal} = \sum_i \text{LineTotal}_i$$
$$\text{TaxableAmount} = \max(0,\; \text{Subtotal} - \text{Discount}), \qquad \text{TaxAmount} = \text{TaxableAmount} \times \frac{\text{TaxRate}}{100}$$
$$\text{TotalAmount} = \text{TaxableAmount} + \text{TaxAmount}$$

### 5. Idempotent Cash Settlement & Atomic Reversal (`server/src/routes/payments.ts`)
* **Idempotency Guard:** Requests supplying a previously processed `idempotencyKey` are short-circuited with `409 DUPLICATE_PAYMENT`.
* **Net Cash Realization Formula:**
  $$\text{NetCashReceived} = \max\left(0,\; \text{AppliedAmount} - \text{TDS} - \text{EarlyDiscount} + \text{LateFee} - \text{BankCharges}\right)$$
* **Overpayment Prevention & Allocation:** Rejects `INVOICE_PAYMENT` amounts exceeding `invoice.outstandingBalance` (`400 EXCESS_PAYMENT_AMOUNT`). On commit, a single `prisma.$transaction` creates the `Payment`, writes a `PaymentAllocation` ledger entry, and recalculates `Invoice.amountReceived`, `Invoice.outstandingBalance`, and `Invoice.status` (`PARTIALLY_PAID` / `PAID`).
* **Transactional Reversal (`POST /api/payments/:id/reverse`):** Requires a documented `reason` ($\ge 5$ chars), marks the payment `REVERSED` with `reversedAt`, and atomically restores the linked invoice's `amountReceived`, `outstandingBalance`, and status (`ISSUED` or `PARTIALLY_PAID`).

### 6. Confidential Payroll Engine (`server/src/routes/payroll.ts`)
$$\text{NetSalary} = \text{BasicSalary} + \text{Allowances} + \text{Bonus} + \text{Overtime} - \text{Deductions} \ge 0$$
Enforces composite uniqueness `@@unique([employeeId, payrollPeriod])` (`YYYY-MM`) to block duplicate monthly payroll runs (`400 DUPLICATE_PAYROLL`), while `employees.ts` redacts `basicSalary` for any caller outside `SUPER_ADMIN`, `MANAGEMENT`, and `FINANCE_MANAGER`.

---

## 🗄 Relational Database Topology

The PostgreSQL schema ([`server/prisma/schema.prisma`](server/prisma/schema.prisma)) defines **30 relational models** and **18 strict enums** with foreign-key cascades, soft-archival flags (`isArchived`, `archivedAt`), and indexed lookup keys.

<details>
<summary><strong>Inspect Full 30-Model Schema Inventory & Entity Relationships</strong></summary>

| Domain | Models | Key Constraints & Indexes |
| :--- | :--- | :--- |
| **Auth, Sessions & Governance** | `User`, `Session`, `UserInvitation`, `PasswordResetToken`, `PermissionAuditLog`, `Notification`, `ActivityLog`, `SystemSetting` | `Session.refreshTokenHash` unique + `tokenFamily` rotation, `UserInvitation.tokenHash` unique, AES-256-GCM encrypted MFA secrets, `PermissionAuditLog` RBAC ledger |
| **HR & Org Hierarchy** | `Department`, `Employee` | Self-referential `ManagerSubordinates` hierarchy, `Employee.basicSalary` `Decimal(12,2)` |
| **CRM & Contracts** | `Lead`, `Client`, `ClientContact`, `Retainer` | 1:1 `Lead.convertedClientId` conversion lock, `Client.isArchived` soft-delete, `Retainer` margin tracking |
| **Manufacturing & QC** | `Project`, `ProjectAssignment`, `ProductionRecord`, `QualityInspection` | `@@unique([projectId, employeeId])` assignment, `batchNumber` & `inspectionNumber` unique |
| **Logistics & Comms** | `Delivery`, `Conversation`, `Message`, `EmailLog` | `EmailStatus` (`PENDING`, `SENT`, `FAILED`, `SIMULATED`), threaded project/client conversations |
| **Finance & Tasks** | `Invoice`, `InvoiceItem`, `Payment`, `PaymentAllocation`, `Expense`, `PayrollRecord`, `Task`, `TaskComment` | `Payment.idempotencyKey` unique, `@@unique([employeeId, payrollPeriod])`, `ExpenseApprovalStatus` workflow |

```mermaid
erDiagram
    Client ||--o| Lead : "convertedFromLead"
    Client ||--o{ ClientContact : "contacts"
    Client ||--o{ Project : "projects"
    Client ||--o{ Retainer : "retainers"
    Client ||--o{ Invoice : "invoices"
    Project ||--o{ ProductionRecord : "productionRecords"
    Project ||--o{ QualityInspection : "inspections"
    Project ||--o{ Delivery : "deliveries"
    Project ||--o{ Invoice : "invoices"
    Project ||--o{ Expense : "expenses"
    Project ||--o{ Task : "tasks"
    ProductionRecord ||--o{ QualityInspection : "inspections"
    Invoice ||--o{ InvoiceItem : "items"
    Invoice ||--o{ PaymentAllocation : "paymentAllocations"
    Payment ||--o{ PaymentAllocation : "allocations"
    Employee ||--o{ PayrollRecord : "payrollRecords"
    Employee ||--o| User : "user"
    User ||--o{ ActivityLog : "activityLogs"
```

</details>

---

## 🔐 Security & RBAC Permission Matrix

### Authentication & Session Hardening (`server/src/config/env.ts`, `routes/auth.ts`, `middleware/auth.ts`)
* **Fail-Fast Secret Management:** Startup validation (`validateEnv`) rejects missing, `< 32`-character, or placeholder `JWT_SECRET` values; `server/.env` is excluded from Git in favor of [`server/.env.example`](server/.env.example).
* **Short-Lived Access JWTs & Rotating Refresh Sessions:** `15m` session-bound access tokens (`sid`) paired with opaque 384-bit refresh tokens stored only as SHA-256 hashes in `Session` and delivered via `HttpOnly; SameSite=Strict` cookies. Replaying a rotated refresh token triggers **token-reuse detection** (`401 TOKEN_REUSE_DETECTED`) and revokes the entire `tokenFamily`.
* **Optional RFC 6238 TOTP Multi-Factor Authentication:** Authenticator setup (`/api/auth/mfa/setup`, `/enable`, `/disable`) with AES-256-GCM encrypted secrets at rest and 8 single-use hashed recovery backup codes.
* **Invitation-Only Onboarding & Bootstrap Admin:** Unrestricted public self-registration is disabled (`403 PUBLIC_REGISTRATION_DISABLED`). Initial provisioning uses `POST /api/auth/bootstrap-admin` (gated by `BOOTSTRAP_SETUP_TOKEN` when `userCount === 0`) or `npm run bootstrap:admin --workspace=server`; subsequent personnel onboard via single-use SHA-256 hashed `UserInvitation` tokens.
* **Rate Limiting, Progressive Lockout & Headers:** Sliding-window IP rate limiters, timing-equalized bcrypt checks, progressive 15-minute account lockouts after 5 failed attempts, strict Helmet CSP/HSTS/Frameguard headers, input sanitization, and 256 KB JSON body limits.

### 7-Role × 47-Permission Granular RBAC & Organizational Scoping (`server/src/utils/rbac.ts`, `services/authorization.ts`)

Permissions separate `VIEW_*`, `MANAGE_*`, `APPROVE_*`, `REVERSE_*`, `ARCHIVE_*`, and `EXPORT_*` capabilities across all 21 API routers and are enforced at both middleware (`requirePermission`) and service layers (`assertPermission`, `assertOrganizationalScope` for `departmentScopeId`, `facilityCode`, and `businessUnit`). Every role, scope, status, or invitation change writes an immutable `PermissionAuditLog` record.

---

## 📡 API Surface (21 Route Modules)

All `/api/*` endpoints (except `/api/health`, `/api/auth/bootstrap-status`, `/api/auth/bootstrap-admin`, `/api/auth/login`, `/api/auth/refresh`, `/api/auth/accept-invitation`, `/api/auth/forgot-password`, and `/api/auth/reset-password`) require a valid session-bound `Authorization: Bearer <access_token>`.

<details>
<summary><strong>Explore Complete REST Endpoint Inventory</strong></summary>

| Mount Path | Module | Key Operations & Business Behavior |
| :--- | :--- | :--- |
| `/api/health` | `index.ts` | System liveness probe (`{ status: 'ONLINE', timestamp }`) |
| `/api/auth` | `auth.ts` | `POST /login`, `POST /refresh`, `POST /logout`, `POST /logout-all`, `GET/DELETE /sessions`, `POST /mfa/{setup,enable,disable}`, `POST /invitations`, `POST /accept-invitation`, `POST /forgot-password`, `POST /reset-password`, `POST /bootstrap-admin`, `GET/POST /users`, `PATCH /users/:id/{status,role}`, `GET /permission-audits` |
| `/api/dashboard` | `dashboard.ts` | `GET /metrics` — Operational KPIs, cash vs. invoiced monthly charts, overdue & dispatch alerts |
| `/api/leads` | `leads.ts` | `GET/POST /`, `GET/PUT /:id`, `POST /:id/convert` (atomic Lead → Client + primary Contact) |
| `/api/clients` | `clients.ts` | `GET/POST /`, `GET/PUT /:id`, `POST /:id/archive`, `POST /:id/restore` (non-destructive archival) |
| `/api/projects` | `projects.ts` | `GET/POST /`, `GET/PUT /:id` — Computes produced, approved, available-to-deliver, invoiced & cost stats |
| `/api/production` | `production.ts` | `GET/POST /` — Enforces 115% cap, logs material/labour/other costs, promotes project state |
| `/api/quality` | `quality.ts` | `GET/POST /` — Enforces `Inspected == Approved + Rejected + Rework` & uninspected ceiling |
| `/api/delivery` | `delivery.ts` | `GET/POST /`, `PUT/PATCH /:id/status` — Enforces approved-stock gate & logs `SIMULATED` dispatch email |
| `/api/invoices` | `invoices.ts` | `GET/POST /`, `GET /:id` — Itemized GST calculation via `Decimal.js` |
| `/api/payments` | `payments.ts` | `GET/POST /`, `POST /:id/reverse` — Idempotency check, TDS/fee net-cash calc, atomic allocation & reversal |
| `/api/expenses` | `expenses.ts` | `GET/POST /`, `POST/PATCH /:id/approval` — Categorized expenses with `APPROVE_EXPENSES` gate |
| `/api/payroll` | `payroll.ts` | `GET/POST /`, `POST /:id/disburse` — Period uniqueness & confidential salary calculations |
| `/api/retainers` | `retainers.ts` | `GET/POST /` — Recurring contracts with computed estimated profit & margin % |
| `/api/employees` | `employees.ts` | `GET/POST /`, `GET /departments` — Org directory with role-gated `basicSalary` redaction |
| `/api/tasks` | `tasks.ts` | `GET/POST /`, `PUT/PATCH /:id/status` — Project task tracking & completion percentage |
| `/api/messages` | `messages.ts` | `GET/POST /`, `GET /conversations`, `GET/POST /conversations/:id/messages` |
| `/api/email-logs` | `email-logs.ts` | `GET /` — Outbound dispatch/invoice communication ledger (`SIMULATED` boundary without SMTP) |
| `/api/activity` | `activity.ts` | `GET /` — Filterable append-only audit stream (up to 100 latest events) |
| `/api/reports` | `reports.ts` | `GET /summary` — Per-project yield/cost breakdown, expenses by category, overall QC yield % |
| `/api/export` | `export.ts` | `GET /invoices`, `GET /payments`, `GET /payroll`, `GET /clients`, `GET /production`, `GET /deliveries` — RBAC-gated & audited CSV downloads |
| `/api/settings` | `settings.ts` | `GET/POST /`, `PUT /:key` — Key-value ERP configuration store (`SystemSetting`) |

</details>

---

## 💻 Frontend Application Topology (`client/src`)

Built with **React 18**, **React Router v7**, **Tailwind CSS** (dark slate industrial command theme), **Lucide Icons**, and **Recharts**:

* **20 Dedicated Views:** `Login`, `Dashboard`, `Leads`, `Clients`, `Projects`, `Manufacturing`, `Quality`, `Delivery`, `Billing`, `Payments`, `Expenses`, `Payroll`, `Retainers`, `Tasks`, `Messages`, `EmailLogs`, `Activity`, `Reports`, `Employees`, and `Settings`.
* **Resilient API Layer ([`client/src/services/api.ts`](client/src/services/api.ts)):** Automatically attaches JWT tokens, resolves `VITE_API_URL` or relative `/api` proxy routes, and guards against HTML fallback responses (`parseJsonSafe`).
* **Role-Aware Navigation ([`client/src/components/layout/AppLayout.tsx`](client/src/components/layout/AppLayout.tsx)):** Dynamically restricts `Payroll` and `System Settings` sidebar entries based on authenticated role claims, backed by server-side RBAC enforcement.

---

## 🚀 Local Development & Setup

### Prerequisites
* **Node.js** `>= 18.x` (with npm workspaces)
* **PostgreSQL** `>= 14.x` (configured locally with database `mfg_erp`)

### 1. Clone & Install Dependencies

```bash
git clone https://github.com/shribeingshri/Apex-Precision.git
cd Apex-Precision
npm install
```
> `postinstall` automatically runs `prisma generate` in the `server` workspace.

### 2. Configure Environment (`server/.env`)

Copy [`server/.env.example`](server/.env.example) to `server/.env` and generate strong cryptographic secrets:

```bash
cp server/.env.example server/.env
```

```env
PORT=5001
NODE_ENV=development
DATABASE_URL="postgresql://<postgres_user>@localhost:5432/mfg_erp?schema=public"
JWT_SECRET="<64-hex-char-secret-from-openssl-rand-hex-32>"
BOOTSTRAP_SETUP_TOKEN="<random-one-time-setup-token>"
CORS_ORIGIN="http://localhost:5173,http://localhost:3000"
```

### 3. Migrate Database & Provision Initial Administrator

```bash
# Apply versioned Prisma schema migrations
npm --workspace=server exec -- prisma migrate deploy

# Production / Clean Setup: Provision initial SUPER_ADMIN via CLI (only runs when 0 users exist)
BOOTSTRAP_ADMIN_EMAIL="admin@yourcompany.com" \
BOOTSTRAP_ADMIN_NAME="Plant Administrator" \
BOOTSTRAP_ADMIN_PASSWORD="<StrongPassword!2026>" \
npm run bootstrap:admin --workspace=server

# Development Only (blocked automatically when NODE_ENV=production):
SEED_DEV_PASSWORD="<DevStrongPassword!2026>" npm run db:seed
```

### 4. Run in Development or Unified Production Mode

```bash
# Concurrent dev servers: Express/tsx (:5001) + Vite HMR (:5173 with /api proxy)
npm run dev

# OR compile backend + frontend and serve unified bundle on :5001
npm run build
npm start
```

---

## 🧪 Automated Security & E2E Integration Testing + CI/CD

The self-contained test suites in [`server/src/tests/workflow.test.ts`](server/src/tests/workflow.test.ts) and [`server/src/tests/security.test.ts`](server/src/tests/security.test.ts) verify **18 end-to-end operational and security test cases** against PostgreSQL via **Vitest + Supertest**, enforced automatically on every push and pull request by [`.github/workflows/ci.yml`](.github/workflows/ci.yml):

```bash
npm test
```

<details>
<summary><strong>Covered Automated Test Assertions (18 Cases Across 2 Suites)</strong></summary>

**Manufacturing & Financial Lifecycle (`workflow.test.ts` — 9 cases):**
1. Rejects unauthenticated requests (`401 UNAUTHORIZED`).
2. Enforces RBAC boundaries (`403 FORBIDDEN` for `EMPLOYEE` on `/api/payroll` and `POST /api/projects`).
3. Lead creation, atomic Lead-to-Client conversion, and duplicate-conversion prevention (`400 ALREADY_CONVERTED`).
4. Project specification creation and unit order tracking.
5. Production batch logging and `115%` overproduction rejection (`400 OVERPRODUCTION_EXCEEDED`).
6. Quality control strict reconciliation enforcement (`400 QC_RECONCILIATION_FAILED`).
7. Delivery dispatch validation against available quality-approved units (`400 INSUFFICIENT_APPROVED_UNITS`).
8. `Decimal.js` GST invoicing, partial payment balance recalculation, and idempotency key replay rejection (`409 DUPLICATE_PAYMENT`).
9. Real-time dashboard KPI aggregation and append-only `ActivityLog` verification.

**Phase 1 Security, RBAC, Sessions & MFA (`security.test.ts` — 9 cases):**
1. Startup `validateEnv` rejects missing, `< 32`-char, and forbidden placeholder `JWT_SECRET` values.
2. Production seed guard blocks `prisma/seed.ts` execution when `NODE_ENV=production`.
3. Blocks unrestricted public self-registration (`403 PUBLIC_REGISTRATION_DISABLED`).
4. Locks down user directory, employee listings, financial views, invitations, permission audits, and CSV exports against unauthorized roles.
5. Enforces service-layer organizational department scoping (`assertOrganizationalScope`).
6. Verifies administrator-issued invitation lifecycle and blocks consumed-token replay (`400 INVALID_INVITATION`).
7. Verifies refresh-token rotation, immediate access-token revocation on logout, and token-reuse family revocation (`401 TOKEN_REUSE_DETECTED`).
8. Verifies RFC 6238 TOTP MFA setup, login challenge (`401 MFA_REQUIRED`), valid TOTP login, and single-use backup recovery codes.
9. Verifies auditable role/scope updates (`PermissionAuditLog`), brute-force lockout (`429 ACCOUNT_LOCKED`), and Helmet/RateLimit security headers.

</details>

---

## ☁️ Deployment Blueprints

The repository ships production-ready deployment manifests for both unified and multi-service topologies:

* **Vercel Multi-Service Deployment ([`vercel.json`](vercel.json)):** Deploys both `client` (`framework: "vite"`) and `server` (`framework: "express"`, `entrypoint: "src/index.ts"`) as independent services within a single Vercel project on one shared domain, routing `/api/(.*)` to `server` and `/(.*)` to `client` (with an internal SPA fallback to `/index.html`). Run locally with `vercel dev`.
* **Render Full-Stack + Managed PostgreSQL ([`render.yaml`](render.yaml)):** Provisions PostgreSQL (`mfg_erp`), runs `npm install && npm run build`, executes `prisma migrate deploy && npm start` (without running demo seeds in production), and auto-generates cryptographic `JWT_SECRET` and `BOOTSTRAP_SETUP_TOKEN` values.

---

## 📂 Monorepo Directory Structure

```text
Apex-Precision/
├── package.json                  # Root npm workspace scripts (dev, build, start, test, db:seed)
├── render.yaml                   # Render blueprint (Express + Postgres + migrations)
├── vercel.json                   # Vercel multi-service configuration (client + server)
├── IMPLEMENTATION_STATUS.md      # Phase-by-phase engineering status ledger
├── server/
│   ├── prisma/
│   │   ├── schema.prisma         # 26 relational models & 18 enums
│   │   ├── seed.ts               # Deterministic enterprise seed script
│   │   └── migrations/           # Versioned SQL migrations
│   └── src/
│       ├── index.ts              # Express bootstrap, Helmet/CORS, 21 API mounts & SPA static host
│       ├── middleware/           # auth.ts (JWT + RBAC), error.ts (Zod + central handler)
│       ├── utils/                # db.ts, rbac.ts (7×21 matrix), audit.ts
│       ├── routes/               # 21 domain routers
│       └── tests/                # workflow.test.ts (Vitest + Supertest)
└── client/
    ├── vite.config.ts            # Vite bundler & /api -> :5001 dev proxy
    ├── tailwind.config.js        # Brand palette & Tailwind utility scanning
    └── src/
        ├── App.tsx               # React Router v7 routes & ProtectedRoute guard
        ├── context/              # AuthContext.tsx (JWT hydration)
        ├── services/             # api.ts (fetch wrapper & non-JSON guard)
        ├── components/           # AppLayout, Modal, Badge, ErrorBoundary
        ├── pages/                # 20 ERP operational & financial views
        ├── types/                # Shared TypeScript interfaces
        └── utils/                # INR currency & locale date formatters
```

---

<div align="center">
  <sub>Built with strict relational discipline • <strong>Apex Precision Engineering Ltd.</strong> • Manufacturing ERP v1.0.0</sub>
</div>
