# Rarible Boxing Stars

`npm i && node build.mjs` bundles `js/`, `style.css`, `roster.json` and `index.template.html` into `../index.html` and writes a new `../version.json`.

- `js/fight.js`, `js/moves.js`, `js/brain.js`, `js/rules.js`: the fight, the punches, the opponents, and the arcade and tournament rules. No browser needed; checked by `node scripts/test-boxing-engine.mjs` from the repo root.
- `js/boxer.js`, `js/pose.js`, `js/anim.js`, `js/ragdoll.js`: the fighters and how they move. `js/stage.js`, `js/fx.js`, `js/camera.js`: arenas, ring, light, effects and cameras. `js/audio.js`, `js/input.js`, `js/main.js`: sound, controls and the game itself.
- `roster.json`: the forty fighters. `bal` is a hidden correction; run `npm run balance` after changing punches or numbers.
- `?dev` on the page exposes `window.G` for scripted play, `?q=low|medium|high|ultra` picks the picture.

Assets: the arenas were made and path-traced in Blender for this game. The fighters are built from MakeHuman core assets (CC0). Punches, crowd, bell, storm and music were made in code; the announcer is the open Kokoro voice (Apache 2.0). All fighters are invented.
