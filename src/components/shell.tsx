import { DiscordIcon } from "./discord-icon";
import { Link, useRouterState } from "@tanstack/react-router";
import { Dices, Gamepad2, Radio, Store, Ticket, Trophy, UserRound } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { formatPts } from "@/lib/cards";
import { cn } from "@/lib/cn";
import { banActive, useFloor, useMe } from "@/lib/store";
import { loadTape, type TapePayload } from "@/lib/tape";
import { confirmAccess, pullAccount, pullSharedRoles, restoreLogin, rollWeekly } from "@/lib/floor-api";
import { useGuest } from "@/lib/guest";
import { Avatar, BadgeCheck } from "./bits";

const DISCORD_SERVER = "https://discord.com/channels/722374645528920105";
/** Invite to the Rarible Discord server: works for new members and opens the server for existing ones. */
const DISCORD_INVITE = "https://discord.gg/kpsTFrsfCq";

const links = [
  { to: "/", label: "Lobby", icon: Radio },
  { to: "/play", label: "Play", icon: Gamepad2 },
  { to: "/raffles", label: "Raffles", icon: Ticket },
  { to: "/leaderboard", label: "Board", icon: Trophy },
] as const;

const mobile = [
  { to: "/", label: "Lobby", icon: Radio },
  { to: "/play", label: "Play", icon: Gamepad2 },
  { to: "/raffles", label: "Raffles", icon: Ticket },
  { to: "/profile", label: "Profile", icon: UserRound },
] as const;

const outside = [
  { href: "https://rwa.rarible.com/gacha/pokemon?ref=rarible&campaign=raribledroid&utm_source=rarible&utm_medium=discord&utm_id=raribledroid", label: "Gacha", icon: Dices },
  { href: "https://rarible.com/", label: "Market", icon: Store },
] as const;

let boot: Promise<void> | null = null;

export function useReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!boot) {
      boot = Promise.resolve()
        .then(() => useFloor.persist.rehydrate())
        .catch(() => undefined)
        // a slow answer must not hold the page: the login then arrives a moment later
        .then(() => Promise.race([restoreLogin().catch(() => undefined), new Promise((done) => window.setTimeout(done, 4000))]))
        .then(() => {
          try {
            useFloor.getState().tick();
          } catch {
            /* a bad saved raffle must not hold the splash */
          }
          useFloor.setState({ hydrated: true });
        });
    }
    let on = true;
    void boot.then(() => {
      if (on) setReady(true);
    });
    return () => {
      on = false;
    };
  }, []);
  return ready;
}

function ago(at: number): string {
  const s = Math.max(1, Math.round((Date.now() - at) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

function Tape({ onClose }: { onClose?: () => void }) {
  const raribleKey = useFloor((s) => s.raribleKey);
  const [tape, setTape] = useState<TapePayload | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stop = false;
    async function pull() {
      try {
        const next = await loadTape({ data: { raribleKey } });
        if (!stop) {
          setTape(next);
          setFailed(false);
        }
      } catch {
        if (!stop) setFailed(true);
      }
    }
    void pull();
    const id = window.setInterval(() => void pull(), 45000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [raribleKey]);
  const cards = tape?.cards ?? [];
  const status = failed ? "Could not refresh." : cards.length ? "Latest pack openings and RWA sales" : "Loading…";
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div>
          <p className="font-wordmark text-sm text-volt">Live Activity</p>
          <p className="text-xs text-mute">{status}</p>
        </div>
        {onClose ? (
          <button type="button" className="min-h-11 px-2 text-sm text-mute" onClick={onClose}>
            Close
          </button>
        ) : null}
      </div>
      <p className="border-b border-line px-4 py-2 text-xs text-mute">
        Points play the tables and buy raffle tickets. A gacha row opens that pull. An RWA sale opens the card on the RWA marketplace. Points are not a cash reward.
      </p>
      <ul className="flex-1 space-y-2 overflow-y-auto p-3">
        {cards.map((item) => (
          <li key={item.id}>
            <a href={item.href} target="_blank" rel="noreferrer" className="flex gap-3 rounded-lg border border-line bg-ink p-2.5 hover:border-volt">
              {item.image ? (
                <img
                  src={item.image}
                  alt=""
                  className={item.kind === "gacha" ? "h-auto w-20 shrink-0 self-start rounded-md bg-ink-3 object-contain" : "h-14 w-14 shrink-0 self-start rounded-md object-cover"}
                />
              ) : (
                <span className="grid h-14 w-14 shrink-0 place-items-center rounded-md bg-ink-3 font-wordmark text-volt">R</span>
              )}
              <span className="min-w-0">
                <span className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-volt">{item.kind === "sale" ? "Sale" : "Gacha"}</span>
                  <span className="text-mute">{ago(item.at)}</span>
                </span>
                <span className="mt-1 block truncate text-sm font-medium">{item.title}</span>
                <span className="block truncate text-xs text-mute">{item.detail}</span>
                <span className="block truncate text-xs text-paper" title={item.hint || undefined}>
                  {item.meta}
                </span>
                <span className="mt-1 block text-xs font-semibold text-volt">{item.kind === "sale" ? "Open item" : "Open pull"}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const ready = useReady();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const me = useMe();
  const roles = useFloor((s) => s.roles);
  const linked = useFloor((s) => s.discordLinked);
  const [tape, setTape] = useState(false);
  const verified = roles.some((r) => r.badge && me?.roles[r.id]);

  useEffect(() => {
    if (!ready) return;
    try {
      sessionStorage.removeItem("rarible-chunk-reload");
      sessionStorage.removeItem("rd-chunk-retry");
      sessionStorage.removeItem("rd-chunk-retry-at");
      sessionStorage.removeItem("rd-chunk-bust");
      const drop: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i) || "";
        if (key.startsWith("tanstack_router_reload")) drop.push(key);
      }
      drop.forEach((key) => sessionStorage.removeItem(key));
    } catch {
      /* private mode */
    }
    const id = window.setInterval(() => {
      const before = useFloor.getState().weekKey;
      const notes = useFloor.getState().tick();
      notes.forEach((n) => toast(n));
      if (useFloor.getState().weekKey !== before) void rollWeekly();
    }, 12000);
    pullSharedRoles();
    confirmAccess();
    function onFocus() {
      if (document.visibilityState === "visible") void pullAccount();
    }
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [ready]);

  useEffect(() => {
    if (!ready || path.startsWith("/play")) return;
    void pullAccount();
  }, [ready, path]);

  if (!ready || !me) {
    return (
      <div className="grid min-h-dvh place-items-center bg-volt text-ink">
        <div className="text-center">
          <img src="/rarible-mark.jpg" alt="" className="mx-auto h-28 w-28 object-cover" />
          <p className="mt-4 font-wordmark text-2xl">Rarible Droid</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-ink text-paper">
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 bg-volt px-3 text-ink">
        <Link to="/" className="flex items-center gap-2 font-wordmark text-lg tracking-tight">
          <img src="/rarible-mark.jpg" alt="" className="h-9 w-9 object-cover" />
          <span className="hidden sm:inline">Rarible Droid</span>
        </Link>
        <nav className="hidden items-center gap-1 lg:flex">
          {links.map((l) => {
            const on = l.to === "/" ? path === "/" : path.startsWith(l.to);
            return (
              <Link
                key={l.to}
                to={l.to}
                className={cn("min-h-11 rounded-md px-3 py-2 text-sm font-semibold", on ? "bg-ink text-volt" : "hover:bg-ink/10")}
              >
                {l.label}
              </Link>
            );
          })}
          {outside.map((item) => (
            <a key={item.href} href={item.href} target="_blank" rel="noreferrer" className="min-h-11 rounded-md px-3 py-2 text-sm font-semibold hover:bg-ink/10">
              {item.label === "Market" ? "Marketplace" : item.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <a
            href={DISCORD_INVITE}
            target="_blank"
            rel="noreferrer"
            aria-label="Join the Rarible Discord"
            title="Join the Rarible Discord"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-ink/10"
          >
            <DiscordIcon className="h-6 w-6" />
          </a>
          {linked ? (
            <span className="rounded-md bg-ink px-3 py-1.5 text-sm font-semibold text-volt">{formatPts(me.points)} pts</span>
          ) : (
            <Link to="/verify" className="rounded-md bg-ink px-3 py-1.5 text-sm font-semibold text-volt">
              Verify
            </Link>
          )}
          <Link to="/profile" className="relative hidden items-center gap-2 rounded-md px-1 py-1 hover:bg-ink/10 lg:flex">
            <Avatar seed={me.discordId || me.name} url={me.avatarUrl} className="h-9 w-9" />
            <span className="pr-1 text-sm font-semibold">Profile</span>
            {verified ? (
              <span className="absolute -bottom-1 left-6">
                <BadgeCheck />
              </span>
            ) : null}
          </Link>
        </div>
      </header>
      <div className="lg:pr-80">
        <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-5">{children}</main>
      </div>
      <aside className="fixed bottom-0 right-0 top-14 hidden w-80 border-l border-line bg-ink-2 lg:block">
        <Tape />
      </aside>
      {tape ? (
        <div className="fixed inset-0 z-40 bg-ink/70 lg:hidden" onClick={() => setTape(false)}>
          <aside
            className="absolute bottom-0 right-0 top-0 w-[min(100%,22rem)] bg-ink-2"
            onClick={(e) => e.stopPropagation()}
          >
            <Tape onClose={() => setTape(false)} />
          </aside>
        </div>
      ) : null}
      <button
        type="button"
        className={cn(
          "fixed z-30 min-h-11 rounded-full bg-volt px-4 text-sm font-semibold text-ink lg:hidden",
          path.startsWith("/play") ? "right-3 top-16" : "bottom-20 right-3",
        )}
        onClick={() => setTape(true)}
      >
        Live
      </button>
      <nav className="fixed bottom-0 left-0 right-0 z-30 grid grid-cols-5 border-t border-line bg-ink lg:hidden">
        {mobile.slice(0, 3).map((l) => {
          const Icon = l.icon;
          const on = l.to === "/" ? path === "/" : path.startsWith(l.to);
          return (
            <Link key={l.to} to={l.to} className={cn("flex min-h-16 flex-col items-center justify-center gap-1 px-0.5 text-[11px] leading-none", on ? "text-volt" : "text-mute")}>
              <Icon className="h-5 w-5" />
              {l.label}
            </Link>
          );
        })}
        <a
          href={outside[0].href}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-16 flex-col items-center justify-center gap-1 px-0.5 text-[11px] leading-none text-mute"
        >
          <Dices className="h-5 w-5" />
          Gacha
        </a>
        {mobile.slice(3).map((l) => {
          const Icon = l.icon;
          const on = path.startsWith(l.to);
          return (
            <Link key={l.to} to={l.to} className={cn("flex min-h-16 flex-col items-center justify-center gap-1 px-0.5 text-[11px] leading-none", on ? "text-volt" : "text-mute")}>
              <Icon className="h-5 w-5" />
              {l.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** Paused members and guests play, but nothing they do is saved. */
export function usePractice(): boolean {
  const me = useMe();
  const guest = useGuest();
  return guest || banActive(me);
}

/** Around everything that anyone may play. Guests see one line that says what they are missing. */
export function OpenToAll({ children }: { children: ReactNode }) {
  return (
    <>
      <GuestNote />
      {children}
    </>
  );
}

function GuestNote() {
  if (!useGuest()) return null;
  return (
    <div className="mb-3 mt-3 flex items-center justify-between gap-3 rounded-xl border border-line bg-ink-2 py-2 pl-4 pr-2">
      <p className="text-sm text-mute">
        <b className="text-paper">You play as a guest.</b> Verify with Discord to save scores and earn points.
      </p>
      <Link to="/verify" className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">
        Verify
      </Link>
    </div>
  );
}

export function PauseNote() {
  const me = useMe();
  if (!me || !banActive(me) || !me.bannedUntil) return null;
  return (
    <p className="mb-4 rounded-lg border border-volt bg-ink px-3 py-2 text-sm text-volt">
      Earning is paused until {new Date(me.bannedUntil).toLocaleString()}. This table is practice only.
    </p>
  );
}

/** Around what only members can use: raffles, stages, the daily spin. */
export function NeedLink({ children }: { children: ReactNode }) {
  const onboarded = useFloor((s) => s.onboarded);
  if (onboarded) return children;
  return (
    <div className="rounded-card border border-line bg-ink-2 p-6">
      <p className="font-wordmark text-2xl text-volt">Verify first</p>
      <p className="mt-2 max-w-md text-sm text-mute">
        Join the Rarible Discord server, then type /verify there. The bot replies with a private link. Open it here, then save one wallet.
      </p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Link to="/verify" className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink sm:w-auto">
          Start verification
        </Link>
        <JoinDiscord />
      </div>
    </div>
  );
}

export { DISCORD_SERVER, DISCORD_INVITE };

/** Secondary button that opens the Discord invite in a new tab. */
export function JoinDiscord({ className }: { className?: string }) {
  return (
    <a
      href={DISCORD_INVITE}
      target="_blank"
      rel="noreferrer"
      className={cn("inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line px-4 text-sm font-semibold hover:border-volt sm:w-auto", className)}
    >
      <DiscordIcon className="h-5 w-5" />
      Join Discord
    </a>
  );
}
