# Codex Task: Bill Receipts Module — Fixes and Enhancements

## Objective

Review, fix, and enhance the existing `BillReceipts` component built with React, TypeScript, Convex, React Router, and shadcn/ui.

The component supports:
- Printing a single bill receipt.
- Batch printing up to 20 receipts.
- Displaying customer and billing information.
- Displaying financial totals, paid amounts, and outstanding balances.
- Automatic browser printing.

**Important rules:**
- Preserve existing functionality and architecture.
- Do not rebuild the module unnecessarily.
- Do not change financial values or calculation logic without verifying the backend.
- Reuse existing utilities, formatting functions, and UI components.
- Inspect related Convex functions and the billing/payment schema before modifying behavior.
- Never expose another tenant's billing data.
- Avoid unnecessary dependencies.
- Fix confirmed defects before introducing new features.
- Keep changes backward compatible wherever possible.

---

## P0 — Critical: Security and Financial Integrity

- [ ] **1. Fix unsafe Convex ID casting.**
  - Remove `ids as any`.
  - Use the appropriate generated Convex ID types.
  - Validate route and query-string IDs before submitting them.
  - Handle invalid identifiers gracefully.
  - Avoid unsafe TypeScript assertions.

- [ ] **2. Enforce backend access permissions.**
  - Verify authentication in `api.bills.listForPrint`.
  - Ensure users can retrieve only bills belonging to their authorized tenant.
  - Apply appropriate role-based permissions.
  - Prevent unauthorized access through manipulated receipt URLs.
  - Never rely on frontend ID validation for security.

- [ ] **3. Validate financial data integrity.**
  - Verify that `total`, `paidAmount`, and `dueAmount` have consistent units and currency.
  - Confirm how monetary amounts are stored and formatted.
  - Verify payment aggregation against actual recorded transactions.
  - Ensure refunded or reversed payments are accounted for.
  - Never silently recalculate authoritative amounts in the frontend.

- [ ] **4. Correct receipt payment-status logic.**
  - Currently, `dueAmount <= 0` produces `PAID IN FULL`.
  - Do not treat every nonpositive balance as proof of a completed payment.
  - Derive payment status from validated backend payment and billing records.
  - Handle unpaid, partially paid, paid, overpaid, refunded, and voided records appropriately.
  - Preserve existing legitimate business rules.

- [ ] **5. Distinguish payment receipts from bill statements.**
  - Verify whether the printed document represents a payment transaction, a bill, or an account statement.
  - A payment receipt should identify the actual payment being acknowledged.
  - A billing statement should show the bill balance and payment summary.
  - Avoid displaying "Thank you for your payment" when no payment has occurred.
  - Ensure document titles reflect the actual record type.

- [ ] **6. Strengthen receipt authenticity.**
  - Use an authoritative receipt or payment reference from the backend when available.
  - Do not rely on the last eight characters of a database ID as an official receipt number.
  - Preserve official bill numbers separately from payment transaction identifiers.
  - Avoid generating a new transaction identity whenever the same document is printed.

- [ ] **7. Validate data before HTML interpolation.**
  - Keep HTML escaping for user-controlled text.
  - Review all interpolated values, including numbers, currency labels, dates, and formatted output.
  - Prefer React-based rendering over manually constructed HTML where practical.
  - Do not introduce unsanitized HTML rendering.

---

## P1 — Existing Functional Issues

- [ ] **8. Fix incorrect back-navigation logic.**
  - Replace `Link to={history.length > 1 ? -1 as any : "/app/clients"}`.
  - `history.length` refers to browser history, not receipt count.
  - Use React Router's navigation API for backward navigation.
  - Provide a reliable fallback route when no suitable previous application page exists.
  - Remove the unsafe cast.

- [ ] **9. Prevent repeated automatic printing.**
  - The existing effect depends on `bills`.
  - Convex reactive updates may cause the print dialog to reopen.
  - Ensure automatic printing occurs only once for each intended print request.
  - Reset the guard when navigating to a genuinely different receipt selection.

- [ ] **10. Make print readiness deterministic.**
  - Replace the arbitrary `400ms` timeout with a more reliable print-ready mechanism.
  - Ensure the receipt content has rendered before invoking print.
  - Account for fonts and images if introduced.
  - Avoid triggering printing while data is incomplete.

- [ ] **11. Improve automatic printing behavior.**
  - Preserve auto-print for users who enter the page specifically to print.
  - Allow manual printing if the browser blocks automatic printing.
  - Do not automatically print when the query fails or returns no authorized records.
  - Avoid repeated dialogs after reactive updates.

- [ ] **12. Handle missing and invalid bill IDs.**
  - Detect missing identifiers.
  - Handle malformed IDs.
  - Remove duplicate IDs.
  - Explicitly handle selections exceeding the 20-receipt limit.
  - Avoid silently discarding records without notifying the user.

- [ ] **13. Improve batch-print completeness.**
  - Verify that all requested authorized bills were returned.
  - Detect unavailable, deleted, voided, or inaccessible bills.
  - Clearly communicate partial batch results.
  - Avoid silently printing an incomplete batch.
  - Preserve the order of selected bills when required.

- [ ] **14. Improve loading and error states.**
  - Distinguish loading from empty results.
  - Handle backend query errors through the application's established error boundary or query-handling pattern.
  - Show useful messages for invalid requests and inaccessible documents.
  - Provide a recovery or return action.

- [ ] **15. Eliminate unsafe response typing.**
  - Replace `as BillForPrint[] | undefined` with inferred Convex API types or a properly validated transformation.
  - Keep frontend receipt models aligned with backend return values.
  - Avoid duplicate type definitions that can drift from the schema.

---

## P1 — Receipt Layout and Print Quality

- [ ] **16. Fix batch page separation.**
  - Print each receipt on a separate page by default.
  - Use `break-after: page` or appropriate print-specific CSS.
  - Do not add a trailing blank page.
  - Prevent receipts from overlapping or splitting incorrectly.

- [ ] **17. Improve long receipt handling.**
  - Avoid forcing an entire long receipt into a single unbreakable page.
  - Allow multi-page receipts when necessary.
  - Repeat table headers on subsequent pages where supported.
  - Prevent individual rows from splitting when practical.

- [ ] **18. Improve print page settings.**
  - Define suitable page margins with `@page`.
  - Support standard A4 printing.
  - Maintain readable text and properly aligned tables.
  - Test browser print preview and PDF output.
  - Avoid unnecessary background colors that increase ink usage.

- [ ] **19. Improve financial column formatting.**
  - Right-align monetary values consistently.
  - Use tabular numbers where supported.
  - Format quantities consistently.
  - Support fractional quantities where the domain requires them.
  - Prevent long amounts or currency strings from breaking table layouts.

- [ ] **20. Improve visual hierarchy.**
  - Clearly separate the utility or company identity, customer details, bill details, line items, and payment summary.
  - Emphasize the final paid amount and outstanding balance.
  - Ensure all information remains readable in grayscale printing.
  - Preserve a professional and compact design.

- [ ] **21. Improve customer-address formatting.**
  - Avoid duplicated or empty address fields.
  - Combine building, street, and address information consistently.
  - Omit unavailable values cleanly.
  - Handle long names and addresses without layout overflow.

- [ ] **22. Improve print dates.**
  - Distinguish the payment date, bill period, document issue date, and print date.
  - Do not present the current date as the original payment date.
  - Format dates using the correct business timezone and locale.
  - Obtain authoritative transaction dates from the backend.

- [ ] **23. Handle missing client information.**
  - Use clear fallback text when client records are unavailable.
  - Avoid printing apparently complete receipts with missing essential customer information.
  - Preserve historical customer details where immutable billing snapshots exist.

---

## P2 — Financial and Business Enhancements

- [ ] **24. Add payment transaction details where available.**
  - Official receipt reference.
  - Payment date.
  - Amount received.
  - Payment method.
  - Transaction or collection reference.
  - Collector or cashier identity, where authorized and applicable.

- [ ] **25. Improve partial-payment documentation.**
  - Display the amount received for the relevant payment.
  - Display total paid toward the bill.
  - Show the remaining outstanding balance.
  - Differentiate an individual payment from cumulative payments.
  - Avoid ambiguity when multiple payments exist for one bill.

- [ ] **26. Improve currency handling.**
  - Use the existing `fmtMoney` utility consistently.
  - Verify stored monetary units.
  - Handle supported currency precision correctly.
  - Avoid implicit conversions.
  - Display the currency clearly for financial totals.

- [ ] **27. Handle exceptional bill states.**
  - Voided bills.
  - Refunded payments.
  - Reversed transactions.
  - Credit balances.
  - Adjusted or corrected bills.
  - Historical bills with changed customer or station details.

- [ ] **28. Improve receipt metadata.**
  - Display relevant bill number and billing period.
  - Include the appropriate customer reference.
  - Include station identification where applicable.
  - Distinguish current operational status from historical status.
  - Only display metadata relevant to the receipt.

- [ ] **29. Make station-status labels understandable.**
  - Avoid exposing raw backend status values directly.
  - Use translated, human-readable status labels.
  - Show station status only when operationally meaningful to the printed document.

- [ ] **30. Improve receipt reproducibility.**
  - Printing the same finalized transaction should preserve its original amount, reference, and transaction date.
  - Evaluate immutable receipt snapshots if the business requires historical or audit-grade records.
  - Do not silently substitute changed customer or financial information for finalized historical transactions.

---

## P2 — Internationalization and Accessibility

- [ ] **31. Translate all hardcoded receipt text.**
  - Receipt headings.
  - Column headers.
  - Customer labels.
  - Payment statuses.
  - Footer text.
  - Station-status descriptions.

- [ ] **32. Support language-aware receipt formatting.**
  - Use the application's existing i18n configuration.
  - Support English and other configured languages.
  - Support right-to-left layout where required.
  - Ensure printed alignment is correct for RTL content.

- [ ] **33. Improve localization of dates and numbers.**
  - Use the configured locale instead of browser defaults where appropriate.
  - Maintain consistent number formatting.
  - Format currencies and billing periods using established utilities.

- [ ] **34. Improve accessibility.**
  - Keep navigation and print buttons keyboard-accessible.
  - Use semantic headings and properly associated table headers.
  - Ensure loading and error states are understandable.
  - Avoid inaccessible custom interactions.

---

## P2 — Maintainability and Performance

- [ ] **35. Refactor receipt rendering carefully.**
  - Consider extracting a reusable `ReceiptDocument` component.
  - Prefer JSX for document structure when practical.
  - Separate presentation from financial data preparation.
  - Preserve the existing print design and behavior.

- [ ] **36. Organize printing styles.**
  - Move large print CSS definitions into an appropriate dedicated stylesheet or established styling pattern.
  - Keep print styles scoped to the receipts page.
  - Avoid accidental styling of unrelated application elements.

- [ ] **37. Improve query efficiency.**
  - Ensure batch receipt retrieval is efficient.
  - Avoid unnecessary database reads.
  - Avoid N+1 queries where possible.
  - Preserve backend authorization for every returned document.

- [ ] **38. Stabilize query arguments.**
  - Normalize selected IDs.
  - Avoid unnecessary reactive query restarts caused by equivalent arguments.
  - Follow Convex's existing query and caching patterns.

- [ ] **39. Review unnecessary utilities and wrappers.**
  - Remove redundant functions such as `money()` if they add no meaningful abstraction.
  - Centralize shared receipt formatting.
  - Keep the module small and readable.

---

## P3 — Optional Advanced Capabilities

- [ ] **40. Add downloadable PDF receipts.**
  - Allow PDF export where it adds value beyond browser printing.
  - Maintain consistent financial values and receipt identity.
  - Ensure PDF generation respects tenant permissions.
  - Avoid creating a separate inconsistent receipt template.

- [ ] **41. Add configurable receipt branding.**
  - Utility or tenant logo.
  - Business contact information.
  - Authorized footer details.
  - Optional receipt notes.
  - Use tenant-specific branding without allowing cross-tenant access.

- [ ] **42. Add receipt verification support.**
  - Evaluate an optional receipt verification reference or QR code.
  - Do not expose customer financial information through public verification links.
  - Implement only if a secure backend verification workflow exists.

- [ ] **43. Add print audit metadata.**
  - Track receipt generation or print requests where required.
  - Avoid treating an attempted browser print as proof that a physical print succeeded.
  - Record only necessary data according to retention policies.

---

## P3 — Testing and Quality Assurance

- [ ] **44. Add financial formatting tests.**
  - Fully paid bills.
  - Partially paid bills.
  - Unpaid bills.
  - Overpayments.
  - Refunds and adjustments.
  - Multiple supported currencies.

- [ ] **45. Add receipt data-access tests.**
  - Authorized tenant access.
  - Cross-tenant access attempts.
  - Invalid bill IDs.
  - Deleted or inaccessible bills.
  - Mixed authorized and unauthorized batch IDs.

- [ ] **46. Add automatic printing tests.**
  - Initial successful load.
  - Reactive Convex updates.
  - Navigation between different bills.
  - Empty results.
  - Manual printing.
  - Prevention of duplicate print dialogs.

- [ ] **47. Add batch-print tests.**
  - Single receipt.
  - Multiple receipts.
  - Duplicate IDs.
  - More than 20 requested IDs.
  - Missing records.
  - Correct page separation.
  - Long receipts spanning multiple pages.

- [ ] **48. Add print-layout regression checks.**
  - Desktop print preview.
  - A4 page size.
  - PDF print output.
  - Long customer names.
  - Long line-item descriptions.
  - Large monetary amounts.
  - RTL layouts where supported.

- [ ] **49. Verify backward compatibility.**
  - Confirm existing single-bill routes still work.
  - Confirm batch-print URLs still work.
  - Preserve current authorized billing behavior.
  - Verify integration with existing payment and billing screens.
  - Document necessary API or schema changes.

---

## Implementation Order

### Phase 1 — Critical fixes
Tasks 1–15.

Focus on authorization, payment accuracy, navigation, unsafe types, input validation, and preventing repeated printing.

### Phase 2 — Printing reliability
Tasks 16–23.

Improve page separation, print formatting, long receipts, date accuracy, and missing information handling.

### Phase 3 — Financial and architectural improvements
Tasks 24–39.

Improve transaction details, localization, data consistency, maintainability, and query performance.

### Phase 4 — Advanced features and testing
Tasks 40–49.

Implement optional enhancements where justified and complete automated validation.

---

## Required Codex Execution Rules

1. Inspect the existing project before making changes.
2. Confirm each issue against the actual implementation.
3. Do not rewrite working components unnecessarily.
4. Prioritize confirmed defects and financial integrity.
5. Preserve existing receipt functionality.
6. Do not modify financial business rules without validating backend requirements.
7. Keep tenant-specific data access secure.
8. Avoid TypeScript `any` and unnecessary type assertions.
9. Avoid unrelated changes to billing, payments, and collection workflows.
10. Implement enhancements incrementally and test after each meaningful phase.
11. Run TypeScript checks, linting, applicable tests, and the production build.
12. Report all changes, including files modified and any outstanding risks.

## Required Final Report

Provide:

- **Fixed:** Confirmed bugs resolved.
- **Enhanced:** Improvements implemented.
- **Already correct:** Checklist items verified without changes.
- **Deferred:** Optional or blocked enhancements, with reasons.
- **Financial verification:** Checks performed on calculations, payment status, and receipt accuracy.
- **Security verification:** Authentication, permission, and tenant-isolation tests.
- **Printing verification:** Single, batch, page-break, and repeated-print behavior.
- **Validation:** TypeScript, linting, tests, and build results.
- **Compatibility:** Any migrations or API changes.
- **Remaining issues:** Items requiring business decisions or additional work.

## Success Criteria

The receipt module must:

- Print correct, authorized financial records.
- Never misrepresent an unpaid bill as a paid receipt.
- Avoid repeated or unwanted browser print dialogs.
- Support reliable printing of up to 20 receipts.
- Produce readable, properly separated printed pages.
- Handle missing, invalid, or inaccessible records gracefully.
- Preserve original financial data and historical accuracy.
- Support existing application languages.
- Maintain compatibility with current routes and backend integrations.
- Pass applicable automated checks without introducing regressions.