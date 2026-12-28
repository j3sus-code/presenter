# Design system

**Idea:** the operator sits in a dark booth and must know one thing at a glance: what is on the screen. So the chrome has no colour. Colour always means state, using the broadcast tally convention.

| Token | Value | Use |
|---|---|---|
| `--color-booth` | `#111315` | app background |
| `--color-panel` | `#191c1f` | panels |
| `--color-raised` | `#23272b` | controls, cards |
| `--color-hover` | `#2d3237` | hover |
| `--color-line` | `#343a40` | dividers |
| `--color-ink` | `#eceae4` | text; also the fill of the one primary button in a view |
| `--color-muted` | `#a2a8ae` | secondary text (≥4.5:1 on panel and raised) |
| `--color-live` | `#e5483b` | **on air only**: live slide border, Go Live, ON AIR badge. Never for delete or errors |
| `--color-next` | `#4fb477` | armed: the previewed/next slide |
| `--color-warn` | `#e0a63a` | output covered (black/logo/clear), missing item, destructive confirmation |
| `--color-focus` | `#8ab4f8` | keyboard focus ring |

Song section chips use muted hues (verse blue, chorus violet, bridge teal, others grey) always with their text label.

- **Type:** IBM Plex Sans Variable (bundled; covers Cyrillic). 13px base, 12px minimum, 15/18/22 for headings. Tabular figures for times and counts. Sentence case; no all-caps labels.
- **Shape:** 4px radius controls, 6px panels. Panels are separated by 1px lines, not floating cards with shadows.
- **Targets:** ≥28px in editing areas, ≥44px high in the bottom live bar.
- **State is never colour alone:** live also says "On air", covered says "Black screen", etc.
- **Copy:** name the thing and the action ("Delete song", "Send to screen"). Errors say what happened and what to do. Empty states offer the next action.
- **Motion:** 120 ms on hover/panels, honours `prefers-reduced-motion`. No motion in the live bar.
- **Components:** shadcn/ui pattern — Radix primitives + `cva`, owned in `src/renderer/operator/components/ui`.
