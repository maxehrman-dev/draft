# UI Rules With Numbers

Check builds against numbers, not vibes. When handing a fix to a coding agent, paste the rule with its numbers.

## Spacing
- 8pt grid. Scale: 4, 8, 16, 24, 32, 48, 64 (12 allowed for tight pairs). Define once as tokens; nothing outside the list. If a design "needs" 13px, round or restructure.
- Mobile side margins 16 to 24px. Desktop: 12 columns, 24 to 32px gutters, content `max-width: 1200px; margin: 0 auto`.
- Title to content 12 to 16px. Gap between sibling cards 4 to 16px. Between sections much larger (around 42 to 64px).
- Proximity: inside a group is smaller than between groups, ideally 2x to 3x. Label to field 8px, field to next group 24px. A label floating halfway between two fields is the classic failure.
- Stacked form inputs 12 to 16px apart; about 12px horizontal padding inside inputs.
- Buttons: 12 to 16px vertical, 24 to 32px horizontal padding (lands at 44 to 48px tall), 6 to 8px between icon and label.
- Segmented tabs 8 to 12px vertical, 16px horizontal. Bottom tab bar: 20 to 24px bottom padding plus `env(safe-area-inset-bottom)`; icon to label 4 to 8px.
- Minimum padding 16px. Debug move for a cheap-feeling screen: double every padding, then pull back what looks empty.
- Consistency check: screenshot two screens and compare the same element. Card padding, heading gaps and margins should match exactly.

## Typography
- Body at least 16px (below it, iOS Safari zooms on input focus). Line height 1.5 (1.4 to 1.8). Line length `max-width: 65ch`, never over 80 characters.
- Max 2 families. 3 to 5 sizes: caption 12 to 13, body 16, subhead 20, headline 28 to 32, display 40+. Weights 400 body, 600 to 700 emphasis. Needing a sixth size means a hierarchy problem.
- Hierarchy levers in order: size, weight, color (muted captions). Squint test: headline, subhead, body should still be identifiable.
- Bold the labels, not the values, consistently on every row (or muted labels with strong values; pick one).
- `font-variant-numeric: tabular-nums` on prices, tables, timers, counters, anything aligned or changing.
- Left align text. Center only short headlines and empty states. Sentence case buttons and headings. Same word for the same action everywhere (not Delete / Remove / Trash).
- Cut copy: write the screen, delete half the words, check whether anything was lost. Label things, don't explain the interface.

## Color
- 60-30-10 by visual area: 60% neutral background, 30% secondary surfaces, 10% accent reserved for the one action. Build with page, surface, surface raised, plus one accent.
- Never two colors at equal weight. A third hue only at small size (icon, badge, chart line).
- Max 3 accent-colored elements per screen. Count them literally; demote links to neutral, icons to grey, secondary buttons to outline.
- Palette: neutrals, one accent, semantic success / warning / error only. Components reference tokens (`--bg`, `--surface`, `--text`, `--muted`, `--accent`, `--success`, `--warning`, `--danger`, `--border`), never raw hex.
- Tint greys about 4% toward the brand hue (in OKLCH: chroma around 0.01 at the brand hue instead of 0), applied to every grey.
- Blur test: blur a screenshot heavily. You should see 3 calm zones, not confetti.
- Contrast: text 4.5:1 minimum (AA), large text (24px+, or 19px bold) 3:1, AAA 7:1. Check the muted caption color specifically.
- Never color alone for meaning. Errors get border plus icon plus message; chart series get labels or line styles.

## Icons and imagery
- One icon family, one stroke weight, one size per context (20 or 24px in toolbars and lists, 16px inline and in buttons). Match stroke to adjacent text weight.
- No hand-drawn janky SVGs; use an established set and customize stroke, radius and color.
- Icons as SVG; photos at 2x display size; never upscale rasters.
- No generic stock, no floating decorative shapes.
- Same function looks identical; different function looks different. A static label styled like a button gets tapped and reads as broken.

## Navigation
- Bottom tab bar 3 to 5 tabs. Home far left, Profile far right. Label every icon. Unmistakable active state (filled icon plus accent plus label emphasis). Nav in the same place on every screen.
- Settings is not a tab; put it in Profile or top right.
- Re-tapping the active tab scrolls to top (refreshes if already at top).
- X closes a modal or flow; left arrow goes back one screen, keeping state. Don't swap them. Abandonable flows with unsaved work confirm discard.
- Support edge swipe back and pull to refresh where the platform has them.
- Notifications and deep links open the exact item and state, not home.
- Jakob's law: work like the apps users already use. Search top, tabs bottom, back top left.
- Core content within 3 taps. Primary actions in the thumb zone (bottom third), rare actions in the top corners.

## Touch targets
- 44x44pt iOS, 48x48dp Android, 8px between targets. Desktop can go to 24px.
- Icon can be smaller than the target: pad the hit area or use a `::before` layer. Audit close buttons, icon buttons, checkboxes, stacked footer links first.

## Buttons
- One filled primary per screen or section. Secondary outline, tertiary text. All still 44px tall.
- Never two filled buttons side by side. Demote, don't delete.
- Labels are verb plus object ("Place order", "Save changes"), not "Continue", "Submit", "OK".
- No buttons that look unclickable, no dead buttons, no style drift between screens.

## Hierarchy
- One focal point per screen. Notice where your eye lands in the first half second; if it wanders, demote competitors.
- Hick's law: one obvious main action, visually dominant; hide advanced options until needed; never two equal-weight buttons; never show irrelevant options.
- One box, one job: each container does one thing.
- Name the one question each screen answers; cut or move everything that doesn't help answer it.
- Flow first, hierarchy second, polish last.
- Personality and micro interactions are what separate premium from merely correct; the app should respond like the same "someone" everywhere.

## Consistency and design system
- One radius scale; inner radius = outer radius minus padding (`calc(var(--radius-outer) - var(--pad))`).
- Tokens for color, spacing, radius, type, shadow, so one change updates everything.
- Every interactive element has default, hover, pressed, disabled, focus (and selected, loading where relevant). Never remove focus rings; style them (2px accent, offset) with `:focus-visible`.
- Follow platform patterns; adopt trends only when they serve the product.

## Shadows, borders, surfaces
- Shadows soft, wide, low opacity: e.g. `0 8px 24px rgb(0 0 0 / 0.08)`. Two or three elevation levels total, as tokens.
- One separator per card: 1px alpha border (`rgb(0 0 0 / 0.08)` to `0.12`) or one soft shadow, not both.
- Dark mode: background around `#121212` (never pure black), surfaces step lighter with elevation, borders `rgb(255 255 255 / 0.08)`, optional top highlight `inset 0 1px 0 rgb(255 255 255 / 0.06)`. Build dark mode as its own token set, not inversion.

## States, feedback, loading
- Never a blank screen while loading. Skeletons for content areas, small spinner inside the button for actions, nothing for near-instant loads.
- Reserve space: width/height or `aspect-ratio` on images and embeds, min-heights for predictable text, so nothing shifts under a finger.
- Optimistic UI for reversible actions (likes, saves, toggles); roll back on failure. Never optimistic for payments or anything irreversible.
- Preload next feed page; restore exact scroll position on return.
- Autosave drafts and form input; back must never erase typing.
- Tap feedback under 100ms; result or progress under 400ms (Doherty threshold).
- Design all states: loading, empty (first use), empty (no results), partial, error with retry, success, offline. Empty states say what goes here, why it's empty, and give the button that fills it.
- Confirmation sized to stakes: inline for reversible, a dedicated success screen with details for money and bookings. No blocking "Success!" alert for small actions.
- Custom modals instead of `alert()`/`confirm()`.
- Prefer an undo window (3 to 10 seconds, soft delete underneath) over confirm modals; confirm first only for the truly irreversible.
- Keep native scroll bounce.

## Forms, permissions, pop ups
- Errors beside the field, error color plus icon, saying how to fix ("Password needs at least 8 characters"). Long forms add a summary at the top. Validate on blur or submit, not first keystroke.
- Real labels above fields (8px gap). Placeholders show format examples only.
- Ask permissions only at the moment of intent, with a short in-app explanation first. Notifications after a moment of value.
- Bottom sheets for quick actions, with a handle; swipe or tap outside dismisses.
- At most one easy-to-close marketing pop up per session, never stacked, never blocking the task.
- Pricing: convert plans to the same unit (per month), state the saving, keep the honest billed total visible, identical card structures.

## Pro CSS details
- Alpha borders, not solid hex. Palettes in OKLCH. Necessary gradients `in oklch`.
- Carousel edge fade: `mask: linear-gradient(90deg, transparent, black 15% 85%, transparent)`.
- Icon swap: blur outgoing icon (`filter: blur(4px)`) during the transition only.
- `100dvh` (with `100vh` fallback) for full height shells, modals, sheets.
- `mix-blend-mode: multiply` for white-background product shots on light pages.
- `text-wrap: balance` on headings; `text-wrap: pretty` at most for body.
- Optically center asymmetric icons (play triangles nudge right).
- `text-box-trim: trim-both` or manual adjustment so button text is truly centered.
- Tighter tracking at display sizes (`letter-spacing: -0.02em` around 32 to 64px), positive tracking on small caps labels.
- Frosted glass with `backdrop-filter: blur(12px) saturate(160%)`.
- Hover colors via `color-mix(in oklch, var(--accent) 85%, black)`.
- `scrollbar-gutter: stable`; `scroll-margin-top` equal to sticky header height plus breathing room.

## Motion
- Durations 150 to 300ms. Menus and dropdowns 150 to 250ms; exits about 20% shorter than entrances.
- Ease out for entering and leaving, ease in out for on-screen movement, never ease in. Tune one custom cubic-bezier for the product.
- Buttons `transform: scale(0.97)` on press (~100ms). Entrances from scale 0.95 plus opacity 0, never from 0.
- Stagger lists about 30ms per item; cap total time.
- Popovers grow from their trigger (`transform-origin` at the trigger).
- Tooltips: delay the first, show subsequent ones instantly.
- No animation on keyboard-driven movement or on things used all day. Hover styles only inside `@media (hover: hover) and (pointer: fine)`. Fix hover flicker by moving a child.
- Crossfades get about 2px blur mid-swap. Replacements overlap, never leave a gap; prefer shared-element expansion.
- Traveling items arc, scaling up and growing shadow at the peak.
- Numbers roll like an odometer (with tabular nums).
- Toggles stretch about 12% in motion. No bounce on everyday UI. Zero lag while dragging. All motion interruptible.
- Pulse to confirm small successes. Rubber band at scroll edges.
- Animate only `transform` and `opacity`; `will-change: transform` on the specific animated elements only.
- Frequency law: the more often something is used, the less it animates. Save the full treatment for rare peaks (first success) and endings.
- Name effects instead of asking for "animations": pop in, overshoot, count up, parallax, mask transition, shape morph, kinetic type, typewriter, line draw, light sweep. Two or three per product, matched to moments that matter.
- Fade-in on scroll everywhere, hover animations on everything, cursor beams: overuse is a tell.

## Performance
- Slow screens feel fragile. Budgets stack: feedback 100ms, result 400ms, content in reserved space.
- Design with real content (long names, edge-case numbers, empty accounts), never lorem ipsum.
- The six usual causes of slowness and fixes: too many queries (batch, join, cache); one slow query (index, fewer columns, paginate); huge responses (trim fields, compress, stream); slow work in the request (queue it); distant users (CDN, edge cache); heavy pages (lazy load, less JS, smaller images). Measure first, then fix one cause at a time.
