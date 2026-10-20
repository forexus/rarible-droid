import type { CSSProperties } from "react";
import { rankLabel, SUIT_LABEL } from "@/lib/cards";
import { cn } from "@/lib/cn";
import type { Card } from "@/lib/types";

const SUIT_CODE = ["S", "H", "D", "C"] as const;
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K"] as const;
const warmed = new Set<string>();

export function cardFace(card: Card): string {
  const rank = card.r === 1 ? "A" : card.r === 10 ? "T" : card.r === 11 ? "J" : card.r === 12 ? "Q" : card.r === 13 ? "K" : String(card.r);
  return `${rank}${SUIT_CODE[card.s]}`;
}

/** Fetch and decode the whole deck once, so a deal does not wait on 52 separate requests. */
export function warmCards() {
  if (typeof window === "undefined") return;
  for (const rank of RANKS) {
    for (const suit of SUIT_CODE) {
      const src = `/cards/${rank}${suit}.jpg`;
      if (warmed.has(src)) continue;
      warmed.add(src);
      const img = new Image();
      img.decoding = "async";
      img.src = src;
      void img.decode?.().catch(() => undefined);
    }
  }
}

if (typeof window !== "undefined") warmCards();

export function PlayingCard({
  card,
  down,
  selected,
  className,
  style,
}: {
  card?: Card | null;
  down?: boolean;
  selected?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  if (down || !card) {
    return (
      <div className={cn("pcard pcard-back", selected && "is-sel", className)} style={style} aria-hidden={down ? true : undefined}>
        <span className="mark">R</span>
      </div>
    );
  }
  const label = `${rankLabel(card.r)}${SUIT_LABEL[card.s]}`;
  return (
    <div className={cn("pcard", selected && "is-sel", className)} style={style}>
      <img src={`/cards/${cardFace(card)}.jpg`} alt={label} draggable={false} decoding="async" fetchPriority="high" />
    </div>
  );
}
