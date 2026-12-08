# Solvable — Rarible Droid Arcade package

Brief for Grok Build: add this game to Rarible Droid (https://rarible-droid.grok.me/). Same contract as the other Arcade packages.

## What to do

1. Host this folder as static files at `/games/solvable/` (keep the file names).
2. Add a game card for **Solvable** to the **Arcade** section, in the same card style as the existing games:
   - Card media: `thumbnail.mp4` (fallback `thumbnail.webm`), muted, looped, autoplay, playsinline, with `poster.jpg` as the poster. 960x540, 16:9, 10 s, no audio.
   - Title: `Solvable`
   - Description: `Gravity-shifting 3D ball puzzle. Roll every face of the floating blocks, find the keys and reach the exit before time runs out.` followed by the points line you configure in step 3.
   - Clicking the card opens `/games/solvable/index.html` the same way the other games open (full-screen iframe or route). The game fills whatever viewport it is given, portrait or landscape, keyboard or touch.
3. Award points from the game's events (below), using the same points service the other games use.

## Files

| File | Purpose |
|---|---|
| `index.html` | The whole game in one file (three.js r128 is inlined, MIT). No build step, no server code, no network calls except an optional Google Font. |
| `thumbnail.mp4` / `thumbnail.webm` | Card thumbnail video |
| `poster.jpg` | Still for the card before the video loads |
| `rarible-logo.png` | Rarible logo used in the game |
| `game.json` | The same metadata in machine-readable form |

## Events for points

The game posts messages to the embedding page with `window.parent.postMessage(msg, '*')`, and also fires a DOM `CustomEvent('rarible-droid-game', {detail: msg})` on its own `window`.

```js
window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.source !== 'rarible-droid-game' || m.game !== 'solvable') return;
  if (m.event === 'level_complete') awardPoints(/* per level */);
  if (m.event === 'game_over') awardPoints(/* from m.win, m.level or m.score */);
});
```

| event | fields |
|---|---|
| `ready` | game loaded |
| `game_start` | new run started |
| `level_complete` | `level` (1-15), `bonus` (true for a bonus round), `score` so far |
| `game_over` | `win` (true when all 15 levels are cleared), `score`, `level` reached, `levels` (15) |

Notes for points:
- No point values are hard-coded in the game. Simple rules that match the other cards: a fixed number of points per level cleared, or 1 point per N score.
- Events come from the browser, so validate the embedding origin (`e.origin`) and rate-limit awards server-side, as with the other client-side games.

## Game summary

Original 3D puzzle: a ball rolls over floating blocks and gravity follows the face it is on, so it can roll around edges, up walls and upside down. Collect every key to open the exit before the hourglass runs out. 15 levels in three worlds (Dawn Reef, Ember Forge, Neon Void) plus bonus rounds unlocked by collecting five fruit. Three lives.
Pickups: keys, coins, gems, fruit, hourglass (flips the timer), sunglasses (reveal hidden blocks), lethargy pill (slows you). Blocks and hazards: ice, crumbling and invisible blocks, boost pads, transporters, fixed and moving spikes, fire patches, lightning gates and patrolling captors.
Every level layout is checked by a built-in solver, which also powers the in-game SOLVE hint (costs 300 score).
Controls are listed under "How to play" on the title screen.
