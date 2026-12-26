# Design: how it should look

The approved design is `docs/redesign/prototype.html`, ported as described in `docs/redesign/PLAN.md`.
The live values are in `src/site/site.css`; use its variables, not new numbers.

## Three looks, kept apart

- **The main site** (`src/site/`, scoped under `.rc-site`): everything except `/blog` and `/hall`.
- **`/blog`**: the older terminal window (`src/App.css`), with a 3D node graph behind it.
- **`/hall`**: stylised, hand-painted 3D. Its rules are in the `/hall` sections of `CLAUDE.md`.

**Decision (Randy, 26 Dec 2026):** `/blog` and `/hall` stay as they are. Do not restyle them, and do not
compress their models or audio.

## Main site

- **Type:** Bricolage Grotesque for headings, Inter for body, JetBrains Mono for labels and metadata.
- **Colour:** light and dark token sets on `:root`; follows the system until the visitor uses the switch
  (remembered in the browser). One accent (blue-violet), green for live, amber for warnings.
- **Proportion:** golden ratio. A main-and-side page split is 1.618 : 1, with the wider column first (hero,
  work header, contact) or second (case header, About, section headings). Equal columns are used where the
  items are peers (hero facts, pillars, card grids), and list rows have fixed side columns. Spacing steps are
  `--s1` to `--s8` (5, 8, 13, 21, 34, 55, 89, 144 px).
- **Surfaces:** no flat grounds. Dot grid on the hero, blueprint grid in "project mode" (Work and case
  studies, which also get the breadcrumb bar), dot grid or grain on role-fit panes. One treatment each.
- **Motion:** short, ease-out to enter (`--ease-out`), ease-in-out to move (`--ease-io`), scale 0.97 on press.
  Under "reduce motion" the main site has no animation or transition, and the state still changes.
- **Sizes:** must work on a phone (390 px wide) without sideways scrolling, and on desktop. Layouts
  collapse to one column at 960 px. Role fit uses tabs on a phone.
- **Accessibility:** semantic elements, visible focus rings, keyboard use of the palette with focus
  returned on close, `aria-current` in the navigation.
- **Pictures:** WebP. A screenshot is captioned "Screenshot"; a generated picture "Illustration" and is
  never passed off as a screenshot.

## Checking a visual change

Run `npm run verify` and look at the pictures in `.verify/shots/`, desktop and phone.
