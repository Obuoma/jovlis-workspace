# Design system

Code: `virtual-workplace/src/styles/tokens.css`, `app.css`, `src/design-system/**`. To see it, open the in-app gallery (`#/design-system`, or "Open design system gallery" in Ctrl/Cmd+K).

## Foundations
- **Themes**
  - Light, Dark and System default.
  - The choice is stored per student (`lab.user_preferences`, cached in localStorage).
  - It is applied before first paint, so there is no flash on load.
  - Switching theme changes one `data-theme` attribute. It does not reload the page or lose work.
- **Colour tokens**
  - bg, sidebar, surface, surface-2, elevated, hover, border, text, text-2, muted, brand (#B5FA48), accent, success, warning, danger and info.
  - Each token has light and dark values.
  - Brand green is a fill colour only. Text on light surfaces uses `--brand-text`.
- **Workspace accents**
  - VA #38BDF8, Sales #B5FA48, DM #A78BFA, CRM #2DD4BF, AI #FBBF24.
  - Each accent has a darker text variant that passes AA on light surfaces.
- **Type**
  - Inter for UI.
  - Plus Jakarta Sans for headings.
  - JetBrains Mono for code, emails and ids.
  - Fonts are self-hosted through fontsource. No external font CDN is used.
- **Shell sizes**
  - Sidebar: 232 px expanded, 64 px collapsed.
  - Top bar: 56 px.
  - Right panel: 300–340 px. The student can resize it, and the width is clamped to that range.

## Components
Button (primary, secondary, ghost, danger, disabled, loading), Card, Badge (6 tones), Progress, Metric, EmptyState, Kbd, Skeleton, ErrorNotice (with retry), LockNotice (shows the server's reason and links to the required lesson), command palette and context panel.

## States
Every data view has loading (skeleton), empty, error (retry), locked (server reason) and ready states. Free practice is labelled differently from guided practice. Test-fixture curriculum is shown with a visible "development data" note.

## Accessibility (WCAG 2.2 AA target)
- A skip link and landmarks (nav, header, main, aside).
- `aria-current` on navigation.
- Radio groups for the theme and mode switches.
- Labelled form fields with help text.
- A table caption.
- Visible focus rings.
- `prefers-reduced-motion` and the low-bandwidth option both turn animation off.
- Contrast checks for the tokens are recorded in the plan doc.

Not yet done: an automated axe audit, screen-reader passes, and 200% zoom checks.

## Logo
The sidebar shows a placeholder until the **official JOVLIS logo files** (light and dark) are provided. The logo will be used unchanged.

## Not yet done
The dashboard reference images mentioned in the brief were never received, so the layout follows the written spec only.
