import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { usePractice } from "@/components/shell";
import { useFloor } from "@/lib/store";
import type { MatchResult, RoyaleHandle } from "@/lib/royale/game/game";
import { levelFromXp, levelName, loadProfile, MAX_LEVEL, type Profile } from "@/lib/royale/game/progression";
import { RARITY, WEAPONS } from "@/lib/royale/game/weapons";

export const Route = createFileRoute("/play/royale")({ component: Page });

const PLAYROOM_GAME_ID = (import.meta.env.VITE_PLAYROOM_GAME_ID as string | undefined) || undefined;
const LIME = "#fbf000";
const H = { fontFamily: '"Barlow Condensed", Impact, sans-serif', fontWeight: 800, textTransform: "uppercase" as const };
const SP = "text-[11px] font-extrabold uppercase tracking-[0.2em]";

const TIPS = [
  ["Keycards", "Each world boss drops a Rarible Keycard. One card opens the Cliffside Bunker, the Apache or a tank."],
  ["High ground", "Skyscraper roofs, the lighthouse lamp and the drowned pillars hide legendary chests."],
  ["Pick your landing zone", "Click the map before the match. Nobody else sees your pick. Open the parachute with Space below 3,200 m."],
  ["Rarity", "Grey, green, blue, purple, gold. Mythic weapons only come from bosses."],
  ["Storm", "The purple wall shrinks every few minutes. Grab a car, a boat or a helicopter if you're far out."],
  ["Healing", "Q uses the best heal for the moment: bandages, a med kit or shield potions."],
  ["Cover", "Mossy boulders stop bullets. Crouch with C to tighten your aim."],
  ["Every floor", "Every building has stairs to every floor and the roof. Roofs fade away when you step inside."],
];

function useFonts() {
  useEffect(() => {
    if (document.getElementById("rr-fonts")) return;
    const l = document.createElement("link");
    l.id = "rr-fonts";
    l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800&family=Nunito:wght@600;800;900&display=swap";
    document.head.appendChild(l);
  }, []);
}

function Logo() {
  return (
    <div className="flex items-center gap-3">
      <svg width="54" height="58" viewBox="0 0 54 58" aria-hidden>
        <path d="M27 2 50 15v28L27 56 4 43V15z" fill={LIME} stroke="#0c1919" strokeWidth="4" />
        <path d="M27 14c-8 0-13 6-13 13 0 6 3 10 7 12h12c4-2 7-6 7-12 0-7-5-13-13-13z" fill="#0c1919" />
        <path d="M18 28l5 3M36 28l-5 3" stroke={LIME} strokeWidth="3" strokeLinecap="round" />
      </svg>
      <div className="leading-[0.82]" style={{ ...H, fontStyle: "italic", textShadow: "0 3px 0 #0c1919" }}>
        <div className="text-[26px] text-white">Rarible</div>
        <div className="relative text-[40px]" style={{ color: LIME }}>
          Royale
          <svg className="absolute -right-7 -top-3" width="28" height="20" viewBox="0 0 28 20" aria-hidden>
            <path d="M2 18 4 4l7 7 3-9 3 9 7-7 2 14z" fill={LIME} stroke="#0c1919" strokeWidth="2" />
          </svg>
        </div>
      </div>
    </div>
  );
}

function Page() {
  useFonts();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [bots, setBots] = useState(49);
  const [mode, setMode] = useState<null | "solo" | "online">(null);
  const [name, setName] = useState("");
  const [panel, setPanel] = useState<null | "arsenal" | "controls">(null);
  const onboarded = useFloor((s) => s.onboarded);
  const me = useFloor((s) => s.members.find((m) => m.id === "me"));

  useEffect(() => {
    const p = loadProfile();
    setProfile(p);
    setName(p.name || me?.name || "Droid");
    if (window.location.hash.includes("r=")) setMode("online");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lv = profile ? levelFromXp(profile.xp) : null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#0c1919] text-white" style={{ fontFamily: "Nunito, system-ui, sans-serif" }}>
      <div className="relative min-h-[100dvh]">
        <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: "url(/royale/keyart.svg)" }} />
        <div className="absolute inset-0" style={{ background: "linear-gradient(90deg, rgba(12,25,25,.88) 0%, rgba(12,25,25,.55) 38%, rgba(12,25,25,0) 65%), linear-gradient(0deg, #0c1919 0%, rgba(12,25,25,0) 45%)" }} />
        <header className="relative flex items-center justify-between px-6 py-5 sm:px-10">
          <Logo />
          <div className="flex items-center gap-3">
            {lv ? (
              <div className="hidden items-center gap-2 rounded-full bg-[#0c1919]/80 py-1 pl-1 pr-4 text-sm font-extrabold sm:flex">
                <span className="rounded-full px-3 py-0.5 text-[#111]" style={{ ...H, background: LIME, fontSize: 18 }}>Lv {lv.level}</span>
                {levelName(lv.level)}
              </div>
            ) : null}
            <Link to="/play" className={`rounded-xl bg-[#13302d] px-4 py-2.5 ${SP} hover:bg-[#1b403c]`}>Back to games</Link>
          </div>
        </header>

        <main className="relative flex min-h-[calc(100dvh-110px)] flex-col justify-end px-6 pb-10 sm:px-10">
          <div className="max-w-[640px]">
            <p className={SP}>60 droids. One volcanic island.</p>
            <h1 className="mt-3 text-[64px] leading-[0.86] sm:text-[96px]" style={{ ...H, textShadow: "0 4px 0 rgba(0,0,0,.35)" }}>
              One island.<br />One droid standing.
            </h1>
            <p className="mt-4 max-w-md text-lg font-semibold text-white/90">
              A 6 km battle royale on a tiny planet, in your browser. Loot 25 weapons, beat three world bosses, take the tank.
            </p>
            <div className="mt-6 grid max-w-md gap-3 rounded-2xl border border-white/10 bg-[#0c1919]/75 p-4 backdrop-blur">
              <div className="grid grid-cols-[1fr_auto] items-end gap-3">
                <label className="block">
                  <span className={SP}>Callsign</span>
                  <input
                    value={name}
                    maxLength={16}
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-[#13302d] px-3 py-2.5 text-base font-extrabold outline-none focus:border-[#fbf000]"
                  />
                </label>
                <label className="block w-36">
                  <span className={SP}>Bots · {bots}</span>
                  <input type="range" min={5} max={59} value={bots} onChange={(e) => setBots(+e.target.value)} className="mt-3 w-full accent-[#fbf000]" />
                </label>
              </div>
              <button
                onClick={() => setMode("solo")}
                className="flex items-center justify-between rounded-xl px-5 py-4 text-[#111] shadow-[0_5px_0_rgba(0,0,0,.35)] transition hover:brightness-110"
                style={{ background: LIME, ...H, fontSize: 24 }}
              >
                Play solo vs bots <span aria-hidden>↗</span>
              </button>
              <button
                onClick={() => setMode("online")}
                className="flex items-center justify-between rounded-xl bg-[#e9f2ef] px-5 py-3 text-[#111] shadow-[0_5px_0_rgba(0,0,0,.35)] transition hover:brightness-105"
                style={{ ...H, fontSize: 20 }}
              >
                Play with friends <span aria-hidden>↗</span>
              </button>
              <p className="text-center text-xs font-semibold text-white/70">
                {onboarded ? "Earn Rarible points: 2 per kill · 10 per boss · 50 for a win" : "Free to play · verify your Discord to earn points"}
              </p>
            </div>
          </div>

          <div className="mt-10 grid gap-4 border-t border-white/10 pt-6 sm:grid-cols-3">
            {[
              ["01 / Drop from orbit", "Pick a landing zone, ride your drop pod through re-entry and open the parachute."],
              ["02 / Loot up", "Chests, rooftops and drowned ruins. Rarer loot hides in harder places."],
              ["03 / Take the crown", "Beat the bosses for keycards, out-last the storm, be the last droid."],
            ].map(([t, d]) => (
              <div key={t} className="sm:border-r sm:border-white/10 sm:pr-4 sm:last:border-0">
                <p className={SP}>{t}</p>
                <p className="mt-2 text-sm font-semibold text-white/80">{d}</p>
              </div>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <button onClick={() => setPanel(panel === "arsenal" ? null : "arsenal")} className={`rounded-xl bg-[#13302d] px-4 py-2.5 ${SP}`}>Arsenal · {WEAPONS.length} weapons</button>
            <button onClick={() => setPanel(panel === "controls" ? null : "controls")} className={`rounded-xl bg-[#13302d] px-4 py-2.5 ${SP}`}>Learn controls</button>
            {profile ? (
              <div className={`rounded-xl bg-[#13302d] px-4 py-2.5 ${SP}`}>
                {profile.matches} matches · {profile.wins} wins · {profile.kills} kills · {MAX_LEVEL} levels
              </div>
            ) : null}
          </div>
          {panel === "arsenal" ? (
            <div className="mt-4 rounded-2xl border border-white/10 bg-[#0c1919]/85 p-5">
              <div className="flex flex-wrap gap-2">
                {RARITY.map((r) => (
                  <span key={r.name} className="rounded-full px-3 py-0.5 text-xs font-extrabold text-[#111]" style={{ background: r.color }}>{r.name}</span>
                ))}
              </div>
              <div className="mt-3 grid gap-x-6 gap-y-1 text-sm font-semibold sm:grid-cols-3">
                {WEAPONS.map((w) => (
                  <div key={w.id} className="flex justify-between border-b border-white/5 py-1">
                    <span>{w.name}</span>
                    <span className="text-white/60">{w.cls.toUpperCase()}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-white/70">Every drop rolls its own damage, fire rate, magazine, reload, accuracy and range. Rare and up add perks.</p>
            </div>
          ) : null}
          {panel === "controls" ? <Controls /> : null}
        </main>
      </div>
      {mode ? (
        <GameView
          online={mode === "online"}
          bots={bots}
          name={name.trim() || "Droid"}
          onClose={() => {
            setMode(null);
            setProfile(loadProfile());
            if (window.location.hash.includes("r=")) history.replaceState(null, "", window.location.pathname);
          }}
        />
      ) : null}
    </div>
  );
}

function Controls() {
  const rows: [string, string][] = [
    ["W", "Walk toward the cursor (S back, A/D strafe)"], ["Mouse", "Aim and steer · your droid faces the cursor"], ["Left click", "Shoot"], ["Right click", "Aim down sights"],
    ["Shift", "Sprint"], ["Space", "Jump · open the parachute"], ["C", "Crouch"], ["E", "Pick up · open chest · swipe keycard"],
    ["F", "Enter / leave vehicle"], ["R", "Reload"], ["1 – 5 / wheel", "Switch weapon"], ["Q", "Heal"], ["G", "Grenade"], ["M", "Map"],
  ];
  return (
    <div className="mt-4 grid gap-2 rounded-2xl border border-white/10 bg-[#0c1919]/85 p-5 sm:grid-cols-2">
      {rows.map(([k, d]) => (
        <div key={k} className="flex items-center gap-3 text-sm font-semibold">
          <span className="min-w-[96px] rounded-lg bg-white px-2 py-1 text-center text-xs font-black text-[#111] shadow-[0_3px_0_#13221f]">{k}</span>
          {d}
        </div>
      ))}
    </div>
  );
}

function GameView({ online, bots, name, onClose }: { online: boolean; bots: number; name: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const handle = useRef<RoyaleHandle | null>(null);
  const [loading, setLoading] = useState<{ p: number; label: string } | null>({ p: 0, label: "Connecting" });
  const [error, setError] = useState<string | null>(null);
  const [room, setRoom] = useState("");
  const [tip, setTip] = useState(0);
  const practice = usePractice();
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const t = setInterval(() => setTip((x) => (x + 1) % TIPS.length), 4500);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let dead = false;
    const p = loadProfile();
    p.name = name;
    try {
      localStorage.setItem("rarible-royale-profile", JSON.stringify(p));
    } catch {
      /* ignore */
    }
    void import("@/lib/royale")
      .then(({ mountRoyale }) =>
        mountRoyale({
          container: el,
          online,
          name,
          bots,
          gameId: PLAYROOM_GAME_ID,
          onProgress: (pr, label) => !dead && setLoading(pr >= 1 ? null : { p: pr, label }),
          onMatchEnd: (r) => award(r, practiceRef.current),
          onExit: () => closeRef.current(),
        }),
      )
      .then((h) => {
        if (dead) {
          h.dispose();
          return;
        }
        handle.current = h;
        setRoom(h.roomCode());
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    return () => {
      dead = true;
      handle.current?.dispose();
      handle.current = null;
    };
  }, [online, bots, name]);

  return (
    <div className="fixed inset-0 z-[60] bg-[#0c1919]" style={{ fontFamily: "Nunito, system-ui, sans-serif" }}>
      <div ref={ref} className="absolute inset-0" />
      {loading ? (
        <div className="absolute inset-0 text-white">
          <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: "url(/royale/keyart.svg)" }} />
          <div className="absolute inset-0" style={{ background: "linear-gradient(0deg, rgba(12,25,25,.95) 0%, rgba(12,25,25,.2) 50%, rgba(12,25,25,0) 70%)" }} />
          <div className="absolute left-8 top-6 sm:left-12"><Logo /></div>
          <div className="absolute bottom-8 left-8 right-8 sm:left-12 sm:right-[480px]">
            <div className="flex items-center gap-4"><span className="h-px w-12 bg-white/50" /><p className={SP}>Battle royale · 60 droids</p></div>
            <h2 className="mt-4 text-[64px] leading-none sm:text-[104px]" style={{ ...H, textShadow: "0 4px 0 rgba(0,0,0,.35)" }}>The drop awaits.</h2>
            <p className="mt-2 text-base font-extrabold uppercase tracking-[0.3em]">{loading.label}</p>
            <div className="mt-6 flex items-end justify-end"><span className="text-2xl" style={{ ...H, color: LIME }}>{Math.round(loading.p * 100)}%</span></div>
            <div className="mt-1 h-4 overflow-hidden rounded-full bg-[#081312]">
              <div className="h-full rounded-full transition-all duration-300" style={{ width: `${Math.max(3, loading.p * 100)}%`, background: "linear-gradient(180deg,#fff57a,#fbf000)" }} />
            </div>
            <p className={`mt-4 ${SP} text-white/80`}>Press H in game for controls</p>
          </div>
          <div className="absolute bottom-8 right-8 hidden w-[420px] rounded-2xl border border-white/10 bg-[#13302d]/90 p-6 sm:block">
            <p className={SP}>Droid tip</p>
            <p className="mt-3 text-xl font-black uppercase tracking-[0.12em]">{TIPS[tip][0]}</p>
            <p className="mt-2 text-base font-semibold text-white/90">{TIPS[tip][1]}</p>
            <div className="mt-4 flex gap-2">{TIPS.map((_, i) => <span key={i} className="h-[3px] w-5 rounded" style={{ background: i === tip ? LIME : "rgba(255,255,255,.25)" }} />)}</div>
          </div>
        </div>
      ) : null}
      {error ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0c1919] p-6 text-center text-white">
          <p className="text-5xl" style={{ ...H, color: LIME }}>Could not start</p>
          <p className="max-w-md text-sm text-white/80">{error}</p>
          <button onClick={onClose} className="rounded-xl px-5 py-3 text-[#111]" style={{ background: LIME, ...H, fontSize: 20 }}>Back</button>
        </div>
      ) : null}
      {!loading && !error ? (
        <div className="absolute left-[30px] top-[372px] flex gap-2">
          {online && room ? (
            <button
              className={`rounded-full bg-[#0e2020]/80 px-4 py-2 text-white ${SP}`}
              onClick={() => {
                const url = `${window.location.origin}${window.location.pathname}#r=${room}`;
                void navigator.clipboard?.writeText(url);
                toast("Invite link copied");
              }}
            >
              Invite · {room}
            </button>
          ) : null}
          <button className={`rounded-full bg-[#0e2020]/80 px-4 py-2 text-white ${SP}`} onClick={onClose}>Leave</button>
        </div>
      ) : null}
    </div>
  );
}

function award(r: MatchResult, practice: boolean) {
  const pts = r.kills * 2 + r.bossKills * 10 + (r.won ? 50 : r.place <= 10 ? 10 : 0);
  if (practice || pts <= 0) return;
  const s = useFloor.getState();
  if (!s.onboarded) return;
  const res = s.movePoints("me", pts, "Rarible Royale", "earn");
  if (res.ok) toast(`+${pts} points · ${r.won ? "Victory Royale" : `placed #${r.place}`}`);
}
