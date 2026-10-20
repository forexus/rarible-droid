import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Panel } from "@/components/bits";
import { analyticsFromFloor, type AnalyticsRange, type AnalyticsReport } from "@/lib/analytics";
import { formatPts } from "@/lib/cards";
import { loadAnalytics } from "@/lib/floor-api";
import { cn } from "@/lib/cn";
import { useFloor } from "@/lib/store";

export const Route = createFileRoute("/admin/analytics")({ component: AnalyticsPage });

const RANGES: { id: AnalyticsRange; label: string }[] = [
  { id: "24h", label: "24 hours" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "1 month" },
  { id: "365d", label: "1 year" },
];

function AnalyticsPage() {
  const [range, setRange] = useState<AnalyticsRange>("7d");
  const [report, setReport] = useState<AnalyticsReport | null>(null);
  const [note, setNote] = useState("");
  const [pick, setPick] = useState<number | null>(null);

  useEffect(() => {
    let gone = false;
    setNote("");
    void loadAnalytics(range).then((res) => {
      if (gone) return;
      if (res.report) {
        setReport(res.report);
        setNote("");
        setPick(res.report.buckets.length - 1);
        return;
      }
      const local = analyticsFromFloor(range, useFloor.getState());
      setReport(local);
      setPick(local.buckets.length - 1);
      setNote(res.note || "Showing this browser until the bot analytics route is live. Redeploy the bot for the full server numbers.");
    });
    return () => {
      gone = true;
    };
  }, [range]);

  const selected = report && pick != null ? report.buckets[pick] : null;
  const max = Math.max(1, ...(report?.buckets.map((row) => row.active) ?? [1]));

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-wordmark text-2xl">Analytics</h2>
            <p className="mt-1 max-w-xl text-sm text-mute">
              Active collectors joined or moved points in that slice. Times are UTC.
            </p>
          </div>
          <div className="inline-flex overflow-hidden rounded-lg border border-line">
            {RANGES.map((item) => (
              <button
                key={item.id}
                type="button"
                className={cn("min-h-11 px-3 text-sm font-semibold", range === item.id ? "bg-volt text-ink" : "text-mute")}
                onClick={() => setRange(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        {report ? <Chart report={report} max={max} pick={pick} onPick={setPick} /> : <p className="mt-4 text-sm text-mute">Loading…</p>}
        {selected ? (
          <p className="mt-3 text-sm text-mute">
            <b className="text-paper">{selected.label}</b> · {selected.active} active · {selected.signups} new · {formatPts(selected.earned)} earned · {formatPts(selected.spent)} spent
          </p>
        ) : null}
        {note ? <p className="mt-2 text-sm text-volt">{note}</p> : null}
      </Panel>
      {report ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Active collectors" value={String(report.active)} />
            <Stat label="New collectors" value={String(report.signups)} />
            <Stat label="Points earned" value={formatPts(report.earned)} volt />
            <Stat label="Points spent" value={formatPts(report.spent)} />
            <Stat label="Net points" value={formatPts(report.net)} volt />
            <Stat label="Wallets linked" value={`${report.wallets}`} hint={`${report.evm} EVM · ${report.sol} Solana`} />
            <Stat label="Raffle tickets held" value={String(report.tickets)} hint={`${report.rafflesOpen} open`} />
            <Stat label="Audience draws" value={String(report.draws)} />
            <Stat label="Stage check-ins" value={String(report.stageClaims)} />
            <Stat label="Countries" value={String(report.countries)} />
            <Stat label="Paused now" value={String(report.paused)} />
            <Stat label="Tape" value={`${report.sales + report.gacha}`} hint={`${report.sales} sales · ${report.gacha} gacha`} />
          </div>
          <Panel>
            <h3 className="font-wordmark text-xl">Where points moved</h3>
            {report.games.length === 0 ? (
              <p className="mt-2 text-sm text-mute">No point moves in this window.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line text-sm">
                {report.games.map((game) => (
                  <li key={game.name} className="flex items-center justify-between gap-3 py-2">
                    <span>{game.name}</span>
                    <span className="text-mute">
                      {game.plays} {game.plays === 1 ? "move" : "moves"} · <b className="text-volt">{formatPts(game.earned - game.spent)}</b>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      ) : null}
    </div>
  );
}

function Stat({ label, value, hint, volt }: { label: string; value: string; hint?: string; volt?: boolean }) {
  return (
    <Panel>
      <p className="text-xs text-mute">{label}</p>
      <p className={cn("font-wordmark text-3xl", volt && "text-volt")}>{value}</p>
      {hint ? <p className="text-xs text-mute">{hint}</p> : null}
    </Panel>
  );
}

function Chart({
  report,
  max,
  pick,
  onPick,
}: {
  report: AnalyticsReport;
  max: number;
  pick: number | null;
  onPick: (index: number) => void;
}) {
  const step = report.buckets.length > 20 ? 5 : report.buckets.length > 12 ? 2 : 1;
  return (
    <div className="mt-4">
      <div className="flex h-44 items-end gap-1">
        {report.buckets.map((row, index) => (
          <button
            key={row.at}
            type="button"
            title={`${row.label}: ${row.active} active`}
            className="group flex h-full min-w-0 flex-1 items-end"
            onClick={() => onPick(index)}
          >
            <span
              className={cn("block w-full rounded-t-sm bg-volt", pick === index ? "opacity-100" : "opacity-50 group-hover:opacity-80")}
              style={{ height: `${Math.max(row.active ? 6 : 0, (row.active / max) * 100)}%` }}
            />
          </button>
        ))}
      </div>
      <div className="mt-2 flex gap-1">
        {report.buckets.map((row, index) => (
          <span key={row.at} className="min-w-0 flex-1 truncate text-center text-[10px] text-mute">
            {index % step === 0 ? row.label : ""}
          </span>
        ))}
      </div>
    </div>
  );
}
