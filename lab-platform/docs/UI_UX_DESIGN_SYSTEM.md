# UI/UX design system

Code: `virtual-workplace/src/styles/tokens.css`, `app.css`, `src/design-system/**`. To see it, open the in-app gallery (`#/design-system`, or "Open design system gallery" in Ctrl/Cmd+K).

## Foundations
- **Themes**
  - Light, Dark and System default.
  - The choice is stored per student (`lab.user_preferences`, cached in localStorage).
  - It is applied before first paint, so there is no flash on load.
  - Switching theme changes one `data-theme` attribute. It does not reload the page or lose work.
- **Colour tokens**
  - bg, sidebar, surface, surface-2, elevated, hover, border, text, text-2, muted, brand, gold, brand-green, navy, accent, success, warning, danger and info.
  - Each token has light and dark values.
- **Official brand palette** (directive section 15, applied 11 Dec 2026)

  | Token | Colour | Use | Contrast checked |
  |---|---|---|---|
  | Midnight Navy | #081426 | dark sidebar, text, ink on gold/green | 17.6:1 with Porcelain |
  | Obsidian | #090E17 | dark background | |
  | Royal Blue (`--brand`) | #0054C7 | primary buttons, active nav, links on light | white on blue 6.79:1; blue on Porcelain 6.49:1 |
  | Signature Gold (`--gold`) | #FFC400 | achievements, issued credentials | navy on gold 11.55:1 |
  | Brand Green (`--brand-green`) | #39D000 | completion, community (fill only on light) | navy on green 8.96:1; green on white only 2.06:1 |
  | Porcelain | #F8FAFC | light background | |
  | Slate | #182536 | dark surface-2 | |
  | Secondary text | #94A3B8 | dark secondary text | 6.04:1 on Slate |

  Accessibility-derived shades, used only where the brand colour fails AA as text: `--brand-text` #5B9BFF in
  dark mode (Royal Blue on Obsidian is 2.85:1), `--gold-text` #7A5600 and `--green-text` #2F7D00 on light
  surfaces. These are not new brand colours.
- **Logo.** The official logo (blue and gold emblem, gold star, open book, green school name) is used unaltered
  and is never redrawn. The master files have not been supplied, so the shell shows a labelled placeholder.
- **Workspace accents**
  - VA #38BDF8, Sales #B5FA48, DM #A78BFA, CRM #2DD4BF, AI #FBBF24 (unchanged by the brand palette).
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

## New pages (11 Dec 2026)

- **Certificates & Badges** (`#/certificates`): grouped by kind, server status only; "Issued" in gold only after confirmation; development fixtures labelled.
- **Community** (`#/community`): groups and membership state from the server, link to the GHL client portal.
- **Integration overview** (`#/admin/integrations`, via Ctrl/Cmd+K): outbox, dead letters, verification queue; refused by the server for non-admins.
