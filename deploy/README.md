# Rarible Droid

Step-by-step: [DEPLOY.md](../DEPLOY.md).

- `bot/` runs on Heroku. `/verify` sends a personal link with the Discord ID. `!balance` and `/balance` show points and the site link. The bot posts gacha pulls only.
- `supabase/schema.sql` runs once in the Supabase SQL editor.
- The website is published from the Grok app. There is no Discord OAuth step.
