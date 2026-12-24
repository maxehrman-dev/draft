# NFL Auction Draft

Spin a wheel of all 32 NFL teams and bid on each team's pick with $22. The winner of a pick chooses any player on that
team who fits their lineup (QB, RB, 3 WR, TE, O-Line, K, Defense). When every lineup is full, the teams play each other,
then a 17-game season against the real league, then the playoffs. The deepest playoff run wins.

- **2 to 4 players.** Play online (the host plus up to 3 friends on one link), on one device, or against 1 to 3
  computer players (Rookie, Pro or Hall of Fame).
- **Current or All-Time rosters.** You pick the era every game; the game never picks for you. Current rosters were
  checked against ESPN rosters and depth charts on Dec 23, 2026.
- **Legacy rating** like chess Elo, kept in your browser. Finishing above someone moves it.
- **Share graphic** of the final lineups and results.
- A **tutorial** runs before your first draft. Reopen it any time from "Show me how to play".

## Run it

```bash
npm start      # http://127.0.0.1:3000/ (any static server works; this one sends the production headers)
npm test       # rules, simulation, computer players, replay, ratings
```

No build step and no dependencies. Deploy the folder as a static site; `vercel.json` sets the headers.

## Files

| File | What it does |
|---|---|
| `index.html`, `styles.css`, `app.mjs` | The page, styles, UI and game flow |
| `engine.mjs` | Rules for 2 to 4 seats, seeded randomness, game, season and playoff simulation, ratings. Pure, so it runs in Node |
| `bits.mjs`, `wheel.mjs`, `fx.mjs` | Shared markup and player cards; the wheel; sound, vibration and confetti |
| `results.mjs`, `trophies.mjs` | The results show; trophies and draft awards |
| `dare.mjs`, `dare/index.html`, `og-dare.jpg` | Dare links and today's draft: teams travel inside the link, no server; page and image for link previews |
| `cpu.mjs` | Computer players, fair prices, and the automatic move for absent players |
| `tutorial.mjs` | First-run tutorial |
| `net.mjs` | Online play over PeerJS (WebRTC). `?transport=bc` uses BroadcastChannel so tabs on one machine can play (tests) |
| `share.mjs` | The 1080×1350 results graphic |
| `data.mjs` | Teams, logos and both roster pools |
| `faces.mjs`, `faces-index.json` | Verified ESPN headshots |
| `fonts/` | Self-hosted Inter and Oswald (SIL Open Font License) |
| `tools/check-rosters.mjs` | Compares Current rosters with ESPN's live rosters, injuries and depth charts |
| `tools/build-faces.mjs` | Rebuilds the headshot index after roster edits |
| `tools/serve.mjs` | Local preview server |

## How online play works

The challenger's browser hosts the game. It sends each guest the starting setup, the list of moves and their seat. Each
guest's browser rebuilds the game from those moves with the same engine instead of trusting the host's copy, so everyone
enforces the rules and gets identical results from the shared seed. Guests keep their seat if they refresh. There is no
game server or database; the host keeps the page open. Legacy ratings live in each browser, which is fine among friends
but not tamper-proof.

## Updating rosters

```bash
NODE_USE_ENV_PROXY=1 node tools/check-rosters.mjs --depth   # report: who moved, who's on IR, new starters
node tools/build-faces.mjs                                    # after editing data.mjs
npm test
```

Edit `CURRENT` in `data.mjs`: each position is a list of `[name, ovr]`; O-Line and Defense are units,
`[unitName, ovr, "Notable · Players"]`. OVR values are this game's own 0 to 99 estimates, not an official ratings source.
Team names and logos belong to the NFL and its teams; this is an unofficial fan game.
