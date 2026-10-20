import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { hashString, rankLabel, SUIT_LABEL } from "@/lib/cards";
import { cn } from "@/lib/cn";
import type { Card } from "@/lib/types";
import { Check } from "lucide-react";

export function Button({
  variant = "primary",
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "ink" }) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors disabled:opacity-40",
        variant === "primary" && "bg-volt text-ink hover:bg-paper",
        variant === "ghost" && "border border-line bg-transparent text-paper hover:border-volt",
        variant === "ink" && "border border-ink bg-ink text-volt",
        className,
      )}
      {...props}
    />
  );
}

export function Field({
  label,
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-mute">{label}</span>
      <input
        className={cn(
          "min-h-11 w-full rounded-lg border border-line bg-ink px-3 text-paper outline-none placeholder:text-mute",
          className,
        )}
        {...props}
      />
    </label>
  );
}

export function Panel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={cn("rounded-card border border-line bg-ink-2 p-4", className)}>{children}</section>;
}

export function Avatar({
  seed,
  url,
  className,
}: {
  seed: string;
  url?: string | null;
  className?: string;
}) {
  if (url) {
    return <img src={url} alt="" className={cn("h-10 w-10 rounded-md object-cover", className)} />;
  }
  const h = hashString(seed || "rarible");
  const cells = Array.from({ length: 25 }, (_, i) => ((h >> (i % 24)) & 1) === 1);
  return (
    <span className={cn("grid h-10 w-10 grid-cols-5 overflow-hidden rounded-md bg-ink", className)} aria-hidden>
      {cells.map((on, i) => (
        <span key={i} className={on ? "bg-volt" : "bg-ink-3"} />
      ))}
    </span>
  );
}

export function BadgeCheck() {
  return (
    <span className="inline-flex h-5 w-5 items-center justify-center rounded-sm bg-volt text-ink" title="Verified">
      <Check className="h-3.5 w-3.5" strokeWidth={3} />
    </span>
  );
}

export function CardFace({
  card,
  down,
  selected,
  onClick,
  className,
}: {
  card?: Card | null;
  down?: boolean;
  selected?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const face = !down && card;
  const red = !!card && (card.s === 1 || card.s === 2);
  const cls = cn(
    "card-face relative inline-flex h-16 w-11 shrink-0 flex-col justify-between rounded-md border p-1 text-left text-xs font-semibold leading-none",
    face ? "border-line bg-ink text-paper" : "border-volt bg-volt",
    selected && "ring-2 ring-volt",
    onClick && "hover:brightness-110",
    className,
  );
  const inner = face ? (
    <>
      <span className={red ? "text-volt" : "text-paper"}>
        {rankLabel(card.r)}
        {SUIT_LABEL[card.s]}
      </span>
      <span className={cn("self-end text-base", red ? "text-volt" : "text-paper")}>{SUIT_LABEL[card.s]}</span>
    </>
  ) : (
    <img src="/rarible-mark.jpg" alt="" className="h-full w-full rounded-sm object-cover" />
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cls}>
        {inner}
      </button>
    );
  }
  return <div className={cls}>{inner}</div>;
}

export function EmptySlot({ label, onClick }: { label: string; onClick?: () => void }) {
  const cls = "inline-flex h-16 w-11 items-center justify-center rounded-md border border-dashed border-line text-xs uppercase tracking-wide text-mute";
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cls}>
        {label}
      </button>
    );
  }
  return <div className={cls}>{label}</div>;
}
