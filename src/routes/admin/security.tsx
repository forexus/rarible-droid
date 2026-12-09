import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, Panel } from "@/components/bits";
import { useFloor, useMe } from "@/lib/store";

export const Route = createFileRoute("/admin/security")({ component: SecurityPage });

function SecurityPage() {
  const supaUrl = useFloor((s) => s.supaUrl);
  const supaKey = useFloor((s) => s.supaKey);
  const siteUrl = useFloor((s) => s.siteUrl);
  const apiBase = useFloor((s) => s.apiBase);
  const raribleKey = useFloor((s) => s.raribleKey);
  const setConnection = useFloor((s) => s.setConnection);
  const me = useMe();
  const [status, setStatus] = useState("Not tested.");

  async function test() {
    if (!supaUrl || !supaKey) {
      toast("Add the project URL and anon key.");
      return;
    }
    try {
      const res = await fetch(`${supaUrl.replace(/\/$/, "")}/rest/v1/leaderboard?select=discord_id&limit=1`, {
        headers: { apikey: supaKey, Authorization: `Bearer ${supaKey}` },
      });
      const text = await res.text();
      setStatus(res.ok ? "Connected. The public leaderboard is readable." : `HTTP ${res.status}. ${text.slice(0, 180)}`);
    } catch {
      setStatus("Could not reach Supabase from this browser.");
    }
  }

  async function pushMe() {
    if (!me?.discordId || !supaUrl || !supaKey) {
      toast("Link Discord and test Supabase first.");
      return;
    }
    const res = await fetch(`${supaUrl.replace(/\/$/, "")}/rest/v1/profiles`, {
      method: "POST",
      headers: {
        apikey: supaKey,
        Authorization: `Bearer ${supaKey}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates",
      },
      body: JSON.stringify({
        discord_id: me.discordId,
        username: me.name,
        avatar_url: me.avatarUrl,
        wallet: me.wallet,
        chain: me.chain,
        wallet_evm: me.walletEvm,
        wallet_sol: me.walletSol,
        country: me.country,
        x_handle: me.xHandle,
        points: me.points,
        weekly_points: me.weekly,
        is_admin: me.isAdmin,
      }),
    });
    setStatus(res.ok ? "Profile upserted." : `Push failed (${res.status}). Check RLS — the anon key should not write points in production.`);
  }

  return (
    <div className="space-y-4">
      <Panel className="space-y-2 text-sm text-mute">
        <h2 className="font-wordmark text-2xl text-paper">How the locks work</h2>
        <p>The browser is a client. It can be edited. Production points, bans, role grants, and raffle draws are written by the bot with the Supabase service role.</p>
        <p>The anon key can read the public board, open raffles, and the tape. It cannot update balances. That is a row-level policy plus a guarded SQL function.</p>
        <p>Verification links are HMAC-SHA256 over discord id and timestamp, valid for 15 minutes. The secret stays on the bot. This preview accepts unsigned links so you can walk the product.</p>
        <p>Wallets: public address only. No seed phrase, no private key, no signature stored.</p>
        <p>Raffle draws use two events. Tickets are shuffled with an unbiased random source, then a second random index picks the winner. The shuffle is committed as a SHA-256 hash.</p>
        <p>Table games in this preview settle on the device so you can play now. Slots and roulette on the bot are server-drawn when the bot API is connected. Poker between strangers needs that server — a browser cannot hide hole cards fairly.</p>
      </Panel>
      <Panel className="space-y-3">
        <h2 className="font-wordmark text-2xl">Supabase</h2>
        <p className="text-sm text-mute">Account johan@impossible.finance runs the project. Paste the URL and the anon key. Never paste the service role here.</p>
        <Field label="Project URL" value={supaUrl} onChange={(e) => setConnection({ supaUrl: e.target.value.trim() })} placeholder="https://xxxx.supabase.co" />
        <Field label="Anon key" value={supaKey} onChange={(e) => setConnection({ supaKey: e.target.value.trim() })} />
        <Field label="Public site URL" value={siteUrl} onChange={(e) => setConnection({ siteUrl: e.target.value.trim() })} placeholder="https://your-host" />
        <Field label="Bot API base" value={apiBase} onChange={(e) => setConnection({ apiBase: e.target.value.trim() })} placeholder="https://bot.your-host" />
        <Field label="Rarible API key" type="password" value={raribleKey} onChange={(e) => setConnection({ raribleKey: e.target.value.trim() })} placeholder="From api.rarible.org/dashboard" />
        <p className="text-xs text-mute">Marketplace sales on the floor tape use this key. Gacha pulls do not. Create a free key at api.rarible.org, then paste the mainnet key here.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void test()}>Test read</Button>
          <Button variant="ghost" onClick={() => void pushMe()}>Push my profile</Button>
        </div>
        <p className="text-sm">{status}</p>
      </Panel>
    </div>
  );
}
