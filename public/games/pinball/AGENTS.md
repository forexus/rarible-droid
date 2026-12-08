# Notes for coding agents (Grok Build and others)

Rarible Droid Pinball: a single-page canvas pinball game. No framework, no dependencies.

- Build: `python3 build.py` joins `src/*.js` into `src/template.html`, inlines `mark.png` and `word.webp`, and writes `index.html`. Ship only `index.html`.
- `src/engine.js`: table geometry (540 x 1040 logical units), physics at 600 Hz, flippers, sensors, scripted ramp paths (`PATHS`).
- `src/rules.js`: scoring. `TYPES` are the three rarities, `MODES` the six Drops, `handle(ev)` receives every switch event.
- `src/render.js`: flat playfield layer drawn to a canvas (art, lamp inserts via `ins(...)`), dot-matrix display. The canvas is the playfield texture.
- `src/render3d.js`: three.js scene: cabinet, walls, bumpers, flippers, ramps, the Ring, balls, camera and lights. Physics stays 2D; table (x, y) maps to world (x, 0, z).
- `src/ui.js`: keyboard and touch input, side panels, main loop. `window.__pin` exposes test hooks (`sim`, `startGame`, `balls`).
- `src/audio.js`: WebAudio sound effects and music, all synthesised.
- `src/template.html`: page markup and CSS tokens (`--volt` is Rarible yellow #faff00).

To report scores to Rarible Droid (points, leaderboards), call your API from `onGameOver()` in `src/ui.js`; `S.score` holds the final score.
Geometry changes need a play test: shots are tuned to the flipper positions.
