# DUMP GUYS — knockout party in orbit

A 3D battle-royale party game for the browser, built for the **Rarible Droid** floor games. Up to 30 beans (you plus smart bots, or friends online) race and brawl across floating islands of navy blocks until one is crowned.

Open `index.html` to play. Works on desktop (keyboard + mouse), gamepads and phones (touch controls appear automatically).

## Controls

| Action | Keyboard / mouse | Gamepad | Touch |
|---|---|---|---|
| Run | WASD / arrows | Left stick | Left-side joystick |
| Look | Mouse (click the game to lock) | Right stick | Drag right side |
| Jump | Space | A | JUMP |
| Dive | E, Ctrl or right-click | X / B | DIVE |
| Grab (hold) | Shift or left-click | RT / RB | GRAB |
| Special move (when meter full) | Q or F | Y | button shows its name |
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

### Special moves (pick one under Customize)
The meter fills over time and from dives, grabs and getting knocked. When full, press Q.
- **Dump Slam**: leap up and crash down in a shockwave that flattens everyone nearby.
- **Comet Dash**: rocket forward, knocking rivals out of the way.
- **Gravity Well**: pull nearby rivals in for a moment, then blast them away.

## Rounds

| Type | Round | Goal |
|---|---|---|
| Race | **Gauntlet Gallop**, **Dizzy Heights**, **Sky Climb** | Procedural course built from 6 of 14 segments (also fans, carousels, crumbling bridges, step climbs, meteor alleys): sweepers, pendulums, gap jumps with moving/spinning platforms, bumper discs, fake-door walls, ball-rolling slope, conveyor hurdles, side punchers, hex hops. Flagged checkpoints sit on the solid bridge before each section, so a respawn never drops you into a gap. |
| Race | **Summit Scramble** | A final variant: first to climb to the crown wins. |
| Survival | **Spin Cycle** | Jump the low arm, dive under the high arm that appears after 12 s. Both speed up. |
| Survival | **Meteor Storm** | Warning rings show where meteors land; they knock you flat and smash blocks away. |
| Collect | **Key Rush** | Grab 5 golden keys before the qualifying spots run out. |
| Hunt | **Tail Chase** | Hold a glowing tail when time runs out. Grab tail-holders to steal. |
| Logic | **Pattern Panic** | Memorize symbols, stand on the one shown on the big screen before the floor drops. |
| Team | **Ball Brawl** | Yellow vs White, push the giant ball into the other goal. Losers are out (tie → overtime). |
| Final | **Tile Tumble** | Hex tiles crumble under your feet across 2–3 layers. Last one standing wins the crown. |

A show starts with a race, then picks varied rounds sized to the field, and goes to the final once 7 or fewer remain. Every level is generated from a fresh seed.

## Bots
Once you qualify or get eliminated, the round auto fast-forwards at 6× (tap the button to watch at normal speed), so you never wait on the bots.

Each bot has a skill rating (Settings → easy / normal / hard). They follow course waypoints, time jumps over sweepers, dive under high bars, wait out pendulums, jump-dive gaps, mantle ledges, pick doors and remember which were fake, chase and flee in Tail Chase, memorize tiles (imperfectly) in Pattern Panic, play attacker/defender roles in Ball Brawl, pick safe tiles in the final, grab pickups, and occasionally grief you.

## Online play (Playroom Kit)
**Play online** opens the game's own lobby (room code, invite link, player list with Rarible Droid names and pictures); Playroom Kit carries the connection with its built-in lobby switched off (game ID in `source/js/net.js`). Up to 30 people per room; empty places up to the "players per show" setting are filled with bots.
- Each player simulates their own bean and sends its position and velocity about 12 times a second (bots about 7). Every update carries its send time on a shared clock, so the receiver places the puppet where its owner is now (position + velocity x age, up to 0.6 s) and keeps it moving between updates. The HUD shows the measured delay as `NET n ms`.
- An online show that starts with at least two people pays 1,000 points for the win (solo: 100).
- The host simulates the bots, picks the rounds and rules on finishing places, keys, tails and results.
- Obstacles are a pure function of a shared seed and a shared clock, so everyone sees the same course.
- Ball Brawl (team round) is left out online.
- Field size online: up to 6 people play in a field of 12, up to 12 people in 20, more in 30 (never more than the "players per show" setting). Bots are most of the traffic.
- Hits you deal to someone else's bean show at once on your screen (knock-back, stars, sound); their machine confirms a moment later. Tail steals show at once too, and the host's ruling corrects them if needed.
- `playroom.js` (the Playroom library) is only downloaded when someone presses Play online.
- Invite link on the site: `/play/dump-guys#r=R<CODE>` (the lobby has a copy button), or type the code under Play online.
- CSS animation names are prefixed `dg-` because Playroom's script adds its own global styles (its `slideIn` used to shift the results table).
- Open rooms: a host can leave the room "Open to everyone" (default) or switch to "Invite only". Open rooms waiting in the lobby are listed under Play online with a Join button. The list lives in the bot (`/v1/dg/rooms/list`, `/v1/dg/rooms/set`, in memory, entries expire after 40 s) and is reached through the play page, so it only appears on the site.
- Local test without Playroom servers: open two tabs on `index.html?mp=local&room=test&want=2`.

## Tech
- three.js 0.160 (bundled), custom kinematic physics (sphere-vs-oriented-box/cylinder, moving-platform carry, rolling balls), substepped at 90 Hz+.
- Characters, hats and props are modelled in Blender and shipped as `source/models.glb` (278 KB, meshopt-compressed, embedded in the page). Each model is one merged mesh with a single shared material, so a body part is one draw call.
- Platforms are assembled from identical 2 x 2 x 2 rounded blocks (one instanced draw call per platform), so textures never stretch.
- Textures, sky, cloud sea, sound effects and music are generated at runtime.
- Post-processing: ACES tone mapping, bloom, a lens pass (impact punch, speed blur, flash), PCF soft shadows.
- Graphics quality auto-drops on phones; change it in Settings.
- Profile, settings and crown count persist in `localStorage`.
- Test hooks: `?round=race|dizzy|skyway|climb|survival|storm|hunt|keys|logic|team|final`, `?segs=gaps,steps,...`, `DumpGuys.simulate(seconds)`.

## Building
```
cd source
npm install
node build.mjs     # writes ../index.html and ../playroom.js
```

## Integration
See `GROK_INTEGRATION.md` for adding this game to the Rarible Droid with Grok Build, including the result message the game sends for awarding points.

## Files
- `index.html`: the complete game (three.js and everything else bundled inline). This is what the Droid embeds.
- `assets/game-card.jpg`: 1280×720 card for the games list.
- `og.jpg` (1200×630), `x-banner.jpg` (1200×264), icons and `manifest.webmanifest`: share and install art for the standalone page.
- `media/`: in-game screenshots.
- `source/`: readable ES-module source. Rebuild with `cd source && npm install three@0.160.0 esbuild@0.21.5 && node build.mjs`, then copy `source/dist/index.html` over `index.html`.
