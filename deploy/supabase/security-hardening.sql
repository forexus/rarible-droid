-- Rarible Droid security hardening.
-- Run in the Supabase SQL editor AFTER schema.sql, and BEFORE deploying the updated bot.
-- Safe to run again.

------------------------------------------------------------------------------
-- 1. Wallet ownership and session revocation.
------------------------------------------------------------------------------

-- Set only after the wallet signs a message naming this Discord account.
-- Holder roles (NFT, gacha, OG, allowlist) are checked only against proved wallets.
--
-- Members who saved a wallet before this update keep it as it is: the first
-- time this file runs, every wallet already saved counts as proved. Running
-- the file again later does not do this again, so new wallets still need a
-- signature.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'wallet_evm_proved_at'
  ) then
    alter table profiles add column wallet_evm_proved_at timestamptz;
    alter table profiles add column if not exists wallet_sol_proved_at timestamptz;
    update profiles set wallet_evm_proved_at = now()
      where coalesce(wallet_evm, '') <> '';
    update profiles set wallet_sol_proved_at = now()
      where coalesce(wallet_sol, '') <> '';
  end if;
end;
$$;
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
-- Raffle tickets and role grants are read through the bot too.
drop policy if exists tickets_read on raffle_tickets;
drop policy if exists user_roles_read on user_roles;

create or replace view leaderboard as
  select discord_id, username, avatar_url, country, points, weekly_points
  from profiles;

grant select on leaderboard to anon;
