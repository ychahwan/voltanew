# Codex Task: Settings Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Settings.tsx` and its directly related settings, zone, staff-assignment, pricing, billing, AI configuration, branding, and authorization functions. Preserve current configuration semantics while preventing privilege escalation, invalid financial configuration, and destructive partial updates.

The page manages tenant settings, zones, pricing and switch kinds, billing configuration, AI-related values, and zone/staff assignments, with platform-admin-specific behavior.

**Important rules:**
- Inspect the settings schema, defaults, Convex validators/mutations, auth policy, consumers of every field, and secret-management approach before editing.
- Settings changes can affect billing and operations; do not change defaults or meanings without evidence.
- Never expose provider secrets or sensitive configuration to the browser.
- Preserve backward compatibility for tenants with older or partial settings records.

---

## P0 — Security and Authorization

- [ ] Verify settings reads return only fields appropriate for the authenticated role and tenant.
- [ ] Confirm every update and zone-staff assignment mutation enforces backend permissions per field, not merely page-level access.
- [ ] Restrict platform-only settings to platform admins and prevent tenant reassignment or cross-tenant staff assignment.
- [ ] Ensure secrets/API keys are stored server-side, redacted from query responses/logs, and never round-tripped as form values.
- [ ] Validate staff IDs, zones, and tenant relationships with generated Convex types.
- [ ] Prevent mass-assignment of unknown settings fields through crafted mutation payloads.
- [ ] Verify audit events capture sensitive changes without recording secret values.

## P0 — Financial and Configuration Integrity

- [ ] Verify money units, currencies, decimal precision, billing rates, due-date rules, taxes/fees, and switch-kind pricing against all consumers.
- [ ] Reject non-finite, negative, overflow, unsupported, or internally inconsistent financial values according to current rules.
- [ ] Confirm changing settings does not silently rewrite finalized historical bills or readings.
- [ ] Review defaults and migration/fallback behavior for missing legacy fields.
- [ ] Ensure multi-field updates are atomic where partial application would create invalid configuration.
- [ ] Prevent duplicate zones, empty/normalized-equivalent names, invalid removal, and removal while assignments or records depend on a zone.
- [ ] Verify switch-kind edits preserve identifiers used by existing devices and bills.

## P1 — Form State and Save Reliability

- [ ] Audit local form initialization and reactive query updates so unsaved edits are not unexpectedly overwritten.
- [ ] Distinguish saved server state, local dirty state, saving, saved, validation failure, and unknown outcome.
- [ ] Prevent duplicate saves and stale overwrites from concurrent administrators.
- [ ] Revalidate server state/version before applying destructive or broad changes where supported.
- [ ] Report partial failures accurately for zone and staff operations.
- [ ] Ensure cancel/reset behavior restores the intended server values.
- [ ] Provide explicit confirmation for changes with financial or destructive impact.

## P1 — Zone and Staff Assignment Correctness

- [ ] Verify only eligible active staff from the same tenant can be assigned.
- [ ] Confirm role filters are presentation helpers and backend role eligibility is enforced.
- [ ] Prevent duplicate assignments and handle reassignment/unassignment races.
- [ ] Define safe behavior when deleting a zone or deactivating/removing assigned staff.
- [ ] Ensure assignment lists update correctly through Convex reactivity without losing local form state.

## P1 — Accessibility and Internationalization

- [ ] Translate every section, field, option, validation, confirmation, save status, and error message.
- [ ] Use locale-aware money/number/date display while parsing configuration input unambiguously.
- [ ] Verify RTL layout for dense forms, tabs/sections, selects, and assignment rows.
- [ ] Ensure inputs have labels/help text, errors are programmatically associated, and controls are keyboard accessible.
- [ ] Do not rely on placeholder text or color alone.

## P2 — Type Safety, Performance, and Maintainability

- [ ] Replace manual `Settings`/`ZoneStaffQuery` models with generated return/argument types or narrow form models.
- [ ] Use explicit schemas for local form parsing; avoid untyped key/value updates.
- [ ] Reuse shared money, limits, role, error, and i18n helpers.
- [ ] Split sections only when it reduces inconsistent state or improves testability.
- [ ] Keep update payloads minimal and avoid unnecessary query churn.

## P3 — Testing and Verification

- [ ] Test tenant admin, platform admin, unauthorized roles, unauthenticated access, and cross-tenant staff/zone IDs.
- [ ] Test field-level permission bypass attempts and secret redaction.
- [ ] Test financial boundaries, legacy/missing settings, concurrency, duplicate saves, and partial failures.
- [ ] Test zone normalization/deletion/dependencies and staff assignment lifecycle.
- [ ] Verify downstream bills, readings, expenses, network forms, and dashboard behavior remain unchanged for equivalent settings.
- [ ] Test dirty-form reactivity, RTL, accessibility, and error recovery.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inventory each setting and its consumers before editing.
2. Fix verified authorization, secret-exposure, and financial-configuration defects first.
3. Preserve existing defaults and historical financial behavior unless a migration is explicitly justified.
4. Keep validation and field permissions authoritative on the backend.
5. Avoid unrelated UI refactoring.

## Required Final Report

Report findings by severity, fixes, files modified, field-level authorization and secret handling, financial/configuration verification, downstream compatibility, actual tests, and unresolved business decisions.

## Success Criteria

The module must expose and mutate only authorized settings, protect secrets, validate configuration atomically, preserve historical financial behavior, and safely support legacy tenant settings.
