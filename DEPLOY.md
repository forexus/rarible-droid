# Deploy Rarible Droid

Three pieces. Do them in this order.

| Piece | Where | What it does |
| --- | --- | --- |
| Database | Supabase | Points, wallets, country, stage claims |
| Bot | Heroku | `/verify`, `!balance`, gacha posts, stage check |
| Website | Publish in this Grok chat | The live site at https://rarible-droid.grok.me |

No Discord OAuth. `/verify` sends a personal link that already contains the Discord ID. People only connect an EVM wallet, a Solana wallet, and a country.

Heroku only gets the `deploy/bot` folder. The website goes live with Publish. Never put bot code, zips, or keys in `public/`: everything there is downloadable by anyone.

## 1. Discord application

1. Open [Discord Developer Portal](https://discord.com/developers/applications) → **New Application**. Name it Rarible Droid.
2. **General Information**. Copy the **Application ID**. You need it for the invite link below.
3. **Bot** → **Reset Token**. Copy the token once. This is `DISCORD_TOKEN`. Never put it in the website.
4. On that same Bot page, privileged intents. Your screenshot is already correct:
   - **Presence Intent**: leave OFF. The bot does not read online status.
   - **Server Members Intent**: leave OFF. Staff role checks use one member lookup, which does not need this.
   - **Message Content Intent**: ON. `!balance` cannot read the message without it. Slash commands still work if this is off, but `!balance` will not.
   There is no voice switch on this page. The bot asks for voice states itself. Click **Save Changes**.
5. Invite the bot. Replace `APPLICATION_ID` with the id from step 2. Permissions in this link are already set. Do not tick Administrator.

   https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&permissions=1141760&scope=bot%20applications.commands&guild_id=722374645528920105

   That number turns on only:

   - View Channels
   - Send Messages
   - Embed Links (gacha card images)
   - Read Message History
   - Manage Messages (deletes `!balance` in the channel)
   - Connect (so the bot can see who is actually in the stage)

   Scopes are `bot` and `applications.commands`. The server `722374645528920105` is the Rarible server from your event link. You need Manage Server there to add it. If the stage channel blocks the bot, allow View Channel and Connect for the bot role on that channel.
6. Discord → Settings → Advanced → **Developer Mode** on.
7. Copy three ids:
   - Server id: `722374645528920105` (right-click the server icon → Copy Server ID). This is `DISCORD_GUILD_ID`.
   - Staff role id: Server Settings → Roles → right-click the staff role → Copy Role ID. This is `ADMIN_ROLE_ID`. Your Discord user must have this role, or publishing a stage from the website returns 403. Administrator alone is not enough for that button.
   - Gacha channel id: right-click the channel where pulls should be posted → Copy Channel ID. This is `GACHA_CHANNEL_ID`.

## 2. Supabase

1. Open the project for johan@impossible.finance.
2. SQL Editor → New query → paste all of `deploy/supabase/schema.sql` → Run. Safe to run again if the tables already exist. The stage columns are at the bottom of that file.
   Then run `deploy/supabase/security-hardening.sql` the same way, **before** deploying the bot. It adds wallet proofs and sign-out, and stops the anon key from reading wallets.
   Then run `deploy/supabase/open-stakes.sql` and `deploy/supabase/game-boards.sql` the same way. The second one holds the per-game leaderboards (best scores and Dump Guys wins).
   Then run `deploy/supabase/weekly-casino-net.sql`. It makes Blackjack, Roulette, Slots and Tic-Tac-Toe count on the weekly board as net winnings (wins minus bets), the same as the daily limit, and fixes the current week once.
   Then run `deploy/supabase/game-daily.sql`. It adds the daily board for every game (a board day ends at 23:00 UTC) and the prizes the bot pays to each day's top three: 5,000, 2,500 and 1,250 points per game.
   Then run `ip-log.sql` and `daily-fortune.sql` from the same folder. Without `open-stakes.sql` the poker, blackjack, roulette and card tables stay closed, because a restart would lose the points on them.
3. Project Settings → API.
   - Project URL → `SUPABASE_URL`
   - `service_role` key → `SUPABASE_SERVICE_ROLE` on Heroku only. Never put this in the website or in Admin → Security.
   - `anon` key stays in the website admin page if you want the Test read button. It can read. It cannot write points.

## 3. Heroku

Use a Basic dyno, not Eco. Eco sleeps, and a sleeping bot will not answer `/verify` or post gacha pulls.

```bash
cd deploy/bot
heroku login
heroku create rarible-droid-bot
heroku ps:type basic
```

No slash at the end of the URLs. Make two long random strings yourself. Do not reuse the Discord token.

```bash
heroku config:set \
  DISCORD_TOKEN="bot-token" \
  DISCORD_GUILD_ID="722374645528920105" \
  ADMIN_ROLE_ID="staff-role-id" \
  GACHA_CHANNEL_ID="channel-id-for-pulls" \
  SUPABASE_URL="https://xxxx.supabase.co" \
  SUPABASE_SERVICE_ROLE="service-role" \
  VERIFY_SECRET="make-a-long-random-string" \
  SITE_URL="https://rarible-droid.grok.me" \
  BOT_API_TOKEN="another-long-random-string" \
  RARIBLE_API_KEY="your-rarible-api-key"

git init
git add Procfile runtime.txt requirements.txt rarible_droid.py offload.py wallet_proof.py house_games.py daily_fortune_http.py rooms.py room_serve.py holdem.py blackjack21.py game_boards.py
git commit -m "Rarible Droid bot"
git push heroku HEAD:main
heroku ps:scale web=1
heroku logs --tail
```

`https://YOUR-APP.herokuapp.com/health` should return `{"ok": true, "supabase": true, "tables_open": true}`.

In Discord, type `/` and you should see `/verify`, `/balance`, `/points`, `/leaderboard`, and `/raffle`. If they are missing, wait a minute and check `heroku logs`. Commands are registered to the guild in `DISCORD_GUILD_ID`.

## 4. Website

The site is already published at https://rarible-droid.grok.me. It cannot see the bot until the Heroku URL is in `src/lib/bot-url.server.ts` (server-only, never sent to browsers).

1. Send that Heroku URL back in this chat (`https://rarible-droid-bot-xxxxx.herokuapp.com`, no slash at the end).
2. It gets written into `src/lib/bot-url.server.ts` as `BOT_URL`. Never put it under `public/`: everything there is downloadable by anyone.
3. Press **Publish** in this Grok chat again. That is the upload. There is no FTP step.

Wallets, country, and stage claims from every visitor go to that URL. Pasting the bot URL only under Admin → Security saves it in your browser, not for everyone else.

## 5. What people do

`/verify` replies with a link only that person can see. It looks like:

`https://rarible-droid.grok.me/verify?d=DISCORD_ID&u=Name&t=...&s=...`

The link is valid for 7 days. The site reads the Discord ID from it. They save an EVM address, a Solana address, and a country. The site tells the bot, and the bot writes the profile with the service role.

`/balance` and `/points` are invisible replies, same as `/verify`. They show Rarible points, weekly points, then:

- Wallets and country already saved → `https://rarible-droid.grok.me/play`
- Not finished → a fresh verify link

`!balance` does the same text as a DM, then deletes their channel message. Discord cannot hide a `!` reply. If their DMs are closed, the bot says to use `/balance` and removes that note after 12 seconds. This needs Message Content Intent and Manage Messages.

The bot posts gacha pulls only, into `GACHA_CHANNEL_ID`. Marketplace sales stay on the website tape. The first boot marks pulls it already sees and does not dump old ones.

## 6. Stage points

1. You open your own `/verify` link once so the site has your signed Discord id.
2. Admin → Stage. Paste the Discord event link and the points. Nothing is listed until you do this.
3. Next event: https://discord.com/events/722374645528920105/1557391723154636850
4. When Discord shows that event as live, people who are in that stage channel claim on the site. The bot checks the voice state. One claim each. Sitting in a channel does not pay by itself.

## 7. Security settings

- **Website environment:** set `BOT_API_TOKEN` (the same value as on Heroku) and `RARIBLE_API_KEY` in the site's settings. The site sends the token to the bot on every call.
- **Staff accounts:** set `heroku config:set STAFF_DISCORD_IDS=<id>,<id>` with the Discord account IDs that must always be staff (the official @rarible account, for example). Until it is set, the username "rarible" still counts as staff; once it is set, only the IDs (plus the admin role, server owner and Discord administrators) do.
- **Front proxies:** the site believes the visitor address from Cloudflare only when the request came through the host's proxy pool (64.63.31.0/24). If the IP log starts showing that range again for everyone, set `TRUSTED_PROXY_CIDRS` on the site to the new range.
- **Request limit:** each visitor address, and separately each signed-in member, can make 8 bot requests a second (40 in a burst), so switching addresses does not get around it. Only a valid signed link counts as a member, so nobody can use up another member's allowance. The bot's in-memory address lists stay under 20,000 entries. The per-address part is only as good as the address: with `BOT_REQUIRE_TOKEN` off, a caller on a cloud server can still choose the address it reports. The leaderboard, roles and raffle lists are shared for a few seconds. Every database call runs in a pool of 16 worker threads (`DB_THREADS`), so a slow database cannot freeze the bot or its Discord connection.
- **Floor Rush:** removed. It had no page on the site and paid out with no stake.
- **Table protection:** set `ADMIN_CHANNEL_ID` on Heroku to a staff channel the bot can post in. If points at the tables cannot be saved, the tables take no new bets, the bot posts there once, and `/health` shows `"tables_open": false`. They reopen by themselves.
- **Daily board prizes:** off by default. The daily boards are shown but the top three are not paid, because scores come from the player's browser and a script can post them without playing (a Dump Guys win is not checked at all). To pay 5,000, 2,500 and 1,250 points per game again, `heroku config:set DAILY_GAME_PRIZES=1`.
- **Daily game cap:** a member can bank at most 20,000 points in any 24 hours from timed games (R-Stack, R-Ari, Pinball and the rest in `RUN_RATES`). The count comes from the points ledger, so a restart does not reset it. Change it with `heroku config:set DAILY_GAME_POINTS_CAP=<points>`.
- **Raffle draws:** set `heroku config:set RAFFLE_SECRET=<long random value>` before the next draw (until then the bot falls back to `VERIFY_SECRET`). Each raffle shows a seed hash while tickets are on sale and the seed after the draw; anyone can check `sha256(seed)` against the hash and recompute the winner: `HMAC-SHA256(key = seed bytes, message = "<raffle id>|<eligible tickets, ascending, comma-separated>")`, as a number, mod the ticket count. Drawing again gives the same winner. Do not change `RAFFLE_SECRET` (or `VERIFY_SECRET`, while `RAFFLE_SECRET` is unset) while a raffle is open: its seed hash would change. Drawn raffles keep their seed with the result, so changing a secret later never breaks their proof.
- **Display names:** the bot saves each member's name from Discord at `/verify`. Names the site sends are ignored.
- **Duplicate-address rule:** off by default. Shared addresses (in-app browsers, mobile networks, households) are only written to the bot log as `shared address ...`. To let the bot pause the later accounts automatically again, run `heroku config:set DUPLICATE_IP_PAUSE=1`.
- **Lock the bot to the website:** once the site has the token, run `heroku config:set BOT_REQUIRE_TOKEN=1`. The bot then refuses any `/v1` call that did not come through the website, so the duplicate-IP check cannot be dodged by calling Heroku directly.
- **Wallets:** connecting a wallet now asks it to sign a free message (no transaction). Holder roles, gacha roles, OG roles, allowlists, and purchase rewards only use signed wallets. Members who saved a wallet before this change keep it unchanged: the first run of `security-hardening.sql` counts every wallet already saved as signed. Only new or changed wallets need a signature.
- **Links:** `/verify` links still last 7 days. Staff pages need a link from the last 24 hours. `/signout` turns off every link a member was sent.
- **Game scores:** each game page opens a run ticket with the bot, and a run cannot pay faster than that game really can (`RUN_RATES` in `rarible_droid.py`). Only one game earns at a time. There are no hourly or daily totals. Slots and the Tic Tac Toe table are decided by the bot, which charges and pays.

