# Schoolites CRM - High-Level Developer Guide & Technical Architecture

## 1. Executive Summary & Architecture Overview

**Schoolites** is an enterprise-grade B2B Customer Relationship Management (CRM) and multi-actor business development portal engineered for educational ERP and software sales. The platform coordinates a multi-tiered sales force comprising **Root Administrators**, **Pre-Sales Representatives**, **Referral Partners**, **Affiliate Promoters**, and **Business Relations Closers**.

### Core Architecture Highlights
* **Full-Stack Framework**: [Next.js 16](https://nextjs.org) (App Router, React 19, TypeScript) utilizing Turbopack and React Server Components with selective Client Components for interactive workspaces.
* **Serverless Relational Database**: [Neon Serverless PostgreSQL](https://neon.tech) via HTTP-based stateless connection pooling (`@neondatabase/serverless`), maintaining complete compatibility with Neon's "scale-to-zero" cost optimization.
* **Cloud Object Storage**: S3-compatible Neon Object Storage (`storage-bucket`) for marketing collateral (PDF brochures, high-res carousel images, video assets) with automated garbage collection.
* **Session Authentication**: Random session tokens stored in Postgres, sent as an `httpOnly` cookie, plus a 6-digit email OTP. See [DEPLOYMENT.md](DEPLOYMENT.md) for the mail settings production requires.
* **Zero-Compute Pipeline Synchronization**: Native browser-level tripartite auto-sync (`usePipelineAutoSync`) listening to window focus, document visibility, and adaptive in-view intervals, avoiding continuous WebSocket server costs.
* **Prospecting & Ingestion Engine**: Google Places API (New) integration with field masking, paired with a resilient, format-agnostic CSV/TSV importer.

---

## 2. Directory Structure & Code Organization

```
schoolites/
├── docs/                               # System documentation & manuals
│   ├── DEVELOPER_GUIDE.md              # Technical architecture & engineering reference
│   └── USER_MANUAL.md                 # Role-by-role operational user guide
├── public/                             # Static branding assets, favicons, logos
├── src/
│   ├── app/                            # Next.js App Router endpoints & page layouts
│   │   ├── admin/                      # Admin control center
│   │   │   ├── business/page.tsx       # Executive contract book & revenue splits
│   │   │   ├── database/page.tsx       # Central Places DB, batch allocation & Google API
│   │   │   ├── forms/page.tsx          # Dynamic form field configurator
│   │   │   ├── incentives/page.tsx     # Historical incentive governance
│   │   │   ├── leads/page.tsx          # Master lead pipeline & duplicate resolution
│   │   │   ├── logs/page.tsx           # Immutable audit & compliance logs
│   │   │   ├── marketing/page.tsx      # Marketing collateral upload & storage hub
│   │   │   ├── users/                  # User accounts, commission rates & payout clearances
│   │   │   └── layout.tsx              # Root admin shell layout with Suspense boundaries
│   │   ├── api/                        # Backend REST endpoints
│   │   │   ├── admin/                  # Admin-only operations (users, places, forms, assets)
│   │   │   ├── auth/                   # Session auth, OTP generation & verification
│   │   │   ├── business/               # Revenue metrics & contract queries
│   │   │   ├── database/               # Actor Places DB endpoints & quota requests
│   │   │   ├── enquiries/              # Inbound enquiry capture & qualification
│   │   │   └── leads/                  # Lead CRUD, atomic claim, demo lifecycle, reassign & notes
│   │   ├── business/page.tsx           # Business Relations workspace (Pipeline & Sourcing)
│   │   ├── database/page.tsx           # Redirector to role-specific database views
│   │   ├── e/[code]/page.tsx           # Public dynamic enquiry capture landing pages
│   │   ├── presales/page.tsx           # Pre-Sales partner workspace
│   │   ├── promoter/page.tsx           # Affiliate Promoter marketing & enquiry workspace
│   │   ├── referral/page.tsx           # Referral Partner workspace
│   │   ├── login/page.tsx              # OTP login interface
│   │   ├── layout.tsx                  # Root layout & HTML shell
│   │   └── page.tsx                    # Authentication router & role redirector
│   ├── components/                     # Reusable React components & modals
│   │   ├── ActorDashboardPanel.tsx     # Shared Dashboard panel (KPIs, Today's Demos, Callbacks)
│   │   ├── ActorDatabaseWorkspace.tsx  # Prospect calling engine, caller drawer & convert
│   │   ├── ActorShell.tsx              # Universal desktop & off-canvas mobile layout
│   │   ├── CreateLeadModal.tsx         # Unified Lead Creation & Editing modal
│   │   ├── DemoSlotCell.tsx            # Reusable Demo Slot, status pill, Meet link & Overdue badge
│   │   ├── LeadDetailModal.tsx         # Deep inspection drawer, Demo actions, notes & contracts
│   │   ├── LeadTableControls.tsx       # Table search, multi-status filter, demo filter & sort
│   │   ├── PartnerWorkspace.tsx        # Reusable workspace for Pre-Sales & Referral
│   │   └── PhoneInputWithCountryCode.tsx # Paired +DialCode & local phone input with paste/country sync
│   ├── lib/                            # Shared utilities, database queries & business logic
│   │   ├── auth.ts                     # Session cookie & OTP verification guards
│   │   ├── countries.ts                # ISO 3166-1 country list, E.164 dial codes & phone split/combine helpers
│   │   ├── db.ts                       # Neon PostgreSQL pooled client
│   │   ├── leadStatuses.ts             # 9-stage pipeline & 6-state Demo Status taxonomy
│   │   ├── payouts.ts                  # 3-tier commission calculations & UTR ledger sync
│   │   ├── placeStatuses.ts            # Canonical Places DB outreach statuses & prompt rules
│   │   ├── slotFormat.ts               # IST slot formatting, demo share templates, phone normalization & URL sanitizer
│   │   └── storage.ts                  # S3 storage bucket client & cleanup routines
│   ├── hooks/
│   │   └── usePipelineAutoSync.ts      # Zero-compute browser auto-sync hook
│   └── scripts/                        # Automated database migrations & test suites
│       ├── migrate-demo-slot.ts        # Live-safe Demo Slot migration (--finalize for cleanup)
│       ├── migrate-place-notes.ts      # Live-safe record_notes.status_context & backfill migration
│       ├── migrate-lead-statuses.ts    # Lead status enum migration script
│       ├── test-database-places.ts     # 10-phase Places DB integration test suite
│       └── test-connection.ts          # Database connectivity check
├── PROJECT_SPEC.md                     # Complete living project specification
└── package.json                        # Project dependencies & scripts
```

---

## 3. Database Schema & Entity Relationships

The relational architecture is deployed on Neon PostgreSQL. Below is the relational structure of all core entities:

```mermaid
erDiagram
    users ||--o{ enquiries : "sources (promoter/rep)"
    users ||--o{ leads : "originated (owner)"
    users ||--o{ leads : "manages (manager)"
    users ||--o{ db_businesses : "assigned outreach"
    users ||--o{ db_pipeline_requests : "requests batches"
    users ||--o{ actor_commission_payouts : "earns shares"
    
    leads ||--o| lead_contracts : "has agreement"
    lead_contracts ||--o{ contract_invoices : "installment schedule"
    contract_invoices ||--o{ actor_commission_payouts : "milestone split"
    
    leads ||--o{ lead_notes : "contains remarks"
    db_businesses ||--o{ db_place_history : "tracks transitions"
    leads ||--o| db_businesses : "converted from prospect"
```

### Key Table Definitions & Integrity Constraints

#### 1. `users` Table
Stores authentication credentials, actor roles, commission rates, and module privileges.
* `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
* `code VARCHAR(20) UNIQUE NOT NULL` (e.g., `ADM-101`, `PS-102`, `REF-103`, `BR-104`, `PM-105`)
* `role VARCHAR(50) NOT NULL CHECK (role IN ('admin', 'pre_sales', 'referral', 'business_relations', 'promoter'))`
* `commission_rate NUMERIC(5, 2) DEFAULT 10.00` (Default commission percentage)
* `has_database_access BOOLEAN NOT NULL DEFAULT FALSE` (Places DB access toggle)
* `status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'deactivated'))`

#### 2. `leads` Table
Primary B2B pipeline opportunity entity tracking 25 qualification attributes.
* `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
* `lead_code VARCHAR(50) UNIQUE NOT NULL` (Sequential identifier: `LD-1001`)
* `owner_id UUID NOT NULL REFERENCES users(id)` (The originator across any team)
* `manager_id UUID REFERENCES users(id)` (The assigned BR closer; `NULL` when unassigned)
* `promoter_id UUID REFERENCES users(id)` (Optional affiliate attribution)
* `status VARCHAR(50) NOT NULL DEFAULT 'unassigned'`
  * Active stages: `'unassigned'`, `'assigned'`, `'in_discussion'`, `'following_up'`, `'proposal_sent'`, `'onboarding_initiated'`, `'onboarding_completed'`, `'won'`, `'lost'` *(legacy `'demo_scheduled'` & `'demo_completed'` rows remain tolerated by `leads_status_check` and normalized in API queries until `migrate-demo-slot.ts --finalize` runs post-deploy)*.
* `institute_name VARCHAR(255) NOT NULL`, `institute_type VARCHAR(100)`, `country VARCHAR(100) DEFAULT 'India'`, `city VARCHAR(100)`
* `student_strength VARCHAR(50)`, `current_erp VARCHAR(100)`, `current_erp_name VARCHAR(100)`
* `spoc_name VARCHAR(150)`, `spoc_phone VARCHAR(50)`, `spoc_email VARCHAR(150)`, `spoc_role VARCHAR(100)`
* `dm_name VARCHAR(150)`, `dm_phone VARCHAR(50)`, `dm_email VARCHAR(150)`, `dm_role VARCHAR(100)`
* **Demo Slot & Execution Lifecycle**:
  * `preferred_slot_date DATE`, `preferred_slot_time VARCHAR(20)`, `preferred_slot_mode VARCHAR(50)` (`'Virtual Meet'`, `'Phone/WhatsApp Call'`, `'In-Person Visit'`, `'Unsure'`, plus legacy read compatibility)
  * `demo_meet_url TEXT` (http/https validated via `sanitizeHttpUrl` when mode is `'Virtual Meet'`)
  * `demo_status VARCHAR(50) NOT NULL DEFAULT 'not_scheduled'` (`'not_scheduled'`, `'scheduled'`, `'rescheduled'`, `'followup_scheduled'`, `'completed'`, `'cancelled'`)
  * `demo_status_reason TEXT`, `demo_updated_at TIMESTAMPTZ`, `demo_updated_by UUID REFERENCES users(id)`, `demo_completed_at TIMESTAMPTZ` (preserved when subsequent follow-up demos are scheduled or cancelled)
* `expected_start_date VARCHAR(100)`, `decision_flow TEXT`, `additional_details TEXT`
* `deal_value NUMERIC(14, 2) DEFAULT 0.00`
* `duplicate_flag BOOLEAN DEFAULT FALSE`, `source_enquiry_id UUID REFERENCES enquiries(id)`

#### 3. `lead_contracts` & `contract_invoices` Tables
Financial ledger tracking client contracts and installment invoices.
* `lead_contracts`: `lead_id UUID UNIQUE REFERENCES leads(id)`, `contract_amount NUMERIC(14, 2)`, `start_date DATE`, `end_date DATE`, `status VARCHAR(50)` (`active`, `completed`, `terminated`), **`promoter_rate NUMERIC(5, 2)`**, **`owner_rate NUMERIC(5, 2)`**, **`manager_rate NUMERIC(5, 2)`** (Snapshotted commission rates).
* `contract_invoices`: `contract_id UUID REFERENCES lead_contracts(id)`, `invoice_number VARCHAR(100)`, `amount NUMERIC(14, 2)`, `due_date DATE`, `status VARCHAR(50)` (`raised`, `pending`, `cleared`), `cleared_at TIMESTAMP`, `payment_method VARCHAR(100)`, `payment_reference VARCHAR(100)` (NEFT/UPI UTR).

#### 4. `actor_commission_payouts` Table
Individual member commission shares derived from invoice milestones.
* `invoice_id UUID REFERENCES contract_invoices(id) ON DELETE CASCADE`
* `user_id UUID REFERENCES users(id) ON DELETE CASCADE`
* `actor_role VARCHAR(50)` (`promoter`, `owner`, `manager`)
* `commission_rate NUMERIC(5, 2)`, `invoice_amount NUMERIC(14, 2)`, `payout_amount NUMERIC(14, 2)`
* `invoice_status VARCHAR(50)` (`cleared`, `pending`, `raised`), `payout_status VARCHAR(50) DEFAULT 'pending'` (`pending`, `paid`)
* `paid_at TIMESTAMP`, `payment_reference VARCHAR(100)` (Disbursement UTR)
* `UNIQUE (invoice_id, user_id, actor_role)`

#### 5. `db_businesses` (Places Repository)
Prospects discovered via Google Places API New or CSV/TSV bulk import.
* `place_id VARCHAR(255) UNIQUE NOT NULL` (Google Place ID or unique hash)
* `name VARCHAR(255) NOT NULL`, `primary_phone VARCHAR(100)`, `alternative_phone VARCHAR(100)`
* `website TEXT`, `maps_url TEXT`, `rating NUMERIC(3, 2)`, `rating_count INT`
* `formatted_address TEXT`, `street_address TEXT`, `area VARCHAR(150)`, `city VARCHAR(100)`, `state VARCHAR(100)`, `postal_code VARCHAR(50)`, `country VARCHAR(100) DEFAULT 'India'`
* `business_status VARCHAR(50) DEFAULT 'OPERATIONAL'`, `search_keyword VARCHAR(255)`, `search_city VARCHAR(100)`
* `status VARCHAR(50) DEFAULT 'fresh'` (`fresh`, `new`, `rnr`, `switched_off`, `interested`, `contact_later`, `following_up`, `not_interested`, `converted_to_lead`)
* `assigned_to_user_id UUID REFERENCES users(id)`, `assigned_at TIMESTAMP`, `assigned_by UUID REFERENCES users(id)`
* `last_contacted_at TIMESTAMP`, `callback_at TIMESTAMP`, `notes TEXT`, `converted_lead_id UUID REFERENCES leads(id)`

---

## 4. Core Business Logic & Architectural Algorithms

### 4.1 3-Tier Split Logic & Closer Priority Rule
When a deal closes (`Won`), the platform executes commission calculations defined in [src/lib/payouts.ts](../src/lib/payouts.ts):
1. **Snapshotted Rates**: The moment a contract is created or updated upon reaching `Won`, the active `commission_rate` values for the Promoter (`promoter_id`), Lead Owner (`owner_id`), and Lead Manager (`manager_id`) are permanently snapshotted into `lead_contracts`. Future profile rate changes never mutate closed deals.
2. **Closer Priority Rule (Anti-Double-Dipping)**:
   $$\text{If } \text{owner\_id} == \text{manager\_id} \implies \text{owner\_rate} = 0.00\% \text{ and } \text{manager\_rate} = \text{snapshotted Closer Rate (10\%)}$$
   If a Business Relations rep self-sources a deal and closes it, their compensation is solely as the Closer. They cannot claim both Owner (10%) and Closer (10%) shares.
3. **Cash Realization Rule**: Commission payouts only advance to `payout_status = 'pending'` (ready for admin disbursement) when the underlying client invoice transitions to `cleared` with verified bank funds. Payouts are never disbursed against uncollected receivables.

### 4.2 Atomic Lead Claiming ("Grab")
To prevent race conditions when multiple Business Relations reps browse the Unassigned Leads Pool (`POST /api/leads/[id]/grab`):
```sql
UPDATE leads
SET manager_id = $1, status = 'assigned', updated_at = NOW()
WHERE id = $2 AND manager_id IS NULL AND status NOT IN ('won', 'lost')
RETURNING id, lead_code, institute_name, status, demo_status, manager_id;
```
If two representatives click "Grab" concurrently, the database locks the row on the first commit. The second transaction matches 0 rows and returns `HTTP 409 Conflict`, prompting the UI to alert the rep that the lead has already been claimed. Claiming preserves any existing `demo_status` and Demo Slot schedule.

### 4.3 Stage Governance, Demo Guardrails & Lead Manager Synchronization
Lead assignments, stage changes, and Demo Slot updates are governed across `PATCH /api/leads/[id]`, `POST /api/leads/[id]/reassign`, and `POST /api/leads/[id]/demo`:
* **Exiting the Unassigned Pool**: Moving a lead from `unassigned` into any active pipeline stage requires a selected Lead Manager. The endpoint updates both `status` and `manager_id` atomically.
* **Returning to Unassigned / Reverting to Assigned**: Only Admins can move a lead back to `unassigned` (`manager_id = NULL`) or revert a lead past `assigned` back to `assigned` (`HTTP 403` for non-Admins). BR closers transfer active deals to colleagues via `POST /api/leads/[id]/reassign` (`Reassign ⇄`), keeping all lead details and history intact.
* **Demo Slot Edit Guardrail**: Direct modifications to `preferred_slot_date`, `preferred_slot_time`, `preferred_slot_mode`, or `demo_meet_url` via `PATCH /api/leads/[id]` return `HTTP 400`. Demo updates must flow through `POST /api/leads/[id]/demo` (`complete`, `reschedule`, or `cancel`) so authorization, reasons, follow-up semantics, and audit logs are enforced.
* **Notes & Global Remarks Ordering**: Both Global Remarks (`visibility = 'global'`) and Personal Notes (`visibility = 'personal'`) are stored in `record_notes` and queried newest-first (`ORDER BY n.created_at DESC`). Personal Notes are restricted on read and write to Admin, Lead Owner, and the Assigned BR Manager (unclaimed pool viewers only see Global Remarks); historical BR handover notes remain readable to subsequent assigned BR managers with attribution chips.

### 4.4 Places Database Allocation Engine
Prospect distribution follows a two-tier queue:
* **Threshold Rule**: An outreach actor can submit a batch request (`POST /api/database`) if and only if their unworked queue (`status = 'new'`) has $\le 10$ records remaining.
* **Admin Allocation Modes**:
  1. *1-Click Auto Fulfill*: Automatically assigns top $N$ fresh records matching the actor's requested city.
  2. *Visual Select & Allocate*: Pre-filters the Fresh Pool by the requested city, engages an allocation ribbon with live counter and `Auto-Select Top N`, and confirms allocation via `PATCH /api/admin/places/requests`.
* **Lead Conversion Attribution**: Clicking "Convert to Lead" initializes [CreateLeadModal.tsx](../src/components/CreateLeadModal.tsx) with school name, city, and phone. Upon submission, the prospect record is marked `converted_to_lead` with `converted_lead_id` linked, and the outreach actor is recorded as the `owner_id`. The caller must be assigned that place, or be an admin.

---

## 5. Security & Authentication Architecture

* **Session Cookies**: A random 32-byte token is stored in the `sessions` table and in an `httpOnly`, `SameSite=Lax` cookie. The cookie is `Secure` when `NODE_ENV` is `production`. There is no JWT and no `JWT_SECRET`.
* **OTP Verification**: A 6-digit code is emailed through Brevo and expires in 10 minutes. Five wrong attempts burn the code. Sends are limited to five per 15 minutes per address, with 60 seconds between sends. In local development, when `BREVO_API_KEY` is unset, the login screen shows the code. Production will not issue a code until email is configured. See [DEPLOYMENT.md](DEPLOYMENT.md).
* **Role-Based Guards**:
  * Every API route verifies the session user and role via `getSessionUser()`.
  * External actors (Promoters) querying `/api/leads` receive masked contact details (`spoc_phone: '987*****21'`) to prevent client disintermediation. Direct requests to `/api/leads/[id]` from unauthorized roles return `403 Forbidden`.
* **API Key Protection**: Server-side consumption only. The Google Places API Key is accessed exclusively within `src/app/api/admin/places/search-api/route.ts` via `process.env.GOOGLE_PLACES_API_KEY`. It is never exposed in client bundles or public endpoints.

---

## 6. Environment Configuration Reference

Names, which ones are required, and how to run the app in production are in [DEPLOYMENT.md](DEPLOYMENT.md). The variables the code actually reads are:

| Variable | Required |
| :--- | :--- |
| `DATABASE_URL` | Yes |
| `BREVO_API_KEY`, `MAIL_FROM` | Yes in production. `MAIL_FROM` must be a sender verified in Brevo |
| `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Yes if marketing files are uploaded. `AWS_REGION` and `AWS_BUCKET_NAME` have defaults |
| `GOOGLE_PLACES_API_KEY` | Only for admin Places search |

`JWT_SECRET`, `AUTH_SECRET`, `DEV_AUTO_OTP`, `NEXT_PUBLIC_APP_URL`, and the `STORAGE_*` names are not read.

---

## 7. Build, Verification & Testing Routines

### 1. Build Verification
Execute production bundle compilation:
```bash
npm run build
```
*Next.js 16 Compatibility Note*: All routes utilize dynamic data fetching under `cacheComponents: true`. Ensure route files do not specify incompatible legacy directives like `export const dynamic = 'force-dynamic'`.

### 2. Type Safety Audit
Validate TypeScript types across the complete codebase:
```bash
npx tsc --noEmit
```

### 3. Automated Test Suites
Run standalone integration test scripts using `tsx`:
```bash
# Test Places Database ingestion, allocation & lifecycle
npx tsx src/scripts/test-connection.ts
npx tsx src/scripts/test-database-places.ts
```

---

## 8. Outreach & Lead Field Specifications

### 8.1 Places Database Outreach Statuses
The allowed statuses in `db_businesses.status`, [src/lib/placeStatuses.ts](../src/lib/placeStatuses.ts), and `PATCH /api/database` are:
* `fresh` / `new`: Uncontacted staged prospect.
* `rnr`: Ringing No Response.
* `switched_off`: Contact number unreachable.
* `interested`: Lead expressed interest in exploring ERP *(prompts optional Personal Note)*.
* `contact_later`: Callback scheduled *(prompts optional Callback Date/Time & optional Personal Note)*.
* `following_up`: Active multi-touch follow-up in progress *(prompts optional Personal Note)*.
* `has_own_erp`: Institution uses an in-house/own ERP *(prompts optional Personal Note; pre-fills `current_erp = 'yes'` on Lead conversion)*.
* `has_3rd_party_erp`: Institution uses a third-party ERP *(prompts optional Personal Note; pre-fills `current_erp = 'yes'` on Lead conversion)*.
* `not_interested`: Target institution formally declined *(prompts optional Personal Note)*.
* `not_relevant`: Misclassified listing, coaching/tuition shop, or non-educational entity *(prompts optional Personal Note)*.
* `converted_to_lead`: Transitioned into active CRM pipeline lead.

### 8.2 Lead Form Student Strength Options
Configured via `form_field_configs` (lead form) and `CreateLeadModal.tsx` (no default option is pre-selected; the dropdown starts on `-- Select Student Strength --`):
* `Unsure`
* `Below 200`
* `Below 500`
* `500 - 1000`
* `1000 - 2000`
* `2000 - 3000`
* `3000 - 4000`
* `4000+`

---

## 9. Places Database & Outreach Pipeline Technical Architecture

### 9.1 Ingestion & Date Integrity
* **Scraper Date Isolation**: Google Sheet / Apps Script CSV exports contain `checked_at` dates indicating when the scraper ran. In `POST /api/admin/places/import`, `checked_at` is only mapped to `last_contacted_at` if the row has a genuine outreach disposition (excluding `fresh` and `new`). Uncontacted leads always initialize with `last_contacted_at = NULL`.
* **Batch Processing**: CSV imports are chunked in batches of 15 using `Promise.all` to avoid gateway timeouts on cloud serverless deployments.

### 9.2 Filter Synchronization & Pagination
* **Assigned Outreach Isolation**: `GET /api/admin/places?tab=assigned` strictly enforces `b.assigned_to_user_id IS NOT NULL`, preventing unassigned pool records from leaking into the assigned tab.
* **Filter State Resets**: Any mutation to `search`, `selectedCity`, `selectedStatus`, or `selectedUser` resets pagination to page 1 (`setPage(1)`).
* **Automatic Page Clamping**: If a filter reduces total pages below the current page offset, the UI clamps back to page 1.
* **Quota Allocation City Resolution**: When fulfilling a data request with custom notes or multi-city requests (e.g., `"Delhi, Ranchi ( Schools in Jh )"`), the visual allocator performs a case-insensitive check against known database cities and falls back cleanly to `'all'` if not a direct match.

### 9.3 Agent Performance Metrics Calculation
* **Worked Today Counter**: On `/admin/users/[id]`, `workedToday` only increments for records with active outreach activity (`!isUnworked && (last_contacted_at >= today || updated_at >= today)`). Bulk admin assignments that update `updated_at` on uncontacted leads do not inflate representative daily dialing statistics.
* **Not Relevant Tracking**: Includes full support for the `not_relevant` status in status badges, KPI counters, and assigned record filters.

### 9.4 Pre-Sales & Referral Places Workspace (`ActorDatabaseWorkspace.tsx`)
* **Pipeline Status Breakdown & Pagination**: `GET /api/database` aggregates counts per outreach status (including `has_own_erp`, `has_3rd_party_erp`, and `demo_scheduled`) using PostgreSQL `COUNT(*) FILTER (...)`, alongside `notes_count` per prospect and progressive `50`-record `limit`/`offset` pagination (`Load More Prospects`).
* **In-Place Updates (Zero List Reload)**: `PATCH /api/database` returns the updated enriched prospect record plus recalculated `metrics`, so status changes and added notes patch React state immediately in-place without replacing visible cards with a loading screen.
* **Status-Change Prompts & Centered Inspect Modal**: Card action bars pair `STATUS: [<select>]` directly with `📝 Notes (N)` on the left and `🔍 Inspect` on the right. Quick outcomes (`new`, `rnr`, `switched_off`) save immediately; deeper dispositions (`interested`, `following_up`, `has_own_erp`, `has_3rd_party_erp`, `not_interested`, `not_relevant`, and `contact_later` with optional callback timestamp) open a prompt modal for optional remarks. Inspecting opens a centered responsive modal displaying all prospect metadata, converted lead/demo info, status selector, and Personal Notes trigger.
* **Personal Notes History (`record_notes` / `/api/database/[id]/notes`)**: Every note saved from status prompts or the Personal Notes modal is stored in `record_notes` (`record_type = 'db_record'`, `visibility = 'personal'`, optional `status_context`), synced to `db_businesses.notes`, and ordered newest-first (`ORDER BY created_at DESC`), restricted exclusively to the currently assigned prospect owner (`assigned_to_user_id`) and Admins.

### 9.5 Lead Details Modal Header & Provenance Architecture (`LeadDetailModal.tsx`)
* **Direct Database Join**: `GET /api/leads/[id]` executes a `LEFT JOIN db_businesses b ON b.converted_lead_id = l.id` to surface `place_website`, `place_maps_url`, `place_rating`, `place_rating_count`, and `google_place_id`.
* **Header Metadata Badges**: Rendered directly alongside the institution name:
  * `🌐 Website ↗` (opens official school portal)
  * `🗺️ Maps ↗` (opens Google Maps directions / Place ID page)
  * `★ Rating (Reviews)` (amber badge with star rating and review count)
  * Seamless backwards compatibility: intelligently extracts legacy metadata lines from `additional_details` if an older lead was converted before explicit join columns.
* **Provenance Attribution Badge**: Rendered beneath the institution name/city subtitle:
  * `🏛️ Converted from Places Database`
  * `⚡ Converted from Inbound Enquiry: ENQ-xxxx`
  * `✍️ Direct Pipeline Lead`
* **Cleaned Notes View**: Strips out system-generated metadata strings from the `Additional Notes / Requirements` display, reserving the section purely for genuine client requirements and operational notes.

### 9.6 Lead Conversion Integrity & Outreach Status Guardrails
* **Outcome vs. Conversion Separation**: The card-level status dropdown in `ActorDatabaseWorkspace.tsx` is strictly dedicated to phone outreach dispositions (`new`, `rnr`, `switched_off`, `interested`, `following_up`, `contact_later`, `not_interested`, `not_relevant`). The `converted_to_lead` option is excluded from manual selection to prevent creating orphaned records lacking CRM qualification data.
* **Backend Guardrails (`PATCH /api/database`)**: Rejects direct requests to change status to `converted_to_lead` (HTTP 400). Only `POST /api/database/convert-lead` (triggered via `CreateLeadModal`) can set this status and link a valid `converted_lead_id`.
* **Converted State Locking**: Once a place is linked to a lead (`status = 'converted_to_lead'` or `converted_lead_id IS NOT NULL`), outreach status changes are locked (`PATCH /api/database` preserves the converted status unless executed by an administrator). The card displays a read-only pill: `🎯 Converted to Lead [LD-xxxx]`.

### 9.7 Lead Manager Assignment & Active User Filtering
* **Dedicated Manager Source**: Lead manager selection (`admin/leads`, `business`, and `LeadDetailModal`) consumes `/api/leads/managers` rather than generic user queries. The endpoint strictly queries `WHERE role = 'business_relations' AND is_active = TRUE`.
* **Client-Side Defense**: `LeadDetailModal` defensively filters `availableManagers` using `.filter(m => m.is_active !== false)`.
* **Database User Purge**: Deactivated test accounts (`ADM-101`, `BR-104`, `PS-102`, `REF-112`, etc.) were safely deleted, re-pooling their assigned places to the fresh unassigned pool and nullifying actor pointers in audit logs to preserve historical log text.

### 9.8 Dynamic Date Filtering & Custom Date Range in Member Database View (`/admin/users/[id]`)
* **Multi-Window Date Scoping (`isRecordInDateRange`)**: Evaluates assigned records against the active date window:
  * For worked records (`status != 'assigned' && status != 'fresh'` and has contact activity): evaluated against `last_contacted_at || updated_at || assigned_at`.
  * For unworked/fresh records: evaluated against `assigned_at || created_at` (i.e. was the record allocated to this representative during this period).
  * Supports preset windows: `all` (All Time), `today` (Today), `7days` (Last 7 Days), `month` (Current Calendar Month), and `custom` (Arbitrary From / To date window).
  * Date string parsing uses local component decomposition (`split('-').map(Number)`) to avoid UTC midnight timezone shifting.
* **Dynamic Status Pill Recalculation**: The filter pills (`All`, `Worked Today / In Range`, `Fresh`, `Callback`, `Following Up`, `Interested`, `RNR`, `Switched Off`, `Not Interested`, `Not Relevant`, `Converted`) dynamically recalculate counts strictly from `dateScopedBusinesses`.
* **Custom Range Picker Component**: Renders interactive native HTML5 `<input type="date">` pickers (`From` and `To`) with dark mode color schemes (`colorScheme: 'dark'`), visual summary text, and a one-click `Reset Dates` action.
* **Filter Reset & Table Counters**: Switching date ranges automatically resets `dbStatusFilter` to `'all'` to give administrators an immediate full-spectrum summary of the new period, while the table header and subview counter display scoped vs. total portfolio size (e.g., `Showing 10 of 10 records in selected period (150 total assigned)`).
* **Stable High-Level Portfolio Cards**: The 5 persistent KPI metric cards at the top of the user profile (`Total Assigned Leads`, `Worked Today`, `Scheduled Callbacks`, `Interested Prospects`, `Places Converted to Leads`) reflect the member's cumulative all-time performance and daily pacing, unperturbed by temporary directory filter adjustments.

### 9.9 Demo Slot, Follow-up Demo & Hydration Architecture

1. **Unified Creation Flow (`POST /api/leads`)**:
   * Whether created directly, converted from an Inbound Enquiry, or converted from the Places Database (`POST /api/database/convert-lead`), submitting a lead with `preferred_slot_date` initializes `demo_status = 'scheduled'`, writes `demo_scheduled` to `audit_logs`, and validates any `Virtual Meet` URL through `sanitizeHttpUrl` (`http:` / `https:` only).
   * Pipeline `status` initializes cleanly to `'unassigned'` (decoupled from demo scheduling).
2. **Dedicated Demo Lifecycle Endpoint (`POST /api/leads/[id]/demo`)**:
   * **Authorization**: Allowed for Admin, Lead Owner, and Assigned BR Manager on open deals (closed `won`/`lost` deals require Admin). `action = 'complete'` is restricted exclusively to Admin and Assigned BR Manager (`HTTP 403` for Lead Owners).
   * **`complete`**: Sets `demo_status = 'completed'`, records `demo_completed_at = NOW()`, replaces `demo_status_reason` with optional completion notes (`reason || null`), auto-advances `assigned` (or legacy `demo_scheduled`) leads with a manager to `in_discussion`, logs `demo_completed` (with `is_followup` & `completed_at`) + `lead_status_changed` to `audit_logs`, and mirrors non-empty notes to Global Remarks (`[✅ Demo Completed]` or `[✅ Follow-up Demo Completed]`).
   * **`reschedule` (Initial Reschedule vs. Follow-up Demo)**: Requires a reason (`HTTP 400`). Evaluates `hasPriorCompletion` (`Boolean(demo_completed_at) || currentDemoStatus === 'completed' || status === 'demo_completed'`).
     * When `hasPriorCompletion` is true: sets `demo_status = 'followup_scheduled'` while **preserving `demo_completed_at`**, logs `demo_followup_scheduled` on initial follow-up (or `demo_rescheduled` with `is_followup: true` when postponing an active follow-up), and posts `[🔁 Follow-up Demo Scheduled ➔ ...]` or `[🔄 Follow-up Demo Rescheduled ➔ ...]` to Global Remarks.
     * When `hasPriorCompletion` is false: sets `demo_status = 'rescheduled'`, logs `demo_rescheduled`, and posts `[🔄 Demo Rescheduled ➔ ...]` to Global Remarks.
   * **`cancel`**: Requires a reason (`HTTP 400`). Transitions active `scheduled`, `rescheduled`, or `followup_scheduled` slots to `'cancelled'` without marking the pipeline deal `lost`, preserves `demo_completed_at`, logs `demo_cancelled`, and posts `[❌ Demo Cancelled]` / `[❌ Follow-up Demo Cancelled]` to Global Remarks.
3. **IST Date Evaluation, Filtering & Places DB Alignment (`src/lib/slotFormat.ts`)**:
   * Active demo states are checked consistently via `isActiveScheduledDemoStatus` (`'scheduled' | 'rescheduled' | 'followup_scheduled'`) across `isDemoOverdue`, `isDemoTodayIST`, and `isDemoUpcomingIST` in `Asia/Kolkata` (`+05:30`).
   * `GET /api/leads` and `LeadTableControls.tsx` support `demo_filter` (`today`, `upcoming`, `overdue`, `scheduled`, `rescheduled`, `followup_scheduled`, `completed`, `cancelled`, `not_scheduled`) and `sort_by=demo_asc|demo_desc` (keeping unscheduled rows at the bottom). In the BR `Unassigned Pool`, the `Demo:` filter dropdown is hidden while chronological Demo Date sorting stays enabled.
   * `GET /api/database` and `GET /api/admin/places` track converted leads in `scheduled`, `rescheduled`, or `followup_scheduled` under the `"Demo Scheduled"` count and filter.
   * **Context-Aware Table & Dashboard Demo Rendering (`DemoSlotCell.tsx`, `ActorDashboardPanel.tsx`, `ActorDatabaseWorkspace.tsx`)**: Active demos (`scheduled`, `rescheduled`, `followup_scheduled`) display the upcoming slot date/time, Demo Mode, and clickable `Join ↗` link; `completed` demos display the IST completion timestamp (`demo_completed_at || demo_updated_at`, hiding Mode/`Join ↗` with scheduled slot in hover tooltip); `cancelled` demos hide Mode/`Join ↗`. Full details (scheduled slot, mode, link, and completed timestamp) always remain visible inside `LeadDetailModal` and Places Inspect.
4. **SSR Hydration Parity (`business/page.tsx`, `admin/leads/page.tsx`, `PartnerWorkspace.tsx`)**:
   * Workspace pages initialize deterministic SSR state and defer reading URL `?tab=` query params and `sessionStorage` filters into mount `useEffect` hooks gated by `prefsHydrated`, preventing React hydration mismatches and double-fetch/overwrite races on direct deep-linked loads (e.g., `/business?tab=my`).
5. **Two-Phase Live Migration (`src/scripts/migrate-demo-slot.ts`)**:
   * Phase 1 (default additive mode): Adds `demo_*` columns, updates `leads_demo_status_check`, backfills `demo_status` & `demo_completed_at`, and updates `form_field_configs` (`Demo Slot Date`, `Demo Slot Time`, `Demo Mode`, `Demo Meeting URL`) without breaking older production code.
   * Phase 2 (`--finalize`, run only after production deployment): Migrates any remaining legacy `demo_scheduled` / `demo_completed` rows in `leads.status` and tightens `leads_status_check` to the 9 canonical pipeline stages.
6. **Actor Dashboard (`GET /api/actor/dashboard`, `ActorDashboardPanel.tsx`)**:
   * Default landing tab (`dashboard`, top of sidebar) for Pre-Sales, Referral Partners (followed by Places Database, My Generated Leads, Inbound Enquiries, Marketing Assets, Business & Rewards), and Business Relations (lightweight Today's Demos + Pool/Assigned jump cards). Aggregates session-scoped KPIs, Today (IST) / Upcoming / Overdue demos clickable into `LeadDetailModal`, and scheduled Places callbacks.
7. **Demo Slot Enforcement, Share Demo Modal & Country-Code Phone Input**:
   * **Mandatory Demo Fields**: Demo Slot Date, Time, Mode, and Meeting URL (when Mode is `Virtual Meet`) are enforced on both client and server across lead creation (`POST /api/leads`), reschedule, and Follow-up Demo scheduling (`POST /api/leads/[id]/demo`). On Reschedule and Follow-up Demo (`LeadDetailModal.tsx`), Date and Time start blank (requiring fresh selection), while the previous `demo_meet_url` is pre-filled as an editable default with a quick `Clear URL` action so pasting a new URL replaces it cleanly.
   * **Demo Share Utility (`LeadDetailModal.tsx`, `slotFormat.ts`)**: Authorized actors (`canManageDemoSlot`) on active scheduled demos (`scheduled`, `rescheduled`, `followup_scheduled`) can open **📤 Share** to copy or send tailored prospect-safe messages (per mode + `[ Invite | Reminder ]` toggle) via Clipboard, Gmail Web Compose (desktop) / `mailto:` (mobile, SPOC in `To`, other lead emails in `Cc`), or normalized WhatsApp deep links (`wa.me/<digits>` across all deduplicated lead phones + manual contact fallback).
   * **Country-Code Phone Inputs (`countries.ts`, `PhoneInputWithCountryCode.tsx`)**: Paired `[ +DialCode ]` + `[ Local Number ]` controls on `CreateLeadModal` and `/e/[code]` (strictly on `phone`, preserving plain `number` custom fields), storing canonical `+...` values via `sanitizeStoredPhone` and safely splitting Places/Enquiry/pasted formats via `splitPhoneByCountry` without double-prefixing or truncating international numbers.
   * **Conversion Safeguards & Cross-Tab Lead Link**: When converting from Places DB or Inbound Enquiries (`CreateLeadModal`), `dm_same_as_spoc` defaults to `false` and the source SPOC phone is locked (`readOnly` in UI and preserved server-side for `source_enquiry_id`) so original prospect phone data cannot drift from CRM leads; alternate numbers go into Decision Maker, Additional Contact, or Details/Remarks. Converted Places cards and the Inspect Modal include a clickable `View ↗` / `View in Leads List ↗` button (`onOpenLead`) that switches to `My Generated Leads` and opens `LeadDetailModal`.
8. **Safe Read-Only Search, Places DB Sorting/Retention & New vs. Follow-up Activity Tracking**:
   * **Non-Destructive Search (`src/lib/searchMatch.ts`, `src/lib/queryParams.ts`)**: Places DB (`/api/database`, `/api/admin/places`), Leads (`/api/leads`), Enquiries (`PartnerWorkspace.tsx`, `admin/enquiries/page.tsx`), and Admin User Detail DB (`admin/users/[id]/page.tsx`) perform punctuation/spacing-insensitive multi-token matching (`g s` / `gs` matches `G.S. Public School`) and read-only digit-only phone matching (`REGEXP_REPLACE` / `extractDigits` across independent phone columns, never mutating stored phone numbers), searching the full dataset and resetting pagination cleanly on filter changes.
   * **Places DB Workflow & Timestamps (`ActorDatabaseWorkspace.tsx`, `admin/database/page.tsx`)**: Changing a prospect's outreach status keeps the card pinned in place with a `"Moved to <Stage> (stays until refresh)"` badge so actors don't lose position before adding notes or converting; explicit `Sort` controls (`Updated`, `Assigned`, `Callbacks`, `Name`) and IST `Assigned` / `Last Updated` timestamps appear on cards, Inspect modals, and Admin tables.
   * **IST New Leads vs. Follow-ups Activity Split (`api/database/[id]/notes`, `api/admin/users/[id]`, `api/actor/dashboard`, `src/lib/slotFormat.ts`)**: `POST /api/database/[id]/notes` updates `last_contacted_at = NOW()` for assigned rep follow-up notes, and server/client Today (IST `+05:30`) calculators (`getTodayMidnightISTIso`, `classifyDbOutreachSplit`) break down daily activity into **New Outreach** (`new_outreach` from unworked statuses), **DB Follow-ups** (`db_followup` on previously contacted prospects), and **CRM Lead / Demo Follow-ups** (`audit_logs` + `record_notes`).
   * **Modal Performance & Race-Condition Hardening (`GET /api/leads/[id]`, `LeadDetailModal.tsx`, `CreateLeadModal.tsx`, `/admin/database`)**: `GET /api/leads/[id]` executes `notes`, `audit_logs`, `lead_contracts`, and `contract_invoices` concurrently in `Promise.all` after auth and role-check; `LeadDetailModal` clears stale previous lead state, aborts in-flight requests on lead switch via `AbortController`, caches active BR managers (60s TTL), supports read-only `initialLeadPreview` headers while gating mutations until `isDetailsReady`, `CreateLeadModal` uses a stale-while-revalidate module cache for `/api/leads/config`, and the Admin Database Inspect drawer seeds place metadata from the loaded table row while audit history fetches cleanly with `AbortController`.
   * **Instant Tab Switching & Cache Invalidation (`AdminDatabasePage`, `ActorDatabaseWorkspace`, `PartnerWorkspace`, `/business`, `/admin/leads`)**:
     * Subtabs and views keep per-filter in-memory caches (`Map` bounded at 15–20 keys), abort stale requests via `AbortController`, remove artificial search debounce when switching tabs/filters, and display cached records at `0ms` while quietly syncing (`⟳ Syncing...`) in the background (with full cache invalidation on mutations).
     * `PartnerWorkspace` and `/business` keep visited `ActorDashboardPanel` / `ActorDatabaseWorkspace` views mounted with `display: none` when inactive so sidebar navigation preserves filter/scroll state without reloading screens.
     * `ActorDatabaseWorkspace` derives `new` / `assigned` views instantaneously in-memory when the complete dataset is already loaded (`!pagination.hasMore`), and `/admin/leads` skips redundant `/api/leads` requests on client-only tab switches (`all` / `duplicates` / `won`).


