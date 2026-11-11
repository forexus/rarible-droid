# DUMP GUYS — knockout on the grid

A 3D battle-royale party game for the browser, built for the **Rarible Droid** floor games. Up to 30 neon "programs" (you plus smart bots) on a strictly yellow-and-black grid run a show of procedurally generated rounds until one is crowned.

Open `index.html` to play. Works on desktop (keyboard + mouse), gamepads and phones (touch controls appear automatically).

## Controls

| Action | Keyboard / mouse | Gamepad | Touch |
|---|---|---|---|
| Run | WASD / arrows | Left stick | Left-side joystick |
| Look | Mouse (click the game to lock) | Right stick | Drag right side |
| Jump | Space | A | JUMP |
| Dive | E, Ctrl or right-click | X / B | DIVE |
| Grab (hold) | Shift or left-click | RT / RB | GRAB |
| Dump Slam (when meter full) | Q or F | Y | SLAM |
| Pause | P | Start | ❚❚ button |

### Movement mechanics
- **Jump-dive**: jump, then dive at the top of the arc to fly much further.
- **Dive under**: diving lowers your profile, so you slide under high bars.
- **Ledge climb**: hold Grab while running into a ledge up to ~2 m high to mantle up.
- **Grab**: hold rivals to slow them, or steal tails in Tail Chase. Grabbed players can jump to break free.
- **Momentum**: moving platforms, spinning discs, conveyors and bounce pads carry you; air momentum is preserved.
- **Collisions**: sweepers, pendulums, punchers, rolling balls, hard landings and dive-tackles knock you flat.
- **Stomp**: land on someone's head to bounce.

### Power-up boxes (glowing yellow "?" cubes)
Turbo (+40% speed) · Spring (super jump) · Shield (knockdown immunity) · Zap (lightning hits the 3 nearest rivals) · Slam (fills the special meter).

### Special: Dump Slam
The meter fills over time and from dives, grabs and getting knocked. When full, press Q to leap and slam down a shockwave that flattens everyone nearby.

## Rounds

| Type | Round | Goal |
|---|---|---|
| Race | **Gauntlet Gallop** | Procedural course built from 6 of 9 segments: sweepers, pendulums, gap jumps with moving/spinning platforms, bumper discs, fake-door walls, ball-rolling slope, conveyor hurdles, side punchers, hex hops. Checkpoints respawn you. |
| Survival | **Spin Cycle** | Jump the low arm, dive under the high arm that appears after 12 s. Both speed up. |
| Hunt | **Tail Chase** | Hold a glowing tail when time runs out. Grab tail-holders to steal. |
| Logic | **Pattern Panic** | Memorize symbols, stand on the one shown on the big screen before the floor drops. |
| Team | **Ball Brawl** | Yellow vs White, push the giant ball into the other goal. Losers are out (tie → overtime). |
| Final | **Tile Tumble** | Hex tiles crumble under your feet across 2–3 layers. Last one standing wins the crown. |

A show starts with a race, then picks varied rounds sized to the field, and goes to the final once 7 or fewer remain. Every level is generated from a fresh seed.

## Bots
Once you qualify or get eliminated, the round auto fast-forwards at 6× (tap the button to watch at normal speed), so you never wait on the bots.

Each bot has a skill rating (Settings → easy / normal / hard). They follow course waypoints, time jumps over sweepers, dive under high bars, wait out pendulums, jump-dive gaps, mantle ledges, pick doors and remember which were fake, chase and flee in Tail Chase, memorize tiles (imperfectly) in Pattern Panic, play attacker/defender roles in Ball Brawl, pick safe tiles in the final, grab pickups, and occasionally grief you.

## Tech
- three.js 0.160 (bundled), custom kinematic physics (sphere-vs-oriented-box/cylinder, moving-platform carry, rolling balls), substepped at 90 Hz+.
- All textures, the sky, the neon void grid and every sound effect and music track are generated procedurally at runtime: no asset downloads.
- Post-processing: ACES tone mapping, Unreal bloom, PCF soft shadows, additive light trails.
- Graphics quality auto-drops on phones; change it in Settings.
- Profile, settings and crown count persist in `localStorage`.

## Integration
See `GROK_INTEGRATION.md` for adding this game to the Rarible Droid with Grok Build, including the result message the game sends for awarding points.

## Files
- `index.html`: the complete game (three.js and everything else bundled inline). This is what the Droid embeds.
- `assets/game-card.jpg`: 1280×720 card for the games list.
- `og.jpg` (1200×630), `x-banner.jpg` (1200×264), icons and `manifest.webmanifest`: share and install art for the standalone page.
- `media/`: in-game screenshots.
- `source/`: readable ES-module source. Rebuild with `cd source && npm install three@0.160.0 esbuild@0.21.5 && node build.mjs`, then copy `source/dist/index.html` over `index.html`.
