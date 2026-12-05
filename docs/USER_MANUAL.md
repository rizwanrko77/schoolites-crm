# Schoolites CRM - Comprehensive User Manual for All Actors

Welcome to **Schoolites**, the enterprise sales coordination portal for educational software and ERP solutions. This manual provides detailed, step-by-step operating instructions tailored for every actor role across the platform.

---

## Quick Navigation by Role

1. [Common Platform Mechanics & Interface Basics](#1-common-platform-mechanics--interface-basics)
2. [Actor 1: Root Administrator (`ADM-xxx`)](#actor-1-root-administrator-adm-xxx)
3. [Actor 2: Pre-Sales Representative (`PS-xxx`)](#actor-2-pre-sales-representative-ps-xxx)
4. [Actor 3: Referral Partner (`REF-xxx`)](#actor-3-referral-partner-ref-xxx)
5. [Actor 4: Business Relations Closer (`BR-xxx`)](#actor-4-business-relations-closer-br-xxx)
6. [Actor 5: Affiliate Promoter (`PM-xxx`)](#actor-5-affiliate-promoter-pm-xxx)
7. [Glossary & Role Permission Matrix](#7-glossary--role-permission-matrix)

---

## 1. Common Platform Mechanics & Interface Basics

### 1.1 Secure Login via OTP
* Navigate to the login portal (e.g. `http://localhost:3000/login` or your deployment domain).
* Enter your registered corporate email address and click **Send Verification Code**.
* Check your email for the 6-digit One-Time Password (OTP). Enter the code across the 6 input boxes. The system verifies your code and routes you directly to your role's specialized workspace. On a developer machine with no email configured, the code is shown on the login screen instead.

### 1.2 Enterprise Navigation Shell
* **Collapsible Desktop Rail**: Click the toggle arrow at the top-right of the sidebar to collapse the navigation into a sleek 72px icon rail, giving your tables and forms maximum horizontal canvas. Click again to expand back to the full 260px view.
* **Mobile Off-Canvas Drawer**: On mobile or tablet devices ($\le 768px$), tap the hamburger menu (`☰`) in the header to open the slide-out navigation. Tapping any link or the dark backdrop automatically closes the drawer.
* **My Account Profile**: Click your avatar or code badge in the top-right header to view your active role, commission rate, database access status, or to securely log out.
* **Zero-Compute Auto-Sync**: The platform keeps your data live without battery drain. Whenever you switch back to the CRM browser tab or un-minimize your window, the system automatically refreshes your pipeline.

---

## Actor 1: Root Administrator (`ADM-xxx`)

The Root Administrator exercises complete operational oversight over company users, lead pipelines, form configurations, marketing collateral, places data pools, and financial settlements.

### 2.1 User Management (`/admin/users`)
* **Creating a New User**:
  1. Click **+ Add User** in the top-right corner.
  2. Enter the member's full name, corporate email address, and select their role (`Pre-Sales`, `Referral Partner`, `Business Relations`, `Promoter`, or `Admin`).
  3. **Commission Setting**: Choose **Role Default %** (e.g., 10% for PS/BR, 20% for Referral) or select **Custom %** to specify an agreed rate.
  4. **Database Access Toggle (Pre-Sales & Referral only)**: Turn on `Grant Places Database Access` if this Pre-Sales or Referral team member is participating in cold outreach prospecting (hidden for Admin, Business Relations, and Promoter roles).
  5. Click **Create User**. The system automatically generates their sequential identifier (e.g., `PS-108`).
* **Editing Profiles & Commission Adjustments**:
  1. Click the member row or **View Profile**.
  2. Click **✏️ Edit Profile & Incentive Settings** to modify their name, status (`active` vs `deactivated`), commission percentage, or database access (visible for Pre-Sales and Referral roles).
  3. All rate adjustments are immutably logged in the audit trail.
* **Commission Payout Clearances (`/admin/users/[id]`)**:
  1. Open the member's profile and switch to the **Commission Payouts** tab.
  2. Review the 4 metric cards: *Total Contract Potential*, *Eligible Earned (Cleared)*, *Disbursed (Paid)*, and *Pending Admin Transfer*.
  3. When an invoice has cleared and you have disbursed funds via NEFT/UPI, click **Mark Paid** on the milestone share.
  4. Enter the Payment Method, Payment Date, and Bank UTR Reference Number, then confirm.

### 2.2 Central Places Database & Batch Allocation (`/admin/database`)
The Places Database module allows administrators to stage millions of potential educational institutions and distribute curated batches to calling representatives.

* **Method 1: Search via Google Places API (New)**:
  1. In the **Google Places API** tab, choose the target **Country** from the searchable dropdown (defaults to India).
  2. Enter the Search City (e.g., `Pune`) and Search Keyword (e.g., `CBSE High School`).
  3. Click **Execute Search**. The system queries Google Places with strict field masking and automatically filters out permanently closed schools and entries lacking telephone numbers.
* **Method 2: Google Apps Script / CSV Import**:
  1. Switch to the **Import Data** tab.
  2. Either upload a `.csv` / `.tsv` file or copy-paste raw rows directly into the textarea.
  3. The importer supports any column order and automatically parses the 24 standard headers (`place_id`, `institution_name`, `primary_phone`, `city`, `state`, `website`, etc.). Duplicate `place_id` records are safely ignored without overwriting ongoing rep outreach.
* **Fulfilling Quota Requests from Calling Reps**:
  * In the **Requests Queue** tab, review incoming requests from reps who have worked down their uncalled records ($\le 10$ remaining).
  * **Option A (1-Click Auto Fulfill)**: Click **⚡ 1-Click Fulfill (N)**. The system automatically assigns $N$ fresh records matching the rep's preferred city.
  * **Option B (Visual Select & Allocate)**:
    1. Click **🎯 Select & Allocate**. The platform redirects you to the **Fresh Pool** with the requested city pre-filtered and opens a sticky allocation ribbon.
    2. Click **Auto-Select Top N** to quickly grab the requested count, or manually tick individual school checkboxes.
    3. Click **Confirm Allocation (N)**. The selected records are instantly transferred into the representative's "New Data" queue.
  * **Declining a Request**: Click the `✕` button to reject an invalid request with confirmation.

### 2.3 Master Lead Pipeline & Governance (`/admin/leads`)
* View all company leads across all stages.
* **Full-Field Search & Multi-Status Filtering**: Filter by any keyword across 25 fields (school name, city, ERP brand, contact name) or select stage combinations using the multi-stage popover.
* **Duplicate Detection**: Leads sharing duplicate phone or email contacts are automatically flagged with an amber badge (`⚠️ DUPLICATE`). Click **Resolve Duplicate** to inspect colliding leads and merge or clear flags.
* **Lead Inspection & Reassignment**: Click any row to open the complete lead drawer. Admins can edit details, change stages (with governance confirmation), or reassign the Lead Manager.

### 2.4 Contracts, Invoices & Pipeline Revenue (`/admin/business`)
* View company-wide executive KPIs: *Total Contract Value*, *Total Invoiced*, *Cleared Cash Collected*, *Pending Receivables*, and *Unbilled Pipeline Scope*.
* Inspect deals won by Business Relations and verify client installment schedules and 3-tier commission allocations.

### 2.5 Dynamic Form Configurator (`/admin/forms`)
* Modify which fields are **Required**, **Optional**, or **Hidden** on public enquiry forms (`/e/[code]`) and lead qualification forms without requiring code deployments or server restarts.

### 2.6 Marketing Asset Hub (`/admin/marketing`)
* Upload promotional collateral for the sales force:
  * **Images & Multi-Image Carousels**: Upload up to 10 images per asset card.
  * **PDF Brochures**: Upload presentation decks or feature overviews.
  * **Video Links**: Paste YouTube/Vimeo links.
  * **Pitch Copy Scripts**: Provide WhatsApp templates and phone call scripts.

### 2.7 Audit Logs (`/admin/logs`)
* Inspect an immutable, reverse-chronological ledger of every login, status transition, lead assignment, and administrative action with actor attribution and field-level diffs (`old_value ➔ new_value`).

---

## Actor 2: Pre-Sales Representative (`PS-xxx`)

Pre-Sales representatives drive outbound prospect qualification, work cold data batches, handle inbound marketing enquiries, and convert qualified institutions into active pipeline leads. Navigation order in the left sidebar: **Dashboard ➔ Places Database ➔ My Generated Leads ➔ Inbound Enquiries ➔ Marketing Assets ➔ Business & Rewards**.

### 3.0 Daily Dashboard Overview (`?tab=dashboard`)
* Default landing view upon login showing your self-scoped KPI strip (Generated Leads, Active Pipeline, Deals Won & Conversion %, Inbound Enquiries, Cleared Rewards), Places Outreach Today (Worked Today IST, Unworked Queue alert, Today's Outcome chips), **Scheduled Demos** (defaulting to **Today**, switchable to **Upcoming**, **Overdue**, or **All**, clickable into Lead Details), **Scheduled Callbacks**, and 1-click portal shortcuts.

### 3.1 Your Unique Marketing Link
* At the top of your workspace, find your personalized referral link:
  `https://yourdomain.com/e/PS-xxx`
* Click **📋 Copy Link** to share via WhatsApp, email, or social campaigns. Any school submitting an enquiry through this link will appear directly in your **Inbound Enquiries** queue with full attribution.

### 3.2 Places Database Calling Engine (`?tab=database`)
*(Visible if your account has been granted Database Access by Admin).*
* **Tab 1: "New Data" (Unworked Queue)**:
  * Contains fresh institutional prospects allocated to you by Admin.
  * For each prospect card, review the school name, phone number, city, rating, and address.
  * Click the telephone icon to initiate your call.
  * **Logging Call Outcomes**: Update the status dropdown located alongside the **📝 Notes** button at the bottom-left of each prospect card:
    * `New`, `RNR`, `Switched Off`: Updates immediately in-place with one click.
    * `Interested`, `Following Up`, `Has Own ERP`, `Has 3rd Party ERP`, `Not Interested`, `Not Relevant`: Opens a quick prompt modal to attach an optional Personal Note.
    * `Callback Scheduled`: Opens a prompt modal with both an optional Callback Date/Time picker and an optional Personal Note.
  * Any status update automatically moves the prospect into your **Active Pipeline** tab without reloading the list, and keeps metrics synced in-place.
  * **Requesting New Batches**: When your remaining uncalled records reach **10 or fewer**, a prominent alert activates: **⚡ Request More Data**. Click the button, specify your preferred city and requested batch size, and submit.
* **Tab 2: "Active Pipeline" (Outreach Pipeline)**:
  * Tracks every school you have contacted, filtered by outcome, with `50`-per-page **Load More Prospects** pagination for fast loading on any connection.
  * Use the search bar to locate specific schools or phone numbers.
* **Inspecting Prospects & Personal Notes**:
  * Click **🔍 Inspect** (bottom-right of any card) to open the centered Prospect Details Modal showing full address, contact numbers, Google rating, operating hours, sourcing metadata, converted lead/demo info, plus inline Status and Personal Notes controls.
  * Click **📝 Notes** (on the card or inside Inspect) to open the **Personal Notes** modal—write a new note at the top and review chronological history below (newest first, with IST timestamps and linked status badges). Personal Notes are strictly private to you (assigned owner) and Administrators.
  * When a school expresses genuine interest in adopting Schoolites ERP, click **🎯 Convert to Lead ↗** to open Lead Creation with pre-filled details (including `Current ERP = Yes` if previously marked `Has Own ERP` or `Has 3rd Party ERP`).

### 3.3 Inbound Enquiries & Shared Promoter Pool
* **Direct Inbound**: Enquiries submitted on your `/e/PS-xxx` link appear in your queue. Call the contact person, qualify their requirements, and click **Convert to Lead**.
* **Promoter Enquiries Pool**: Browse unassigned enquiries generated by Affiliate Promoters. Click **Claim & Convert** to verify the school and originate a company lead.

### 3.4 Direct Lead Creation & Demo Scheduling
* Click **+ Create Lead** in the header to enter an opportunity directly.
* Complete the 3-section form: *Institution & Organization Details*, *Key Stakeholder Matrix* (SPOC, Decision Maker, Additional Contact), and *Demo Slot & Pipeline Context*.
* **Demo Slot & Meeting URL**: Enter the **Demo Slot Date**, **Demo Slot Time (IST)**, **Demo Mode** (`Virtual Meet`, `Phone/WhatsApp Call`, `In-Person Visit`, or `Unsure`), and (when `Virtual Meet` is selected) paste the full-width **Demo Meeting URL** (`https://...`).
* **Student Strength**: No default option is pre-selected — pick the institution's student strength explicitly before submitting.
* *Draft Persistence*: In-progress form entries are automatically saved to your browser. If you close the modal accidentally, reopening it restores your draft. Click **Clear Form** if you wish to reset.
* **Managing Demos After Creation**: On **My Generated Leads** (and **Demo Scheduled** in Places DB / **Inbound Enquiries**), Lead Owners can inspect Demo Status (`📅 Scheduled`, `🔄 Rescheduled`, `🔁 Follow-up Demo`, `✅ Completed`, `❌ Cancelled`), spot `⏰ Overdue` reminders, and **Reschedule** or **Cancel** demos (with a mandatory reason logged to Audit Timeline & Global Remarks). Only Business Relations Closers or Admins can mark a demo Completed.

### 3.5 Tracking Earnings (`?tab=business`)
* View all your self-created leads that have been closed as `Won` by the Business Relations team.
* Track your earned 10% originator rewards across cleared client cash collections and pending invoice installments.

---

## Actor 3: Referral Partner (`REF-xxx`)

Referral Partners are external trusted advisors, education consultants, or partners who introduce client schools to Schoolites.

### 4.1 Partner Workspace & Outreach
* **Personal Referral Link**: Share your unique link (`/e/REF-xxx`) with school trustees, directors, and principals.
* **Submitting a Direct Referral**: Click **+ Submit Referral Lead** to pass qualified school contacts directly to our Business Relations team.

### 4.2 Inbound Enquiries Tracking
* Monitor inbound submissions received through your link. Once qualified, click **Convert to Lead** to submit them into the pipeline.

### 4.3 Commission Ledger & Rewards (`?tab=business`)
* Referral Partners earn an agreed **20% commission** on closed business.
* Switch to the **Business** tab to track:
  * **Total Potential Rewards**: 20% share of agreed contract values.
  * **Earned Cleared Cash**: Commission funds unlocked as schools clear their invoice payments to Schoolites.
  * **Pending Invoice Commissions**: Commissions that will unlock once the school clears pending installment payments.

---

## Actor 4: Business Relations Closer (`BR-xxx`)

Business Relations representatives are full-cycle closers responsible for claiming leads, conducting product demonstrations, commercial negotiations, signing client contracts, and closing deals.

### 5.1 Section 1: Dashboard & Global Pipeline
* **🏠 Dashboard (`?tab=dashboard`)**: Default landing view on login displaying quick action cards (`⚡ Unassigned Pool`, `🎯 Assigned to Me`, `🏆 Won Deals & Rewards`) alongside **My Scheduled Demos** (defaulting to **Today (IST)**, toggleable to **Upcoming**, **Overdue**, or **All**, clickable directly into Lead Details).
* **⚡ Unassigned Pool**:
  * Displays company leads originated by Pre-Sales, Referral Partners, and Inbound Marketing that have not yet been assigned a manager.
  * Review the school size, current ERP brand, and scheduled **Demo Slot** (sort chronologically via **`Demo Date: Earliest First`** / **`Latest First`** to claim urgent demos first).
  * Click any lead row to inspect details and **Global Remarks**, then click **⚡ Grab Lead** inside the table row or detail modal. The system executes an atomic database lock to prevent race conditions and unlocks **Personal Notes** once the lead is claimed into your active portfolio.
* **🎯 Assigned to Me**:
  * Your active closing portfolio. Progress deals through the **9-stage sales lifecycle**:
    `Assigned ➔ In Discussion ➔ Following Up ➔ Proposal Sent ➔ Onboarding Initiated ➔ Onboarding Completed ➔ Won 🏆 / Lost ❌`.
  * **Demo Slot Execution & Follow-up Demos**:
    * Demo tracking runs independently of stage statuses via the **`Demo:`** filter (`Today's Demos (IST)`, `Upcoming Demos`, `Overdue Demos`, `Demo Scheduled`, `Demo Rescheduled`, `Follow-up Demo`, `Demo Completed`, `Demo Cancelled`, `Not Scheduled`).
    * **✅ Mark Demo Completed**: Stamps the exact completion date & time in IST (`demo_completed_at`), logs optional outcome notes to Global Remarks & Audit Timeline, and automatically advances `Assigned` leads into **`In Discussion`**.
    * **🔄 Reschedule / ❌ Cancel Demo**: Changing an upcoming demo requires a reason (automatically posted to Global Remarks and Audit Timeline). Cancelling a demo leaves the lead open in its pipeline stage so it can be rescheduled later.
    * **🔁 Schedule Follow-up Demo**: When rescheduling a demo that was previously completed, the system marks the new session as **`🔁 Follow-up Demo`** and keeps **`✓ Prior demo completed on ...`** visible so initial vs. follow-up sessions remain clearly distinguishable in the Demo card, Global Remarks, and Audit Timeline.
  * **Stage Transition Confirmation & Reassign ⇄**: Changing the stage triggers a confirmation modal displaying before-and-after stage chips. Once a lead advances past `Assigned`, BR closers transfer opportunities via **Reassign ⇄** (selecting an active BR colleague) rather than resetting stages back to `Unassigned` or `Assigned` (only Admins can return leads to the Unassigned Pool).
  * **Dual-Tier Notes Architecture (Newest First)**:
    * **Personal Notes**: Private working notes visible only to you, subsequent assigned BR closers on handover, Lead Owners (their own notes), and system Admins. (Hidden when viewing unclaimed leads in the Unassigned Pool.)
    * **Global Remarks**: Shared updates visible to the whole team, including automatic system summaries for Demo reschedules, cancellations, completions, and follow-up schedules—always ordered newest at the top.
* **🌐 All Leads Directory**: Company-wide view for visibility across all organizational opportunities.

### 5.2 Winning a Deal, Contracts & Milestone Invoicing
* When an institution agrees to purchase Schoolites ERP:
  1. Open the lead details and transition stage to **Won 🏆**.
  2. The **📄 Contract & Invoices** tab activates in the lead drawer.
  3. **Create Client Contract**: Enter the total contract value, contract duration, start date, and end date. Saving automatically snapshots the active commission rates for the Promoter, Lead Owner, and yourself as Lead Manager.
  4. **Raise Milestone Invoices**: Add scheduled installments (e.g. 50% advance upon contract signing, 50% upon deployment completion) with invoice numbers, amounts, and due dates.
  5. As schools pay their invoices, administrators verify bank receipts, mark invoices `cleared`, and record the UTR reference number, unlocking your commission.

### 5.3 Section 2: My Direct Sourcing & Inbound
* **📝 My Generated Leads**: Leads you have personally sourced. Under the **Closer Priority Rule**, if you source and close your own deal, you receive the full 10% closer commission.
* **📥 Inbound Enquiries**: Captures inbound enquiries from your `/e/BR-xxx` referral link.
* **📁 Marketing Assets**: Access corporate pitch decks, WhatsApp copy, and brochures to share during school negotiations.

---

## Actor 5: Affiliate Promoter (`PM-xxx`)

Affiliate Promoters are traffic generators and community advocates who promote Schoolites across educational networks, WhatsApp groups, and social platforms.

### 6.1 Promoter Workspace & Marketing Assets Hub
* **Your Dedicated Marketing Link**:
  `https://yourdomain.com/e/PM-xxx`
  Share this link across your promotional channels.
* **Marketing Collateral Hub**:
  * **Image Carousels**: Swipe through high-resolution banners and flyers. Click **🔍 Zoom** to inspect full-screen or **📥 Download** to save images.
  * **PDF Brochures**: Download official product brochures to attach to your email or social outreach.
  * **Video Links**: Click **▶ Watch** to preview promotional videos or **🔗 Copy Link** to share them.
  * **Pre-Written Pitch Scripts**: Click **📋 Copy Text** on pre-formatted outreach copy and paste directly into WhatsApp or messaging groups.

### 6.2 Tracking Inbound Enquiries
* Switch to the **Inbound Enquiries** tab to see every prospective school that entered through your link.
* To protect client confidentiality and prevent disintermediation, phone numbers and emails are masked (e.g. `987*****21`).
* You can monitor the qualification status as our Pre-Sales team engages them.

### 6.3 Tracking Generated Leads & Commissions (`?tab=business`)
* Once our team qualifies your enquiry into an active lead, it appears in your **Generated Leads** tab with its active pipeline stage.
* **10% Affiliate Commission**: When a lead sourced by your link is closed as `Won`, you earn **10%** of all cleared invoice payments.
* Monitor your earned cleared cash and pending invoice rewards under the **Business** tab.

---

## 7. Glossary & Role Permission Matrix

| Feature / Capability | Admin (`ADM`) | Business Relations (`BR`) | Pre-Sales (`PS`) | Referral Partner (`REF`) | Promoter (`PM`) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **User & Commission Governance** | ✅ Full | ❌ None | ❌ None | ❌ None | ❌ None |
| **Dynamic Form Configurator** | ✅ Full | ❌ None | ❌ None | ❌ None | ❌ None |
| **Places DB: Search & CSV Ingestion**| ✅ Full | ❌ None | ❌ None | ❌ None | ❌ None |
| **Places DB: Calling & Outreach** | ✅ Full | ❌ None | ✅ (If enabled)| ✅ (If enabled)| ❌ None |
| **Claim Leads from Unassigned Pool** | ✅ Full | ✅ Full (Atomic Grab)| ❌ None | ❌ None | ❌ None |
| **Progress Pipeline Stages (9 Stages)**| ✅ Full | ✅ Forward / Advance | ❌ Read Only | ❌ Read Only | ❌ Read Only |
| **Demo Reschedule / Cancel / Follow-up**| ✅ Full | ✅ (Assigned leads) | ✅ (Own leads) | ✅ (Own leads) | ❌ None |
| **Mark Demo Completed** | ✅ Full | ✅ (Assigned leads) | ❌ None | ❌ None | ❌ None |
| **Client Contracts & Invoicing** | ✅ Full | ✅ Full | ❌ None | ❌ None | ❌ None |
| **Commission Payout Clearances (UTR)** | ✅ Full | ❌ None | ❌ None | ❌ None | ❌ None |
| **Inbound Enquiries & Link Sharing** | ❌ N/A | ✅ `/e/BR-xxx` | ✅ `/e/PS-xxx` | ✅ `/e/REF-xxx` | ✅ `/e/PM-xxx` |
| **Default Commission Share** | 0% | 10% (Closer) | 10% (Originator)| 20% (Partner) | 10% (Affiliate) |
| **Lead Contact Data Visibility** | ✅ Full | ✅ Full | ✅ Full | ✅ Full | 🔒 Masked |

---

## 8. Places Database & Outreach Operations Manual

### 8.1 Navigating the Places Central Database
* **Fresh Pool**: Houses all newly discovered, unassigned schools. Reps cannot see these until an administrator explicitly allocates them or fulfills a quota request.
* **Assigned Outreach**: Displays only records that are currently assigned to sales representatives. Filter by representative, city, or outreach stage.
* **Callback / Activity Indicators**: Uncontacted schools display *"Not contacted"*. Once dialed, the exact date and scheduled callbacks are rendered.
* **Not Relevant Status**: Mark misclassified records, coaching shops, or non-school institutions as `🚫 Not Relevant` to exclude them from active dialer queues while retaining the audit record.

### 8.2 Rep Profile Performance & Dialing Metrics
* In `/admin/users/[id]` (standardized to IST), the **Worked / Contacted Today** metric tracks unique institutions contacted, updated, or noted today—broken down clearly into **🆕 New** (first outreach on fresh/unworked leads), **🔁 DB Follow-ups** (follow-ups and notes on existing worked DB leads), and **🎯 CRM / Demo Follow-ups** (updates on converted leads & demos).
* The Cadence Log table badges every action as `🆕 New` or `🔁 Follow-up`.
* Use the quick-filter pills (`All`, `Worked Today`, `Fresh`, `Callback`, `Interested`, `RNR`, `Switched Off`, `Not Interested`, `Not Relevant`, `Converted`) to inspect a representative's pipeline.

### 8.3 Pre-Sales & Referral Partner Outreach Workspace (`/presales`, `/referral`)
* **Search & Sort Across Full Portfolio**: Search across all assigned prospects by school name (ignoring punctuation/dots like `g s` vs `G.S.`), phone number (digits with or without `+91`/spaces), city, area, notes, or Place ID, and sort by **Callbacks & Latest**, **Recently Updated**, **Least Recently Worked**, **Newly Assigned**, **Oldest Assigned (FIFO)**, or **Name (A–Z)**. Each card and Inspect modal displays `Assigned` and `Last Updated` IST timestamps.
* **Outreach Status Breakdown**: Open the **Outreach Status** filter dropdown to view live lead counts across every status (e.g. *Interested (5)*, *Not Interested (14)*, *Callback Scheduled (8)*, *Converted to Lead (7)*).
* **Updating Lead Stage**: Change the school's stage using the **Status** dropdown next to **📝 Notes** on each card (`New`, `RNR`, `Switched Off`, `Interested`, `Following Up`, `Callback Scheduled`, `Has Own ERP`, `Has 3rd Party ERP`, `Not Interested`, `Not Relevant`). Updated cards stay pinned in place with a `✓ Moved to <Stage>` tag until refreshed so you never lose your spot while adding notes or converting.
* **Converting to CRM Lead**: Converting a school into a CRM Lead requires genuine prospect qualification (SPOC Name, Decision Maker, Student Strength, ERP, Demo Slot). Click the green **`🎯 Convert to Lead ↗`** button on the card or inside the **🔍 Inspect** modal to open the lead creation form (`Decision Maker is the Same Person as SPOC` starts unchecked, and the source SPOC phone is locked to preserve accuracy—add alternate mobiles in Decision Maker, Additional Contact, or Details/Remarks). Once converted, the card locks into a finalized state displaying a clickable **`✅ Lead: [LD-xxxx] View ↗`** button (and **`🎯 View [LD-xxxx] in Leads List ↗`** inside **🔍 Inspect**) to jump straight to that lead in **My Generated Leads**, along with the live Demo status pill (`📅 Demo Scheduled` with slot time, `🔁 Follow-up Demo`, or `✅ Demo Completed` with the completion timestamp). In Leads tables and Dashboard cards, active demos display scheduled slot + Mode + `Join ↗`, while Completed and Cancelled rows show concise completion/cancelled timestamps (hover or open Lead Details for the original slot & mode). Filter converted records with active upcoming demos using the **Demo Scheduled** status filter.
* **Adding Personal Notes & Optional Callbacks**: Click **📝 Notes** on any card or inside **🔍 Inspect** to open the **Personal Notes** modal—enter new notes at the top and review timestamped history (newest on top, with status badges where logged). Changing status to `Callback Scheduled` prompts optionally for both Callback Date/Time and a Personal Note.

### 8.4 Lead Details Inspection, Demo Sharing & Country Phone Inputs
* **Website, Maps, and Rating Header Badges**: When clicking to inspect any lead in `/admin/leads`, `/admin/business`, `/presales`, or `/referral`, direct pills for `🌐 Website ↗`, `🗺️ Maps ↗`, and `★ Google Rating` appear directly next to the school name for immediate 1-click access.
* **📤 Share Demo Details**: For any actively scheduled, rescheduled, or follow-up demo inside the Lead Details modal, click **📤 Share** (next to `Join Meet ↗`) to send prospect-safe Invite or Quick Reminder messages tailored to the scheduled mode (`Virtual Meet`, `Phone/WhatsApp Call`, `In-Person Visit`, etc.) via **📋 Copy**, **✉️ Email** (opens Google Workspace Gmail on desktop / Mail app on mobile with SPOC in `To` and DM/Additional emails in `Cc`), or **💬 WhatsApp** (pick any phone number stored on the lead or choose a contact manually inside WhatsApp).
* **Mandatory Demo Details**: Scheduling a new lead demo requires Demo Date, Time, Mode, and Meeting URL (whenever Mode is `Virtual Meet`). On **Reschedule** or **Follow-up Demo**, Date and Time start blank for fresh selection while the previous Meeting URL is pre-filled and editable (or can be cleared to paste a new link).
* **Auto-Filled Country Dial Codes**: Selecting a Country in Create/Edit Lead or public Enquiry forms (`/e/[code]`) automatically fills the matching editable country dial prefix (e.g., `+91`) beside the local phone number input.
* **Lead Provenance Pill**: Located right beneath the school type and city subtitle, clearly identifying whether the lead originated from:
  * `🏛️ Converted from Places Database`
  * `⚡ Converted from Inbound Enquiry`
  * `✍️ Direct Pipeline Lead`

### 8.5 Assigning Lead Managers & Active Roster
* When an administrator or Business Relations closer transitions an unassigned lead into the active sales pipeline, the **Assign Lead Manager** dropdown strictly displays active Business Relations representatives (`is_active = true`). Deactivated or test team members are excluded from selection.

### 8.6 Dynamic Date Filtering & Custom Date Range for Representative Database Portfolio (`/admin/users/[id]`)
* **Dynamic Status Pills Breakdown**: In a representative's **Assigned Database** tab, all status filter pills (`All`, `Worked`, `Fresh`, `Callback`, `Following Up`, `Interested`, `RNR`, `Switched Off`, `Not Interested`, `Not Relevant`, `Converted`) automatically update their numerical badges whenever a different date window is chosen.
* **Selecting Preset Windows**:
  * **All Time**: Shows all records ever assigned to this representative and their current all-time status counts.
  * **Today**: Shows only records dialed, updated, or newly allocated today.
  * **Last 7 Days**: Filters to outreach and allocation activities within the trailing 7 days.
  * **This Month**: Filters to outreach and allocation activities within the current calendar month.
* **Using Custom Date Range**:
  * Click the **Custom** date button.
  * An interactive filter bar appears with **From:** and **To:** calendar selectors.
  * Select your desired start and end dates. The status pills and records table immediately adjust to show the representative's work and newly assigned leads within that exact date window.
  * Click **Reset Dates** at any time to clear the custom date bounds.

