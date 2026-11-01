-- Run once in the Supabase SQL editor. Safe to run again.
-- The bot records the address of each signed visit and pauses later accounts
-- that share an address. Staff with the Heroku admin role are never paused.
-- The anon key cannot read this table.

create table if not exists ip_visits (
  id bigint generated always as identity primary key,
  discord_id text not null,
  ip text not null,
  seen_at timestamptz not null default now()
);

create index if not exists ip_visits_ip_idx on ip_visits (ip, seen_at);
create index if not exists ip_visits_discord_idx on ip_visits (discord_id, seen_at desc);

create table if not exists ip_allows (
  discord_id text primary key,
  created_at timestamptz not null default now()
);

alter table ip_visits enable row level security;
alter table ip_allows enable row level security;
