# Adding Dump Guys to the Rarible Droid

Dump Guys is a finished 3D knockout party game. Everything it needs is already in this folder, and `index.html` runs on its own (three.js, physics, bots, audio and art are bundled inline). Nothing needs to be installed or built.

The only work left is wiring it into the Droid the same way the other Rarible Originals are wired:

1. **A play page** at `/play/dump-guys` that embeds `/games/dump-guys/index.html?embed=1` in an iframe, like `src/routes/play/r-stack.tsx`.
2. **A card in the games list** in `src/routes/play/index.tsx`, using `/games/dump-guys/assets/game-card.jpg` as the poster. There is no promo video, so leave `video` and `webm` out.
3. **Point credit** from the message the game sends when a show ends for the player (below).

## Result message

The game sends exactly one message per show to the page that embeds it, on the same origin:

```js
{
  channel: 'dump-guys-run-end',
  source: 'dump-guys',
  type: 'show-result',
  run: 1794357967734,  // unique per show; use it to avoid double-crediting
  crowned: false,      // true if the player won the final
  place: 12,           // finishing place (1 = crowned)
  rounds: 1,           // rounds the player took part in
  players: 20,         // players in the show
  winner: null,        // winner's name when the show ran to the end
  points: 18           // suggested credit: 100 for a crown, otherwise
                       // 10 per round played plus a placement bonus, capped at 60
}
```

It is sent when the player is eliminated, or when the show ends with the player still in it. Treat it like the other games' run-end messages: check `event.origin === window.location.origin` and `event.source === frame.contentWindow`, skip it in practice mode, and credit at most once per `run`.

## Prompt to paste into Grok Build

```
Add the game in public/games/dump-guys/ to the Droid as a new Rarible Original.
It is already finished: do not rewrite, rebuild or restyle anything inside
public/games/dump-guys/.

1. Create src/routes/play/dump-guys.tsx, following src/routes/play/r-stack.tsx:
   - Shell + NeedLink layout, eyebrow "Rarible Originals", title "Dump Guys",
     copy: "Twenty runners. Five knockout rounds on the neon grid. One crown.
     Win the show for 100 points."
   - iframe src="/games/dump-guys/index.html?embed=1", title "Dump Guys 3D
     knockout party game", allow="autoplay; fullscreen; gamepad", same classes
     and height style as R-Stack.
   - Listen for window "message" events where event.origin is
     window.location.origin, event.source is the iframe's contentWindow and
     event.data.channel === "dump-guys-run-end". Credit
     min(100, max(0, floor(event.data.points))) once per event.data.run with
     useFloor.getState().movePoints("me", amount, "Dump Guys", "earn"), skip it
     when usePractice() is on, and toast "+N Dump Guys" (or res.note if it fails).
   - No custom controls component is needed; the game has its own pause and
     touch controls.
2. In src/routes/play/index.tsx add to the `originals` list:
   { href: "/play/dump-guys", title: "Dump Guys",
     copy: "Race, survive and grab your way to the crown. 100 points for a win.",
     poster: "/games/dump-guys/assets/game-card.jpg" }
3. Run the app, open /play/dump-guys, start a show, and confirm the game loads
   inside the page and that being eliminated in round 1 credits points once.
```

## Good to know

- `?round=final` (or `race`, `survival`, `hunt`, `logic`, `team`) after `index.html` forces the first round type, which makes testing quicker: `/games/dump-guys/index.html?embed=1&round=final`.
- The game saves its own settings, profile and crown count in `localStorage` under `dumpguys.*` keys. It doesn't need the Droid's database or sign-in.
- It loads the Orbitron and Rajdhani fonts from Google Fonts and falls back to system fonts if they're blocked.
- Points are a client-side claim, the same as the Droid's other arcade games, so the 100-point cap is the safeguard.

## Files to serve (rebuild, December 2026)
Serve `index.html` **and `playroom.js`** from the same folder. `playroom.js` is the Playroom Kit library for online play and is fetched only when a player presses "Play online". The result message (`channel: 'dump-guys-run-end'`) is unchanged.

Invite links: the play page forwards `#r=ROOMCODE` from its own address to the game iframe, so `/play/dump-guys#r=ROOMCODE` drops a friend straight into that room.
