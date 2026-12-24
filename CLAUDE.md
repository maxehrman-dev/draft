# NFL Auction Draft: working notes

A static, dependency-free browser game (vanilla ES modules, no framework, no build). Keep it that way unless asked.

## Rules for changes

- The engine (`engine.mjs`) is the source of truth for every rule and number. UI code never re-implements rules.
- Online play replays the move list on every guest, so any engine change must stay deterministic from the seed.
  Two-player games must keep playing exactly as before; the tests check this.
- Run the `anti-vibe-check` skill on every visible change: screenshot at 390px and 1280px with Playwright, check the
  tells, UI rules and behavior lists, then fix and re-render. No emoji as icons, no em dash chains, no eyebrow text,
  no filler copy, no dead buttons, one filled primary button per screen, nothing readable under 12px, tap targets 44px.
- Colors come from the tokens at the top of `styles.css` (`--p0` to `--p3` are the player colors, `--felt` marks the wheel, the lot and winners).
- Rosters: run `tools/check-rosters.mjs` before changing `data.mjs`; rebuild photos with `tools/build-faces.mjs`.

## Where things live

- `app.mjs`: state, online host/guest logic, screens, popups, events. Every move goes through `dispatch` then `commit`.
- `bits.mjs`: shared markup (logos, faces, player cards) and `put`, which only touches the page when content changed.
- `wheel.mjs`, `fx.mjs`: the wheel; sounds, vibration, confetti and number rolls. All respect reduced motion.
- `results.mjs`, `trophies.mjs`: the results show; trophies and draft awards. `cpu.mjs` also holds `pickVerdict` and `safeMove`.
- `dare.mjs`: dare links (a whole team in the URL, checked on the way in), today's draft and share messages. No server.
  `faceOff` in the engine plays two linked teams; both people must see the same result, so keep it deterministic.
  Changing `TEAMS` order or the code format breaks links already sent. `dare/index.html` mirrors `index.html` with its own
  link preview, so change both together.
- A draft must never stall: the shot clock, `AWAY_MS` and `safeMove` move it on when a player is slow or gone.
- Popup and move buttons ignore taps for a moment after each move (`ui.lockUntil`), so a double tap can't act for the next player.

## Check before shipping

```bash
node --check app.mjs
npm test
git diff --check
```
