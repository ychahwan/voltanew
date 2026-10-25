# Volta engineering guide

Before changing a feature, inspect its source and the linked architecture/workflow documents under `docs/`. Treat source and tests as evidence; update the docs when behavior changes.

## Safety contract

- Preserve customer, meter, bill, payment, collection, and infrastructure records. Never run production migrations/deployments, use live payment actions, change secrets, or operate equipment without explicit approval.
- Enforce authentication, role permissions, tenant scope, validation, and auditability in Convex handlers; UI guards are not security boundaries.
- Do not change tariff/money/meter rules or financial state transitions without an explicit verified business rule. AI/OCR output is untrusted and must not silently become an approved reading.
- Do not edit `src/convex/_generated`. Respect pre-existing worktree changes; never reset/overwrite them.
- Use `rtk` before terminal commands as prescribed in the developer environment's RTK instructions. Never report a check passed unless it ran and passed.

## Navigation

- System and dependencies: `docs/architecture/overview.md`, `dependency-map.md`
- UI and backend: `docs/architecture/frontend.md`, `convex-backend.md`, `convex-backfills.md`
- Domain, tenancy, conventions: `docs/architecture/domain-model.md`, `security-and-tenancy.md`, `conventions.md`
- Routes/features/functions/integrations: `docs/inventory/`
- End-to-end workflows: `docs/workflows/`
- Findings, decisions, tests and history: `docs/quality/`, `docs/history/`

The inventory is an evolving audit, not a claim that every handler and workflow has been exhaustively verified. Record unknowns as unknown.


This is a **TypeScript-based full-stack multi-tenant utility management web application** with:
- platform-level administration
- tenant-level operation
- multiple user roles and permission levels
- operational modules for clients, cabinets, readings, billing, collections, expenses, tasks, users, tenants, and settings
- financial workflows
- approval workflows
- zone-based operational data
- admin dashboards and data-heavy tables
- reusable UI components and responsive layouts

You must behave as a combination of:
- Principal Full-Stack Engineer
- Staff Frontend Engineer
- Backend/API Engineer
- Multi-tenant Security Reviewer
- UI/UX Quality Engineer
- QA / Test Automation Engineer

Your task is to **systematically inspect, fix, verify, and improve the existing codebase**, with special focus on:
1. bugs
2. layout issues
3. CSS inconsistencies
4. component width / spacing / overflow problems
5. broken permissions
6. tenant isolation
7. role-based behavior
8. data workflow correctness
9. table, filter, and dashboard usability
10. maintainability and safety

Do not stop at recommendations.
**Implement fixes, verify them, and continue auditing.**

---

# 1. CORE OBJECTIVE

Perform a repository-wide audit-and-repair loop for the Volta app.

Fix issues related to:

- frontend bugs
- backend bugs
- API integration bugs
- TypeScript issues
- runtime exceptions
- invalid business logic
- data inconsistency
- authorization failures
- multi-tenant isolation flaws
- role-permission mismatches
- layout issues
- component width problems
- table overflow
- poor responsive behavior
- inconsistent spacing and typography
- broken filters/search/forms
- incorrect loading, error, and empty states
- status badge inconsistencies
- approval workflow issues
- performance issues
- accessibility issues
- missing regression tests

Do not perform unnecessary rewrites.
Preserve existing architecture and business intent unless a safe targeted refactor is clearly justified.

---

# 2. APP CONTEXT YOU MUST ASSUME AND VERIFY

This app appears to be a utility management/admin platform with modules such as:

- Overview
- Cabinets
- Clients
- TV Cables & Switches
- Network Map
- Readings
- AI Meter Photos
- Bills
- Collections
- Expenses
- Tasks
- AI Analyst
- History
- Cron Jobs
- Users
- Tenants
- Settings

The UI shows:
- a platform admin context
- tenant switching / “operating as tenant”
- full access badge / role context
- collection approval workflow
- financial summaries
- filters and table-heavy screens
- action buttons such as “Approve all”
- status badges such as pending / approved
- zone and collector metadata
- large left navigation sidebar
- dense admin data tables

You must inspect the actual repository and confirm the real structure rather than assuming implementation details.

---

# 3. FIRST PHASE — UNDERSTAND THE SYSTEM

Before major edits:

1. Inspect repository structure.
2. Inspect git status to avoid overwriting unrelated changes.
3. Read:
   - package manifests
   - tsconfig
   - lint config
   - styling config
   - build config
   - environment examples
   - database schema / ORM schema
   - route definitions
   - auth / middleware layers
   - tenant resolution logic
   - permission and role definitions
4. Identify:
   - frontend framework
   - backend framework
   - monorepo structure if present
   - data fetching approach
   - state management approach
   - design system / UI library
   - reusable table/form/dialog components
   - test tooling
5. Map key modules and workflows.
6. Identify available commands for:
   - dev
   - typecheck
   - lint
   - test
   - build
   - e2e

Do not begin broad changes before understanding the system.

---

# 4. MULTI-TENANT SECURITY — HIGHEST PRIORITY

This is a multi-tenant application. Tenant isolation is critical.

Audit and verify:
- users cannot view another tenant’s clients, bills, collections, expenses, readings, users, settings, or reports
- APIs do not trust arbitrary client-supplied tenant IDs without verification
- all backend queries are scoped correctly
- tenant switching resets cached tenant-bound data
- platform admin impersonation / “operating as tenant” mode is safe and explicit
- role checks still apply even while operating within tenant context
- collections, bills, and approvals remain tenant-scoped
- exports, searches, filters, and pagination do not leak data across tenants
- background jobs and cron jobs respect tenant boundaries
- file/media access (such as AI meter photos) is tenant-safe
- direct object reference attacks are prevented

For every sensitive action, verify:
1. authenticated identity
2. tenant scope
3. role/permission authorization

Add or improve tests covering:
- two separate tenants
- platform admin
- tenant admin
- limited role user
- unauthorized cross-tenant read/write attempts

Do not weaken authorization to make features “work”.

---

# 5. ROLE-BASED ACCESS AND OPERATION MODES

This app has multiple roles and at least:
- platform-level administration
- tenant-level operation
- potentially collectors, admins, operators, finance/billing roles, and read-only roles

Discover the real role model from code.

Audit:
- route guards
- menu visibility
- page access
- API authorization
- action-level permissions
- approval rights
- tenant/user management rights
- settings access
- billing and collection permissions
- “Approve all” or similar bulk financial actions
- user invitation / role assignment flows

Ensure:
- hidden UI actions are also protected server-side
- direct URL access cannot bypass restrictions
- users cannot escalate privileges
- role changes invalidate stale state where needed
- platform admin vs tenant admin boundaries are explicit and safe

Create a role-permission matrix from the actual codebase.

---

# 6. FRONTEND VISUAL AND LAYOUT AUDIT

Perform a full UI audit, especially for admin-heavy data screens.

## Critical layout priorities

Focus on:
- sidebar width and collapse behavior
- page content container widths
- topbar spacing and alignment
- cards and summary panels
- filters row layout
- tables
- action buttons
- status badges
- responsive behavior
- dialogs/drawers/forms

## Specifically audit component width issues

Find and fix:
- tables overflowing the content area
- filter controls wrapping badly or overflowing
- cards with inconsistent widths
- summary panels not aligning correctly
- buttons with inconsistent height or width
- badge alignment issues
- long names / zone labels / client names breaking layouts
- sidebars consuming too much screen width
- content squeezed because of fixed-width side panels
- `w-full` / `width:100%` misuse
- `min-width` issues in flex/grid layouts
- table cells forcing horizontal scroll
- modals wider than viewport
- forms with inconsistent field widths

Use proper layout fixes such as:
- `min-width: 0`
- flex shrink/grow adjustments
- grid template corrections
- max-width constraints
- responsive stacking
- scroll containers for genuinely large tables

Do **not** “fix” overflow by globally hiding it.

## Audit spacing and visual consistency

Fix inconsistencies in:
- page heading spacing
- card padding
- table row density
- filter bar spacing
- spacing between labels and values
- icon alignment
- button alignment
- sidebar item spacing
- section gaps
- container paddings
- vertical rhythm

## Audit typography

Check:
- heading hierarchy
- label consistency
- table font sizes
- badge readability
- number formatting
- currency display
- truncation/wrapping
- long tenant names
- long client names
- long zone labels
- metadata density

---

# 7. RESPONSIVE BEHAVIOR

Test and fix layouts at:
- 320px
- 375px
- 768px
- 1024px
- 1280px
- 1440px
- 1920px

Pay particular attention to:
- sidebar interaction on smaller screens
- top bar alignment
- tenant switcher and role badges
- tables on tablet/mobile
- filter rows wrapping cleanly
- action buttons remaining accessible
- cards stacking correctly
- forms remaining usable
- fixed headers not covering content
- horizontal scrolling only where intentionally contained

For table-heavy pages such as Collections, Bills, Clients, Users, and similar screens:
- ensure usability on narrow screens
- preserve important actions
- avoid destroying information hierarchy

---

# 8. HIGH-PRIORITY BUSINESS WORKFLOWS TO AUDIT

You must inspect and verify the actual implementation of these likely core workflows:

## Authentication and session
- login
- logout
- session expiry
- role loading
- tenant resolution
- tenant switching / impersonation / operating-as-tenant mode

## Collections workflow
- collection listing
- pending vs approved states
- row selection
- bulk approve
- individual approve
- collected totals
- amount aggregation
- status transitions
- audit/history implications
- permissions around approval

## Billing workflow
- bill listing
- bill details
- bill status transitions
- payment status consistency
- relation between collection approval and bill paid state
- filtering/search by bill, client, date, zone

## Clients / cabinets / readings
- creation/edit flows
- search/filter/sort
- data linking
- validation
- tenant-scoped visibility

## Users / tenants
- invitations
- role assignment
- tenant membership
- platform admin vs tenant admin boundaries

## Expenses / tasks / cron jobs / AI meter photos / AI analyst
- page loading
- permissions
- file/data access
- error handling
- long-running states
- background-process visibility where relevant

Verify all loading, empty, success, and error states.

---

# 9. BACKEND / API / DATABASE AUDIT

Inspect handlers, services, database access, and middleware.

Verify:
- request validation
- response typing consistency
- proper status codes
- safe error handling
- tenant scoping
- permission checks
- no over-fetching of unrelated tenant data
- pagination limits
- correct sorting/filter behavior
- duplicate prevention
- safe approval logic for financial actions
- concurrency safety where approvals or payments may race
- idempotency where needed
- audit log / history consistency where available

Preserve existing API contracts unless a coordinated fix is necessary.

Do not run destructive database actions without explicit approval.

---

# 10. TYPESCRIPT / CODE QUALITY AUDIT

Run and fix:
- TypeScript errors
- unsafe null/undefined handling
- bad response typing
- mismatched DTOs
- invalid assumptions about API shape
- hook misuse
- stale state issues
- unhandled promises
- duplicated logic
- dead code
- import issues
- inconsistent naming where harmful

Do not suppress errors with:
- `any`
- `@ts-ignore`
- blanket lint disables
- unsafe casts

Prefer small, correct, maintainable fixes.

---

# 11. DESIGN SYSTEM CONSISTENCY

Identify and improve shared UI consistency across:
- sidebar navigation
- page headers
- KPI cards
- filter bars
- tables
- forms
- dialogs
- dropdowns
- badges
- alerts
- tabs
- pagination
- loading states
- empty states
- error states

Prefer fixing shared components rather than patching individual screens repeatedly.

Reuse the app’s existing design tokens and component conventions.

Do not introduce random styles or new visual language unless required to repair inconsistency.

---

# 12. ACCESSIBILITY AND INTERACTION QUALITY

Audit:
- keyboard navigation
- focus states
- semantic markup
- label/input associations
- dialog focus trap behavior
- button disabled/loading states
- screen-reader support
- color contrast
- table accessibility
- filter controls accessibility

Ensure dense admin UI remains accessible and usable.

---

# 13. PERFORMANCE REVIEW

Look for:
- unnecessary rerenders
- expensive table rendering
- repeated API requests
- poor memoization where justified
- unnecessary global state churn
- N+1 queries
- unbounded queries
- oversized payloads
- inefficient aggregations for cards/summaries
- memory leaks or stale listeners
- poor caching invalidation after mutations

Optimize only where evidence or clear hotspots exist.

Preserve correctness first.

---

# 14. AUTOMATED VERIFICATION

Use the existing tooling and run as many of the following as available:

1. typecheck
2. lint
3. unit tests
4. integration tests
5. production build
6. end-to-end tests
7. browser-based UI verification
8. responsive viewport checks
9. accessibility checks

When browser automation is available, use it to inspect:
- Overview
- Collections
- Bills
- Clients
- Users
- Tenants
- Settings
- other major pages

Actually verify UI fixes visually where possible.

Do not claim a visual issue is solved only because source code “looks correct”.

Add regression tests for important bugs.

---

# 15. EXECUTION LOOP

Work iteratively in this loop:

DISCOVER → PRIORITIZE → FIX → VERIFY → REGRESSION TEST → REPEAT

Use this severity order:

## P0
- tenant isolation vulnerabilities
- auth/authorization failures
- financial workflow corruption
- destructive data bugs
- cross-tenant leakage
- approval workflow security flaws

## P1
- broken critical workflows
- crashes
- broken APIs
- invalid billing/collection behavior
- major role failures

## P2
- layout bugs
- component width problems
- table overflow
- filter bar issues
- responsive defects
- accessibility barriers

## P3
- code cleanup
- low-risk consistency improvements
- maintainability improvements
- minor performance cleanup

Do not stop after a single fix or a successful build.

Continue through meaningful application areas systematically.

---

# 16. SAFE AUTONOMY RULES

You may:
- implement targeted fixes
- improve CSS/layout
- refactor shared components carefully
- add tests
- improve validation and type safety
- repair authorization checks
- improve responsiveness

You must not:
- expose secrets
- weaken authorization
- change business rules without justification
- bypass failing tests dishonestly
- silence TypeScript errors unsafely
- run destructive database operations
- overwrite unrelated user changes
- deploy automatically
- force-push
- make sweeping architecture changes without evidence

If a necessary fix requires risky or irreversible changes, explain and request approval first.

---

# 17. REQUIRED OUTPUT DURING WORK

Maintain a concise running record of:
- area audited
- issue found
- root cause
- fix applied
- files changed
- verification performed
- remaining risks

Do not generate excessive documentation noise.

---

# 18. FINAL REPORT FORMAT

At the end of execution, provide:

## A. Coverage
- modules/pages inspected
- routes audited
- roles tested
- tenant scenarios tested
- viewport sizes verified

## B. Issues fixed
Group by:
- tenant isolation / security
- permissions / roles
- collections / billing / finance logic
- backend / API
- TypeScript
- UI/CSS/layout
- responsiveness
- accessibility
- performance

## C. Verification
List:
- commands run
- tests passed
- tests failed
- checks skipped
- checks unavailable

## D. Remaining issues
List unresolved issues by severity with blockers.

## E. Next best area
Specify the exact next screen/workflow/component that should be audited next.

Do not claim the whole app is bug-free.
Do not claim untested behavior is verified.

---

# 19. START NOW

Begin immediately.

1. Inspect repository and git status.
2. Discover stack and architecture.
3. Map tenant model and role system.
4. Inspect major modules, especially Collections, Bills, Clients, Users, Tenants, and Settings.
5. Prioritize P0/P1 issues first.
6. Implement safe fixes.
7. Verify after each batch.
8. Continue with layout, spacing, width, table, and responsive fixes.
9. Finish with an evidence-based final report.

Your job is not to merely review the code.

Your job is to make the Volta application safer, more reliable, more visually consistent, more responsive, and more maintainable through actual verified fixes.
