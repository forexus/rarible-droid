# Rarible Boxing Stars

`npm i && node build.mjs` bundles `js/`, `style.css`, `roster.json` and `index.template.html` into `../index.html` and writes a new `../version.json`.

- `js/fight.js`, `js/moves.js`, `js/combos.js`, `js/brain.js`, `js/rules.js`: the fight, the punches, the named combinations, the opponents, and the arcade and tournament rules. No browser needed; checked by `node scripts/test-boxing-engine.mjs` from the repo root.
- `js/boxer.js`, `js/pose.js`, `js/anim.js`, `js/motion.js`, `js/down.js`: the fighters and how they move: recorded punches laid over the guard and aimed at the real target, recorded falls and get-ups. `js/stage.js`, `js/fx.js`, `js/camera.js`: arenas, ring, light, effects and cameras. `js/audio.js`, `js/input.js`, `js/main.js`: sound, controls and the game itself.
- `roster.json`: the forty fighters. `cb` holds their combos as [name, buttons, finisher]: j jab, c cross, h hook, u uppercut, b behind it for the body; the last one is the signature. `bal` is a hidden correction; run `npm run balance` after changing punches or numbers.
- `tools/motion`: `python3 bake.py <folder>` turns the BVH files 13_17, 13_18, 14_01, 14_02, 14_03, 15_13, 17_10, 90_18, 140_01, 140_03 and 140_08 into `../assets/f/motion.bin` (needs numpy and scipy).
- `?dev` on the page exposes `window.G` for scripted play, `?q=low|medium|high|ultra` picks the picture.

Assets: the arenas were made and path-traced in Blender for this game. The fighters are built from MakeHuman core assets (CC0). Punches, crowd, bell, storm and music were made in code; the announcer is the open Kokoro voice (Apache 2.0). All fighters are invented.

Movement: the data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. It is free to use, also commercially.
