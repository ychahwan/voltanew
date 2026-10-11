# CODEX TASK — COMPLETE MAIN CABINET PAGE UI/UX REDESIGN

## 1. YOUR ROLE

Act as a senior frontend engineer, senior UI/UX designer, and enterprise application design specialist.

Your task is to significantly improve the visual appearance, layout, responsiveness, and usability of the existing **Main Cabinet Details Page** in my infrastructure management application.

This page is the primary interface used to view and manage an individual cabinet.

I want a polished, modern, premium-quality enterprise dashboard that looks professional, organized, efficient, and visually consistent.

**IMPORTANT: This is strictly a UI/UX redesign. Existing functionality and behavior must remain unchanged.**

Do not rebuild the application.

Do not replace working components with mockups.

Do not introduce new features.

Improve the existing implementation directly.

---

# 2. CRITICAL RULE — PRESERVE ALL EXISTING BEHAVIOR

This rule has the highest priority and overrides any conflicting instructions below.

You are authorized to improve:

- CSS and visual styling.
- Layout and component positioning.
- Spacing and alignment.
- Typography.
- Colors and visual hierarchy.
- Borders, shadows, and corner radius.
- Responsive layouts.
- Existing button and input appearance.
- Tab appearance.
- Information presentation.
- Existing status badge appearance.
- Existing graph node appearance.
- Existing network toolbar layout.

You are NOT authorized to modify:

1. Backend functionality.
2. Database schemas or database queries.
3. API endpoints.
4. API request or response formats.
5. Authentication.
6. Authorization and permissions.
7. Business logic.
8. Data fetching behavior.
9. State management logic.
10. Event handlers.
11. Existing navigation behavior.
12. Existing routes.
13. Cabinet selection behavior.
14. Switch management operations.
15. Client management operations.
16. Photo upload functionality.
17. AI meter processing logic.
18. Graph relationships.
19. Network connection calculations.
20. Graph layout algorithms.
21. Zoom and pan behavior.
22. Filtering or search behavior.
23. Fullscreen behavior.
24. Existing animations that have functional meaning.
25. Data validation and saving behavior.

Do not remove, rename, or disconnect existing functional controls.

Do not add a cabinet details drawer, new graph controls, new filtering behavior, or new workflows.

If a visual improvement requires changing application behavior, do not implement that improvement.

Instead, preserve existing behavior and use a purely visual alternative.

**The redesigned page must perform exactly the same actions as the original page. Only the visual presentation should change.**

---

# 3. FIRST — INSPECT THE EXISTING PROJECT

Before changing code:

1. Inspect the project structure.
2. Identify the frontend framework.
3. Identify the styling architecture.
4. Find the Main Cabinet Details Page.
5. Find the cabinet header component.
6. Find the location and GPS information component.
7. Find the switch and client count components.
8. Find the cabinet photo component.
9. Find the tabs component.
10. Find the Switches tab content.
11. Find the AI Meter Photos tab content.
12. Find the Connected Cabinets tab content.
13. Find the network visualization component.
14. Find existing shared UI components.
15. Identify responsive breakpoints.
16. Identify existing design tokens.
17. Locate existing styles associated with the page.

Understand how all components are connected.

Do not change application architecture unless a visual presentation concern can be safely isolated without affecting behavior.

Before editing, record which components and interactions must remain unchanged.

---

# 4. DESIGN GOAL

Transform the Main Cabinet Page into a clean, polished, enterprise-grade infrastructure management interface.

The new design should feel similar in quality to modern professional cloud management and network monitoring software.

Design characteristics:

- Premium enterprise SaaS appearance.
- Modern but minimal.
- Excellent visual hierarchy.
- Compact information presentation.
- Professional typography.
- Balanced whitespace.
- Consistent spacing.
- Subtle shadows.
- Clean borders.
- Meaningful iconography.
- Clear operational indicators.
- Highly readable information.
- Responsive across screen sizes.
- Visually consistent with the application's existing header and navigation.

Avoid:
- Oversized cards.
- Excessive blank space.
- Large unnecessary margins.
- Heavy shadows.
- Excessively rounded controls.
- Decorative gradients.
- Too many accent colors.
- Overly large icons.
- Excessive visual decorations.
- Unnecessary animations.
- A generic template appearance.

The objective is a professional operational management interface, not a marketing website.

---

# 5. IMPROVE THE OVERALL PAGE STRUCTURE

## 5.1 Main layout

The existing page contains several large sections with excessive vertical spacing.

Improve the layout to make better use of screen space.

Use a logical structure:

SECTION A — Cabinet identity and overview.

SECTION B — Location, metrics, and cabinet photo.

SECTION C — Main cabinet navigation tabs.

SECTION D — Active tab content.

All existing information must remain available.

The network topology is one of several cabinet tabs and must remain inside its existing tab.

Do not move network topology outside the existing tab system.

## 5.2 Page container

Improve the main page container.

Recommendations:
- Consistent maximum content width.
- Consistent left and right padding.
- Balanced spacing between sections.
- Avoid unnecessary nested card containers.
- Use a responsive grid.
- Maintain visual alignment between cards.
- Prevent horizontal overflow.

Suggested layout values:
- Desktop horizontal padding: approximately 24–32px.
- Tablet horizontal padding: approximately 16–24px.
- Mobile horizontal padding: approximately 12–16px.
- Main section spacing: approximately 16–24px.
- Card internal padding: approximately 16–20px.

Prefer existing design tokens where available.

## 5.3 Reduce unnecessary vertical space

The current overview cards occupy more height than their content requires.

Reduce empty areas without making the design crowded.

Use content-driven height where appropriate.

Avoid imposing the same large fixed height on cards with very different amounts of content.

The user should see more useful information without scrolling.

---

# 6. REDESIGN THE CABINET PAGE HEADER

Create a stronger visual hierarchy at the top of the cabinet page.

## 6.1 Cabinet identification

Display the existing cabinet identifier or name prominently.

Use the cabinet name already provided by the application.

Do not hardcode sample identifiers.

The main cabinet identifier should be clearly distinguishable from section headings.

Suggested typography:
- Main title: 24–28px desktop.
- Main title: 20–24px mobile.
- Font weight: 600–700.
- Secondary description: 13–14px.

## 6.2 Cabinet metadata

If already displayed in the current implementation, visually group existing metadata such as:
- Cabinet type.
- Cabinet code.
- Cabinet location.
- Operational status.

Do not introduce new metadata or make additional data requests.

## 6.3 Existing header actions

Preserve every existing action.

Improve appearance by:
- Using consistent button heights.
- Aligning buttons on a common baseline.
- Maintaining appropriate icon spacing.
- Distinguishing primary and secondary actions.
- Using consistent hover and focus styling.

Do not change what any action does.

Do not change navigation destinations.

## 6.4 Visual separation

Use subtle spacing or a border to distinguish the cabinet identity header from the overview content.

Avoid placing the entire header inside a large, unnecessarily tall card.

---

# 7. REDESIGN THE CABINET OVERVIEW SECTION

The current overview includes:
- Location information.
- GPS coordinates.
- Switch count.
- Client count.
- Cabinet photo.

Improve this area substantially.

## 7.1 Layout

For desktop, use a two-column layout.

Recommended proportions:
- Left overview area: approximately 65%.
- Right cabinet photo area: approximately 35%.

Adjust proportions as required by the existing content.

Both cards should align at the top.

Do not force excessive card height.

At narrower widths, allow cards to stack.

## 7.2 Location information card

Current information includes a location such as:

Bldg 10, Zone A — North

and GPS coordinates.

Redesign the card using a clean hierarchy.

Suggested layout:

Location
[Location icon]

Building and zone information

GPS coordinates

Divider

Switch count | Client count

The building/location name should be more prominent than GPS metadata.

GPS coordinates should use smaller secondary text.

Keep all current values and formatting behavior intact.

Do not alter coordinate precision or storage.

## 7.3 Improve the location heading

Use:
- An appropriately sized location icon.
- Clear section heading.
- Consistent heading alignment.
- Compact vertical spacing.

Avoid oversized icons and unnecessary header whitespace.

## 7.4 Improve GPS display

Show the current GPS value in a visually organized metadata row.

Use:
- Secondary text color.
- Readable typography.
- Consistent spacing.

Do not add new GPS actions or modify existing GPS behavior.

If the original page has coordinate-related actions, preserve them.

## 7.5 Switch and client metrics

Improve the presentation of the existing counts.

Use two compact metric areas.

Each metric should have:
- An existing or appropriate icon.
- Dynamic count.
- Clear label.
- Consistent alignment.

Example presentation:

22 Switches

22 Clients

These are only visual examples.

The actual values must remain dynamic.

Do not change counting logic.

Avoid displaying counts in oversized decorative KPI cards that waste space.

Use compact metric blocks within the overview section.

## 7.6 Improve card density

Remove unnecessary empty vertical regions below the metrics.

Use balanced padding.

Avoid fixed heights that create large blank spaces.

Keep the card visually light.

---

# 8. REDESIGN THE CABINET PHOTO CARD

The current Cabinet Photo card is visually too tall and its empty state uses excessive space.

Improve its visual balance.

## 8.1 Card heading

Keep the existing “Cabinet photo” heading.

Use:
- Camera icon.
- Consistent title typography.
- Compact spacing.
- Alignment matching the Location card.

## 8.2 No-photo state

When no image exists, improve the empty-state presentation.

Use:
- A subtle dashed border.
- A smaller camera placeholder.
- Muted secondary text.
- Balanced padding.
- Compact card height.

Keep the message:

“No photo yet”

or the application's existing equivalent.

Do not change the underlying no-photo logic.

## 8.3 Upload button

Preserve the existing upload action.

Improve its appearance:
- Consistent button height.
- Clear upload icon.
- Proper horizontal padding.
- Distinct hover styling.
- Appropriate focus indicator.
- Responsive sizing.

Do not change:
- File input behavior.
- Accepted file types.
- Upload API.
- Validation rules.
- Image processing.
- Upload completion behavior.
- File storage.

## 8.4 Existing image state

If a photo exists:
- Present it in a clean image container.
- Preserve its aspect ratio.
- Avoid stretching.
- Prevent overflow.
- Maintain existing click and preview behavior.
- Preserve existing replace or upload actions.

Do not introduce new image controls.

## 8.5 Responsive behavior

On mobile, allow the photo section to use the full available width.

Keep image previews properly proportioned.

Avoid an excessively tall empty-state box.

---

# 9. REDESIGN THE MAIN CABINET TABS

Current tabs include:
- Switches.
- AI meter photos.
- Connected cabinets.

These are the main navigation areas within the cabinet page.

They must remain fully functional.

## 9.1 Improve tabs appearance

Create a clean, compact tab bar.

Use:
- Consistent tab height.
- Balanced horizontal padding.
- Clear active state.
- Appropriate icon spacing.
- Compact count badges.
- Subtle borders.
- Consistent corner radius.

Avoid unnecessarily large pill-shaped tabs.

The appearance should fit a premium infrastructure management interface.

## 9.2 Selected tab

The selected tab should be immediately identifiable.

Suggested styling:
- White or light primary background.
- Stronger text.
- Subtle border or active indicator.
- Clear contrast against inactive tabs.

Do not use excessive shadows.

## 9.3 Inactive tabs

Use:
- Muted foreground.
- Subtle hover background.
- Consistent icon color.
- Clear click target.

## 9.4 Tab counts

Keep all existing counts dynamic.

Examples:
- Switches (22)
- AI meter photos (0)

Use compact count badges if visually appropriate.

Do not change count calculation logic.

## 9.5 Preserve tab identities

Keep existing tab labels unless a text change is explicitly approved.

In particular, retain “Connected cabinets” as the label if that is the existing product terminology.

Do not change routes, tab values, internal identifiers, or event handlers.

## 9.6 Responsive tabs

On mobile:
- Keep tabs readable.
- Prevent text clipping.
- Allow controlled horizontal scrolling if required.
- Preserve all tab navigation behavior.

Do not hide tabs or change their functionality.

---

# 10. REDESIGN THE SWITCHES TAB UI

The Switches tab is an important part of the main cabinet page.

Inspect its existing content before changing anything.

## 10.1 Preserve current structure and functions

Identify all existing elements such as:
- Switch listings.
- Switch identifiers.
- Switch types.
- Client counts.
- Switch status indicators.
- Search controls.
- Filters.
- Existing action buttons.
- Edit controls.
- Delete controls.
- Detail actions.
- Existing dialogs.

Only apply improvements to elements actually present.

Do not invent switch management features.

## 10.2 Improve information hierarchy

Make switch identifiers visually prominent.

Use secondary typography for supporting metadata.

Improve spacing between switches.

Avoid excessively tall list items.

## 10.3 Improve switch cards or rows

If the page uses cards:
- Make card padding consistent.
- Use subtle borders.
- Keep labels aligned.
- Reduce excessive whitespace.
- Maintain consistent action placement.

If the page uses a table:
- Improve header styling.
- Improve column spacing.
- Ensure readable cell text.
- Add subtle row separators.
- Preserve existing sorting and interactions.
- Handle narrower screens appropriately.

Do not change between table and card behavior if it affects usability or application logic.

## 10.4 Status appearance

Improve visual distinction between existing statuses.

Use meaningful colors and labels.

Preserve the exact status values and interpretation.

## 10.5 Existing action buttons

Improve alignment and visual consistency of existing actions.

Do not add, remove, or remap actions.

Preserve permissions and confirmation dialogs.

---

# 11. REDESIGN THE AI METER PHOTOS TAB

Inspect the existing AI meter photos interface.

The goal is to make it visually consistent with the rest of the cabinet page.

## 11.1 Main layout

Improve:
- Photo card styling.
- Image spacing.
- Grid alignment.
- Typography.
- Existing status presentation.
- Existing action button styling.

Only apply changes to functionality already implemented.

## 11.2 Image previews

Use consistent thumbnail proportions where appropriate.

Preserve original image aspect ratios.

Prevent image distortion.

Preserve existing preview behavior.

## 11.3 Empty state

When there are zero AI meter photos:

Display the existing empty-state information in a polished, compact layout.

Use:
- Appropriate image icon.
- Clear empty-state text.
- Muted description if one already exists.
- Existing action buttons, if any.

Do not add new upload or AI processing functionality.

## 11.4 Existing AI results

If the application displays AI analysis results, improve their presentation using:
- Clean typography.
- Consistent spacing.
- Clear labels.
- Organized metadata.

Do not modify:
- AI prompts.
- AI models.
- Recognition logic.
- Meter readings.
- AI response parsing.
- Confidence calculations.
- Storage.

---

# 12. REDESIGN THE CONNECTED CABINETS TAB

The Connected Cabinets tab contains the interactive network topology visualization.

This section should receive significant visual improvement.

However, every graph behavior must remain unchanged.

## 12.1 Network topology container

Improve the existing graph section.

Use:
- Clean white canvas.
- Subtle border.
- Consistent border radius.
- More efficient spacing.
- Compact toolbar area.
- Clear separation between controls and graph.
- Responsive width.

Reduce unnecessary vertical whitespace above the graph.

Do not change the graph engine.

## 12.2 Existing graph controls

The current interface contains controls such as:
- Whole network.
- All types.
- Highlight code or name.
- Zoom controls.
- Expanded.
- Maximize.

Reorganize their visual layout.

Suggested desktop organization:

LEFT SIDE:
- Scope.
- Type filter.
- Search/highlight.

RIGHT SIDE:
- Existing zoom controls.
- Existing expanded control.
- Existing maximize control.

This is a layout recommendation only.

Do not change existing event handlers or interactions.

## 12.3 Toolbar spacing

Use:
- Consistent control heights.
- Balanced horizontal gaps.
- Clear input boundaries.
- Consistent border radius.
- Compact labels.
- Appropriate icons.

Avoid spreading controls across multiple rows when sufficient width is available.

On smaller screens, allow responsive wrapping.

## 12.4 Helper descriptions

The existing toolbar contains explanatory labels such as:
- Scope.
- Type filter.
- Find & highlight.
- Zoom (or scroll on the graph).
- Bigger or smaller canvas.
- Full screen (Esc exits).

Improve the visual treatment of these existing descriptions.

Use smaller, muted typography.

Keep descriptions positioned consistently.

Do not change the explanations in ways that misrepresent functionality.

## 12.5 Graph summary information

The current graph includes information similar to:

“4 in view (of 66) — centered on EL-001”

and

“flow: left → right”

Improve typography and spacing.

Make the visible-node count easy to scan.

Keep directional flow information readable but secondary.

Do not modify:
- Counting.
- Graph scope.
- Centered cabinet selection.
- Direction calculations.

## 12.6 Maximize control

Make the existing Maximize button visually consistent with other controls.

Keep its current placement logic and fullscreen functionality intact.

Do not change Escape handling.

Do not change fullscreen state management.

## 12.7 Zoom controls

Improve the appearance of:
- Zoom out.
- Current zoom percentage.
- Zoom in.

Use a compact grouped control.

Preserve existing zoom values and limits.

Do not introduce new zoom functionality.

---

# 13. IMPROVE THE NETWORK LEGEND

The current legend includes:

Cabinet types:
- TV cabinet.
- Grid feed.
- Electricity cabinet.

Operational indicators:
- Operational.
- Maintenance.
- Offline.
- Not functioning.

Connection indicators:
- Feed (animated).

## 13.1 Improve organization

Separate the legend visually into logical groups without modifying its meaning.

Make types and statuses easier to distinguish.

Use consistent icon sizing.

Use compact gaps.

Avoid a visually overcrowded legend.

## 13.2 Preserve existing colors and meanings

Do not change the application's existing semantic mappings without explicit approval.

You may improve contrast, spacing, typography, or icon presentation while keeping each meaning recognizable.

Do not alter which statuses appear.

## 13.3 Improve responsiveness

Allow the legend to wrap naturally.

Prevent overlap and clipping.

Keep all legend information accessible on mobile.

Do not remove or hide important legend items.

---

# 14. IMPROVE NETWORK NODE APPEARANCE

The graph currently displays cabinet nodes.

Improve their presentation without modifying network logic.

## 14.1 Node card styling

Use:
- Clean white backgrounds.
- Subtle borders.
- Consistent radius.
- Balanced internal padding.
- Clear typography.
- Compact status markers.
- Appropriate cabinet type icons.

## 14.2 Cabinet identifier

Make the cabinet code the primary text.

Use readable font weight.

Preserve all dynamic identifiers.

## 14.3 Secondary information

Use muted secondary text for existing location or metadata.

Do not add new fields.

Avoid clipping essential information.

## 14.4 Selected state

Improve visual clarity of the existing selected node.

Use:
- Primary-colored outline.
- Subtle shadow.
- Good contrast.

Preserve node selection logic.

## 14.5 Hover styling

Improve hover appearance through styling only.

Do not introduce new interactions.

## 14.6 Cabinet statuses

Improve status badge appearance while retaining existing meanings.

Do not modify operational state calculations.

## 14.7 Graph connections

Preserve:
- All connection endpoints.
- Edge relationships.
- Edge direction.
- Animated connections.
- Edge types.
- Graph layout calculations.
- Node coordinates.
- Existing edge interactions.

Only adjust purely decorative styling that can be safely changed without affecting behavior.

Do not change edge animation timing if it has functional significance.

---

# 15. RESPONSIVE DESIGN REQUIREMENTS

Improve the entire Main Cabinet Page across screen sizes.

## 15.1 Large desktop — 1440px and above

- Comfortable content width.
- Compact header.
- Two-column overview.
- Clean tab navigation.
- Wide active tab content.
- Well-organized network toolbar.
- Spacious but efficient graph canvas.

## 15.2 Desktop — 1024px to 1439px

- Maintain clear information hierarchy.
- Prevent unnecessarily narrow cards.
- Adjust column widths.
- Keep toolbar controls readable.
- Reduce excess padding.

## 15.3 Tablet — 768px to 1023px

- Stack or resize overview cards as needed.
- Allow toolbar controls to wrap.
- Preserve active tab readability.
- Prevent clipped buttons.
- Keep graph controls accessible.

## 15.4 Mobile — below 768px

- Single-column overview.
- Compact cabinet header.
- Clearly visible metrics.
- Full-width cabinet photo card.
- Accessible tab navigation.
- Responsive switch content.
- Responsive AI meter photos layout.
- Network controls that wrap without breaking.
- No horizontal page overflow.
- Appropriate touch target sizes.

Do not redesign graph gestures or alter touch event handling.

## 15.5 Verify actual responsiveness

Do not assume that setting media queries is enough.

Inspect the layout at:
- 1920px.
- 1440px.
- 1280px.
- 1024px.
- 768px.
- 390px.
- 375px.

Check all three main cabinet tabs.

---

# 16. TYPOGRAPHY SYSTEM

Improve typography consistency throughout the page.

Suggested scale:

Main cabinet title:
- 24px desktop.
- 20px mobile.
- Weight 600–700.

Section headings:
- 18–20px.
- Weight 600.

Card headings:
- 16–18px.
- Weight 600.

Normal content:
- 14–15px.

Secondary content:
- 12–13px.

Helper text:
- 12px.

Use existing project typography tokens when available.

Avoid mixing too many font sizes.

Use consistent line height.

Ensure identifiers and numeric values are easy to read.

---

# 17. SPACING AND ALIGNMENT SYSTEM

Use a consistent spacing scale.

Suggested values:
- 4px: tiny icon/text gap.
- 8px: compact component gap.
- 12px: related control spacing.
- 16px: standard padding.
- 20px: larger card padding.
- 24px: main section spacing.

Ensure:
- Headings align consistently.
- Cards share consistent padding.
- Buttons align properly.
- Tabs have consistent height.
- Inputs have consistent height.
- Icons align with text.
- No unnecessary nested whitespace.
- No visual jumps between different tab contents.

Keep sufficient breathing room without wasting screen space.

---

# 18. COLOR AND VISUAL CONSISTENCY

Preserve the application's existing visual identity.

Do not replace the entire color theme.

Use existing colors consistently.

Recommended neutral styling if the project does not already define tokens:

Page background:
#F8FAFC

Card background:
#FFFFFF

Primary text:
#111827

Secondary text:
#64748B

Border:
#E2E8F0

Primary accent:
#2563EB

Hover accent:
#1D4ED8

Operational:
#10B981

Maintenance:
#F59E0B

Offline:
#EF4444

These are visual suggestions only.

Existing operational status semantics take priority.

Avoid excessive accent color usage.

Use neutral surfaces for most of the page.

---

# 19. BUTTONS, INPUTS, AND CONTROLS

Improve the appearance of existing controls.

## Buttons

Use consistent:
- Heights.
- Padding.
- Border thickness.
- Font weight.
- Radius.
- Icon spacing.
- Focus outlines.

## Inputs

Use consistent:
- Height.
- Padding.
- Border color.
- Placeholder typography.
- Focus style.
- Text alignment.

## Dropdowns

Use consistent:
- Trigger appearance.
- Width.
- Icon alignment.
- Selected-value styling.
- Border and hover presentation.

## Status badges

Use consistent:
- Padding.
- Text size.
- Icon spacing.
- Radius.
- Contrast.

Do not change the underlying control components in ways that alter behavior.

---

# 20. EXISTING LOADING, EMPTY, AND ERROR STATES

Improve the visual appearance of states already implemented.

Examples:
- Missing cabinet photo.
- No switches.
- No AI meter photos.
- No connected cabinets.
- Graph loading.
- Existing error messages.

Use:
- Clear typography.
- Consistent icons.
- Compact presentation.
- Balanced padding.
- Readable secondary text.

Do not introduce new backend states or change error handling.

Do not replace real information with placeholder data.

---

# 21. ACCESSIBILITY AND READABILITY

Improve visual accessibility through safe presentation changes.

Ensure:
- Sufficient text contrast.
- Clearly visible existing focus indicators.
- Readable font sizes.
- Comfortable control spacing.
- No clipped text.
- Distinguishable active tabs.
- Clear selected nodes.
- Readable status labels.

Preserve existing keyboard and assistive-technology behavior.

Do not rewrite keyboard navigation logic as part of this UI-only task.

---

# 22. PERFORMANCE AND STABILITY

Avoid unnecessary changes.

Do not:
- Replace the graph library.
- Introduce large new dependencies.
- Rewrite shared state.
- Add unnecessary API calls.
- Modify caching.
- Change polling.
- Change graph calculations.
- Modify business logic.

Prefer CSS and presentational component changes.

Avoid expensive visual effects.

Do not introduce layout thrashing or excessive transitions.

Keep changes isolated to relevant page presentation code.

---

# 23. IMPLEMENTATION PLAN

Implement the redesign in the following order.

STEP 1:
Inspect the current Main Cabinet Page and its associated components.

STEP 2:
Identify the existing CSS architecture and shared design system.

STEP 3:
Improve the main page container, spacing, and alignment.

STEP 4:
Improve the cabinet header.

STEP 5:
Redesign the location information card.

STEP 6:
Improve the switch and client metrics presentation.

STEP 7:
Redesign the cabinet photo card.

STEP 8:
Improve the main navigation tabs.

STEP 9:
Improve the Switches tab presentation.

STEP 10:
Improve the AI Meter Photos tab presentation.

STEP 11:
Improve the Connected Cabinets tab container.

STEP 12:
Reorganize the existing network toolbar visually.

STEP 13:
Improve the network legend.

STEP 14:
Improve existing network node styling.

STEP 15:
Improve responsive layouts for all tabs.

STEP 16:
Improve typography, alignment, and consistency.

STEP 17:
Improve existing empty, loading, and error-state appearance.

STEP 18:
Inspect for visual inconsistencies.

STEP 19:
Run existing tests and checks.

STEP 20:
Verify that application behavior remains unchanged.

Do not stop after producing a plan.

Implement the changes directly.

---

# 24. STRICT REGRESSION PREVENTION

Before editing, inspect and document existing behavior for:

- Cabinet page navigation.
- Cabinet data loading.
- GPS display.
- Switch counts.
- Client counts.
- Cabinet photo upload.
- Switches tab.
- AI meter photos tab.
- Connected cabinets tab.
- Switch actions.
- Photo preview actions.
- Search.
- Filters.
- Graph zoom.
- Graph panning.
- Graph expanded mode.
- Graph fullscreen.
- Node selection.
- Network animations.
- Existing modal interactions.
- Existing permission restrictions.

After editing, verify those behaviors still work.

If there are preexisting automated tests, run them.

Do not change logic to make tests pass if doing so would alter behavior.

If available, compare before-and-after screenshots for the same page states.

Keep the implementation limited to UI improvements.

---

# 25. VISUAL QUALITY CHECKLIST

The redesign is successful only if:

- The page looks clearly more modern.
- The page feels more professional.
- Unnecessary whitespace is reduced.
- Cabinet information is easier to scan.
- The cabinet photo area is better balanced.
- Existing tabs are visually clearer.
- The Switches tab looks polished.
- The AI Meter Photos tab looks polished.
- The Connected Cabinets tab looks polished.
- The network toolbar looks organized.
- Network nodes look cleaner.
- The legend is easier to understand.
- Card styles are consistent.
- Button sizes are consistent.
- Typography is consistent.
- Alignment is improved.
- Desktop layouts look balanced.
- Mobile layouts are usable.
- No functionality is lost.
- No behavioral changes are introduced.
- No backend changes are made.

---

# 26. FINAL CODEX EXECUTION RULES

1. Work directly within the existing project.
2. Preserve all current functionality.
3. Use existing component libraries.
4. Prefer CSS and presentational changes.
5. Do not introduce new features.
6. Do not add mock functionality.
7. Do not create fake cabinet data.
8. Do not change any business logic.
9. Do not modify any database or backend files.
10. Do not change graph algorithms.
11. Do not change tab behavior.
12. Do not change existing routes.
13. Do not remove functional controls.
14. Do not modify API requests or responses.
15. Avoid unrelated refactoring.
16. Preserve existing data accuracy.
17. Keep changes maintainable.
18. Verify each major section visually.
19. Test existing functionality.
20. Finish the implementation rather than returning only recommendations.

If a requested styling change conflicts with any existing functionality, preserving functionality takes priority.

---

# 27. FINAL REPORT

After completing the implementation, provide:

### A. Summary

Explain what was visually improved.

### B. Files changed

List modified files and their purpose.

### C. Component changes

Explain which existing components were visually updated.

### D. Behavior preservation

Confirm which existing functionality was verified.

### E. Tests

List tests and checks that actually ran, with their results.

### F. Remaining limitations

Report any unverified behavior or incomplete UI changes.

### G. Screenshots

If browser or screenshot tooling is available, provide before-and-after screenshots at desktop and mobile widths.

Do not claim that functionality was verified unless it was actually tested.

---

# 28. FINAL OBJECTIVE

Deliver a significantly improved Main Cabinet Details Page that feels like a premium, professional infrastructure management dashboard.

It should be:

- Cleaner.
- More organized.
- More compact.
- More readable.
- More responsive.
- More visually consistent.
- Easier to scan.
- More professional.

At the same time, it must preserve:

**100% of existing features, business logic, data flow, network relationships, graph interactions, navigation, and application behavior.**

The goal is a substantial visual upgrade, not a functional redesign.

Proceed with implementation now.