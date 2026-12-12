-- Rarible Droid schema
-- Run in the Supabase SQL editor on the project owned by johan@impossible.finance.
-- The bot uses the service role. The website uses the anon key and cannot write balances.

create extension if not exists pgcrypto;

create table if not exists profiles (
  discord_id text primary key,
  username text not null default '',
  avatar_url text,
  wallet text,
  wallet_evm text,
  wallet_sol text,
  chain text,
  country text,
  x_handle text,
  points integer not null default 0,
  weekly_points integer not null default 0,
  is_admin boolean not null default false,
  banned_until timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists roles (
  id text primary key,
  role_group text not null check (role_group in ('gacha', 'trader', 'partner', 'verified')),
  name text not null,
  blurb text not null default '',
  badge boolean not null default false,
  discord_role_id text,
  rule jsonb not null default '{"type":"manual"}'::jsonb
);

-- One row per member per role. granted is the true/false the admin deck edits.
create table if not exists user_roles (
  discord_id text not null references profiles (discord_id) on delete cascade,
  role_id text not null references roles (id) on delete cascade,
  granted boolean not null default false,
  primary key (discord_id, role_id)
);

-- Optional physical column so a new role shows up as its own field in the table editor.
create or replace function add_role_flag(col text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if col !~ '^role_[a-z0-9_]{1,40}$' then
    raise exception 'bad role column';
  end if;
  execute format('alter table profiles add column if not exists %I boolean not null default false', col);
end;
$$;

revoke all on function add_role_flag(text) from public, anon, authenticated;

create table if not exists point_ledger (
  id uuid primary key default gen_random_uuid(),
  discord_id text not null references profiles (discord_id) on delete cascade,
  delta integer not null,
  reason text not null,
  kind text not null check (kind in ('earn', 'spend', 'refund', 'admin')),
  created_at timestamptz not null default now()
);

create table if not exists bans (
  discord_id text primary key references profiles (discord_id) on delete cascade,
  until timestamptz not null,
  reason text not null default ''
);

create table if not exists channel_config (
  id boolean primary key default true check (id),
  verify_channel text not null default '',
  gacha_channel text not null default '',
  sales_channel text not null default '',
  leaderboard_channel text not null default '',
  raffles_channel text not null default '',
  stage_channel text not null default ''
);

insert into channel_config (id) values (true) on conflict do nothing;

create table if not exists stage_events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  points integer not null check (points > 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists stage_attendance (
  event_id uuid not null references stage_events (id) on delete cascade,
  discord_id text not null references profiles (discord_id) on delete cascade,
  awarded boolean not null default false,
  primary key (event_id, discord_id)
);

create table if not exists raffles (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  prize text not null,
  detail text not null default '',
  image_url text not null default '',
  nft_url text not null default '',
  role_id text,
  ends_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'drawn')),
  shuffle_hash text,
  draw_index integer,
  winning_ticket integer,
  winner_id text
);

create table if not exists raffle_tickets (
  raffle_id uuid not null references raffles (id) on delete cascade,
  ticket integer not null,
  discord_id text not null references profiles (discord_id) on delete cascade,
  primary key (raffle_id, ticket)
);

create table if not exists feed_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('sale', 'gacha')),
  title text not null,
  subtitle text not null default '',
  meta text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists verify_nonces (
  nonce text primary key,
  discord_id text not null,
  expires_at timestamptz not null
);

create or replace view leaderboard as
  select discord_id, username, avatar_url, country, points, weekly_points
  from profiles;

-- Casino games count toward the weekly score as net winnings (see weekly-casino-net.sql).
alter table profiles add column if not exists weekly_casino_net integer not null default 0;

create or replace function public.is_casino_reason(p_reason text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_reason = any (array[
    'Blackjack bet', 'Blackjack double', 'Blackjack stake', 'Blackjack win',
    'Roulette stake', 'Roulette leave', 'Roulette win',
    'Slots spin', 'Slots win', 'Tic Tac Toe', 'Tic Tac Toe win'
  ]);
$$;

create or replace function public.award_points(p_discord text, p_delta integer, p_reason text, p_kind text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  bal integer;
  paused timestamptz;
  net_before integer;
  casino boolean := is_casino_reason(p_reason) and p_kind in ('earn', 'spend', 'refund');
begin
  if p_kind not in ('earn', 'spend', 'refund', 'admin') then
    raise exception 'bad kind';
  end if;
  select points, banned_until, weekly_casino_net into bal, paused, net_before
    from profiles where discord_id = p_discord for update;
  if bal is null then
    raise exception 'unknown profile';
  end if;
  if p_kind = 'earn' and paused is not null and paused > now() then
    return bal;
  end if;
  if p_kind = 'spend' and bal + p_delta < 0 then
    raise exception 'insufficient';
  end if;
  update profiles
    set points = points + p_delta,
        weekly_casino_net = weekly_casino_net + case when casino then p_delta else 0 end,
        weekly_points = weekly_points + case
          when casino then greatest(0, net_before + p_delta) - greatest(0, net_before)
          when p_kind = 'earn' and p_delta > 0 then p_delta
          else 0
        end
    where discord_id = p_discord
    returning points into bal;
  insert into point_ledger (discord_id, delta, reason, kind) values (p_discord, p_delta, p_reason, p_kind);
  return bal;
end;
$$;


revoke all on function award_points(text, integer, text, text) from public, anon, authenticated;

alter table profiles enable row level security;
alter table roles enable row level security;
alter table user_roles enable row level security;
alter table point_ledger enable row level security;
alter table bans enable row level security;
alter table channel_config enable row level security;
alter table stage_events enable row level security;
alter table stage_attendance enable row level security;
alter table raffles enable row level security;
alter table raffle_tickets enable row level security;
alter table feed_events enable row level security;
alter table verify_nonces enable row level security;

-- Public reads. No anon writes. Service role bypasses RLS.
drop policy if exists profiles_read on profiles;
drop policy if exists roles_read on roles;
drop policy if exists user_roles_read on user_roles;
drop policy if exists raffles_read on raffles;
drop policy if exists tickets_read on raffle_tickets;
drop policy if exists feed_read on feed_events;
drop policy if exists stage_read on stage_events;
drop policy if exists channels_read on channel_config;

create policy roles_read on roles for select to anon using (true);
create policy raffles_read on raffles for select to anon using (true);
create policy feed_read on feed_events for select to anon using (true);
create policy stage_read on stage_events for select to anon using (true);
create policy channels_read on channel_config for select to anon using (true);

-- Profiles (wallets, pause status), role grants, raffle tickets, the ledger and bans stay private
-- to the service role: the site reads all of them through the bot. Running this file again never
-- opens them up. The public key only gets the leaderboard view, which has no wallet columns.
grant select on leaderboard to anon;

alter table profiles add column if not exists wallet_evm text;
alter table profiles add column if not exists wallet_sol text;
alter table raffles add column if not exists image_url text not null default '';
alter table raffles add column if not exists nft_url text not null default '';
alter table raffles add column if not exists role_id text;

alter table stage_events add column if not exists event_url text not null default '';
alter table stage_events add column if not exists guild_id text not null default '';
alter table stage_events add column if not exists discord_event_id text;
create unique index if not exists stage_events_discord_event_id on stage_events (discord_event_id);

-- Audience draws. Wallets stay off the anon key; the bot writes them and the staff deck reads them through the bot.
create table if not exists audience_draws (
  id text primary key,
  winner_id text not null,
  winner_name text not null default '',
  stage_name text not null default '',
  stage_id text not null default '',
  drawn_by_id text not null default '',
  audience_size integer not null default 0,
  solana text not null default '',
  evm text not null default '',
  status text not null default 'pending' check (status in ('pending', 'submitted', 'timeout', 'dm_closed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  submitted_at timestamptz
);

alter table audience_draws enable row level security;
