-- Rarible Droid security hardening.
-- Run in the Supabase SQL editor AFTER schema.sql, and BEFORE deploying the updated bot.
-- Safe to run again.

------------------------------------------------------------------------------
-- 1. Wallet ownership and session revocation.
------------------------------------------------------------------------------

-- Set only after the wallet signs a message naming this Discord account.
-- Holder roles (NFT, gacha, OG, allowlist) are checked only against proved wallets.
alter table profiles add column if not exists wallet_evm_proved_at timestamptz;
alter table profiles add column if not exists wallet_sol_proved_at timestamptz;

-- Every /verify link issued before this time stops working. /signout sets it.
alter table profiles add column if not exists sessions_revoked_before timestamptz;

------------------------------------------------------------------------------
-- 2. Stop publishing wallets through the anon key.
--
-- The site reads balances and the board through the bot, not Supabase.
-- Anon keeps the leaderboard view, which has no wallet columns.
------------------------------------------------------------------------------

drop policy if exists profiles_read on profiles;

create or replace view leaderboard as
  select discord_id, username, avatar_url, country, points, weekly_points
  from profiles;

grant select on leaderboard to anon;
