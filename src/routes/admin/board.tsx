import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BlockTabs, dayText, shiftDay } from "@/components/board-bits";
import { Panel } from "@/components/bits";
import { formatPts } from "@/lib/cards";
import { BOARD_GAMES, boardScore, loadGameBoard, loadWeeklyWinners, type BoardGame, type DailyBoard, type GameBoardRow, type WeekWinner } from "@/lib/floor-api";

export const Route = createFileRoute("/admin/board")({ component: Winners });

type Tab = "weekly" | BoardGame;
type Period = "daily" | "all";
const TABS: { key: Tab; label: string; kicker: string }[] = [{ key: "weekly", label: "Weekly", kicker: "Points" }, ...BOARD_GAMES.map((g) => ({ ...g, kicker: "Game" }))];
const PERIODS: { key: Period; label: string }[] = [
  { key: "daily", label: "Daily" },
  { key: "all", label: "All time" },
];

function Winners() {
  const [tab, setTab] = useState<Tab>("weekly");
  return (
    <div className="space-y-4">
      <BlockTabs tabs={TABS} value={tab} onChange={setTab} label="Boards" />
      {tab === "weekly" ? <WeeklyWinners /> : <GameWinners game={tab} key={tab} />}
    </div>
  );
}

function WeeklyWinners() {
  const [rows, setRows] = useState<WeekWinner[]>([]);
  const [note, setNote] = useState("Loading past weeks…");

  useEffect(() => {
    let gone = false;
    void loadWeeklyWinners().then((res) => {
      if (gone) return;
      setRows(res.weeks);
      setNote(res.ok ? "" : res.note);
    });
    return () => {
      gone = true;
    };
  }, []);

  return (
    <>
      <Panel className="space-y-2">
        <h2 className="font-wordmark text-2xl">Weekly winners</h2>
        <p className="max-w-2xl text-sm text-mute">
          The last 25 finished weeks. A new week starts Monday 00:00 UTC, and this open week is not listed. The score is points earned that week. Spending points does not lower it. If two people finish equal, the one who reached that score first is the winner.
        </p>
        {note ? <p className="text-sm text-volt">{note}</p> : null}
      </Panel>
      <div className="overflow-hidden rounded-card bg-ink-2">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-widest text-mute">
            <tr className="border-b border-line">
              <th className="px-4 py-3 font-semibold">Week</th>
              <th className="px-4 py-3 font-semibold">Winner</th>
              <th className="px-4 py-3 text-right font-semibold">Points</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.week} className="border-b border-line last:border-0">
                <td className="px-4 py-3">
                  <p className="font-semibold">{row.week}</p>
                  <p className="text-xs text-mute">{row.start} – {row.end}</p>
                </td>
                <td className="px-4 py-3">
                  {row.discordId ? (
                    <>
                      <p className="font-semibold">{row.username}</p>
                      <p className="text-xs text-mute">
                        {row.discordId}
                        {row.tied > 0 ? ` · tied with ${row.tied} other${row.tied === 1 ? "" : "s"}` : ""}
                      </p>
                    </>
                  ) : (
                    <p className="text-mute">No points earned</p>
                  )}
                </td>
                <td className="px-4 py-3 text-right font-wordmark text-xl text-volt">{row.discordId ? formatPts(row.points) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && !note ? <p className="px-4 py-6 text-sm text-mute">No weeks yet.</p> : null}
      </div>
    </>
  );
}

/** One game: its daily boards (step back through the days to see who was paid) or its all-time board. */
function GameWinners({ game }: { game: BoardGame }) {
  const label = BOARD_GAMES.find((g) => g.key === game)?.label ?? "Game";
  const wins = game === "dump-guys";
  const [period, setPeriod] = useState<Period>("daily");
  const [day, setDay] = useState("");            // "" is today
  const [rows, setRows] = useState<GameBoardRow[] | null>(null);
  const [daily, setDaily] = useState<DailyBoard | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    let gone = false;
    setRows(null);
    void loadGameBoard(game, period === "daily" ? { period: "daily", day: day || undefined } : {}).then((res) => {
      if (gone) return;
      setRows(res.rows);
      setDaily(res.daily);
      setNote(res.ok ? "" : res.note);
    });
    return () => {
      gone = true;
    };
  }, [game, period, day]);
  const shown = daily?.day ?? day;
  const paid = new Map((daily && !daily.open ? daily.paid : []).map((p) => [p.discord_id, p]));
  return (
    <>
      <Panel className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-wordmark text-2xl">{label}</h2>
          <BlockTabs tabs={PERIODS} value={period} onChange={setPeriod} label="Period" small />
        </div>
        {period === "daily" ? (
          <>
            <p className="max-w-2xl text-sm text-mute">
              A board day ends at 23:00 UTC and the board starts again. {daily?.prizes.length ? `The top three are then paid ${daily.prizes.map((n) => formatPts(n)).join(", ")} points.` : game === "rarible-golf" || game === "rarible-boxing-stars" || game === "trickmaster" ? `${label} has no daily prizes.` : "Daily prizes are switched off (DAILY_GAME_PRIZES on the bot), so nobody is paid."} Paused members are left off{daily?.prizes.length ? " and are not paid" : ""}.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={!shown} onClick={() => setDay(shiftDay(shown, -1))} className="min-h-11 rounded-xl bg-white/5 px-4 text-sm font-semibold hover:bg-white/10 disabled:opacity-40">
                ‹ Day before
              </button>
              <span className="min-w-36 rounded-xl bg-white/5 px-4 py-2.5 text-center text-sm font-semibold">{shown ? dayText(shown) : "Today"}{daily?.open ? " · open" : ""}</span>
              <button type="button" disabled={!daily || daily.open} onClick={() => setDay(daily && shiftDay(shown, 1) >= daily.today ? "" : shiftDay(shown, 1))} className="min-h-11 rounded-xl bg-white/5 px-4 text-sm font-semibold hover:bg-white/10 disabled:opacity-40">
                Day after ›
              </button>
              {day ? (
                <button type="button" onClick={() => setDay("")} className="min-h-11 rounded-xl bg-white/5 px-4 text-sm font-semibold hover:bg-white/10">
                  Today
                </button>
              ) : null}
            </div>
          </>
        ) : (
          <p className="max-w-2xl text-sm text-mute">{wins ? "Shows won since the boards began." : "Each member's best score since the boards began."} To remove a record, use Remove on the public leaderboard page.</p>
        )}
        {note ? <p className="text-sm text-volt">{note}</p> : null}
      </Panel>
      <div className="overflow-hidden rounded-card bg-ink-2">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-widest text-mute">
            <tr className="border-b border-line">
              <th className="px-4 py-3 font-semibold">#</th>
              <th className="px-4 py-3 font-semibold">Member</th>
              <th className="px-4 py-3 text-right font-semibold">{wins ? "Wins" : "Score"}</th>
              {period === "daily" ? <th className="px-4 py-3 text-right font-semibold">Prize</th> : <th className="px-4 py-3 text-right font-semibold">Games</th>}
            </tr>
          </thead>
          <tbody>
            {(rows ?? []).map((row, i) => {
              const prize = paid.get(row.discord_id);
              return (
                <tr key={row.discord_id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 font-wordmark text-volt">{i + 1}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold">{row.username}</p>
                    <p className="text-xs text-mute">{row.discord_id}</p>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold">{wins ? formatPts(row.wins) : boardScore(game, row.best)}</td>
                  {period === "daily" ? (
                    <td className="px-4 py-3 text-right">{prize ? <span className="font-semibold text-volt">+{formatPts(prize.points)} paid</span> : daily?.open && daily.prizes[i] ? <span className="text-mute">{formatPts(daily.prizes[i])} if it holds</span> : <span className="text-mute">—</span>}</td>
                  ) : (
                    <td className="px-4 py-3 text-right text-mute">{formatPts(row.plays)}</td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows === null ? <p className="px-4 py-6 text-sm text-mute">Loading…</p> : null}
        {rows && rows.length === 0 && !note ? <p className="px-4 py-6 text-sm text-mute">{period === "daily" ? "Nobody played that day." : "No scores yet."}</p> : null}
      </div>
    </>
  );
}
