# Trickmaster

Jet ski tricks on the open sea. One page (`../index.html`), three.js inside, everything else in `../assets`.

- `node build.mjs` bundles `js/`, `style.css` and `index.template.html` into `../index.html` and writes `../version.json`. `node_modules` is a link to the one of Rarible Golf.
- `js/sea.js` the waves: one sum of swells for the physics and the shaders. `js/ocean.js` the water, `js/stage.js` sky, weather, light, finishing. `js/ride.js` hull, jumps, turns, tricks, landings, scoring (no graphics, runs in Node). `js/course.js` ramps, rings, yacht, rogue waves, weather over a run. `js/poses.js` the forty tricks as body poses, `js/rig.js` the skeleton solver, `js/goals.js` challenges and lessons.
- `?dev` gives `window.G`, `?q=low|medium|high|ultra` sets the picture.
- `node scripts/test-trickmaster-engine.mjs` (from the repository root) checks the rules.
- The arcade run is ranked: the page gets `request-start` and `gameover` messages. Limits for a run live in `deploy/bot/game_boards.py`.

The rider is built on the MakeHuman core body (CC0). Jet ski, boats, animals, skies of the night, sounds, music and announcer were made for this game.
