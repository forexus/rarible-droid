import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role;
create table profiles(discord_id text primary key, points int not null default 0, weekly_points int not null default 0, banned_until timestamptz);
create table point_ledger(id bigserial, discord_id text, delta int, reason text, kind text, created_at timestamptz default now());
create table verify_nonces(nonce text primary key, discord_id text not null, expires_at timestamptz not null);
insert into profiles values ('m', 43588, 83733, null), ('p', 500, 500, null);
insert into point_ledger(discord_id,delta,reason,kind) values
 ('m',-64040,'Roulette stake','spend'),('m',74100,'Roulette win','earn'),('m',5400,'Roulette stake','refund'),('m',9633,'Pinball','earn'),
 ('p',500,'Pinball','earn'),('m',-999,'Roulette stake','spend');
insert into point_ledger(discord_id,delta,reason,kind,created_at) values ('m',99999,'Roulette win','earn', now()-interval '30 days');`);
const sql = fs.readFileSync("deploy/supabase/weekly-casino-net.sql","utf8");
await db.exec(sql);
let r = await db.query("select discord_id, weekly_points, weekly_casino_net from profiles order by 1");
console.log(r.rows);
await db.exec(sql); // again: no change
const r2 = await db.query("select discord_id, weekly_points, weekly_casino_net from profiles order by 1");
if (JSON.stringify(r.rows)!==JSON.stringify(r2.rows)) throw new Error("rerun changed");
const q = async (d,delta,reason,kind)=> (await db.query("select award_points($1,$2,$3,$4) b",[d,delta,reason,kind])).rows[0].b;
await q('p',-1000,'Slots spin','spend').catch(e=>console.log('insufficient ok'));
await db.exec("update profiles set points=10000 where discord_id='p'");
await q('p',-1000,'Slots spin','spend'); await q('p',600,'Slots win','earn');
let w=(await db.query("select weekly_points,weekly_casino_net,points from profiles where discord_id='p'")).rows[0]; console.log(w);
if (w.weekly_points!==500||w.weekly_casino_net!==-400) throw new Error("loss case");
await q('p',900,'Slots win','earn'); await q('p',30,'Pinball','earn'); await q('p',100,'Staff adjustment','admin');
w=(await db.query("select weekly_points,weekly_casino_net from profiles where discord_id='p'")).rows[0]; console.log(w);
if (w.weekly_points!==1030||w.weekly_casino_net!==500) throw new Error("win case");
const m=r.rows.find(x=>x.discord_id==='m'); if (m.weekly_points!==83733-74100+(74100+5400-64040-999)) throw new Error("fix");
console.log("weekly-casino-net.sql ok");
