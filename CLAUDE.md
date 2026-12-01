# NFL Auction Draft: working notes

A static, dependency-free browser game (vanilla ES modules, no framework, no build). Keep it that way unless asked.

## Rules for changes

- The engine (`engine.mjs`) is the source of truth for every rule and number. UI code never re-implements rules.
- Online play replays the move list on every guest, so any engine change must stay deterministic from the seed.
  Two-player games must keep playing exactly as before; the tests check this.
- Run the `anti-vibe-check` skill on every visible change: screenshot at 390px and 1280px with Playwright, check the
  tells, UI rules and behavior lists, then fix and re-render. No emoji as icons, no em dash chains, no eyebrow text,
  no filler copy, no dead buttons, one filled primary button per screen, nothing readable under 12px, tap targets 44px.
- Colors come from the tokens at the top of `styles.css` (`--p0` to `--p3` are the player colors).
- Rosters: run `tools/check-rosters.mjs` before changing `data.mjs`; rebuild photos with `tools/build-faces.mjs`.

## Check before shipping

```bash
node --check app.mjs
npm test
git diff --check
```
