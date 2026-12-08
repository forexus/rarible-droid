# R-Pool — Rarible Droid Arcade package

Brief for Grok Build: add this game to Rarible Droid (https://rarible-droid.grok.me/).
A second package, `r-snooker`, ships alongside this one and follows the same contract.

## What to do

1. Host this folder as static files at `/games/r-pool/` (keep the file names).
2. Add a game card for **R-Pool** to the **Arcade** section, in the same card style as the existing games (Dump Guys, Rariman, R-Stack, R-Snakes):
   - Card media: `thumbnail.mp4` (fallback `thumbnail.webm`), muted, looped, autoplay, playsinline, with `poster.jpg` as the poster. 960x540, 16:9, 10 s, no audio.
   - Title: `R-Pool`
   - Description: `8-ball in full 3D with real spin physics. Beat the Droid to the 8-ball.` followed by the points line you configure in step 4.
   - Clicking the card opens `/games/r-pool/index.html` the same way the other games open (full-screen iframe or route). The game fills whatever viewport it is given and works in portrait and landscape, mouse and touch.
3. **Move the Arcade section above the Casino section** on the page. Put `r-pool` and `r-snooker` next to each other in Arcade.
4. Award points from the game's events (below), using the same points service the other games use.

## Files

| File | Purpose |
|---|---|
| `index.html` | The whole game in one file (three.js r128 is inlined, MIT). No build step, no server code, no network calls except an optional Google Font. |
| `thumbnail.mp4` / `thumbnail.webm` | Card thumbnail video |
| `poster.jpg` | Still for the card before the video loads |
| `rarible-logo.png` | Rarible logo used in the game |
| `game.json` | The same metadata in machine-readable form |

## Events for points

The game posts messages to the embedding page with `window.parent.postMessage(msg, '*')`, and also fires a DOM `CustomEvent('rarible-droid-game', {detail: msg})` on its own `window` for same-document embeds.

```js
window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.source !== 'rarible-droid-game' || m.game !== 'r-pool') return;
  if (m.event === 'game_over' && m.win) awardPoints(/* your value */);
});
```

| event | fields |
|---|---|
| `ready` | game loaded |
| `game_start` | `mode` (`ai` or `pvp`), `skill` (0 Rookie, 1 Pro, 2 Shark) |
| `game_over` | `win` (true only when the player beat the Droid), `winner` (0 = player 1, 1 = Droid / player 2), `mode`, `skill`, `reason` |

Notes for points:
- `win` is always false in 2-player mode, so local hot-seat games cannot farm points.
- Suggested rule, to match the other cards: a fixed number of points per win against the Droid, optionally scaled by `skill`. The point values are yours to set; none are hard-coded in the game.
- Events come from the browser, so treat them like the other client-side games: validate the embedding origin (`e.origin`) and rate-limit awards server-side.

## Game summary

8-ball: break, open table, solids vs stripes, fouls give ball in hand, pot the 8 last to win.
Player vs Droid (three skill levels) or two players on one device. Controls: drag to aim, pull the power bar and release to shoot, red dot sets spin, TOP/3D switches camera. Sound starts on the first tap.
