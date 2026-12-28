# Rarible Droid: security review findings

Review date: 2026-12-11. Scope: website (`src/`, `public/`), Discord bot (`deploy/bot/`), Supabase SQL (`deploy/supabase/`).
Reviewed by reading code only. No live service was attacked.

> **Do not put this file in `public/`.** Everything in `public/` is downloadable from the live site.
> This file describes working exploits. Keep it in the private repo only.

## How the system fits together (read this first)

- **Website** (`rarible-droid.grok.me`): built and hosted by Grok on Vercel.
- **Bot** (`deploy/bot/`): one Python process on one Heroku dyno. It runs the Discord commands *and* a web API (`/v1/...`).
- **Database**: Supabase. Only the bot writes to it.
- **Identity**: the `/verify` link (`d` = Discord ID, `t` = time, `s` = signature). It works like a password for 30 days (7 when this was written; `/signout` ends it at once, staff actions want one from the last 24 hours).

**Key fact:** the website function `callBot` (`src/lib/bot-proxy.ts`) forwards *any* request from *anyone* to the bot and adds the secret `BOT_API_TOKEN` itself. So the token keeps nobody out. Any member, or anyone with alt Discord accounts, can send the bot whatever they want as themselves. Every bot endpoint must therefore be safe against a scripted, malicious member.

## Summary

| ID | Severity | Title |
|---|---|---|
| C1 | Critical | Idle farming: run budget grows forever |
| C2 | Critical | Tic Tac Toe card table pays the player on average |
| C3 | Critical | Poker: leaving mid-hand refunds your bets |
| C4 | Critical | Blackjack: leaving refunds the bet, even after doubling |
| C5 | Critical | Floor Rush pays points with no stake and no limit |
| C6 | Critical | Points at tables live only in bot memory: a restart deletes them |
| H1 | High | Mobile wallet links send the member's login link to wallet companies |
| H2 | High | One request can stall the whole bot, Discord included |
| H3 | High | Anyone can burn the Rarible API key and take the sales feed down |
| H4 | High | Website card tables (`playTable`) check no identity |
| M1 | Medium | One bad roulette bet freezes roulette and Floor Rush until restart |
| M2 | Medium | Re-running `schema.sql` makes wallets public again |
| M3 | Medium | Visitor IP can be faked |
| M4 | Medium | Game roles earned by spamming tiny claims; points moved between alts |
| M5 | Medium | No rate limits anywhere; memory caches grow forever |
| L1 | Low | Usernames are not signed (anyone can appear as "rarible") |
| L2 | Low | Raffle draw cannot be proven fair; staff can redraw |
| L3 | Low | Dead or unsafe code: `finishDiscordLogin`, old `/v1/games/slots`, `/v1/games/roulette` |
| L4 | Low | Staff status granted by the username "rarible" instead of an account ID |
| L5 | Low | Bot address published in `public/deploy.json` for no reason |
| P1 | Process | Anyone can deploy anything with no review (Grok Publish, `git push heroku`, SQL pasted by hand) |

---

## Critical

### C1. Idle farming: run budget grows forever
- **Where:** `deploy/bot/rarible_droid.py`, `run_budget_problem` and `start_run`.
- **Problem:** the amount a game may pay is `RUN_RATES[game] × (now − started)`, with no cap on how long a run lasts.
- **Exploit:** call `/v1/runs/start {game: "R-Ari"}` once. Then post `/v1/points {kind: "earn", reason: "R-Ari", delta: <max>}` on a timer without playing. That is about 345,000 points a day per account, and they count toward weekly winners.
- **Fix:**
  - cap a run's length, for example 30 minutes, and the total it can pay;
  - require regular heartbeats from the game;
  - add a daily earn cap per game per member.
- **Verified fixed when:** a test starts a run, jumps the clock forward 24 hours, and a large claim is refused. A daily cap test refuses claims past the cap.

### C2. Tic Tac Toe card table pays the player on average
- **Where:** `deploy/bot/house_games.py`, the bot decision logic and `apply_bet`.
- **Problem:** facing a bet, the bots fold almost every hand.
- **Exploit:** deal with a stake of 100, then always `bet`, and `call` when asked. A 100,000-hand simulation measured about **+134 points per 100-point hand**.
- **Fix:** rewrite the bot decisions so the house keeps an edge. Add a simulation test that runs in CI.
- **Verified fixed when:** a simulation test of at least 100,000 hands per strategy (always bet, always check, always fold, random) shows **negative** average profit for the player for every strategy.

### C3. Poker: leaving mid-hand refunds your bets
- **Where:** `deploy/bot/rooms.py`, poker `leave`.
- **Problem:** when no other human is seated, `leave` adds the chips you already put in this hand (`totalIn`) back to your stack before cashing out.
- **Exploit:** raise every hand. If the hand goes badly, `leave` before your last action, then sit down again. Losses never count.
- **Fix:** a player who leaves mid-hand loses what they put in.
- **Verified fixed when:** a test sits a player, puts chips in, leaves mid-hand, and the player gets back no more than their stack *without* the chips already bet.

### C4. Blackjack: leaving refunds the bet, even after doubling
- **Where:** `deploy/bot/rooms.py`, blackjack `leave`.
- **Problem:** leaving during `phase == "play"`, before the result, refunds the whole bet, including the doubled part.
- **Exploit:** `double`, look at the third card, and `leave` if it's bad.
- **Fix:** once cards are dealt, the bet is lost on leave.
- **Verified fixed when:** a test deals, doubles, leaves, and gets no refund.

### C5. Floor Rush pays points with no stake and no limit
- **Where:** `deploy/bot/rooms.py`, rush `move` and the payout in tick.
- **Problem:**
  - `move` teleports the player to any `x`, with no speed limit;
  - the view shows every falling item;
  - catches are paid straight from `award`.
- **Exploit:** poll about 4 times a second and move under every valuable drop. About 800,000 points a day per account.
- **Fix:** remove the payout, or add a stake. Limit movement speed per tick, and cap earnings per round and per day.
- **Verified fixed when:** a test sends `move` to x=0 then x=max in back-to-back calls, and the player moves only the allowed distance. A test of earnings over a simulated day stays under the cap.

### C6. Points at tables live only in bot memory: a restart deletes them
- **Where:** `deploy/bot/rooms.py`. Poker sit takes the buy-in from the database. After that, chips, bets, blackjack bets and roulette stakes exist **only in memory**. The bot has no shutdown handler.
- **Problem:** Heroku restarts every dyno about once a day, on every deploy, and on every crash. Each restart permanently deletes every seated player's buy-in and open bets.
  - Combined with M1: one bad bet freezes the wheel, staff restart the bot, and everyone's stakes are gone.
  - It also prevents running a second copy of the bot, because the anti-cheat run tickets and locks would stop working. The bot is a single point of failure.
- **Fix (short term):** on shutdown (SIGTERM), refund every open stake and buy-in before exiting.
- **Fix (proper):** keep table state (seats, chips, open bets) in Supabase, and change it in the same transaction as the points. On startup, refund anything left open.
- **Verified fixed when:** a test seats players, places bets, triggers the shutdown handler, and every player's balance is back to where it was before they sat down.

## High

### H1. Mobile wallet links send the member's login link to wallet companies
- **Where:** `src/lib/wallet-mobile.ts`, `walletTarget` and `walletBrowseLink`.
- **Problem:** the `/verify` credential (`d`, `t`, `s`) is put in the link's `#` part. The code comment says this keeps it off the network. But for Phantom, Solflare, Backpack and OKX, the whole link is encoded *into the wallet company's own URL*. The credential then reaches their servers and logs.
- **Impact:** whoever reads those logs can act as the member for 7 days. If the member is staff, that includes bans and adjusting points.
- **Fix:** never put `t` or `s` in a link to a third party. Use a short-lived, single-use code that the bot swaps for the session, or ask the user to open their `/verify` link again inside the wallet browser.
- **Verified fixed when:** a test builds the link for every wallet, and the output never contains the signature or stamp values in any form, encoded or not.

### H2. One request can stall the whole bot, Discord included
- **Where:** `deploy/bot/rarible_droid.py`, all Supabase calls.
- **Problem:** the Supabase client is synchronous and called directly inside async handlers, so each database call freezes the bot's single event loop.
  - `GET /v1/leaderboard` needs no login and makes 2 database calls.
  - About 5–10 requests a second stalls the bot. Discord commands time out and the Discord connection can drop.
- **Fix:**
  - run Supabase calls with `asyncio.to_thread(...)`, or use the async client;
  - cache the leaderboard and roles for 30–60 seconds;
  - set 5-second timeouts on all outbound calls;
  - add rate limits (see M5).
- **Verified fixed when:** a test makes the database call artificially slow (2 seconds), fires 20 leaderboard requests at once, and a separate simple request still answers in under 200 ms.

### H3. Anyone can burn the Rarible API key and take the sales feed down
- **Where:** `src/lib/tape.ts` and `src/lib/tape.server.ts`, `loadFloorTape` and `fetchFloorTape`.
- **Problem:** sending any `raribleKey` skips the cache, yet the server's own `RARIBLE_API_KEY` is still used. Each call makes about 10 upstream requests. A single "too many requests" reply turns the feed off for 6 hours.
- **Fix:** ignore `raribleKey` from the browser, or only accept it from a verified staff session. Always serve the cache or the in-flight request.
- **Verified fixed when:** a test calls `loadFloorTape("anything")` twice quickly with the upstream fetch mocked, and the upstream is hit only once.

### H4. Website card tables (`playTable`) check no identity
- **Where:** `src/lib/pit.ts` and `src/lib/pit-engine.server.ts`, `playLoaded`.
- **Problem:** `discord_id` and `points` are taken straight from the request, so anyone can act as anyone. `void` removes another player.
  - The state also lives in memory on Vercel, which runs several separate copies, so players can end up at different tables.
- **Fix:** remove these tables if the bot's `/v1/rooms` replaces them. Otherwise require and check the signed link, and keep the state in the database.
- **Verified fixed when:** the tables are removed, or a test sends a request for another member's `discord_id` without that member's signature and it is refused.

## Medium

### M1. One bad roulette bet freezes roulette and Floor Rush until restart
- **Where:** `deploy/bot/rooms.py`, roulette `place` and `_covers`.
- **Exploit:** a bet with `spot: "sp-a-b"` is accepted. At payout, `int("a")` crashes on every tick, so the wheel stays "spinning" forever and Floor Rush stops too.
- **Fix:** only accept bet spots from a fixed list of valid spots. Catch errors per table in the tick loop so one table cannot stop the others.
- **Verified fixed when:** a test places `sp-a-b`, `st-x`, `cr-`, `sx-99` and a 16-character junk spot, all are refused, and a normal spin still pays out.

### M2. Re-running `schema.sql` makes wallets public again
- **Where:** `deploy/supabase/schema.sql` (creates `profiles_read` for `anon`) and `security-hardening.sql` (drops it). `DEPLOY.md` says schema.sql is "safe to run again".
- **Problem:** after a re-run, anyone holding the public anon key can read every wallet, country, ban and admin flag. `user_roles`, `raffle_tickets` and `channel_config` are also readable.
- **Fix:** delete those `create policy ... to anon` lines from `schema.sql`, or move the hardening into `schema.sql`. Fix the note in `DEPLOY.md`.
- **Verified fixed when:** no `create policy` for `anon` on `profiles`, `user_roles` or `raffle_tickets` remains in any SQL file. Running `schema.sql` then `security-hardening.sql`, in either order, leaves anon unable to read `profiles`.

### M3. Visitor IP can be faked
- **Where:** `src/lib/client-ip.ts`, `trustedClientIp`.
- **Problem:** it believes a `cf-connecting-ip` header sent by anyone. This dodges the duplicate-account check. If `DUPLICATE_IP_PAUSE` is ever turned on, it can also be used to get other accounts paused.
- **Fix:** on Vercel, read only `x-vercel-forwarded-for` / `x-real-ip`. Trust `cf-connecting-ip` only if the site really sits behind Cloudflare and Cloudflare is verified.
- **Verified fixed when:** a test sends a request with a fake `cf-connecting-ip` and the IP used is the real one, not the fake.

### M4. Game roles earned by spamming tiny claims; points moved between alts
- **Where:** `game_play_count` in `rarible_droid.py`, and the poker table.
- **Problem:** each ledger row counts as one "play", so many 1-point claims satisfy play-count requirements. Points can also be moved between alt accounts by losing on purpose at poker.
- **Fix:** count real runs, not ledger rows. Watch for chip dumping between the same accounts.
- **Verified fixed when:** a test makes 50 one-point claims in one run, and the play count goes up by 1, not 50.

### M5. No rate limits anywhere; memory caches grow forever
- **Where:** the bot HTTP API (`limited()` is only used for Discord commands) and the website server functions. `_ip_seen`, `_ip_recent` and `_dup_logged` never shrink.
- **Fix:**
  - add a per-IP and per-member rate limit middleware on the bot;
  - turn on the Vercel or Cloudflare firewall rate limit;
  - bound those caches (time-based or LRU).
- **Verified fixed when:** a test sends 100 requests in 1 second from one member and the extra ones get HTTP 429. The caches stay under a fixed size after 100,000 different IPs.

## Low

### L1. Usernames are not signed
The signature covers only the Discord ID and time, and the `u` name is trusted as sent. Anyone can appear as "rarible" or as another member's name on the leaderboard, raffles and tables. **Fix:** take the name from Discord on the bot side.

### L2. Raffle draw cannot be proven fair
The shuffle hash is made *after* the draw, and staff can redraw (`again: true`) until they like the winner. **Fix:** publish a hash of a secret seed before ticket sales close, draw with that seed, then reveal the seed.

### L3. Dead or unsafe code
- `finishDiscordLogin` (`src/lib/discord.ts`) is exposed but unused. It returns a profile for any ID if `VERIFY_SECRET` is missing.
- `/v1/games/slots` and `/v1/games/roulette` in `rarible_droid.py` check only the bot token and trust the ID in the request.

**Fix:** delete all three.

### L4. Staff by username
Any Discord account named `rarible` counts as staff. **Fix:** use a fixed account ID.

### L5. Bot address published in `public/deploy.json`
- **Problem:** anyone can read https://rarible-droid.grok.me/deploy.json, which lets them skip the website and hit the Heroku bot directly. That way they get around any website-side rate limit or firewall, and can DoS the single dyno directly.
- **Why it's there:** no reason. Only server code reads it (`bot-proxy.server.ts`), which already supports a `BOT_PUBLIC_URL` setting.
- **Fix:**
  - set `BOT_PUBLIC_URL` in the site settings, delete `public/deploy.json`, and drop the import;
  - turn on `BOT_REQUIRE_TOKEN=1` on Heroku;
  - optionally, put the bot behind Cloudflare.

Hiding the address is not a defence by itself (C1–M5 still need fixing), but there is no reason to publish it.

## Process

### P1. No review before deploy
Code goes live three ways, with no review: Grok **Publish** (website), `git push heroku` (bot), and SQL pasted into Supabase. Recommended changes:
1. Deploy the website from GitHub through the team's own Vercel project. PRs get preview links, and only merges to `main` go live.
2. Protect `main` on GitHub: require a PR, one approval, and passing CI (website build and typecheck, plus the bot tests).
3. Deploy the bot from `main` with Heroku's GitHub integration ("wait for CI"). Remove direct push access.
4. Keep SQL changes in PRs, applied by one person.
5. Rotate the Discord token, `VERIFY_SECRET` and `BOT_API_TOKEN` once access is shared. Rotating `VERIFY_SECRET` logs everyone out, so members need to run `/verify` again.

## What was checked and is fine
- Every bot route that needs a signed link checks it, and staff routes also check the staff role.
- Wallet signature proofs are correct.
- Points changes lock the database row, so there is no double-spend race today.
- Cards and wheels use secure randomness, and hidden cards are not leaked.
- No XSS, SSRF or ReDoS was found.
- Messages between the site and the game frames check where they come from.
- No secrets were found in the repo or its history. The old bot `.zip` files in `public/` held code only and are now deleted from the live site.
