import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Shell, NeedLink } from "@/components/shell";
import { warmCards } from "@/components/playing-card";

export const Route = createFileRoute("/play/")({ component: PlayPage });

type Card = { href: string; title: string; copy: string; video?: string; webm?: string; poster?: string; hidden?: boolean };

const promo = (id: string): Pick<Card, "video" | "webm" | "poster"> => ({
  video: `/game-promos/media/${id}.mp4`,
  webm: `/game-promos/media/${id}.webm`,
  poster: `/game-promos/media/${id}.jpg`,
});

const dailyQuests = [
  { href: "/play/daily-fortune", title: "Daily Fortune", copy: "One free spin every 24 hours. 36 prizes. A 10,000-point grand fortune.", poster: "/games/daily-fortune/assets/game-card.jpg", video: "/games/daily-fortune/assets/Daily-Fortune-promo.mp4", webm: "/games/daily-fortune/assets/Daily-Fortune-promo.webm" },
] as const;

const originals = [
  {
    href: "/play/solvable",
    title: "Solvable",
    copy: "Gravity-shifting 3D ball puzzle. Roll every face, find the keys, reach the exit. 10 points a level, 25 more for all 15.",
    poster: "/games/solvable/poster.jpg?v=originals",
    video: "/games/solvable/thumbnail.mp4?v=originals",
    webm: "/games/solvable/thumbnail.webm?v=originals",
  },
  {
    href: "/play/dump-guys",
    title: "Dump Guys",
    copy: "Race, survive and slam your way to the crown, solo or online with friends. 1,000 points for an online win.",
    poster: "/games/dump-guys/assets/game-card.jpg?v=2",
    video: "/games/dump-guys/assets/Dump-Guys-promo.mp4?v=2",
    webm: "/games/dump-guys/assets/Dump-Guys-promo.webm?v=2",
  },
  {
    href: "/play/the-abyss",
    title: "The Abyss",
    copy: "Cyberpunk prison football. Eight-man crews, 15 weapons, 20 brawling moves and a cell block that throws things. 1 point for every 100 score.",
    poster: "/games/the-abyss/assets/game-card.jpg",
    video: "/games/the-abyss/assets/The-Abyss-promo.mp4",
    hidden: true,
  },
  {
    href: "/play/volt-dodge",
    title: "Volt Dodge",
    copy: "Futuristic team dodgeball. Six squads, six super shots, five arenas to the Volt Cup. 1 point for every 100 score.",
    poster: "/games/volt-dodge/assets/game-card.jpg",
    video: "/games/volt-dodge/assets/Volt-Dodge-promo.mp4",
    hidden: true,
  },
  {
    href: "/play/rariman",
    title: "Rariman",
    copy: "3D maze chase. Clear the grid, knock the bots offline, hop over trouble. 1 point for every 100 score.",
    poster: "/games/rariman/assets/game-card.jpg",
    video: "/games/rariman/assets/Rariman-promo.mp4",
    webm: "/games/rariman/assets/Rariman-promo.webm",
  },
  {
    href: "/play/hex-match",
    title: "Hex & Match",
    copy: "Halloween crystals. Spectral chains. Clear levels to earn points.",
    poster: "/games/hex-match/assets/game-card.jpg",
    video: "/games/hex-match/assets/Hex-and-Match-promo.mp4",
    webm: "/games/hex-match/assets/Hex-and-Match-promo.webm",
    hidden: true,
  },
  {
    href: "/play/r-stack",
    title: "R-Stack",
    copy: "Turn the drum. Clear the ring. 1 point for every 100 score.",
    poster: "/games/r-stack/assets/game-card.jpg?v=24-20261027",
    video: "/games/r-stack/assets/R-Stack-promo.mp4?v=24-20261027",
    webm: "/games/r-stack/assets/R-Stack-promo.webm?v=24-20261027",
  },
  {
    href: "/play/snakes",
    title: "R-Snakes",
    copy: "Chase cam, walls you can climb. Clear the nodes before the reactor blows. 10 points a run.",
    video: "/games/r-snakes/assets/r-snakes-promo.mp4",
    poster: "/games/r-snakes/assets/r-snakes-poster.jpg",
  },
] as const;

const casino = [
  { href: "/play/poker", title: "Poker", copy: "No-limit hold'em in 3D. Beat the droids for 200 points a hand, or open a table for friends.", ...promo("poker") },
  { href: "/play/blackjack", title: "Blackjack", copy: "Same eight-seat felt. Blackjack pays 3 to 2.", ...promo("blackjack") },
  { href: "/play/roulette", title: "Roulette", copy: "European wheel. The ball stops on the number. Yellow is red.", ...promo("roulette") },
  { href: "/play/slots", title: "Rarible Slots", copy: "Three reels. Middle line pays. Hold a reel after a miss.", ...promo("rarible-slots") },
  { href: "/play/tictactoe", title: "Tic-Tac-Toe", copy: "Poker on a 3×3 grid. Two hole cards, best line wins.", ...promo("tic-tac-toe") },
] as const;

const arcade = [
  {
    href: "/play/r-pool",
    title: "R-Pool",
    copy: "8-ball in full 3D with real spin. Beat the Droid to the 8-ball. 25, 50 or 100 points for a win.",
    poster: "/games/r-pool/poster.jpg?v=arcade",
    video: "/games/r-pool/thumbnail.mp4?v=arcade",
    webm: "/games/r-pool/thumbnail.webm?v=arcade",
  },
  {
    href: "/play/r-snooker",
    title: "R-Snooker",
    copy: "Full 3D snooker on a 12 ft table. Red, colour, repeat. 25 to 200 points when you beat the Droid.",
    poster: "/games/r-snooker/poster.jpg?v=arcade",
    video: "/games/r-snooker/thumbnail.mp4?v=arcade",
    webm: "/games/r-snooker/thumbnail.webm?v=arcade",
  },
  {
    href: "/play/pinball",
    title: "Pinball",
    copy: "Six drops on a Rarible table. 10 points for every 1,000,000 score.",
    poster: "/games/pinball/assets/game-card.jpg?v=card",
    video: "/games/pinball/assets/Pinball-promo.mp4?v=card",
    webm: "/games/pinball/assets/Pinball-promo.webm?v=card",
  },
  {
    href: "/play/r-ari",
    title: "R-Ari",
    copy: "Aim true. Break the chain. 1 point for every 1,000 score.",
    poster: "/games/r-ari/assets/game-card.jpg",
    video: "/games/r-ari/assets/R-Ari-promo.mp4",
    webm: "/games/r-ari/assets/R-Ari-promo.webm",
  },
  {
    href: "/play/bust-a-bot",
    title: "Bust-A-Bot",
    copy: "Bubble arcade. Match three, bank the shot. 1 point for every 100 score.",
    video: "/games/bust-a-bot/assets/bust-a-bot-promo.mp4",
    poster: "/games/bust-a-bot/assets/bust-a-bot-poster.jpg",
  },
  { href: "/play/orbit", title: "Orbit Rush", copy: "Spin the ship, break the rocks, grab weapons. 10 points a run.", ...promo("orbit-rush") },
] as const;

const relax = [
  { href: "/play/klondike", title: "Solitaire", copy: "Klondike. Clear the deck for points.", ...promo("solitaire") },
  { href: "/play/freecell", title: "FreeCell", copy: "Four cells. Build home by suit.", ...promo("freecell") },
  { href: "/play/tripeaks", title: "TriPeaks Solitaire", copy: "Three peaks. One rank either way.", ...promo("tripeaks-solitaire") },
] as const;

function PlayPage() {
  useEffect(() => {
    warmCards();
  }, []);
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Tables</p>
      <h1 className="mt-2 font-wordmark text-4xl">Play</h1>
      <p className="mt-2 max-w-xl text-sm text-mute">Wins add points. 100 points buys a raffle ticket. Points also rank the weekly board. They are not a cash reward. Packs and sales open from Live Activity.</p>
      <div className="mt-6">
        <NeedLink>
          <Group title="Daily quests" items={dailyQuests} />
          <Group title="Rarible Originals" items={originals} />
          <Group title="Arcade" items={arcade} />
          <Group title="Casino" items={casino} />
          <Group title="Relaxation" items={relax} />
        </NeedLink>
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
      {motion ? (
        <video ref={ref} className="pointer-events-none h-full w-full object-cover" poster={poster} muted loop playsInline preload="none" aria-hidden>
          {video ? <source data-src={video} type="video/mp4" /> : null}
          {webm ? <source data-src={webm} type="video/webm" /> : null}
        </video>
      ) : (
        <img className="h-full w-full object-cover" src={poster} alt="" />
      )}
    </span>
  );
}