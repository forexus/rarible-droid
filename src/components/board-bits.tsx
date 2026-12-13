import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** A row of block tabs: filled tiles without outlines. The open one is yellow. */
export function BlockTabs<T extends string>({ tabs, value, onChange, label, small = false }: { tabs: readonly { key: T; label: string; kicker?: string }[]; value: T; onChange: (key: T) => void; label: string; small?: boolean }) {
  return (
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label={label}>
      {tabs.map((t) => {
        const on = value === t.key;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(t.key)}
            className={cn(
              "shrink-0 rounded-xl text-left font-semibold transition-colors",
              small ? "min-h-11 px-4 text-sm" : "min-h-14 min-w-[104px] px-4 py-2",
              on ? "bg-volt text-ink" : "bg-ink-2 text-mute hover:bg-white/10 hover:text-white",
            )}
          >
            {t.kicker && !small ? <span className={cn("block text-[10px] font-bold uppercase tracking-widest", on ? "text-ink/60" : "text-mute/70")}>{t.kicker}</span> : null}
            <span className={small ? "" : "block text-[15px] leading-tight"}>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** One line of a board: a soft block, no outline. Your own line is tinted yellow. */
export function BoardRow({ place, mine = false, children, prize }: { place: number; mine?: boolean; children: ReactNode; prize?: ReactNode }) {
  const medal = place === 1 ? "bg-volt text-ink" : place === 2 ? "bg-white/80 text-ink" : place === 3 ? "bg-[#d9965b] text-ink" : "bg-white/5 text-mute";
  return (
    <li className={cn("flex items-center gap-3 rounded-xl px-3 py-2.5", mine ? "bg-volt/15" : "bg-ink-2")}>
      <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg font-wordmark text-sm", medal)}>{place}</span>
      {children}
      {prize}
    </li>
  );
}

/** How long until a moment, in words: "3 h 12 min". */
export function untilText(iso: string, now: number): string {
  const ms = new Date(iso).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return "a moment";
  const minutes = Math.ceil(ms / 60000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

/** "2026-12-12" as "Sat 12 Dec". */
export function dayText(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** The day before or after a YYYY-MM-DD day. */
export function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}
