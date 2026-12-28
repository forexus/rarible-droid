import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { formatPts } from "@/lib/cards";
import { banActive, useFloor, useMe } from "@/lib/store";
import { JoinDiscord, Shell } from "@/components/shell";

export const Route = createFileRoute("/")({ component: Home });

const doors = [
  { href: "/play", kicker: "Games", title: "Pick your game", copy: "Poker, blackjack, roulette, solitaire, slots, and the solo runs." },
  { href: "/raffles", kicker: "Draws", title: "Live raffles", copy: "100 points buys one ticket. A Discord role can gate a raffle." },
  { href: "/leaderboard", kicker: "Week", title: "Points board", copy: "Stage time and tables feed the weekly board." },
  { href: "/stage", kicker: "Stage", title: "Office hours", copy: "Claim points while you are in the live Discord stage. Staff publish the event first." },
] as const;

const outs = [
  { href: "https://rwa.rarible.com/gacha/pokemon?ref=rarible&campaign=raribledroid&utm_source=rarible&utm_medium=discord&utm_id=raribledroid", title: "Open a pack", copy: "Gacha pulls also show in Live Activity. Points on this site do not buy packs." },
  { href: "https://rarible.com/", title: "Marketplace", copy: "Sales in Live Activity open the item. The board and the tables stay here." },
] as const;

function Home() {
  const me = useMe();
  const onboarded = useFloor((s) => s.onboarded);
  const linked = useFloor((s) => s.discordLinked);
  const events = useFloor((s) => s.events);
  const live = events.filter((e) => e.active && e.eventId);
  return (
    <Shell>
      <p className="font-wordmark text-sm text-volt">Lobby</p>
      <h1 className="mt-2 max-w-3xl font-wordmark text-4xl leading-none sm:text-6xl">The floor, in one droid.</h1>
      <p className="mt-4 max-w-xl text-base text-mute">
        Your community playground for games, points, and raffles. The games are open to everyone. Link your Discord account and wallet to save scores and earn points.
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        {onboarded && me ? (
          <span className="rounded-lg border border-line px-3 py-2 text-sm">
            {me.name} · {formatPts(me.points)} pts{banActive(me) ? " · paused" : ""}
          </span>
        ) : (
          <Link to="/verify" className="inline-flex min-h-11 items-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">
            {linked ? "Finish onboarding" : "Start verification"}
          </Link>
        )}
        {!linked ? <JoinDiscord className="w-auto" /> : null}
        <Link to="/play" className="inline-flex min-h-11 items-center rounded-lg border border-line px-4 text-sm font-semibold">
          Pick your game
        </Link>
      </div>
      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        {doors.map((d) => (
          <Link key={d.href} to={d.href} className="group rounded-card border border-line bg-ink-2 p-4 hover:border-volt">
            <p className="text-xs font-semibold uppercase tracking-widest text-volt">{d.kicker}</p>
            <div className="mt-2 flex items-center justify-between gap-3">
              <h2 className="font-wordmark text-2xl">{d.title}</h2>
              <ArrowUpRight className="h-5 w-5 text-mute group-hover:text-volt" />
            </div>
            <p className="mt-2 text-sm text-mute">{d.copy}</p>
          </Link>
        ))}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {outs.map((d) => (
          <a key={d.href} href={d.href} target="_blank" rel="noreferrer" className="group rounded-card border border-line bg-ink-2 p-4 hover:border-volt">
            <p className="text-xs font-semibold uppercase tracking-widest text-volt">Rarible</p>
            <div className="mt-2 flex items-center justify-between gap-3">
              <h2 className="font-wordmark text-2xl">{d.title}</h2>
              <ArrowUpRight className="h-5 w-5 text-mute group-hover:text-volt" />
            </div>
            <p className="mt-2 text-sm text-mute">{d.copy}</p>
          </a>
        ))}
      </div>
      {live.length > 0 ? (
        <div className="mt-6 rounded-card border border-volt p-4">
          <p className="text-xs font-semibold uppercase tracking-widest text-volt">Stage live</p>
          <ul className="mt-2 space-y-1">
            {live.map((e) => (
              <li key={e.id} className="flex items-center justify-between text-sm">
                <span>{e.name}</span>
                <span className="text-volt">+{e.points} pts</span>
              </li>
            ))}
          </ul>
          <Link to="/stage" className="mt-3 inline-flex text-sm font-semibold text-volt">
            Claim
          </Link>
        </div>
      ) : null}
    </Shell>
  );
}
