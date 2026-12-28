import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Shell, OpenToAll } from "@/components/shell";
import { warmCards } from "@/components/playing-card";
import { gameHidden } from "@/lib/floor-api";

export const Route = createFileRoute("/play/")({ component: PlayPage });

type Card = { href: string; title: string; copy: string; video?: string; webm?: string; poster?: string; hidden?: boolean };

// v changes when a promo is replaced, so browsers do not keep showing the old one
const promo = (id: string, v = ""): Pick<Card, "video" | "webm" | "poster"> => ({
  video: `/game-promos/media/${id}.mp4${v && "?v=" + v}`,
  webm: `/game-promos/media/${id}.webm${v && "?v=" + v}`,
  poster: `/game-promos/media/${id}.jpg${v && "?v=" + v}`,
});
// a card with a picture only
const picture = (id: string, v: string): Pick<Card, "poster"> => ({ poster: `/game-promos/media/${id}.jpg?v=${v}` });

const dailyQuests = [
  { href: "/play/daily-fortune", title: "Daily Fortune", copy: "One free spin every 24 hours. 36 prizes. A 10,000-point grand fortune.", poster: "/games/daily-fortune/assets/game-card.jpg?v=3", video: "/games/daily-fortune/assets/Daily-Fortune-promo.mp4?v=3", webm: "/games/daily-fortune/assets/Daily-Fortune-promo.webm?v=3" },
] as const;

const originals = [
  {
    href: "/play/solvable",
    title: "Solvable",
    copy: "Gravity-shifting 3D ball puzzle. Roll every face, find the keys, reach the exit. 10 points a level, 25 more for all 15.",
    poster: "/games/solvable/poster.jpg?v=3",
    video: "/games/solvable/thumbnail.mp4?v=3",
    webm: "/games/solvable/thumbnail.webm?v=3",
  },
  {
    href: "/play/dump-guys",
    title: "Dump Guys",
    copy: "Race, survive and slam your way to the crown, solo or online with friends. 1,000 points for an online win.",
    poster: "/games/dump-guys/assets/game-card.jpg?v=3",
    video: "/games/dump-guys/assets/Dump-Guys-promo.mp4?v=3",
    webm: "/games/dump-guys/assets/Dump-Guys-promo.webm?v=3",
  },
  {
    href: "/play/trickmaster",
    title: "Trickmaster",
    copy: "3D jet ski tricks on the open sea. Jump off real waves, flip, roll and pull forty tricks, from the Superman to the Kiss of Death. Two minutes, four skies, a daily leaderboard and an all-time one. Free to play.",
    poster: "/games/trickmaster/assets/game-card.jpg?v=1",
    video: "/games/trickmaster/assets/Trickmaster-promo.mp4?v=1",
    webm: "/games/trickmaster/assets/Trickmaster-promo.webm?v=1",
  },
  {
    href: "/play/boxing",
    hidden: gameHidden("rarible-boxing-stars"),
    title: "Rarible Boxing Stars",
    copy: "3D arcade boxing. Forty fighters with their own stats and special attacks, five arenas, a title to win and a tournament of sixteen. Set the best arcade score on the global leaderboard. Free to play.",
    poster: "/games/rarible-boxing-stars/assets/game-card.jpg?v=2",
    video: "/games/rarible-boxing-stars/assets/Rarible-Boxing-Stars-promo.mp4?v=2",
    webm: "/games/rarible-boxing-stars/assets/Rarible-Boxing-Stars-promo.webm?v=2",
  },
  {
    href: "/play/golf",
    title: "Rarible Golf",
    copy: "3D golf on nine holes between the pines and the sea. Real ball flight, wind, slopes and putting that breaks. Play a round, take on the Droid or climb the global leaderboard. Free to play.",
    poster: "/games/rarible-golf/assets/game-card.jpg?v=2",
    video: "/games/rarible-golf/assets/Rarible-Golf-promo.mp4?v=2",
    webm: "/games/rarible-golf/assets/Rarible-Golf-promo.webm?v=2",
  },
  {
    href: "/play/curling",
    title: "Curling Legends",
    copy: "3D arcade curling on mirror ice among the stars. Curl stones round the guards, sweep them to the button and outscore the Droid. Free to play, 200 points for a win, 50 for a loss.",
    poster: "/games/curling-legends/assets/game-card.jpg?v=2",
    video: "/games/curling-legends/assets/Curling-Legends-promo.mp4?v=2",
    webm: "/games/curling-legends/assets/Curling-Legends-promo.webm?v=2",
  },
  {
    href: "/play/rariman",
    title: "Rariman",
    copy: "3D maze chase. Thirty mazes, rogue bots, lightning storms and pickups. Knock the bots offline, hop over trouble. Free to play, 1 point for every 500 score.",
    poster: "/games/rariman/assets/game-card.jpg?v=3d-1",
    video: "/games/rariman/assets/Rariman-promo.mp4?v=3d-1",
    webm: "/games/rariman/assets/Rariman-promo.webm?v=3d-1",
  },
  {
    href: "/play/r-stack",
    title: "R-Stack",
    copy: "Glass blocks on a turning drum. Fill a ring of twenty-four and it shatters. Thirty levels in five zones, faster every level. Free to play, 1 point for every 100 score.",
    poster: "/games/r-stack/assets/game-card.jpg?v=3d-2",
    video: "/games/r-stack/assets/R-Stack-promo.mp4?v=3d-2",
    webm: "/games/r-stack/assets/R-Stack-promo.webm?v=3d-2",
  },
  {
    href: "/play/snakes",
    title: "R-Snakes",
    copy: "Chase cam, walls you can climb. Thirty sectors in five worlds, three lives. Clear the nodes before the reactor blows. 10 points a run, 1 point for every 25 score, up to 200.",
    poster: "/games/r-snakes/assets/r-snakes-poster.jpg?v=2.2.1",
    video: "/games/r-snakes/assets/r-snakes-promo.mp4?v=2.2.1",
    webm: "/games/r-snakes/assets/r-snakes-promo.webm?v=2.2.1",
  },
] as const;

const casino = [
  { href: "/play/poker", title: "Poker", copy: "No-limit hold'em in 3D. Beat the droids for 200 points a hand, or open a table for friends.", ...promo("poker", "3") },
  { href: "/play/blackjack", title: "Blackjack", copy: "Casino blackjack in 3D. Beat the dealer for 50 points a round, or open a table for friends.", ...promo("blackjack", "3") },
  { href: "/play/roulette", title: "Roulette", copy: "A 3D table with one wheel for everyone. Every chip is 100 points. Yellow is red.", ...promo("roulette", "3") },
  { href: "/play/slots", title: "Rarible Slots", copy: "Three reels. Middle line pays. Hold a reel after a miss.", ...picture("rarible-slots", "4") },
  { href: "/play/tictactoe", title: "Tic-Tac-Toe", copy: "Poker on a 3×3 grid. Two hole cards, best line wins.", ...picture("tic-tac-toe", "4") },
] as const;

const arcade = [
  {
    href: "/play/pinball",
    title: "Pinball",
    copy: "Six drops on a Rarible table. 10 points for every 10,000,000 score, up to 500 a game.",
    poster: "/games/pinball/assets/game-card.jpg?v=play",
    video: "/games/pinball/assets/Pinball-promo.mp4?v=play",
    webm: "/games/pinball/assets/Pinball-promo.webm?v=play",
  },
  {
    href: "/play/r-ari",
    title: "R-Ari",
    copy: "Marble shooter in 3D. Break the chain before it reaches the core. Thirty stages, five bosses, three lives. 1 point for every 1,000 score.",
    poster: "/games/r-ari/assets/game-card.jpg?v=3d-1",
    video: "/games/r-ari/assets/R-Ari-promo.mp4?v=3d-1",
    webm: "/games/r-ari/assets/R-Ari-promo.webm?v=3d-1",
  },
  {
    href: "/play/bust-a-bot",
    title: "Bust-A-Bot",
    copy: "Crystal ball shooter in 3D. Match three, drop the cluster, beat the clock. Thirty sectors, three lives. 1 point for every 100 score.",
    poster: "/games/bust-a-bot/assets/bust-a-bot-poster.jpg?v=3d-1",
    video: "/games/bust-a-bot/assets/bust-a-bot-promo.mp4?v=3d-1",
    webm: "/games/bust-a-bot/assets/bust-a-bot-promo.webm?v=3d-1",
  },
  {
    href: "/play/orbit",
    title: "Orbit Rush",
    copy: "Asteroids in 3D. Break the rocks, grab eight weapons, chain lightning, bombs and five bosses. Thirty waves, three ships. 10 points a run, 1 point for every 250 score.",
    poster: "/games/orbit-rush/assets/game-card.jpg?v=3d-1",
    video: "/games/orbit-rush/assets/Orbit-Rush-promo.mp4?v=3d-1",
    webm: "/games/orbit-rush/assets/Orbit-Rush-promo.webm?v=3d-1",
  },
] as const;

const relax = [
  {
    href: "/play/r-pool",
    title: "R-Pool",
    copy: "8-ball in full 3D with real spin. Beat the Droid to the 8-ball. 200 points for a win, 50 for a loss.",
    poster: "/games/r-pool/poster.jpg?v=relax",
    video: "/games/r-pool/thumbnail.mp4?v=relax",
    webm: "/games/r-pool/thumbnail.webm?v=relax",
  },
  {
    href: "/play/r-snooker",
    title: "R-Snooker",
    copy: "Full 3D snooker on a 12 ft table. Red, colour, repeat. 200 points for a win, 50 for a loss.",
    poster: "/games/r-snooker/poster.jpg?v=relax",
    video: "/games/r-snooker/thumbnail.mp4?v=relax",
    webm: "/games/r-snooker/thumbnail.webm?v=relax",
  },
  { href: "/play/klondike", title: "Solitaire", copy: "Klondike. Clear the deck for points.", ...picture("solitaire", "4") },
  { href: "/play/freecell", title: "FreeCell", copy: "Four cells. Build home by suit.", ...picture("freecell", "4") },
  { href: "/play/tripeaks", title: "TriPeaks Solitaire", copy: "Three peaks. One rank either way.", ...picture("tripeaks-solitaire", "4") },
] as const;

function PlayPage() {
  useEffect(() => {
    warmCards();
  }, []);
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Tables</p>
      <h1 className="mt-2 font-wordmark text-4xl">Play</h1>
      <p className="mt-2 max-w-xl text-sm text-mute">The games are open to everyone. Verified members save scores and earn points. 100 points buys a raffle ticket. Points also rank the weekly board. They are not a cash reward. Packs and sales open from Live Activity.</p>
      <div className="mt-6">
        <OpenToAll>
          <Group title="Daily quests" items={dailyQuests} />
          <Group title="Rarible Originals" items={originals} />
          <Group title="Arcade" items={arcade} />
          <Group title="Casino" items={casino} />
          <Group title="Relaxation" items={relax} />
        </OpenToAll>
      </div>
    </Shell>
  );
}

function Group({ title, items }: { title: string; items: readonly Card[] }) {
  return (
    <section className="mb-8">
      <h2 className="font-wordmark text-xl text-volt">{title}</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {items.filter((g) => !g.hidden).map((g) => (
          <Link key={g.href} to={g.href} className="overflow-hidden rounded-card border border-line bg-ink-2 hover:border-volt">
            {g.poster ? <CardPreview video={g.video} webm={"webm" in g ? g.webm : undefined} poster={g.poster} /> : null}
            <span className="block p-4">
              <h3 className="font-wordmark text-2xl">{g.title}</h3>
              <p className="mt-1 text-sm text-mute">{g.copy}</p>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function CardPreview({ video, webm, poster }: { video?: string; webm?: string; poster: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [motion, setMotion] = useState(false);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const save = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    setMotion(!reduce.matches && !save);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!motion || !el) return;
    let visible = false;
    const refresh = () => {
      if (visible && !document.hidden) {
        for (const source of el.querySelectorAll("source[data-src]")) {
          const node = source as HTMLSourceElement;
          if (!node.dataset.src) continue;
          node.src = node.dataset.src;
          node.removeAttribute("data-src");
        }
        if (!el.dataset.loaded) {
          el.load();
          el.dataset.loaded = "true";
        }
        void el.play().catch(() => undefined);
      } else el.pause();
    };
    const observer = new IntersectionObserver(
      (entries) => {
        visible = Boolean(entries[0]?.isIntersecting);
        refresh();
      },
      { threshold: 0.2 },
    );
    observer.observe(el);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      observer.disconnect();
      el.pause();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [motion, video, webm]);
  return (
    <span className="block aspect-[16/9] bg-ink">
      {motion && (video || webm) ? (
        <video ref={ref} className="pointer-events-none h-full w-full object-cover" poster={poster} muted loop playsInline preload="none" aria-hidden>
          {/* WebM first: it is about a third smaller. Browsers that cannot play it fall back to MP4. */}
          {webm ? <source data-src={webm} type="video/webm" /> : null}
          {video ? <source data-src={video} type="video/mp4" /> : null}
        </video>
      ) : (
        <img className="h-full w-full object-cover" src={poster} alt="" />
      )}
    </span>
  );
}