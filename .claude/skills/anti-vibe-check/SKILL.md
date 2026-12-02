---
name: anti-vibe-check
description: Audit and fix the tells that make an app read as AI generated ("vibe coded") across visual design, copy, layout, UI rules with exact numbers, behavior and logic, security, and launch basics (SEO, legal, ops). Use when asked to polish UI, check whether something "looks AI generated", review a screen or page before shipping, run a stress test or interruption test, do a security audit, check launch readiness, or "unslop" a design. Also use before shipping any visible UI change in this repo.
---

# Anti Vibe Check

A checklist distilled from about 300 posts by designers and developers who spot and fix AI generated apps. The root cause behind nearly every item: the model builds the statistically average, happy path version of what was asked, and nothing else. This skill is how you find what it skipped.

## Pick a mode, load only what it needs

| Mode | Use when | Load |
|---|---|---|
| Quick scan | "Does this look AI made?", first look at a page | `references/tells.md` (visual, copy, layout tells) |
| Design audit | Polish a screen, review UI, fix "cheap feel" | `references/tells.md` + `references/ui-rules.md` |
| Behavior and logic | Flows, forms, money, accounts, "test it properly" | `references/behavior-logic.md` |
| Security | Before launch, new endpoint, auth or payment change | `references/security.md` |
| Launch readiness | Going public, SEO, legal, analytics, backups | `references/launch.md` |
| Full pre-ship | "Is this ready to ship?" | All of the above, in that order |
| Build or redesign | Starting a new screen or design direction | `references/fix-process.md` |

`references/sources.md` lists the original posts. Read the reference files on demand. Do not load all of them for a one-screen tweak.

## Workflow

1. **Scope.** Name the screens, flows or endpoints under review. For each screen, state its one job ("What is this screen for, and what should be biggest on it?").
2. **Look at the real thing, not just the code.** Run the app (`node server.js`, then `http://127.0.0.1:3000/`) and screenshot with the pre-installed Playwright at 390px and 1280px wide, in light and dark mode. Many tells (spacing drift, contrast, confetti color, broken dark surfaces) are only visible rendered. Use deviceScaleFactor 1 for screenshots only you look at.
3. **Audit against the reference.** Check each item that applies. Prefer measurable checks (count accent elements, measure gaps, compute contrast, grep for hex values and spacing literals) over impressions.
4. **Report findings before fixing**, unless the user asked for fixes directly. Use the format below.
5. **Fix in passes, in this order:** spacing and color, then typography, then icons, then layout, then motion. Logic and security fixes come before any of them if they exist, because polish on a broken flow is wasted.
6. **Verify each fix** by re-rendering or re-running the failing test. Never report something fixed that you did not re-check. An audit finds roughly half the issues per run; for security and pre-ship reviews, run the pass twice.

## Report format

Group by severity, most severe first:

- **Broken**: loses money, data, access or trust (security holes, double charge, dead buttons, raw errors, lost drafts).
- **Tell**: makes the product read as generated (gradients, filler copy, fake stats, uniform layout).
- **Polish**: off-system values (spacing, radius, type scale, states).

Each finding: `file:line`, what is wrong, the concrete fix with numbers ("card padding 14px and 22px on two screens; use 16px from the scale"), and how you will verify it. No vague advice like "improve spacing".

## Rules when fixing

- Name the defect, fix only that, change nothing else. List how you verified each one.
- Use design tokens. Never add raw hex colors or one-off spacing values in component CSS.
- Real content only: no lorem ipsum, invented stats, fake testimonials, fake logos, or fake chart data.
- Every visible control must work. Remove entry points for anything not built instead of adding "coming soon".
- Do not tell the user it is done until it has been checked against the checklist and the project rules.

## Applying this to the NFL Auction Draft

`CLAUDE.md` wins over this checklist when they conflict. Specific notes:

- **Stack:** vanilla ES modules, no framework, no build. Items about shadcn, Lucide, React Query, native tab bars and App Store review don't apply.
- **Run it:** `npm start` (http://127.0.0.1:3000/). Screenshot at 390px and 1280px. The game is dark-only; check contrast on the muted grey and on the four player colors.
- **Tokens** live at the top of `styles.css` (red-and-black casino theme): `--bg`, `--card`, `--card2`, `--line`, `--text`, `--muted`, `--accent` (red: primary buttons, focus, the active player, at most 3 per screen), `--gold` (money, overalls, the wheel rim only), `--green`/`--red` (status only), `--p0`..`--p3` (player colors). Selected options use the ivory chip (`--text` on `--bg`), not red. No raw hex in new component CSS.
- **Type:** Oswald for headings, Inter for body, both self-hosted in `fonts/`. Don't add a third family.
- **Numbers:** money, overalls, scores and records use `font-variant-numeric: tabular-nums`. Every number on screen comes from the engine; never invent stats.
- **Copy:** short, sports-plain, verb-first buttons ("Open bidding at $3", "Pass · drop out at $4"). No emoji, em dash chains or eyebrow text.
- **Behavior to test:** play full drafts at 2, 3 and 4 players (same device, vs computer, and online with `?transport=bc` in several tabs); tap buttons twice; refresh a guest mid-draft; check popups and the tutorial.
- **Tests:** `node --check app.mjs`, `npm test`, `git diff --check`.
