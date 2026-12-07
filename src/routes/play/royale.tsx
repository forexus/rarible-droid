import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { usePractice } from "@/components/shell";
import { useFloor } from "@/lib/store";
import type { MatchResult, RoyaleHandle } from "@/lib/royale/game/game";
import { levelFromXp, levelName, loadProfile, MAX_LEVEL, type Profile } from "@/lib/royale/game/progression";
import { RARITY, WEAPONS } from "@/lib/royale/game/weapons";
import primalCss from "@/lib/royale/primal.css?raw";

export const Route = createFileRoute("/play/royale")({ component: Page });

const PLAYROOM_GAME_ID = (import.meta.env.VITE_PLAYROOM_GAME_ID as string | undefined) || undefined;
const GOLD = "#ffc12e";
const APE_KEY = "primal-royale-ape";
const APE_PICKS = [
  { name: "Camo", tag: "Jungle sniper", img: "/royale/apes/portrait-camo.webp" },
  { name: "Frost", tag: "Spiked crest", img: "/royale/apes/portrait-white.webp" },
  { name: "Ember", tag: "Bone necklace", img: "/royale/apes/portrait-red.webp" },
  { name: "Crimson", tag: "Red-camo assault", img: "/royale/soldiers/portrait-red.webp" },
  { name: "Ranger", tag: "Olive operator", img: "/royale/soldiers/portrait-olive.webp" },
  { name: "Arctic", tag: "Snow recon", img: "/royale/soldiers/portrait-snow.webp" },
  { name: "Dune", tag: "Desert marksman", img: "/royale/soldiers/portrait-desert.webp" },
  { name: "Viper", tag: "Woodland point man", img: "/royale/soldiers/portrait-woodland.webp" },
];
const KEYART = { ["--keyart" as string]: "url(/royale/keyart.jpg)" } as React.CSSProperties;

const TIPS = [
  ["Keycards", "Each world boss drops a Primal Keycard. One card opens the Cliffside Bunker, the Apache or a tank."],
  ["Weapon crates", "Carved crates lashed with rope and bone hold the loot. A golden glow means nobody has opened it yet."],
  ["Headshots count", "Hits land where they land: heads take the full multiplier, arms and legs take less."],
  ["Pick your landing zone", "Click the map before the match. Nobody else sees your pick. Open the parachute with Space."],
  ["Rarity", "Grey, green, blue, purple, gold. Mythic weapons only come from bosses."],
  ["Storm", "The purple wall shrinks every few minutes. Grab a car, a boat or a helicopter if you're far out."],
  ["Healing", "Q uses the best heal for the moment: bandages, a med kit or shield potions."],
  ["Primaltador", "The fastest car around. Look for it near the sports spots in Primal City."],
];

function useFonts() {
  useEffect(() => {
    if (document.getElementById("pr-fonts")) return;
    const l = document.createElement("link");
    l.id = "pr-fonts";
    l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Lilita+One&family=Rubik:wght@500;600;700;800&display=swap";
    document.head.appendChild(l);
  }, []);
}

function Page() {
  useFonts();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [bots, setBots] = useState(249);
  const [mode, setMode] = useState<null | "solo" | "online">(null);
  const [name, setName] = useState("");
  const [ape, setApe] = useState(0);
  const [panel, setPanel] = useState<null | "arsenal" | "controls">(null);
  const onboarded = useFloor((s) => s.onboarded);
  const me = useFloor((s) => s.members.find((m) => m.id === "me"));

  useEffect(() => {
    const p = loadProfile();
    setProfile(p);
    setName(p.name || me?.name || "Ape");
    try {
      setApe(Math.max(0, Math.min(7, Number(localStorage.getItem(APE_KEY) ?? 0) || 0)));
    } catch {
      /* storage blocked */
    }
    if (window.location.hash.includes("r=")) setMode("online");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = (i: number) => {
    setApe(i);
    try {
      localStorage.setItem(APE_KEY, String(i));
    } catch {
      /* storage blocked */
    }
  };
  const lv = profile ? levelFromXp(profile.xp) : null;

  return (
    <div className="pr fixed inset-0 z-50" style={KEYART}>
      <style>{primalCss}</style>
      <section className="pr-screen">
        <div className="pr-art" />
        <div className="pr-shade" />
        <div className="pr-wrap">
          <header className="pr-top">
            <img className="pr-logo" src="/royale/logo.webp" alt="Primal Apes" width={190} height={206} />
            <div className="pr-topr">
              {lv ? (
                <div className="pr-plank pr-level">
                  <span>Lv {lv.level}</span>
                  {levelName(lv.level)}
                </div>
              ) : null}
              <Link to="/play" className="pr-plank pr-back">Back to games</Link>
            </div>
          </header>

          <main className="pr-main">
            <p className="pr-eyebrow">250 fighters · one planet · last one standing</p>
            <h1 className="pr-title"><b>Primal</b><i>Royale</i></h1>
            <p className="pr-lede">A battle royale on a tiny jungle planet, in your browser. Loot 25 weapons, beat three world bosses, take the tank.</p>
            <div className="pr-card pr-plank pr-rope">
              <div className="pr-field">
                <span className="pr-label">Choose your fighter</span>
                <div className="pr-apes" role="group" aria-label="Choose your fighter">
                  {APE_PICKS.map((a, i) => (
                    <button key={a.name} type="button" className="pr-ape" aria-pressed={ape === i} onClick={() => pick(i)}>
                      <img src={a.img} alt="" />
                      <span><b>{a.name}</b><small>{a.tag}</small></span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="pr-row">
                <label className="pr-field">
                  <span className="pr-label">Callsign</span>
                  <input className="pr-input" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
                </label>
                <label className="pr-field">
                  <span className="pr-label">Bots · {bots}</span>
                  <input className="pr-range" type="range" min={5} max={249} value={bots} onChange={(e) => setBots(+e.target.value)} />
                </label>
              </div>
              <button type="button" className="pr-btn" onClick={() => setMode("solo")}>Play solo vs bots <span aria-hidden>➜</span></button>
              <button type="button" className="pr-btn leaf" onClick={() => setMode("online")}>Play with friends <span aria-hidden>➜</span></button>
              <p className="pr-note">{onboarded ? "Earn points: 2 per kill · 10 per boss · 50 for a win" : "Free to play · verify your Discord to earn points"}</p>
            </div>
          </main>

          <div className="pr-keys" style={{ display: "flex" }}>
            <button type="button" className="pr-plank pr-back" onClick={() => setPanel(panel === "arsenal" ? null : "arsenal")}>Arsenal · {WEAPONS.length} weapons</button>
            <button type="button" className="pr-plank pr-back" onClick={() => setPanel(panel === "controls" ? null : "controls")}>Learn controls</button>
            {profile ? <span className="pr-note" style={{ alignSelf: "center" }}>{profile.matches} matches · {profile.wins} wins · {profile.kills} kills · {MAX_LEVEL} levels</span> : null}
          </div>
          {panel === "arsenal" ? (
            <div className="pr-plank" style={{ padding: 20 }}>
              <div className="flex flex-wrap gap-2">
                {RARITY.map((r) => (
                  <span key={r.name} className="rounded px-3 py-0.5 text-xs font-extrabold text-[#2b1405]" style={{ background: r.color }}>{r.name}</span>
                ))}
              </div>
              <div className="mt-3 grid gap-x-6 gap-y-1 text-sm font-semibold sm:grid-cols-3">
                {WEAPONS.map((w) => (
                  <div key={w.id} className="flex justify-between border-b border-[#ecdfc0]/10 py-1">
                    <span>{w.name}</span>
                    <span style={{ color: "var(--muted)" }}>{w.cls.toUpperCase()}</span>
                  </div>
                ))}
              </div>
              <p className="pr-note" style={{ textAlign: "left", marginTop: 12 }}>Every drop rolls its own damage, fire rate, magazine, reload, accuracy and range. Rare and up add perks.</p>
            </div>
          ) : null}
          {panel === "controls" ? <Controls /> : null}
        </div>
      </section>
      {mode ? (
        <GameView
          online={mode === "online"}
          bots={bots}
          ape={ape}
          name={name.trim() || "Ape"}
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
    ["W", "Walk toward the cursor (S back, A/D strafe)"], ["Mouse", "Aim and steer · your ape faces the cursor"], ["Left click", "Shoot"], ["Right click", "Aim down sights"],
    ["Shift", "Sprint"], ["Space", "Jump · open the parachute"], ["C", "Crouch"], ["E", "Pick up · open chest · swipe keycard"],
    ["F", "Enter / leave vehicle"], ["R", "Reload"], ["1 – 5 / wheel", "Switch weapon"], ["Q", "Heal"], ["G", "Grenade"], ["M", "Map"],
  ];
  return (
    <div className="pr-plank grid gap-2 sm:grid-cols-2" style={{ padding: 20 }}>
      {rows.map(([k, d]) => (
        <div key={k} className="flex items-center gap-3 text-sm font-semibold">
          <span className="min-w-[96px] rounded-md px-2 py-1 text-center text-xs text-[#2b1405]" style={{ background: "var(--bone)", boxShadow: "0 2px 0 var(--ink)", fontFamily: "var(--head)" }}>{k}</span>
          {d}
        </div>
      ))}
    </div>
  );
}

function GameView({ online, bots, ape, name, onClose }: { online: boolean; bots: number; ape: number; name: string; onClose: () => void }) {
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
          ape,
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
  }, [online, bots, ape, name]);

  return (
    <div className="pr fixed inset-0 z-[60]" style={KEYART}>
      <div ref={ref} className="absolute inset-0" />
      {loading ? (
        <div className="pr-load">
          <div className="pr-art" />
          <div className="pr-shade" />
          <img className="pr-llogo" src="/royale/logo.webp" alt="Primal Apes" />
          <div className="pr-lwrap">
            <div>
              <p className="pr-eyebrow">Battle royale · 250 apes</p>
              <h2>The jungle <em>awaits.</em></h2>
              <div className="pr-status"><p>{loading.label}</p><span className="pr-pct">{Math.round(loading.p * 100)}%</span></div>
              <div className="pr-track"><div className="pr-bar" style={{ width: `${Math.max(3, loading.p * 100)}%` }} /></div>
              <p className="pr-note" style={{ textAlign: "left", marginTop: 14 }}>Press H in game for controls</p>
            </div>
            <div className="pr-tip pr-plank pr-rope">
              <span className="pr-label">Ape tip</span>
              <b>{TIPS[tip][0]}</b>
              <p>{TIPS[tip][1]}</p>
              <div className="mt-4 flex gap-2">{TIPS.map((_, i) => <span key={i} className="h-[3px] w-5 rounded" style={{ background: i === tip ? GOLD : "rgba(236,223,192,.25)" }} />)}</div>
            </div>
          </div>
        </div>
      ) : null}
      {error ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center" style={{ background: "var(--jungle)" }}>
          <p className="pr-title" style={{ fontSize: 56 }}><b>Could not start</b></p>
          <p className="max-w-md text-sm" style={{ color: "var(--muted)" }}>{error}</p>
          <button onClick={onClose} className="pr-btn" style={{ width: "auto" }}>Back</button>
        </div>
      ) : null}
      {!loading && !error ? (
        <div className="absolute left-[30px] top-[372px] flex gap-2">
          {online && room ? (
            <button
              className="pr-plank pr-back"
              onClick={() => {
                const url = `${window.location.origin}${window.location.pathname}#r=${room}`;
                void navigator.clipboard?.writeText(url);
                toast("Invite link copied");
              }}
            >
              Invite · {room}
            </button>
          ) : null}
          <button className="pr-plank pr-back" onClick={onClose}>Leave</button>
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
  const res = s.movePoints("me", pts, "Primal Royale", "earn");
  if (res.ok) toast(`+${pts} points · ${r.won ? "Victory Royale" : `placed #${r.place}`}`);
}
