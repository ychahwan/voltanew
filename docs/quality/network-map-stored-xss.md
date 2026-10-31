# Stored XSS in Network Map flow-link tooltips

## Description

**CWE-79; confirmed locally, fixed in the working tree.** An authenticated office operator can store HTML in a cabinet code through the public `cabinets.create` mutation. When another network viewer opens the GPS Cabinets map and hovers a parent-child connection, Leaflet interprets the interpolated tooltip string as HTML and executes an injected image error handler.

This crosses the office-operator-to-administrator browser trust boundary. It requires cabinet-management permission, a visible parent-child link with GPS coordinates, and victim hover interaction. It is not an unauthenticated attack or a direct cross-tenant query bypass. Suggested triage priority: P1; bounty severity and eligibility depend on the program's scope and deployment controls.

## Vulnerable code and reachable path

At the affected commit:

1. `src/convex/cabinets.ts:924-982`: public `create` authorizes network management, accepts `code: v.string()`, applies `trim().toUpperCase()`, and persists the code. Office operators can call it for their tenant.
2. `src/convex/cabinets.ts:371-407`: public `topologyPage` authorizes network viewers and returns the stored code through a tenant-indexed projection.
3. `src/pages/app/NetworkMap.tsx:357-360` passes both endpoint codes into a Leaflet HTML string sink:

```tsx
line.bindTooltip(
  `${e.from.code} → ${e.to.code}${broken ? ` ${t("(degraded feed)")}` : ""}`,
  { sticky: true },
);
```

React's normal text escaping does not apply to this imperative Leaflet call. Uppercasing is not HTML sanitization: numeric character references preserve a case-sensitive JavaScript handler.

## Proof of concept

Only run against an authorized disposable environment. The automated reproduction uses in-memory Convex handlers and a local Chromium document with all outbound requests intercepted.

1. As an office operator, create an electricity cabinet `ROOT` at latitude `33.9`, longitude `35.5` through `cabinets.create`.
2. Create a child at latitude `33.91`, longitude `35.51`, with `parentCabinetId` set to the first cabinet and this code:

   ```html
   <IMG SRC=X ONERROR=&#97;&#108;&#101;&#114;&#116;&#40;&#49;&#41;>
   ```

   Supply ordinary `name` and `location` strings in both requests. The numeric references decode to `alert(1)` despite uppercase normalization.
3. As a same-tenant administrator, view GPS Cabinets in Network Map and hover the connecting line. The vulnerable code creates an image element and invokes its handler. No pasted victim-side script is required.

Reproducible local checks:

The browser test requires the Chromium binary for the installed Playwright version (`npx playwright install chromium` if it is not already installed).

```bash
npm test -- src/convex/__tests__/networkMapTooltipInput.test.ts src/lib/__tests__/network-map-tooltip.test.ts
```

- The handler test uses real registered mutations/queries: the office-created payload reaches the same-tenant admin; a second tenant's admin gets no records.
- The browser test mounts the actual NetworkMap component and Leaflet, replacing only remote query hooks. It encodes a harmless handler setting `document.documentElement.dataset.mapXss = 'executed'`, then physically hovers the link. It covers injection from either endpoint, normal punctuation, and the degraded-feed suffix.
- Before the fix, both browser cases failed because the marker was `executed`. After the fix, all three focused cases passed: no executable elements, no marker, and exact literal tooltip text.

The handler-to-browser path is verified in two local stages, not through a logged-in hosted deployment. No credentials were extracted and no privileged action was executed.

## Impact

Arbitrary JavaScript runs in the viewing application's origin. A malicious office operator could target a more privileged network viewer and potentially access browser-readable session material or act with the victim's authority. A platform administrator viewing the affected tenant would also render this component; platform-account compromise was not exercised. Actual deployment CSP and session protections were not tested. The demonstrated impact is script execution, not confirmed account takeover or financial changes.

## Fix

Construct a `span`, set its `textContent` to the entire label, and pass that element to `bindTooltip`. This protects both endpoint codes, translations, and existing stored values without modifying cabinet records or business validation rules.

## Affected version

Local source baseline: `f745eb10a2c9a8ce5b2fa5020dff9a1460e12b3f` (`Harden tenant workflows and production reliability`). The package identifies itself as `vite-template@0.0.0`; no released or hosted version was verified. No deployment was performed.

## Scope and duplicate checks

- No repository `SECURITY.md`, bounty rules, or disclosure channel was found during the initial scope search. Program eligibility remains unknown.
- Git history and local documentation searches found no matching XSS/Leaflet-tooltip fix or report before this report was added.
- GitHub all-state issue and PR searches for `XSS OR tooltip OR Leaflet` returned no results for `ychahwan/voltanew`.
- The repository security-advisories API returned HTTP 404. This does not establish the absence of private advisories or duplicate reports.
- No external submission has been made. Confirm the target program and private duplicate status before submission.

## Verification and audit coverage

Commands executed through `rtk proxy`:

| Check | Result |
| --- | --- |
| Focused handler/browser tests | 3 passed after the fix; both browser security assertions failed before the fix |
| `npm test` | 217 files, 1,572 tests passed; Node experimental localStorage warnings |
| `npm run typecheck` | Passed after correcting a test-only unsupported `Error` constructor option |
| `npm run lint` | 0 errors, 24 warnings in existing files |
| `npm run build` | Passed; dependency annotation and empty-chunk warnings |
| `git diff --check` | Passed |

Entrypoint triage covered Auth/password flows, user and tenant administration, tenant/role helpers, authenticated storage uploads, AI provider URL handling, WhatsApp dispatch, receipts/Markdown rendering, notes, notifications, job logs, and cabinet topology. No additional exploitable issue was confirmed in those inspected paths. This was not an exhaustive review of every handler or financial workflow.

The new exploit-path tests exercise an office operator, same-tenant administrator, and another tenant's administrator. The browser fixture uses Chromium at 1280×900; it verifies tooltip behavior, not full-page responsive layout. Hosted authentication, deployment CSP, account takeover, and production E2E behavior remain unverified. Next recommended security target: hosted upload-ownership enforcement and access to consumed storage URLs across tenant and role changes, using a disposable authorized deployment.
