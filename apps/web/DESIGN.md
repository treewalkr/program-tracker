---
name: Program Tracker
description: A trainer's operating system for periodized strength programming, built in GitHub's Primer grammar — training data reviewed like code.
colors:
  canvas-white: "#ffffff"
  well-gray: "#f6f8fa"
  well-gray-deep: "#eef1f4"
  well-gray-active: "#e0e5ea"
  ink: "#1f2328"
  ink-muted: "#59636e"
  ink-faint: "#666e78"
  hairline: "#d0d7de"
  hairline-soft: "#d8dee4"
  hairline-strong: "#afb8c1"
  inverted-ink: "#24292f"
  avatar-gray: "#dde4ea"
  chip-gray: "rgba(175, 184, 193, 0.2)"
  action-green: "#1f883d"
  action-green-hover: "#1a7f37"
  commit-green: "#1a7f37"
  commit-green-bg: "#dafbe1"
  commit-green-line: "#aceebb"
  link-blue: "#0969da"
  link-blue-hover: "#0860c4"
  focus-blue: "rgba(9, 105, 218, 0.45)"
  today-blue-bg: "#ddf4ff"
  danger-red: "#cf222e"
  danger-red-bg: "#ffebe9"
  danger-red-line: "#ffcecb"
  danger-red-fill: "#ffcecb"
  danger-red-ink: "#a40e26"
  attention-amber: "#9a6700"
  attention-amber-bg: "#fff8c5"
  attention-amber-line: "#d4a72c66"
  tab-underline: "#fd8c73"
  done-1: "#aceebb"
  done-2: "#4ac26b"
  done-3: "#2da44e"
  done-4: "#116329"
typography:
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.2
  micro:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
  micro-sm:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.4
  mono:
    fontFamily: "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1
    fontFeature: "tnum"
rounded:
  xs: "2px"
  sm: "4px"
  md: "6px"
  lg: "8px"
  pill: "99px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "32px"
components:
  button:
    backgroundColor: "{colors.well-gray}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "5px 16px"
  button-hover:
    backgroundColor: "{colors.well-gray-deep}"
  button-primary:
    backgroundColor: "{colors.action-green}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "5px 16px"
  button-primary-hover:
    backgroundColor: "{colors.action-green-hover}"
  button-danger:
    backgroundColor: "{colors.well-gray}"
    textColor: "{colors.danger-red}"
    rounded: "{rounded.md}"
    padding: "5px 16px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "5px 16px"
  input:
    backgroundColor: "{colors.well-gray}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "5px 12px"
  input-cell:
    backgroundColor: "{colors.canvas-white}"
    textColor: "{colors.ink}"
    typography: "{typography.mono}"
    rounded: "{rounded.sm}"
    padding: "0 4px"
    height: "28px"
  panel:
    backgroundColor: "{colors.canvas-white}"
    rounded: "{rounded.md}"
    padding: "16px"
  panel-head:
    backgroundColor: "{colors.well-gray}"
    rounded: "{rounded.md}"
    padding: "10px 16px"
  pill-good:
    backgroundColor: "{colors.commit-green-bg}"
    textColor: "{colors.commit-green}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  pill-warn:
    backgroundColor: "{colors.attention-amber-bg}"
    textColor: "{colors.attention-amber}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  pill-bad:
    backgroundColor: "{colors.danger-red-bg}"
    textColor: "{colors.danger-red}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  pill-neutral:
    backgroundColor: "{colors.well-gray}"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  counter:
    backgroundColor: "{colors.canvas-white}"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  set-chip:
    backgroundColor: "{colors.chip-gray}"
    textColor: "{colors.ink}"
    typography: "{typography.mono}"
    rounded: "{rounded.md}"
    padding: "2px 7px"
  week-cell-done:
    backgroundColor: "{colors.commit-green-bg}"
    textColor: "{colors.commit-green}"
    rounded: "{rounded.sm}"
  week-cell-missed:
    backgroundColor: "{colors.danger-red-fill}"
    textColor: "{colors.danger-red-ink}"
    rounded: "{rounded.sm}"
  tab-active:
    textColor: "{colors.ink}"
---

# Design System: Program Tracker

## Overview

**Creative North Star: "The Coach's Code Review"**

Training data gets the seriousness of engineering tooling. The trainer's loop — scan the week, read signals with cited evidence, approve an AI-drafted block — is staged exactly like reviewing a pull request: a contributions-style grid shows activity, a Needs-review queue lists signals with lamp dots and evidence lines, a decision band (changes since the last version as +/−/~ lines, automated checks, and the version history) presents the draft as a diff, and a single green button merges it as a draft. The voice is quiet, dense, credible, and free of decoration; nothing on screen is ornament, everything is evidence or an action.

The visual world is GitHub's Primer, user-pinned on 2026-10-02 from an eight-direction prototype field (`prototypes/direction-g.html` is the spec): white canvas over gray wells, hairline-bordered boxes with counters, code-span set chips, soft-tinted labels, orange-underline tabs, and a contributions-green data ramp — recognizable as this product even with all content removed. The system font stack (system UI sans + `ui-monospace`) is the committed typographic identity, not a placeholder; light is the default; an opt-in dark theme (System / Light / Dark in the sidebar account menu and on Settings, `$lib/theme.svelte.ts`) mirrors Primer's dark default token-for-token on `:root[data-theme="dark"]` and still refuses the dark-neon athletic-app default.

Density is the aesthetic: a 14px base, 5px control padding, tabular mono figures right-aligned in bordered sheet tables. Color speaks only in two registers — soft tints for status, one GitHub green for the action that advances the review flow.

**Key Characteristics:**
- White canvas over gray wells; boxes sit on 1px hairlines, never on shadows
- One green action per screen state — primary buttons reserve themselves for review-flow verbs (Generate draft, Approve as draft program, Save)
- Every figure renders `ui-monospace` with tabular numerals; every panel head cites its evidence with a count pill
- Status is ink-on-tint (Primer Labels); logged intensity uses the 4-step contributions ramp
- Primer widgets repurposed for training review: orange-underline tabs, lamp-dot signal rows, code-span set chips
- Flat and light-only; the only shadows are the button lip, the blue focus halo, and one overlay shadow for surfaces that float over content

## Colors

A neutral Primer canvas (white, wells, hairlines) where color arrives only as function: green for action and success, blue for links and the present moment, red for danger, amber for attention — each always as ink paired with its soft tint.

### Primary
- **Action Green** (#1f883d): The primary button — the review-flow verb ("Approve as draft program", "Generate draft", "Save profile"). Darkens to Action Green Hover (#1a7f37) on hover. Also the lamp green, the sidebar live-data dot, and the generation-meta dot.
- **Commit Green** (#1a7f37): Success and delta-up text ink (approved flash note, `+12%` deltas, done step dots) and the easy RPE tier outside set chips. Paired with **Commit Green Tint** (#dafbe1) and **Commit Green Edge** (#aceebb) for the good pill and approval flash.

### Secondary
- **Link Blue** (#0969da): Links, snooze, the "changed" diff ink, the transition directive chip, and injected periodization context. Darkens to Link Blue Hover (#0860c4).
- **Focus Blue** (rgba(9, 105, 218, 0.45)): The global `:focus-visible` outline (2px, offset −1px). Input focus adds a 3px halo at 15% alpha of the same hue.
- **Pulse Blue Tint** (#ddf4ff): The current week — today's cell and the current pulse row — a highlight, not a status. At 45% (`color-mix` with transparent) it bands today's column of the week grid from header to last row.

### Tertiary
- **Danger Red** (#cf222e): Destructive actions, rejected/failed states, delta-down, missed sessions, maximal RPE outside set chips. Tint Danger Red Tint (#ffebe9) + Edge Danger Red Edge (#ffcecb) for the bad pill and the reject flash. Missed week cells and squares take the heavier **Danger Red Fill** (`--bad-fill`, #ffcecb; 30–35% red on dark) with **Danger Red Ink** (`--bad-ink`, #a40e26) — palette-aware tokens so the loudest cell keeps ≥5.5:1 text in every theme.
- **Attention Amber** (#9a6700): Paused/warn ink and the hard RPE tier (7–8) outside set chips (set chips use the neutral scale under Components). Tint Attention Amber Tint (#fff8c5) + Edge (#d4a72c66) for the demo banner, limitations panel and not-logged-yet week cells (amber body ink #4d3800 on the tint; Amber is their history-square edge). The dimmed-dark palette lifts Amber to #d29922 so amber Labels keep 4.5:1 on their tint; likewise it lifts Link Blue to #62adfa (from #539bf5; due-today cell text 3.98 → 4.79:1 on its tint over the today band) and Danger Red to #f77a71 (from #f47067; the red counter Label 4.47 → 4.84:1), and sets `--done-ink` to #6bc46d (its `--good` reads 4.0:1 on the done tint over the today band).
- **Tab Coral** (#fd8c73): The 2px active-tab underline — the system's only warm flourish, straight from Primer's UnderlineNav.
- **Contributions Ramp** (done-1 #aceebb → done-4 #116329): Logged intensity. The overall volume heat strip walks the full 4 steps; the overview's history squares walk all four steps by the intensity rule (see Contributions Week Grid). This week's done cells do **not** use the ramp: they take Commit Green Tint + Edge with `--done-ink` text (Primer success-subtle), so finished work stays quiet and the exceptions lead; missed cells are Danger Red Fill (a real data state, not prototype furniture).

### Neutral
- **Canvas White** (#ffffff): Page background and every panel surface.
- **Well Gray** (#f6f8fa): Wells — sidebar, panel headers, inputs, selects, default buttons, "next" cells, code-ish `pre` blocks.
- **Well Gray Deep** (#eef1f4): The hover layer (default button, nav item) and the skeleton shimmer base.
- **Well Gray Active** (#e0e5ea): The selected nav item.
- **Ink** (#1f2328): Primary text. **Muted Ink** (#59636e): secondary text, placeholders, labels. **Faint Ink** (#666e78): tertiary metadata and planned-only rows.
- **Hairline Gray** (#d0d7de): Primary 1px borders. **Hairline Gray Soft** (#d8dee4): row separators. **Hairline Gray Strong** (#afb8c1): hover borders and pending step dots.
- **Inverted Ink** (#24292f): Inverted fills — the "PT" brand mark and selected toggle chips (template chips, exercise filters) and picked training-week cells.
- **Avatar Gray** (#dde4ea): Initials avatar background.
- **Chip Gray** (rgba(175, 184, 193, 0.2)): The code-span background of set chips.

### Named Rules
**The Ink-on-Tint Rule.** Status is colored ink on its soft tint (good on Commit Green Tint, bad on Danger Red Tint) — never a large saturated fill. The only saturated fills in the system are the green primary button and the logged history squares; the missed week cell is the one heavier tint.

### Themes
Mode (System / Light / Dark) and theme are separate picks. Each mode has its own theme, chosen on Settings › Appearance and kept per browser (`pt.theme.light` / `pt.theme.dark`); the account menu switches mode only. The resolved mode stays on `<html data-theme>`; the theme lands on `<html data-palette>`, and `app.css` holds one `:root[data-palette="…"]` block per variant that overrides only the tokens it changes, placed after the dark block so it wins.
- **Light:** Light (default), High contrast (`light-hc`, near-black ink, firm hairlines, deeper signal hues), Colourblind (`light-cb`), Paper (`paper`, cream canvas, sepia ink, ink-blue links, forest action green — our own).
- **Dark:** Dark (default), Dimmed (`dark-dimmed`, Primer's slate gray), High contrast (`dark-hc`, true-black canvas, white ink), Colourblind (`dark-cb`).
- **The Colourblind Rule.** Colourblind themes never lean on red vs green: `--good*`, `--green-btn*` and `--rpe-low` become blue, `--bad*` and `--rpe-high` become orange, and the done ramp turns into a blue ramp that keeps its order (darker on light, brighter on dark, means more done).
- **Contrast floor.** In every theme, ink, muted and faint text clear 4.5:1 on the canvas, and the high-contrast themes clear 7:1 for ink. Primary buttons keep white text at 4.5:1 or better, so `--green-btn` stays dark enough in every theme.

## Typography

**Display Font:** none — the system UI stack at 20px semibold is the largest voice the app has.
**Body Font:** system UI stack — `-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif`.
**Label/Mono Font:** `ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace` with tabular numerals for every figure.

**Character:** An engineering-tool voice: one workhorse sans at a 14px base doing everything from headings to buttons, with mono reserved for data. Hierarchy comes from weight and size steps within a single family, never from a second typeface.

### Hierarchy
- **Headline** (600, 20px, 1.25, −0.01em): The page title ("This week", "Draft — next block").
- **Title** (600, 16px / 14px, 1.3): `h2` section titles and panel-head titles (panel heads run 14px).
- **Body** (400, 14px, 1.5): All prose, table cells, buttons, nav. Forms and settings stacks cap at `--measure-form` (720px).
- **Label** (500, 12px, 1.2): Pills, counters, directive chips, when-chips, set-chip sub-labels, sidebar nav group labels (sentence case, Muted Ink).
- **Mono figures** (500, 12px, tabular-nums): Set chips, deltas, `.num` stats (`.num.big` 20px/600), table `.r` columns, the merged-instructions `pre`. Week-cell tags run 10px/500 uppercase mono with 0.02em tracking above a 844px container (the build spec's size — at 11px "STRENGTH A" outgrew a 64–76px cell), and 11px/500 sentence-case UI type below that (container ≤844px, where uppercase mono would stack "STRENGTH / A" over the state word).
- **Micro metadata** (400, 13px `micro` / 11px `micro-sm`): Evidence lines, the week grid's idle line and panel prose at 13px muted; day numbers, client meta, week-cell state words, legend text and inline reason Labels (11px Label variant) at 11px.

### Named Rules
**The Tabular Figure Rule.** Any number that gets compared across a row, column, or week renders in `ui-monospace` with `font-variant-numeric: tabular-nums` (right-aligned in sheet tables). Counts inside pills are the one exception — they are labels, not figures.
**The System-Stack Rule.** The system stacks are the committed identity, pinned with the Primer direction. Never load a webfont or add a display typeface; hierarchy is weight and size within the system stack only.

## Layout

A two-column shell: a 236px **well sidebar** (Well Gray, hairline right border, sticky full-height) and a main column anchored to the sidebar (never centered — centering opened a dead strip between nav and content on wide screens), capped at `--page-max` 1280px, padded 28px/40px/64px with a `min-width: 0` guard so grid children shrink instead of blowing the page sideways. The sidebar is a flat, flush-left column (classic, never a floating card) padded 8px, with three bands: header, a nav that scrolls on its own, and a pinned foot. The header is a switcher-style brand row: one 48px link (8px radius, hover Well Gray Deep) holding the 32px rounded-square inverted-ink "PT" mark (8px radius), "Program Tracker" at 600 14px over a 12px muted "Trainer workspace". The collapse toggle lives outside the sidebar, on the page's first line: a 28px ghost icon button and a 16px hairline divider set inline before the title (or the crumbs, which the title block then clears), as in shadcn's inset header; panels below keep the column's left edge. On phone gym-floor routes the corner menu button replaces it. Nav groups sit 16px apart under sentence-case 500 12px Muted Ink labels in 32px rows; items are 32px rows, 6px radius, 8px gap, 14px text with 16px `Icon` stroke glyphs (one distinct icon per destination, never shared), hover Well Gray Deep, active Well Gray Active + 500 weight + ink icon, and a right-aligned mono count pill. Rows sit 8px in from the edge with 12px inner padding, so icons land at x=20 — where the rail centres them. The foot holds the utility links (Feedback, Settings) apart from the daily work, then the **account menu** trigger: a 48px row with the 32px rounded-square avatar (data-mode dot on its corner — green live, amber demo — so it survives the rail), the name at 600 14px over the muted email (plus the blue What's-new dot — on the rail it rides the avatar's top corner), and a chevrons-up-down glyph. It opens a 256px menu (white, hairline border, 8px radius, overlay shadow, `role="menu"`): the name and email, What's new with the version, a three-icon System / Light / Dark theme switch, and Sign out — beside the sidebar, bottom edges aligned (upward when the screen is too narrow); arrow keys move through it, Escape and outside clicks close it and focus returns to the trigger. With auth off the foot shows just the data-mode dot and build. Collapsing: the title-line toggle, a 12px edge rail straddling the sidebar's border (hover draws a 2px Strong Hairline, `ew-resize` cursor; wide screens only), or ⌘B / Ctrl+B (ignored while typing in a field). Wide screens remember the rail; narrow ones open the full menu over the page. On the rail, every item, the brand and the account trigger get an ink tooltip to the right on hover and keyboard focus (Feedback adds its unread count).

Pages open with a page-head (title + `.sub` context line, actions right, wrapping), then panels in grids: Overview runs the full-width Training week panel over a 1.4fr/1fr grid; client detail runs `minmax(0,1fr)` + 300px; the draft review's decision band runs 1.15fr/1fr/1fr and its session rows `minmax(0,1fr)` + 300px; the chat page runs `minmax(0,1fr)` + `minmax(380px, 0.95fr)`. Grid tracks that hold prose use `minmax(0,·)`. Widths come from tokens only: `--page-max` (1280px) for the column and `--measure-form` (720px) for single-column forms and settings panels (Settings, client Settings tab, generate setup steps). A form that sits above a full-width table spans the column too and pairs its sections into two columns at ≥1360px, so panel edges line up. Crumbs sit on their own line above the page title. The rhythm is 4/8/16: chip gaps 4, control gaps 8, panel grids and panel-body padding 16; panel heads sit at 10px/16px; tabs at 16px top / 18px bottom; page-head margin 22px. Wide tables scroll horizontally inside `overflow-x: auto` wrappers.

Breakpoints: **860px** collapses the sidebar to a 56px icon rail (labels, counts, account text hidden; centered icons; the toggle opens it as an overlay). The rail keeps the open menu's vertical rhythm — 48px brand and account rows, 16px group gaps, and each group label's 32px slot holding a centred 16px Strong Hairline divider in place of the faded text — so icons never move up or down on toggle, only the labels slide; **1060px** stacks the Overview columns; **900px** stacks the client two-column and stretches head-actions full width; **1000px** stacks the draft review's band and session rows; **980px** stacks the chat page, with the draft pane collapsing above the conversation; **700px** moves draft-review actions into the fixed bottom bar; **520px** wraps signal action buttons to their own row. Demo mode injects an amber banner note above the page.

## Elevation & Depth

Flat, and deliberately so. Depth is conveyed by tonal layering — white panels on white canvas separated by hairlines, wells (`#f6f8fa`) recessed one step for headers, inputs, buttons, and the sidebar — not by shadows or overlap. Panels never float; only true overlays (a popover, a sticky save bar, the phone approve bar, the collapsed draft pane on narrow screens) do, and they take the overlay shadow.

### Shadow Vocabulary
- **Button lip** (`box-shadow: 0 1px 0 rgba(31, 35, 40, 0.04)`): The system's only elevation, a 1px lip under every button; removed on `:active` so the press feels physical.
- **Focus halo** (`box-shadow: 0 0 0 3px rgba(9, 105, 218, 0.15)`): Appears on input focus alongside a Link Blue border switch from well to white background; also marks a panel in edit mode (the block plan while editing) and a focused composer box.
- **Overlay** (`--shadow-overlay: 0 8px 24px rgba(140, 149, 159, 0.2)`, and `--shadow-overlay-up` with the y-offset flipped for bars pinned to the bottom edge): Primer's overlay shadow, for surfaces that sit on top of scrolling content — the model-settings popover, the shared sticky save bar (program page, client Settings), the phone approve bar, the collapsed draft pane.
- **Inset rings** (`inset 0 -2px 0` tab underline, `inset 0 0 0 1px` selected block-plan tile): borders drawn with box-shadow so they don't shift layout. They are borders, not elevation.
- **Shimmer** (narrow `#eef1f4 → #f6f8fa → #eef1f4` band, `200vw` wide and pinned to the viewport with `background-attachment: fixed`, 1.6s infinite linear; bars fade in after 140ms): Loading skeletons; the sole animation besides 120ms button background transitions. Because the gradient is viewport-pinned, one light pass crosses the whole layout instead of each bar flickering on its own, and loads under 140ms never flash gray.

**The Skeleton Rule.** A loading state mirrors the loaded layout: static chrome stays real (page titles that don't come from data, panel heads via `SkeletonPanel title`), and only data shimmers — `SkeletonRows` for Box lists, `SkeletonHead` for data-driven page heads, `WeekGridSkeleton` for the overview grid, a block only for charts and free-form bodies. Never a single gray slab standing in for a whole page.

### Named Rules
**The Hairline Rule.** Surfaces are separated by 1px hairlines (2px for table headers and the today cell) and layered by well tint, never by shadow. No panel or in-flow container may add an elevation shadow. The budget is the button lip, the focus halo, and the overlay token — and the overlay token only goes on a surface that actually floats over content. Never write a raw shadow value; use the tokens.

## Shapes

A bordered, quietly rounded form language. Default radius 6px on every control and container (buttons, inputs, panels, set chips, notes, `pre` blocks); fully-round 99px pills for every chip-like token (labels, counters, when-chips, directive chips, lamps, avatars, scrollbars); 8px for the sidebar's identity squares (the 32px "PT" mark and account avatar, the brand row) and the floating account menu; 4px only inside data grids and small focus outlines (week cells and their legend swatches, overall volume heat squares, the row-link focus ring); 2px only on the 10px history squares and the tooltip's 8px status dots. Everything gets a 1px border — transparent-background variants (ghost buttons) switch to dashed rather than going naked. Underlines act as shape: the 2px Tab Coral tab underline, the 2px Link Blue today-cell border, the 2px Hairline Gray Soft table header rule, and `text-underline-offset: 3px` on row links.

### Named Rules
**The Fixed Radii Rule.** Four radii exist — 6px containers/controls, 99px pills, 4px inner data cells, 2px for marks under 10px (history squares, tooltip dots) — and no others. No new corner value enters the system.

## Components

### Buttons
- **Shape:** softly rounded (6px), 32px tall like inputs and selects (5px/16px padding, 14px/500, 7px icon gap; `.small` 28px, 3px/12px at 12px) — Primer's medium and small sizes
- **Default:** a "secondary" Primer button — Well Gray on Ink with a translucent hairline border and the 1px lip; hover deepens the well
- **Primary:** Action Green with white text, reserved for the review-flow verb; hover darkens one step
- **Danger:** Well Gray body with Danger Red text; hover fills Danger Red Tint and borders its edge
- **Ghost:** transparent, borderless; hover washes Well Gray Deep — used for tertiary links-in-button-form ("Open client")
- **Focus:** global 2px Focus Blue inset outline; icons are 14px inline stroke SVGs (1.7 stroke) colored by `currentColor`

### Chips
- **Status pill (Primer Label):** 99px, 12px/500 ink-on-tint (`good`/`warn`/`bad`/`neutral`) with a matching tint edge; the StatusPill component maps every domain state onto these four
- **Counter:** a white pill with hairline border and Muted Ink text sitting beside a heading to cite its evidence ("9 of 12 logged"). An optional `tone` (`Panel countTone`) renders it as the matching Primer Label instead — `bad` when the count reports a failure, `warn` when it reports something to do. A count can also be an array of `{ text, tone }` parts (`Panel count={[…]}`): one pill per part, each in its own tone, side by side with a 4px gap and wrapping as a group; screen readers hear one visually hidden phrase ("2 missed, 3 to log, 17 due today") instead of the separate pills — used by the Training week counter
- **Directive chips:** neutral pills recolored per periodization directive — +volume green, +intensity amber, transition blue
- **Role chip:** the session slot an exercise fills (Prep / Power / Primary / Secondary / Str / Supp / Aux / Core / Cond / Mob) — neutral well pill in the trainer's shorthand, the primary lift in default ink; full description on hover (`title`); leads the exercise name in session rows
- **Set chip (code span):** mono 12px on Chip Gray (6px radius): reps `3×8`, `@RPE` on a neutral ink-weight scale (≤6 Muted Ink 500, 7–8 Ink 600, 9–10 figures alone at 800 (`@RPE 8→`**`9`**) — a planned effort, never a status colour, a fill or a link look; the Primary row, not effort, is the loudest mark on a session: ink-ruled role pill, 600 name), faint rest `3m` (11px micro). Cardio lines on session cards are Muted Ink with the pulse glyph, not Commit Green
  - One effort scale per chip: `@RPE`, or `RIR n` only when the set has no RPE. A uniform ramp collapses to one chip and reads as a progression (`@RPE 7→8`); `7–8` always means a range. On a wide session card (≥521px container) chips keep fixed slots — sets · effort · tempo · rest — so the right-aligned chips form columns under faint mono labels; tempo/rest columns appear only when some set in the session has one. Labels read `sets×reps · effort · tempo · rest`; a mono key at the left of the label row explains only the effort forms the session uses (`RPE 7→8 climbs set to set · 7–8 is a range`). Non-uniform sets group into consecutive runs (top set, then back-offs) that stack inside the same columns. Chip micro text is Muted Ink (5.4:1 on chip gray in light and dark), not Faint.
- **Toggle chips:** hairline pills that invert to Inverted Ink (#24292f) with white text when selected (templates, exercise filters)
- **Segmented control:** a hairline row of 12px options (one radiogroup, arrow keys move the pick); the picked option fills Inverted Ink at 600 weight like a toggle chip, so the choice reads at a glance (Weeks: Same every week | A/B weeks; placement scope)

### Cards / Containers
- **Panel (Primer Box):** Canvas White, 1px Hairline Gray border, 6px radius; optional **panel-head** (Well Gray band, hairline bottom, 10px/16px, 14px/600 title + counter + right-aligned `act` link, wrapping on narrow viewports) and **panel-body** (16px, or 4px/16px `tight` for tables)
- **Sessions inside a panel:** stacked session-rows — 11px/14px header band (h3 + when-pill + optional conditioning note) over a 12px/14px body of `1fr/auto` exercise rows; hairline-soft separators, Hairline Gray between sessions
- **Empty state:** centered muted text at 28px/18px padding, with centered actions when the empty state is an on-ramp

### Inputs / Fields
- **Style:** Well Gray field on 1px Hairline Gray border, 6px radius, 5px/12px padding, 14px; placeholder Muted Ink; `.label` 14px/500 with 6px bottom margin
- **Focus:** background flips to white, border to Link Blue, plus the 3px halo (see Elevation)
- **Error / read-only:** errors are Danger Red 13px/500 text lines; read-only context renders as a mono `pre` on a well, blue when injected (periodization context)
- **In-row cells (Input 04 / Select 04: `InputCell`, `SelectCell`):** the fields inside a dense table, a week row or a session header (reps, load, RPE, rest, tempo, week targets, session name, session type, day) are always framed: Canvas White fill, 1px Hairline Gray border, 4px radius, 28px tall. Figures run 12px/500 mono with tabular numerals, centred in a cell about 46px wide; text cells and pickers use 12–13px UI type, and a picker's chevron is always visible. Hover deepens the border to Hairline Gray Strong; focus is the field focus (Link Blue border and the 3px halo); an invalid cell takes a Danger Red border. A read-only cell drops its border and fill. Under 720px or on a touch screen: 40px tall, 16px type, 56px wide figures. The frame is what tells a trainer the value is editable, so it never waits for hover.
- **Counts in a row (sets, rounds):** a small − / + stepper (Select 05 Figure stepper): 28px, a 1px Hairline Gray frame with 6px radius, Well Gray step buttons around a white figure; the step buttons grow to 40px on touch.

### Navigation
- **Sidebar:** see Layout; inline stroke icons (16px, 1.75 stroke, Ink like their labels); sentence-case group labels; the active item is Well Gray Active at 500 weight; rail tooltips sit to the right; ⌘B / Ctrl+B toggles the rail
- **⌘K / Ctrl+K:** opens the guide search palette from any trainer page (not the portal or sign-in; skipped in rich-text fields and while another modal is open). The sidebar's Guide row shows a muted `⌘K`, and its rail tooltip reads `Guide · ⌘K`. `/` opens it too, but only on guide pages: Exercises keeps `/` for its own search field
- **Tabs (orange underline):** 14px Muted Ink buttons on the page's hairline with a transparent 2px underline (−1px overlap); hover gains a hairline underline; active turns Ink + 600 + Tab Coral underline. Tabs carry counters; disabled tabs dim to 50%
- **Links:** Link Blue, underline on hover; row links are Ink/600 with 3px offset underline; in-table row names are real anchors for keyboard and middle-click

### Signal Row
The needs-review unit: an 8px lamp dot (green/amber `#bf8700`/red/gray `#818b98`) beside a 14px/600 title and a 13px muted evidence line, with actions right (green "Draft next block" + ghost "Open client" or an underlined blue snooze). At 520px the actions wrap below. The lamp always travels with a label and evidence — color never signals alone.

### Contributions Week Grid
The overview's signature, and the first panel on the page: it spans the full column above the Needs-review / Clients grid, because the history needs the width. It answers "who needs me today, and who's slipping?" in one scan.
- **Structure:** an ARIA table (explicit `table`/`row`/`columnheader`/`rowheader`/`cell` roles). Columns: Client (152px), Earlier weeks (one header with a faint mono week-start date over each week), then one column header per day of this week (`minmax(64px, 1fr)`, `Mon` over a mono `9`; today Link Blue + 600). Past day headers are not dimmed — Monday is often where the red lives. Each client's name is the row header. Every row has all nine cells at every width: re-flows move cells, they never remove the history column (its header goes visually hidden instead), so the idle line's `aria-colspan="9"` is always true.
- **Today band:** today's column carries Pulse Blue Tint at 45% from the header (4px top corners) through every client row — a quiet column, not a status.
- **Grace period (`GRACE_DAYS = 2`):** a planned session not logged is **not logged** (`unlogged`) on the two days after its date, and **missed** only from the third — clients report late and trainers log in batches, so Tuesday morning never shows Monday as missed. Today Thu: Mon = missed, Tue/Wed = not logged. It applies to history squares across the week boundary too.
- **Rows sort exceptions-first, always:** missed → not logged → due today → on track → nothing this week, roster order within each group; no toggle.
- **Look-back = the previous block week (`carriedFrom`, `carriedFromDate` in `overview.ts`):** missed and not-logged are judged from the first day of the member's previous block week (same anchor as the grid, pulse and portal; the previous Mon–Sun with no program or before Week 1) up to yesterday, not just the calendar week — this week's past days always fall inside, and the previous block week stays whole until the current one ends (a Tue–Mon block's Tuesday isn't dropped on Wednesday). Due today, on track and nothing-this-week still read the current week. Carried days show in the history weeks, and their labels and tooltips say "missed" / "not logged"; days already in this week's row are never repeated. The logger's default open (`OPEN_LOOKBACK_DAYS = 14`) reaches the earliest carried day.
- **On-track fold:** when the grid would show more than eight active rows (`FOLD_MIN_ROWS`; idle clients excluded) and at least three are on track (`foldsOnTrack` in `overview.ts`), on-track rows fold into one line after the exception rows, styled like the idle line: muted 13px "On track:", the first five names as links (two at ≤520px, so it stays one line), a mono "+N", then a Link Blue button "Show all N". Missed, not-logged and due-today rows never fold. Expanded, the on-track rows render as normal rows below the line (same order) and the line is just the "Hide on-track" button. The button carries `aria-expanded` and `aria-controls` (the on-track rows are their own `rowgroup`), keeps focus when toggled, and the choice is saved in `localStorage` (`pt.weekgrid.showOnTrack`). The line is a one-cell row with `aria-colspan="9"`, like the idle line.
- **Idle line:** clients with nothing this week collapse into one muted 13px line at the bottom: "No sessions this week:" then each client as a Link Blue link followed by an 11px neutral Label with the reason in words — the client status when not active ("paused"), else "no program", else "nothing planned". The reason is visible text, never only a `title`.
- **Client column:** name link (Ink/600; the program name is its `title`), then a mono 11px Muted Ink figure strip — `3/wk · +1 any day · cardio 40/120 min` (the cardio unit always shows); parts wrap whole.
- **Earlier weeks:** five calendar weeks as 10px squares (2px radius, 2px gap, 5px between weeks), Mon → Sun left to right. Logged = the contributions ramp by the **intensity rule** below; missed = Danger Red Fill with a Danger edge; not logged = Attention Amber Tint with an Amber edge; planned (not yet due) = a Faint Ink outline on canvas (≥3:1 in every palette — Hairline Strong was 2:1); rest and before-start days = a 55% Well Gray 2 square, `aria-hidden`. **Partly done** (something logged, and a planned session missed or not logged — `StripDay.partial`): the ramp fill for its level with the worst open state's edge, Danger red for missed, Amber for not logged (both ≥3:1 on canvas in every palette); drawing only — the day still counts and sorts as missed / not logged, and its label and tooltip list each session ("Full body logged; Zone 2 bike missed"). This week's cells don't show partial. Weeks before the current program started show logs only — never missed (F07). The whole run is one tab stop per client; ←/→, Home/End move between days. As the panel narrows the oldest week drops first (container ≤1105/1018/931/844px); the latest week never drops (see the re-flows below).
- **This week:** labelled cells (4px radius, max-width 76px) of one **fixed height** — 52px, or 44px at ≤520px — so every row is even. The tag clamps to two lines; a single word, or (in uppercase mono) a tag holding a word over eight letters, stays on one line and ellipsizes; the full name lives in the label and tooltip. **Extra sessions** show as marks under the tag, one per extra session, up to three: a 6px square for exercise sessions, a 6px disc for cardio (shape, not only colour), in the cell's ink; past three, a mono 11px "+n" in the cell's ink follows them (never a "more" word) and the state word gives way. Where it fits (container >757px) done, not-logged and missed cells add an 11px state word (`done`, `to log`, `missed`) beside the marks; today's cell has none, the blue ring and header already say it. States, loudest first — the panel's job is "who needs me", so at 25 clients five missed cells must outshout a wall of done: **missed** = Danger Red Fill + a 2px full-strength Danger edge (border + 1px inset ring) + Danger Red Ink, state word 600; **not logged** = Attention Amber Tint + a 1px full-strength Amber edge + amber body ink (`--warn-ink`); **due today** = Link Blue edge plus a 1px inset ring on Pulse Blue Tint, blue text; **upcoming** = Well Gray + Muted Ink; **done** = Commit Green Tint + Commit Green Edge + `--done-ink` (green; blue in colourblind themes) — as quiet as planned, told apart by hue and the `done` word. Hover on any cell is an Ink edge; rest days a 4px Hairline dot, `aria-hidden`. Due-today, not-logged and missed cells are links straight to the logger on that session and date (`?session=&date=`); done and upcoming cells are buttons that open the popover.
- **Every day explains itself:** hover (150ms) or focus shows a card (Canvas, hairline, `--shadow-overlay`): client, date, each session with its status ("logged Tue, Nov 3" when done on another day; "not logged" in amber), and the day's volume with its level word. A click or tap pins it as a non-modal dialog with **Log** links on due, not-logged and missed sessions and "Open {client}"; from the keyboard focus moves into it, Escape returns focus to the day. Every square and cell carries a full-sentence label listing every session ("Maya Chen, Monday, Nov 9: Lower — squat due today; Zone 2 bike due today. Open the logger.").
- **Interaction:** hover is a border, never a brightness filter (ink edge on cells, 1px ink outline on squares); focus is a 2px Ink outline offset 2px over a canvas halo, visible on blue, green, amber and red fills alike.
- **Legend:** right-aligned under a soft hairline, 11px Muted Ink, listing only what the data draws: `Less ■■■■ More` when any history day is logged, then state swatches — Done · Missed · Not logged · Due today · Planned — each present state only; "Partly done" (a history square: ramp fill + red edge) when a shown history day is partial, after the ramp; "Extra lift / cardio" (a 6px square and a 6px disc) last, when a shown cell has marks. "Shown" means the rows on screen — folded on-track rows don't count; at ≤520px the ramp takes its own line so the states sit together on the next. Swatches are the cells in miniature (16×12, 4px radius, the cell's fill and edge — missed with its 2px edge — a 6×2 stroke in the cell's text colour standing in for the tag). Tooltip dots follow the same weights: missed a solid Danger square (the loudest), not logged an amber-edged tint, done a green-edged success tint, due today a hollow blue ring, planned a hairline outline.
- **Counter:** counts what the grid draws — client-days, not sessions: this week's cells plus a separate part for last week's missed / not-logged days inside the look-back: one Label per part, coloured per part (zero parts omitted): "2 missed" red (`bad`) · "3 to log" amber (`warn`) · "2 from last week" red if any carried day is missed, else amber · "1 due today" the neutral Counter; or "all on track", neutral. So "17 due today" never turns red because someone else missed. Label text ≥4.5:1 on its tint over the panel head in all eight palettes. The page sub-line keeps "N of M logged" in sessions.
- **Mid width (container ≤757px):** the latest past week moves under the client name in the 112px client column (day cells span both lines; day columns `minmax(48px, 1fr)`). The header's week dates are hidden here, so each visible history week carries its own week-start date ("Nov 2", 11px Faint Ink mono) above its squares, right-aligned — it costs height, never width.
- **Narrow (container ≤520px):** the client becomes a label line above its seven cells, with the last two past weeks right-aligned on that line (one at ≤450px); state words drop — fill, edge and the label carry the state.

**Intensity rule** (`dayIntensityLevels` in `@pt/shared`): a logged day's volume against the client's own logged days over the six shown weeks. Exercise sessions = tonnage (Σ kg × reps, timed holds excluded); exercises with no load = set count; cardio-only days = minutes; cardio with no duration = sessions — each compared only with days measured the same way. Quartile cut points: below Q1 → done-1 (light day), Q1–median → done-2 (below usual), median–Q3 → done-3 (usual day), above Q3 → done-4 (big day). A usual day reads done-3, and one outlier can't wash out the rest. A planned day logged on another day of its week still reads at least done-1.

### Profile Sections
A client profile (client Settings tab, New client) is a stack of **ProfileSection** boxes inside a `.pf` form: one Primer Box per topic, capped at `--measure-form` (720px) with a 16px gap and never nested in an outer panel. Each head carries the 14px/600 title and a one-line 13px Muted Ink purpose. The order follows the intake conversation: Contact (how you reach them), Goals & limitations (every AI draft respects these; always open), Training week (where exercise sessions and cardio land on the calendar), Basics (used for age, loading and AI context), then 1RMs (sets prescribed as % of 1RM take their kg from these; empty state "No 1RMs yet" + "+ Add a 1RM" link). On New client the 1RMs box waits behind a small "+ Add 1RMs — usually tested in the first week" link until clicked or a restored draft has rows. New client ends in a sticky `.savebar`: status text, Cancel (ghost), Add client (default) and Add & generate program (primary, goes straight to `/clients/<id>/generate`). Under 700px the neutral hint hides and the primary button takes its own full-width row; up to 1100px the bar sits 60px up to clear the Feedback launcher.

### Day Chips
**DayChips** picks weekdays in one row: seven `aria-pressed` toggle buttons (Mon … Sun, full day name as the accessible label) in a labelled group. Chips are `flex: 1`, 40px minimum and 72px maximum width, 4px gap, 6px radius, hairline border, 13px Muted Ink label, min-height 32px (40px tall under 700px, where width may flex down to ~39px so the row fits a 390px phone beside the nav rail). Picked chips fill Inverted Ink with the day name. With none picked a 12.5px muted line says what an empty list means ("No fixed days — sessions are spread across the week"). No table, never scrolls sideways.

### Training Week
**TrainingWeekGrid** (file name kept) sets a client's week in one box. "Exercise sessions a week" is a compact −/+ stepper (1–7, mono tabular value) with the stacking warning beside it in Attention Amber ("2 days will hold two sessions"). Below it, Exercise days are Day Chips. A hairline then a "Cardio" checkbox: on when the client has cardio days, a long session day or a weekly target. On, it reveals (behind a 2px left rule, dropped under 700px) Cardio days as Day Chips ("No fixed days — on exercise days"), Long session day as a select ("No preference" or Monday … Sunday) and the Weekly target (unit select, value, unit word; resets every Monday) side by side, stacked under 700px. Turning it off clears cardio days, the long session day and the target. A 13px muted summary reads the week back ("3 exercise sessions on Mon Wed Fri · cardio on Sat · long session Sun · 120 minutes a week"; "3 exercise sessions, no fixed days").

### Sticky Save Bar
The shared `.savebar` (app.css) floats unsaved edits over the page: sticky at `bottom: 12px` (60px under 700px, clear of the Feedback launcher), Canvas White on a hairline, 6px radius, `--shadow-overlay`, `role="region"` labelled "Unsaved changes". Left: a 12.5px muted `.savemsg` ("Unsaved changes", or the save error in Danger Red); right: a ghost Discard and the green primary save. On the client Settings tab it shows only while the profile is dirty, a save failed, or "Saved" is flashing; Discard restores the stored client and Ctrl/⌘+S saves. The program page uses the same bar for its edits.

### Draft Notice
The app-wide **DraftNotice** stack tells the trainer an AI draft (generate, fill, chat build) finished or failed while they were elsewhere. Each notice is a Signal Row on a floating box — Canvas White, hairline (Danger Red Tint edge when failed), 6px radius, `--shadow-overlay`: an 8px lamp (green ready, red failed), a 14px/600 sentence title ("Ada’s week 3 is ready", "James’ draft failed") and a 13px muted line ("Ready for your review." or the short failure reason), with a small default **Review** / **Open** button and a ghost × right. It sits bottom-right at 60px (above the Feedback launcher, following `--feedback-lift`), 360px wide; at ≤520px it spans the top under the safe area. Notices stay until dismissed; past three, the older ones fold into a "+N more" pill beside "Dismiss all". `aria-live="polite"`; entries fly up 12px over 180ms (off under reduced motion). No notice shows while the trainer is on that client's generate or chat page — the page moves to review on its own. When the tab is hidden, a browser Notification says the same thing (permission asked once, on the first Generate).

### AI Draft Review
The code-review moment (`DraftReview`). Top to bottom:
- **Head:** crumbs, version title, and the action row: a Danger "Reject…" (opens an optional reason box that future drafts learn from) beside the primary "Approve vN as draft program". Under the buttons, a lock-icon line: "Creates a draft program. {name} sees nothing until you activate it." Below 700px the action row moves into a fixed bottom bar (`--shadow-overlay-up`).
- **Decision band:** one panel, three columns (1.15fr/1fr/1fr; stacks on narrow screens). **Since vN−1** lists up to five +/−/~ lines (bold mono sign, session tag, struck-through old value → new value). The changes are read from the drafts, not from the AI's description, and the panel says so. **Checks** shows ok/warn icon rows. **How this draft evolved** lists each version with the trainer's request in quotes, the change count, and how long ago.
- **Block plan:** a panel with the BlockPlanStrip. "Edit" swaps in the BlockPlanEditor; while editing, the panel takes the focus halo and approval pauses ("Finish editing the plan to approve.").
- **Sessions:** SessionCards with changed slots marked, each beside a 300px "Why this session" column of AI reasoning.
- **Reasoning:** two collapsed `<details>`: the trainer-facing rationale, and "What {name} will read" (editable after approval). Both render as markdown prose.
- **Outcome flash:** after a decision, an ok or bad Note confirms what happened ("Approved… is now a draft program — edit it, then activate when ready").

### Chat & Draft Preview
The client chat page (`clients/[id]/chat`) runs two columns: the conversation (`minmax(0, 1fr)`) beside the **DraftPreview** pane (`minmax(380px, 0.95fr)`). Under every assistant turn that built a version sits a **VersionStamp**: the version tag plus a changed-slot count read from the drafts. It opens to the change list, and opens by itself when the build changed something the proposal didn't ask for. A **ChatProposal** card holds a proposed change. Nothing rebuilds until the trainer presses Build; "Adjust" hands the request back to the composer. A superseded proposal dims. The preview marks changed slots, and slots changed without being asked for get Attention Amber. While a new version builds, the current one stays visible but dimmed, with elapsed time and Cancel. Approving happens only on the review page. **ModelSettings** sits in the composer as a one-line summary that opens the ProviderPicker in a popover (`--shadow-overlay`, Escape closes).

### Block Plan Strip
The block's weeks as a row of button tiles: directive chip, % target, and a bar for the chained volume index (week 1 = 100). Picking a tile shows its note; weeks changed since the previous version get an outline. The selected tile takes a 1px Inverted Ink inset ring. The BlockPlanEditor edits a copy (per-week directive, target and note; add or remove weeks; rename the phase). Out-of-range targets block Save; softer issues show as warnings.

### Week Calendar
The program page's placement board: Mon–Sun columns plus an "Any day" tray. Cards are plain hairline boxes; the mono tag names the kind ("Session 1" in Muted Ink, "Cardio 1" in Commit Green), and the selected card takes a Link Blue border plus a 1px inset ring. Session cards drag between days, stack inside a day and reorder within it. Alt+arrows do the same from the keyboard, and SessionHeadEditor has a day select as the touch fallback. The calendar handles placement only; session content is edited inline below it with SessionHeadEditor and ExerciseEditor. Edits collect in the shared sticky save bar (see Sticky Save Bar).

### Pulse Chart
Weekly volume bars on the contributions ramp, with an average-RPE line on a fixed 6–10 right axis. Weeks that are planned but not yet logged render as dashed stubs. The RPE line breaks over weeks with no RPE. It is purely presentational: metrics come from `blockPulse` in the page.

### Generate Inputs & Client Message
The generate page opens with an **InputLedger**: "What the AI reads", one lamp row per generation input. Empty inputs link to where they're filled in. Under the note, a mono count (`4,640 / 6,000`, with the note/rules split beside it) shows the rules + note brief against the AI's limit from 75% of it; once over, it turns Danger Red, locks Generate, puts each rule's size on its chip and offers to turn off the smallest rule that fixes it. While a draft runs, **GeneratingState** shows phase and elapsed time. The client message page puts the approved text next to a **CopyButton** ("Copy" → "Copied ✓" for 2s, errors shown in place). The trainer pastes the message into LINE by hand; the app never sends it.

### Lists
Every list page (Clients, Exercise library, Admin › All clients) follows one standard, built from **ListToolbar**, **Pager** and the URL state helper `listUrlState` (`$lib/list/urlState.svelte.ts`).
- **Where paging happens:** page on the server when the page doesn't otherwise need the full set and per-row data is costly (Clients — `GET /v1/clients/roster`); otherwise page in the browser with `pageOf` (Exercises, whose coverage map and bulk select need the whole library; Admin › All clients, one read plus the `?demo` sample). The UI is identical either way.
- **Page size:** default 10; the rows-per-page select offers 10 / 25 / 50 (`PAGE_LIMITS` in `@pt/shared`). A page past the end clamps to the last page.
- **Toolbar order:** search → filters or tabs → sort → result count. The count ("3 matches", "12 of 584") is a polite live region and only shows while something narrows the list. A Box header may carry the status filter instead, Primer issue-list style: Clients puts All / Active / Paused / Archived with counters on the left of its panel head and Sort on the right, so the counts sit on the rows they describe. Status counts honour the search but not the status itself, so each one says what clicking it gives.
- **Pager:** at the panel foot under a hairline — `11–19 of 19` (mono figures), Rows select, "Page 2 of 2" (hidden ≤700px container), Previous / Next. `nav aria-label="Pagination"`. Hidden entirely while the whole list fits the smallest page.
- **State in the URL:** `q`, filters, sort, `page`, `limit`; defaults stay out of the URL. Writes replace the history entry (focus and scroll kept), so reload, a shared link and Back from a row all restore the page. Search waits 250ms after the last keystroke. Any search, filter, sort or rows change resets to page 1.
- **Loading:** a skeleton only on first load; between pages the previous page stays visible at 55% opacity (`aria-busy`) until the next one lands — no skeleton flash.
- **Empty vs no match:** an empty roster is an on-ramp (centered message + the create action); a list that filters to nothing says what was searched and offers **Clear filters** (sort and rows-per-page stay).
- **Rows:** the whole row opens the item, except clicks on links and buttons inside it; the name stays a real anchor. Under a 700px main container rows stack into cards (name + attention on line one, then program, last trained, schedule with 88px muted labels).
- **Clients row:** avatar + name (status pill when not active, amber flag when limitations exist; email · goal on a muted second line, goal in the row tooltip) · program name with `wk 3/6` and a 4px Link Blue progress track (amber "over" past the plan; "No program · Write one" otherwise) · last trained, relative, amber after 7 days, faint "Never" · schedule `3×` + days, cardio target below · open-signal count as an amber Label linking to the client.

### Cardio
- **CardioPrescriptionEditor:** template chips (presets, then "yours" with a small tag), the modality as a Search combobox, targets (time, distance, pace, zone/bpm, RPE as a Figure stepper), then either "One steady block · Build intervals" or the IntervalBuilder. "Has a workload (33:00)" is a muted line with a green ✓, the missing-workload case a Danger Red alert line; Save as template sits under it.
- **IntervalBuilder:** a sheet in a hairline frame — order arrows, Type (Quiet cell select), Repeat, Time (`InputDuration` cell), Distance m, Target, RPE, remove. A work row carries a dashed Well Gray recovery sub-row ("↳ Active · between · 4×", time, distance, "Also after the last rep" toggle chip). Under 600px of its own width (a half-width editor, a phone) Target and RPE drop to a second line of each row, so nothing clips or scrolls sideways. Below: the mono totals line ("Total 33:00 · work 10:00 · recovery 8:00") and a 22px timeline of flat tints — Well Gray for warm-up and cool-down, Link Blue for work, Commit Green Tint for recovery — never stripes.
- **CardioLogForm:** `sheet` (trainer, 3 columns) and `touch` (portal, 2 columns, labels one size up). Time taken (mm:ss) and session RPE (Figure stepper with its 1/10 anchors) are required; distance, average and max HR are Unit fields marked optional; pain is a toggle chip with a note; calories and per-interval results fold behind a disclosure. A muted calc line shows pace and load (`246 AU = 7 × 35.2 min`). "Didn't do it" asks for a reason as toggle chips. Every word comes from a `text` prop, so the portal passes Thai.
- **CardioBreakdown:** a session's intervals folded under its one-line summary (draft review): one muted line per part — warm-up, work × reps, the recovery between, cool-down — each with zone, bpm (from the member's zones) and pace in the modality's metric. Plain rows, no boxed notes; renders nothing for a steady session.
- **CardioReview:** plan next to actual from the log's snapshot, "Insufficient data" where no interval results exist, the member's pain and note, a feedback Note box and "Mark reviewed". Reviewed rows show a good pill, waiting ones an amber "To review".
- **WeekBars:** weekly session-load bars like PulseChart, the target as a dashed Ink line at 55%, this week's value and tick in Link Blue. **StatTile:** a label, a big tabular figure and a muted sub line.
- **VO₂max:** results always read "estimated, field test" with the protocol's population caveat; the trend is a LiftChart in ml/kg/min with a Segmented protocol switch.

### Command palette
**CommandPalette** (`$lib/ui`, Storybook `UI/Command palette`) is a native modal `<dialog>`, top-anchored at 12vh, `min(640px, 100vw − 32px)` wide, with a 6px radius, a hairline border, the overlay shadow and a scrim backdrop. A 48px search row sits above grouped results, with an `esc` chip at its end. Group heads are sticky and match the selects' (`OptionList`: 600 12px Muted Ink plus a mono count pill). Each row is a 14px/500 title over one 13px muted line. The active row is Well Gray Deep with a 2px Link Blue edge and a `↵` chip. Matches are `<mark>` on the warn tint at 600 weight. The footer is a Well Gray strip of key hints in the ListToolbar kbd chip style.
- **Not a select:** it navigates and holds no value, so it stays out of the Select table.
- **Keys:** ↑↓ wrap, PageUp/PageDown jump 8, Enter opens, ⌘/Ctrl+Enter opens in a new tab and keeps the palette open, Esc or a backdrop click closes, and focus goes back to the opener. The field is a `combobox` with `aria-activedescendant` over a `listbox` with one `group` per group. A polite live region reads the result count.
- **Guide search** (`GuideSearch`, mounted once in the root layout) searches every guide in English and Thai together and shows rows in the page's language. With an empty query it lists Common questions, then each guide's sections. The muted line shows `Guide › Section` before you type and the matching passage after, cut at word boundaries (Thai too). Picking a result lands on the step or row and flashes it once with the `--pulse-now-bg` tint, fading over 1.6s. The Guide index has a 40px field-shaped bar that opens it, and each guide has a compact Search button that turns icon-only under 720px.
- **≤720px:** the palette is full width, 8px from the top, with a 16px input, rows at least 44px tall and the key hints hidden. With reduced motion there is no enter animation (otherwise 140ms opacity and a 4px rise).

## Component Library & Storybook

Reusable UI lives in code, catalogued in Storybook:

- **Run:** `bun run storybook` (repo root) → http://localhost:6006. Stories are Svelte 5 CSF (`defineMeta` + `Story`) via `@storybook/addon-svelte-csf`.
- **Layout:** `src/lib/ui/` holds generic primitives (Button, Pill, ToggleChip, Note, ConfirmButton, Field, Tabs, Panel, Crumbs, PageHead, Skeleton/SkeletonRows/SkeletonPanel/SkeletonHead, Counter, Icon, EmptyState, Avatar, GeneratingState, ListToolbar, Pager). `src/lib/components/` holds domain components, grouped by surface:
  - **Overview & client:** StatusPill, SignalRow, WeekGrid, PulseChart, SessionCard, SetChips, RoleChip, DirChip
  - **Draft review & chat:** DraftReview, DraftNotice, DraftPreview, ChatProposal, VersionStamp, BlockPlanStrip, BlockPlanEditor
  - **Program editing:** WeekCalendar, SessionHeadEditor, ExerciseEditor, PhasingEditor
  - **Generate & settings:** InputLedger, ModelSettings, ProviderPicker, KineticChainEditor, ClientProfileFields, ClientIdentityFields, ProfileSection, TrainingWeekGrid, DayChips, CopyButton
  - **Cardio:** CardioPrescriptionEditor, IntervalBuilder, CardioBreakdown, CardioLogForm (`log/`), CardioReview, WeekBars, ClientHrProfile, ClientAssessments; InputDuration (Input 11) and StatTile in `ui/`. See Cardio below.
- **Stories** are colocated as `X.stories.svelte` next to each component.
- **Architecture:** `src/app.css` stays the single style source — tokens (`:root` custom properties) plus the Primer classes. Components are typed Svelte 5 wrappers over those classes; every route consumes the primitives (PageHead, Button, Panel, Field, Skeleton, EmptyState) instead of hand-rolling `.page-head`/`.btn`/`.panel` markup, and recurring domain shapes live as components: **SessionCard** (prescribed session rows over the global `.session` classes — callers resolve exercise names to plain strings), **DraftReview** (the whole review surface, shared by full-block and single-week drafts), **WeekGrid** (the overview contributions grid — purely presentational; strips, statuses, intensity levels and the exception order are built in `$lib/overview.ts` (`buildClientStrip`, `exceptionOrder`, `weekTally`); the page passes the sorted strips and today).
- **The 3-uses rule:** a page-scoped pattern that appears 3+ times gets extracted — into an `app.css` class when it's styling, into `src/lib/ui/` when it's generic, into `src/lib/components/` when it speaks domain language. Never re-hand-roll markup or scoped CSS a library component already wraps.
- **Design/Tokens** stories render swatches live from `:root`, so the catalog cannot drift from the shipped stylesheet.

## Client Surface — the portal (`/me`)

The trainer's clients see one surface: `/me` (this week, next week, progress), `/me/log/:session`, `/me/settings`, `/me/login` and `/me/link/:token`. Same Primer world and tokens — all eight themes, light and dark, the system stack plus Noto Sans Thai — but calmer than the trainer app, because the reader is a client on a phone between sets, not a coach reviewing evidence.

- **One column, one size up.** A centred column capped at 600px, 16px base type; the portal's own ramp is 13 (meta, chips, hints) · 14 (day heads, exercise rows, field labels) · 16 (body, buttons, tabs, links, session names, the save button) · 20 (the session in focus, the exercise on the log card) · 24 (page titles) · 26 (the greeting) — no in-between steps, and nothing Thai below 12. No sidebar, no Feedback launcher, no draft notices.
- **One green action per screen.** On the week: only the session in focus — today's first open session, else the next open one — gets the full-width green "Log it"; every other session gets a small default button in its head. On the log: the sticky green "Save session" over the safe area. After saving: green "Back to this week" with a default Undo beside it.
- **Focus leads.** The week opens on **Next up**: the focus session's card (20px name, the full-width green "Log it", its first three exercises then "Show all N"). Below it, **Earlier this week** folds past days' open sessions behind one closed disclosure, each tagged with a plain warn Label "Not logged" — never red, never "missed". **Last week** is a second closed disclosure while its grace week lasts: its open sessions first, then the member's own logs to correct (a neutral "N logged" pill when only those are left). The full calendar follows for reference; its sessions fold their exercises behind a "N exercises" summary. Today's day head takes the Pulse Blue Tint band (inside the column, no bleed) with a "Today" pill.
- **The coach is named.** The portal bar carries the coach's name at 16px/600 Ink after a muted "Coached by" — the label is dropped when the name already says Coach / โค้ช.
- **Logging.** "How did you feel today?" (readiness) is the first, folded, optional step. kg and reps share one row; RPE hides behind "Log RPE too" with a one-line definition. The progress strip ticks every exercise the client changed (green, with the current one ringed); every other segment, behind or ahead, stays the same quiet well — no "past" shade, which read as skipped. A superset or circuit is one card: a muted kicker ("Circuit · 3 rounds") over the title, its sets round by round under a Well Gray "Set N" band with each exercise named under it, extras last under "Extra sets"; the Next button names every exercise on the next card. Skip and pain are rare, so they don't sit above the sets: one quiet blue "Skip or pain?" disclosure under them opens a Well Gray panel (one named row per exercise on a group card, each with Skip exercise and Something hurt chips, the skip reasons and pain note under it). Anything flagged stays in sight as a tag under the title ("Pain · Wall Ball" in the bad tone, "Skipped · Step-up" neutral); tapping it opens the panel at that row, and a card that loads or is paged to with a flag opens it on its own. A set not marked missed needs its kg (unless BW) and its reps: a save without them pages to, rings, and focuses the first empty cell; the count in the save bar is a button back to it. A number out of range does the same and the bar names the set and the limit. After saving, the recap draws a tick (CSS only, none under reduced motion) and shows "N of M done this week" and what's next.
- **Focus ring.** Portal controls take a solid 2px Link Blue ring at a 2px offset (the app-wide 45% inset ring is too faint for a client at arm's length); fields keep their halo. Latin-script names on a Thai page carry `lang="en"`.
- **Prescriptions as set chips, in the client's language.** `4 × 8–12 · 60 kg · RPE 8 · rest 2 min` as mono chips (Thai units `กก.`, `วินาที`, `พัก`), %1RM already resolved to kg and shown in the member's own unit (lb, mi when they pick them). Free-text cardio intensity reads as prose, not a chip. No role chips, pattern balance or effort keys — those are coach vocabulary.
- **Cardio sessions** show their total, RPE and pace as chips, then the intervals as one framed list: name, the amount right-aligned in mono (`2 นาที × 5`), and a line under it with the zone as a small chip and its bpm (`โซน 4 162–174 bpm`). The hard reps sit on Pulse Blue Tint at 600; recoveries are Muted Ink with "between hard reps". The cardio log uses `CardioLogForm variant="touch"` with Thai labels; pace uses the modality's metric.
- **Coach feedback** sits on the logged session as a Commit Green Tint box headed "From your coach · date".
- **Progress tab** (third tab): cards for this week's cardio (target bar, sessions, time, load, distance per modality), the estimated VO₂max (32px figure, a good pill for the change since the last test, a small flat green trend line, the field-test caveat), the coach's latest word (Commit Green edge), then recent cardio as compact cards (date · modality, time right; distance · RPE · avg HR, load right).
- **Settings** (`/me/settings`, a gear in the portal bar once signed in): the language switch, then Distance (กม. / ไมล์) and Weight (กก. / ปอนด์) as Segmented controls with 44px targets, an example line in the chosen units, and "your coach still sees metric". Saves on change; a failure puts the old choice back.
- **Done is ink-on-tint.** "Logged by you" is the good pill; "Logged by your coach" the neutral pill (and not replaceable from the portal). A cardio session marked "didn't do it" gets the neutral "Not done" pill: it's neither done nor missed, and the week's count leaves it out.
- **Load is what's held or added; BW is none.** Each non-timed set's load cell (`LoadCell`) is either a quiet flat-tint **Bodyweight** box or the kg stepper, with the switch (**+ kg** / **BW**) in the same top-right spot in both, so the cell never changes height. On a phone the switch is a text link on the label's baseline (44px hit area reaching up, never onto the stepper), so the load cell and the reps cell start their fields level; on the trainer's desk table it is a 28px chip the input's height. A set opens in kg when the coach set a load, else BW for a library-bodyweight move or when last time carried no load, else kg. A switch carries to that exercise's later untouched sets (one tap covers a circuit's rounds). On a bodyweight move kg reads **Added kg**. BW saves with no kg; only a kg cell left blank asks for a weight. The coach side reads a set with reps and no kg as `BW × 12`.
- **44px targets.** Language switch (EN/TH, each language naming itself), tabs, steppers (`LogStepper` in its phone mode via the `logform` container), the readiness scales (`ReadinessStrip variant="touch"`), pager and links. App-wide under 720px or on a touch screen (`pointer: coarse`): toggle chips, small buttons, `Segmented` (its choices wrap as separate targets instead of widening the page) and Select 05's step buttons and grid figures.
- **Patient loading.** Skeletons mirror the cards; after 4 s a muted line says the server is waking (Render cold starts), never an error.
- **By client, on the trainer side.** A client's log carries the existing neutral pill "by client" in History, on the program page's logged line and in the log page's already-logged notice. The client Settings tab opens with the **Client portal** box: the link shown whole (wrapped, never ellipsised) with Copy, a LINE-ready line with an EN / ไทย switch (Thai when the client's name is written in Thai), Google status, last seen, and Reset / Turn off behind `ConfirmButton` — 32px targets throughout.

## Do's and Don'ts

### Do:
- **Do** build every container as a Primer Box: Canvas White surface, 1px Hairline Gray border, 6px radius, optional Well Gray head carrying a 14px/600 title and a counter.
- **Do** cite evidence in the header — panel heads and tabs carry counters ("9 of 12 logged", "8 wks") stating the data behind them.
- **Do** render every compared figure in `ui-monospace` with tabular numerals, right-aligned in sheet-table `.r` columns.
- **Do** reserve the Action Green primary button for the verb that advances the review flow (Generate draft, Approve as draft program, Save).
- **Do** mark the present moment with 2px Link Blue on Pulse Blue Tint (today cell, current pulse row), and logged weeks with the darkest ramp step (#116329).
- **Do** wrap wide tables in `overflow-x: auto` (the week grid sheds history weeks instead of scrolling) and give prose grid tracks `minmax(0, 1fr)`.
- **Do** honor `prefers-reduced-motion`: the skeleton shimmer and button transitions switch off.

### Don't:
- **Don't** communicate status with saturated fills — status is colored ink on its soft tint (pills, flash notes, missed cells).
- **Don't** raise panels on shadows or layer elevation. The button lip, focus halo and `--shadow-overlay` are the entire shadow budget, and the overlay only goes on surfaces that float over content.
- **Don't** brighten logged week cells past #116329 — the prototype's #4ac26b was deliberately darkened for 4.5:1 contrast on 10px white tags.
- **Don't** add colored left-edge stripes for emphasis — use a status pill, a lamp, or a full hairline border change instead.
- **Don't** hide a field's frame until hover. In-row cells keep their 1px Hairline Gray frame at rest; a frameless value reads as plain text.
- **Don't** load webfonts or add display type — the system stacks are the committed identity.
- **Don't** add neon accents or hard-coded colors — every color is a token with a value in both the light `:root` and the dark `[data-theme="dark"]` block, so dark mode stays Primer-dark, never the dark-neon athletic-app default.
- **Don't** show a colored signal without its label — the lamp dot always travels with a title and an evidence line.
