-- Apply to the Discord bot's SAME Supabase project, after the current schema.sql.
-- This migration only adds Daily Fortune; it does not replace existing balances.
begin;
create table if not exists public.daily_fortune_spins (
 id uuid primary key default gen_random_uuid(),
 discord_id text not null references public.profiles(discord_id) on delete cascade,
 request_id uuid not null,
 prize_index smallint not null check(prize_index between 0 and 35),
 reward integer not null check(reward between 1 and 2000 or reward=10000),
 spun_at timestamptz not null,
 eligible_at timestamptz not null,
 unique(discord_id,request_id),
 check(eligible_at=spun_at+interval '24 hours')
);
create index if not exists daily_fortune_member_time on public.daily_fortune_spins(discord_id,spun_at desc);
alter table public.daily_fortune_spins enable row level security;
revoke all on public.daily_fortune_spins from public,anon,authenticated;
grant select,insert on public.daily_fortune_spins to service_role;

create or replace function public.daily_fortune_status(p_discord text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare member public.profiles%rowtype; last_spin public.daily_fortune_spins%rowtype; stamp timestamptz;
begin
 select * into member from profiles where discord_id=p_discord;
 if not found then raise exception 'unknown profile'; end if;
 select * into last_spin from daily_fortune_spins where discord_id=p_discord order by spun_at desc,id desc limit 1;
 stamp:=clock_timestamp();
 return jsonb_build_object('ok',true,'server_now',stamp,'points',member.points,'weekly_points',member.weekly_points,
  'can_spin',(last_spin.id is null or stamp>=last_spin.eligible_at),'next_spin_at',last_spin.eligible_at,
  'last_spin',case when last_spin.id is null then null else to_jsonb(last_spin) - 'discord_id' end,
  'cooldown_seconds',86400,'odds','1/36');
end $$;

-- p_slot is generated ONLY by the authenticated service-role bot using secrets.randbelow(36).
-- No endpoint accepts a client reward/slot. A fixed lookup prevents arbitrary point claims.
create or replace function public.daily_fortune_spin(p_discord text,p_request uuid,p_slot integer)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 prizes integer[]:=array[1,2,3,5,10,15,20,25,30,40,50,60,75,100,125,150,175,200,250,300,350,400,500,600,700,800,900,1000,1100,1200,1400,1600,1800,1900,2000,10000];
 member public.profiles%rowtype; previous public.daily_fortune_spins%rowtype; receipt public.daily_fortune_spins%rowtype;
 stamp timestamptz; amount integer; balance integer; state jsonb;
begin
 if p_request is null or p_slot is null or p_slot<0 or p_slot>35 then raise exception 'bad spin request'; end if;
 -- Same lock order as award_points: all workers/tabs serialize on this profile row.
 select * into member from profiles where discord_id=p_discord for update;
 if not found then raise exception 'unknown profile'; end if;
 if coalesce(member.wallet_evm,'')='' and coalesce(member.wallet_sol,'')='' and coalesce(member.wallet,'')='' then raise exception 'verified wallet required'; end if;
 stamp:=clock_timestamp();
 if member.banned_until is not null and member.banned_until>stamp then raise exception 'earning paused'; end if;
 select * into receipt from daily_fortune_spins where discord_id=p_discord and request_id=p_request;
 if found then return daily_fortune_status(p_discord)||jsonb_build_object('spin',to_jsonb(receipt)-'discord_id','duplicate',true); end if;
 select * into previous from daily_fortune_spins where discord_id=p_discord order by spun_at desc,id desc limit 1;
 if previous.id is not null and stamp<previous.eligible_at then
  return daily_fortune_status(p_discord)||jsonb_build_object('ok',false,'code','cooldown','error','Your next spin is available 24 hours after the previous successful spin.');
 end if;
 amount:=prizes[p_slot+1];
 balance:=award_points(p_discord,amount,'Daily Fortune wheel','earn');
 if balance<>member.points+amount then raise exception 'point award not committed'; end if;
 insert into daily_fortune_spins(discord_id,request_id,prize_index,reward,spun_at,eligible_at)
  values(p_discord,p_request,p_slot,amount,stamp,stamp+interval '24 hours') returning * into receipt;
 state:=daily_fortune_status(p_discord);
 return state||jsonb_build_object('spin',to_jsonb(receipt)-'discord_id','duplicate',false);
end $$;
revoke all on function public.daily_fortune_status(text) from public,anon,authenticated;
revoke all on function public.daily_fortune_spin(text,uuid,integer) from public,anon,authenticated;
grant execute on function public.daily_fortune_status(text) to service_role;
grant execute on function public.daily_fortune_spin(text,uuid,integer) to service_role;
commit;
