-- Points the bot is holding at a table (poker chips, blackjack and roulette bets, card-table pots).
-- The bot keeps this up to date while it runs. When it starts again after a restart, deploy or
-- crash, it calls refund_open_stakes(), which gives every row back to its member and clears the
-- table in one transaction, so nothing is lost and nothing is paid twice.
-- Safe to run more than once.

create table if not exists open_stakes (
  discord_id text not null references profiles (discord_id) on delete cascade,
  game text not null,
  amount integer not null check (amount > 0),
  updated_at timestamptz not null default now(),
  primary key (discord_id, game)
);

alter table open_stakes enable row level security;

create or replace function refund_open_stakes()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  n integer := 0;
begin
  -- "where true": Supabase refuses a DELETE with no WHERE part (pg-safeupdate), even inside a function.
  for r in delete from open_stakes where true returning discord_id, game, amount loop
    perform award_points(r.discord_id, r.amount, r.game || ' refund (bot restarted)', 'refund');
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke all on function refund_open_stakes() from public, anon, authenticated;
