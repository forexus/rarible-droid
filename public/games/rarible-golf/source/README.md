# Rarible Golf

`npm i && node build.mjs` bundles `js/`, `style.css` and `index.template.html` into `../index.html` and writes a new `../version.json`.

- `js/physics.js`, `js/course.js`, `js/rules.js`: ball flight, the nine holes, the rules and the Droid. No browser needed; checked by `node scripts/test-golf-engine.mjs` from the repo root.
- `js/stage.js`, `js/land.js`, `js/gl.js`: the picture. `js/golfer.js`, `js/clubs.js`, `js/props.js`: golfers, clubs, pin, tracer, weather. `js/main.js`: the game itself.
- `?test=1` on the page exposes `window.RG` for scripted play.

Assets: skies, trees, turf, sand and rock were made in Blender for this game. The golfers are built from MakeHuman core assets (CC0). Sounds and music were made in code.
