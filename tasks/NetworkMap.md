# Codex Task: Network Map Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/NetworkMap.tsx` and its directly related cabinet, switch, cable, client, settings, Leaflet, and topology-rendering logic. Preserve the map experience while ensuring data isolation, accurate topology, good performance, and accessible fallbacks.

The page builds map pins, filters by zone/type/status, renders cabinets and switches, calculates flow edges, and reports records missing coordinates.

**Important rules:**
- Inspect network/cabinet queries, schemas, coordinate conventions, map CSS/assets, routing, and auth policy before editing.
- Do not expose unauthorized client or infrastructure locations.
- Do not invent missing coordinates or topology.
- Preserve existing map behavior and visual semantics where correct.

---

## P0 — Security and Data Isolation

- [ ] Verify cabinet, client, cable, switch, and settings queries require authentication and enforce tenant scope.
- [ ] Confirm roles that should not see infrastructure locations, client associations, or pricing do not receive those fields.
- [ ] Ensure popups, URLs, and map labels do not leak cross-tenant or unnecessarily sensitive information.
- [ ] Replace duplicated string-ID response models with generated Convex return types or verified adapters.
- [ ] Validate linked cabinet/client/device relationships before rendering them as topology facts.

## P1 — Geographic and Topology Correctness

- [ ] Verify latitude/longitude order, numeric bounds, zero/null handling, and parsing for every mapped record.
- [ ] Handle malformed, partial, duplicate, and stale coordinates without crashing or placing misleading pins.
- [ ] Confirm cabinet/switch status colors and kind/type labels match authoritative backend values.
- [ ] Verify flow edges reflect actual relationships and do not connect missing or cross-tenant endpoints.
- [ ] Review parent/child cabinet and down-switch aggregation for cycles, missing parents, and reactive updates.
- [ ] Ensure zone/type/status filters produce consistent pin, edge, legend, count, and missing-coordinate results.
- [ ] Preserve deterministic color assignment for switch types across rerenders and locales.

## P1 — Map Lifecycle and Browser Reliability

- [ ] Audit Leaflet initialization, marker/icon creation, event listeners, and cleanup under React Strict Mode.
- [ ] Avoid repeated map recreation, leaked listeners, stale closures, or invalid size after layout changes.
- [ ] Verify marker selection, popup state, bounds fitting, and navigation after reactive data changes.
- [ ] Handle tile-provider failure, offline use, blocked assets, and missing coordinates with useful fallback content.
- [ ] Confirm SSR/build compatibility and avoid browser globals during module evaluation where unsafe.
- [ ] Test map behavior on resize, mobile, zoom, dense clusters, and large tenant datasets.

## P1 — Accessibility and Internationalization

- [ ] Provide an accessible non-map summary/list for essential topology information and missing-coordinate records.
- [ ] Ensure filters, legends, markers/popups, and navigation are keyboard operable where the map library permits.
- [ ] Translate type/status/zone labels, legends, counts, errors, and empty states.
- [ ] Verify RTL layout around the map without incorrectly mirroring geographic controls/content.
- [ ] Do not rely on color alone; pair status/type colors with text or symbols.

## P2 — Performance and Maintainability

- [ ] Build stable ID lookup maps and memoized filtered/topology data with complete dependencies.
- [ ] Avoid recreating Leaflet icons and large geometry sets unnecessarily.
- [ ] Review whether queries return more client data than the map needs.
- [ ] Keep map-specific constants/helpers typed and deterministic.
- [ ] Avoid adding clustering or mapping dependencies unless dataset evidence justifies it.

## P3 — Testing and Verification

- [ ] Test tenant/role isolation and field minimization.
- [ ] Test valid, missing, malformed, out-of-range, duplicate, and zero coordinates.
- [ ] Test broken topology links, cycles, down statuses, filters, legends, selection, and reactive updates.
- [ ] Test map mount/unmount, Strict Mode, resize, tile failure, mobile, RTL, and accessible fallback.
- [ ] Test production build/SSR behavior for browser-only map code.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect map data sources and topology rules before editing.
2. Fix verified data-exposure and coordinate/topology defects first.
3. Preserve authoritative coordinates and relationships.
4. Avoid adding mapping dependencies without a proven need.
5. Keep existing routes and interactions backward compatible.

## Required Final Report

Report confirmed findings by severity, fixes, files modified, data-access protections, coordinate/topology verification, browser/map lifecycle results, actual tests, compatibility, and remaining risks.

## Success Criteria

The map must display only authorized infrastructure, represent coordinates and connections accurately, remain stable across reactive updates and browser lifecycles, and provide usable feedback and accessible alternatives.
