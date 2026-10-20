import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Avatar, Button } from "@/components/bits";
import { PitTable } from "@/components/pit-table";
import { PlayingCard } from "@/components/playing-card";
import { NeedLink, PauseNote, Shell } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import { Flag } from "@/lib/flags";
import { roomSync, useTableClock, useTablePresence } from "@/lib/floor-api";
import type { Card } from "@/lib/types";
import { useMe } from "@/lib/store";

export const Route = createFileRoute("/play/blackjack")({ component: Page });

const CHIPS = [10, 25, 50, 100];

type Seat = {
  name: string;
  you: boolean;
  bot: boolean;
  bet: number;
  cards: (Card | null)[];
  done: boolean;
  result: string;
  chip?: number;
  avatar?: string;
  country?: string;
};

type Phase = "wait" | "bet" | "play" | "done";

type BJ = {
  seats: (Seat | null)[];
  dealer: (Card | null)[];
  phase: Phase;
  turn: number;
  hide: boolean;
  message: string;
  chip: number;
};

function score(cards: (Card | null)[]): number {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (!c) continue;
    if (c.r === 1) {
      aces += 1;
      total += 11;
    } else total += Math.min(10, c.r);
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

function empty(): BJ {
  return {
    seats: Array.from({ length: 8 }, () => null),
    dealer: [],
    phase: "wait",
    turn: -1,
    hide: true,
    message: "Sit a seat. Everyone here sees the same table.",
    chip: 10,
  };
}

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Dealer stands on 17 · 3 to 2</p>
      <h1 className="mt-1 font-wordmark text-4xl">Blackjack</h1>
      <p className="mt-1 max-w-xl text-sm text-mute">One shared table, eight seats. Sit where someone else can see you. The clock deals for everybody.</p>
      <PauseNote />
      <NeedLink>
        <Table />
      </NeedLink>
    </Shell>
  );
}

function Table() {
  const me = useMe();
  useTablePresence("blackjack");
  const { left, adopt } = useTableClock();
  const [bj, setBj] = useState<BJ>(empty);
  const [note, setNote] = useState("");
  const snap = useRef(bj);
  snap.current = bj;

  const apply = (view: Record<string, unknown>) => {
    if (view.stale) return;
    if (view.error) setNote(String(view.error));
    else setNote("");
    if (!Array.isArray(view.seats)) return;
    setBj({
      seats: view.seats as BJ["seats"],
      dealer: Array.isArray(view.dealer) ? (view.dealer as (Card | null)[]) : [],
      phase: (view.phase as BJ["phase"]) || "wait",
      turn: Number(view.turn ?? -1),
      hide: Boolean(view.hide),
      message: String(view.message || ""),
      chip: Number(view.chip) || 10,
    });
    adopt(`${view.phase}:${view.turn}`, typeof view.left === "number" ? view.left : null);
  };

  async function sync(action = "state", extra: Record<string, unknown> = {}) {
    const before = snap.current;
    if (action !== "state") {
      setBj((prev) => {
        if (action === "sit") {
          const seat = Number(extra.seat) || 0;
          if (prev.seats.some((s) => s?.you)) return prev;
          const seats = prev.seats.slice();
          seats[seat] = { name: me?.name || "You", you: true, bot: false, bet: 0, cards: [], done: false, result: "", chip: prev.chip, avatar: me?.avatarUrl || "", country: me?.country || "" };
          return { ...prev, seats, phase: prev.phase === "wait" ? "bet" : prev.phase, message: "Sitting…" };
        }
        if (action === "chip") return { ...prev, chip: Number(extra.amount) || prev.chip };
        if (action === "stand" || action === "double") {
          return { ...prev, seats: prev.seats.map((s) => (s?.you ? { ...s, done: true } : s)) };
        }
        if (action === "leave") {
          return { ...prev, seats: prev.seats.map((s) => (s?.you ? null : s)), message: "Left the table." };
        }
        return prev;
      });
    }
    const view = await roomSync({ game: "blackjack", action, ...extra });
    if (view.stale) return;
    if (view.error && !Array.isArray(view.seats)) {
      setBj(before);
      setNote(String(view.error));
      return;
    }
    apply(view);
  }

  useEffect(() => {
    void sync();
    const id = window.setInterval(() => {
      if (document.hidden) return;
      void sync();
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  const you = bj.seats.find((s) => s?.you) ?? null;
  const actor = bj.turn >= 0 ? bj.seats[bj.turn] : null;
  const youTurn = !!(bj.phase === "play" && actor?.you);

  return (
    <div className="mt-4">
      <PitTable
        center={
          <>
            <div className={`pit-clock ${left !== null && left <= 5 ? "hot" : ""}`}>
              <span>{youTurn ? "Act" : bj.phase === "bet" ? "Deals in" : bj.phase === "done" ? "Next hand" : "Waiting"}</span>
              <b>{left === null ? "—" : left}</b>
              <p className="pit-phase">Dealer{!bj.hide && bj.dealer.some(Boolean) ? ` · ${score(bj.dealer.filter((c): c is Card => !!c))}` : ""}</p>
            </div>
            <div className="pit-cards">
              {bj.dealer.map((c, i) => (
                <PlayingCard key={i} card={c} down={!c} className="md" />
              ))}
            </div>
            {bj.phase === "done" ? (
              <div className="pit-banner">
                <strong>{bj.message}</strong>
              </div>
            ) : null}
          </>
        }
        seats={bj.seats.map((s, i) => ({
          className: !s ? "is-empty" : [s.you ? "is-you" : "", bj.turn === i ? "is-turn" : ""].filter(Boolean).join(" "),
          children: s ? (
            <>
              <div className="who">
                {s.bot ? null : <Avatar seed={s.name} url={s.avatar} className="seat-face" />}
                <div className="who-name">
                  <b>
                    {s.name}
                    {s.you ? " · you" : ""}
                  </b>
                  {!s.bot && s.country ? <Flag code={s.country} /> : null}
                </div>
                <span>{s.bet ? formatPts(s.bet) : ""}</span>
              </div>
              <p className="meta">
                {s.bot ? "House bot" : "Player"}
                {s.cards.length ? ` · ${s.result || score(s.cards)}` : ""}
              </p>
              <div className="hand">
                {s.cards.map((c, k) => (
                  <PlayingCard key={k} card={c} down={!c} className="seat" />
                ))}
              </div>
            </>
          ) : (
            <button type="button" className="sit-ring" onClick={() => void sync("sit", { seat: i })} disabled={!!you}>
              SIT
            </button>
          ),
        }))}
      />
      <p className="mt-3 text-sm">{note || bj.message}</p>
      <div className="pit-actions">
        {CHIPS.map((n) => (
          <button key={n} type="button" className={`chip-btn ${bj.chip === n ? "on" : ""}`} onClick={() => void sync("chip", { amount: n })} disabled={bj.phase === "play"}>
            {n}
          </button>
        ))}
        <Button onClick={() => void sync("hit")} disabled={!youTurn}>
          Hit
        </Button>
        <Button variant="ghost" onClick={() => void sync("stand")} disabled={!youTurn}>
          Stand
        </Button>
        <Button variant="ghost" onClick={() => void sync("double")} disabled={!youTurn || actor?.cards.length !== 2}>
          Double
        </Button>
        <Button variant="ghost" onClick={() => void sync("leave")} disabled={!you}>
          Leave
        </Button>
      </div>
      <p className="mt-2 text-xs text-mute">Shared table. Bets come off the account. Balance {formatPts(me?.points ?? 0)}.</p>
    </div>
  );
}
