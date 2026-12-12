-- Weekly board: casino games count as net winnings, the same as the daily limit.
-- Blackjack, Roulette, Slots and Tic-Tac-Toe add (wins + stakes back - bets) to the weekly score,
-- and only when that week's total is above zero. Every other game still counts what it earns.
-- Safe to run more than once. Run it before deploying the bot that comes with it.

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

-- One-time fix for the week that is running now (weeks start Monday 00:00 UTC).
-- Takes out the casino wins already counted and puts back this week's casino net, if above zero.
-- It runs only once: a marker row remembers that it was done.
do $$
begin
  if exists (select 1 from verify_nonces where nonce = 'weekly-casino-net-fixed') then
    return;
  end if;
  lock table profiles in exclusive mode;
  with casino as (
    select l.discord_id,
           coalesce(sum(l.delta) filter (where l.kind = 'earn' and l.delta > 0), 0) as counted,
           coalesce(sum(l.delta), 0) as net
      from point_ledger l
     where l.created_at >= date_trunc('week', now() at time zone 'utc') at time zone 'utc'
       and is_casino_reason(l.reason)
       and l.kind in ('earn', 'spend', 'refund')
     group by l.discord_id
  )
  update profiles p
     set weekly_casino_net = c.net,
         weekly_points = greatest(0, p.weekly_points - c.counted) + greatest(0, c.net)
    from casino c
   where c.discord_id = p.discord_id;
  insert into verify_nonces (nonce, discord_id, expires_at)
    values ('weekly-casino-net-fixed', to_char(now(), 'YYYY-MM-DD'), '2099-01-01');
end $$;
