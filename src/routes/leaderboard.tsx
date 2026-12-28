import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Avatar, BadgeCheck } from "@/components/bits";
import { BlockTabs, BoardRow, dayText, untilText } from "@/components/board-bits";
import { Shell } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import { BOARD_GAMES, boardScore, gameHidden, loadBoard, loadGameBoard, resetGameScores, type BoardGame, type BoardRow as WeeklyRow, type DailyBoard, type GameBoardRow } from "@/lib/floor-api";
import { Flag } from "@/lib/flags";
import { useFloor, useMe } from "@/lib/store";

type Tab = "weekly" | BoardGame;
type Period = "daily" | "all";
const TABS: { key: Tab; label: string; kicker: string }[] = [{ key: "weekly", label: "Weekly", kicker: "Points" }, ...BOARD_GAMES.filter((g) => !gameHidden(g.key)).map((g) => ({ ...g, kicker: "Game" }))];
const PERIODS: { key: Period; label: string }[] = [
  { key: "all", label: "All time" },
  { key: "daily", label: "Today" },
];
const isTab = (value: unknown): value is Tab => typeof value === "string" && TABS.some((t) => t.key === value);

export const Route = createFileRoute("/leaderboard")({
  validateSearch: (search: Record<string, unknown>): { game?: Tab; period?: Period } => ({
    game: isTab(search.game) && search.game !== "weekly" ? search.game : undefined,
    period: search.period === "daily" ? "daily" : undefined,     // a game board opens on All time; Today is in the address only when it is picked
  }),
  component: BoardPage,
});

function BoardPage() {
  const { game, period } = Route.useSearch();
  const tab: Tab = game ?? "weekly";
  const navigate = useNavigate({ from: "/leaderboard" });
  // on a phone the tab row scrolls sideways: keep the open board's tab in view
  useEffect(() => {
    document.querySelector('[role="tab"][aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [tab]);
  return (
    <Shell>
      <div className="mb-6">
        <BlockTabs tabs={TABS} value={tab} label="Leaderboards" onChange={(key) => void navigate({ search: key === "weekly" ? {} : { game: key, period }, replace: true })} />
      </div>
      {tab === "weekly" ? (
        <WeeklyBoard />
      ) : (
        <GameBoard game={tab} period={period ?? "all"} key={tab} onPeriod={(next) => void navigate({ search: { game: tab, period: next === "daily" ? "daily" : undefined }, replace: true })} />
      )}
    </Shell>
  );
}

function WeeklyBoard() {
  const me = useMe();
  const roles = useFloor((s) => s.roles);
  const week = useFloor((s) => s.weekKey);
  const [rows, setRows] = useState<WeeklyRow[] | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    let on = true;
    void loadBoard().then((res) => {
      if (!on) return;
      setRows(res.rows);
      setNote(res.ok ? "" : res.note);
      if (res.reset) toast("New week. Weekly scores cleared. Balances stayed.");
    });
    return () => {
      on = false;
    };
  }, [week]);
  return (
    <>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">{week}</p>
      <h1 className="mt-2 font-wordmark text-4xl">Weekly board</h1>
      <p className="mt-2 max-w-lg text-sm text-mute">
        Top 25 this week. The yellow number clears Monday 00:00 UTC. Balance stays. Discord still updates from the bot.
      </p>
      {rows === null ? <p className="mt-6 text-sm text-mute">Loading the board…</p> : null}
      {note ? <p className="mt-6 text-sm text-volt">{note}</p> : null}
      {rows && rows.length === 0 && !note ? <p className="mt-6 text-sm text-mute">No registered collectors yet.</p> : null}
      <ol className="mt-6 space-y-1.5">
        {(rows ?? []).slice(0, 25).map((m, i) => {
          const mine = Boolean(me?.discordId && m.discord_id === me.discordId);
          const badge = Boolean(mine && roles.some((r) => r.badge && me?.roles[r.id]));
          const picture = (mine && me?.avatarUrl) || (m.avatar_url?.startsWith("https://") ? m.avatar_url : null);
          return (
            <BoardRow key={m.discord_id} place={i + 1} mine={mine}>
              <Avatar seed={m.discord_id || m.username} url={picture} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 truncate font-semibold">
                  {m.username || "collector"}
                  {badge ? <BadgeCheck /> : null}
                  {m.country ? <Flag code={m.country} /> : null}
                </p>
                <p className="text-xs text-mute">Balance {formatPts(m.points)}</p>
              </div>
              <span className="font-semibold text-volt">{formatPts(m.weekly_points)}</span>
            </BoardRow>
          );
        })}
      </ol>
    </>
  );
}

function GameBoard({ game, period, onPeriod }: { game: BoardGame; period: Period; onPeriod: (period: Period) => void }) {
  const me = useMe();
  const roles = useFloor((s) => s.roles);
  const label = BOARD_GAMES.find((g) => g.key === game)?.label ?? "Game";
  const wins = game === "dump-guys";
  const golf = game === "rarible-golf";
  const [rows, setRows] = useState<GameBoardRow[] | null>(null);
  const [daily, setDaily] = useState<DailyBoard | null>(null);
  const [note, setNote] = useState("");
  const [round, setRound] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let on = true;
    setRows(null);
    void loadGameBoard(game, { period }).then((res) => {
      if (!on) return;
      setRows(res.rows);
      setDaily(res.daily);
      setNote(res.ok ? "" : res.note);
    });
    return () => {
      on = false;
    };
  }, [game, period, round]);
  // the countdown; when the day closes, read the new day's board
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const ends = daily?.ends;
  useEffect(() => {
    if (period !== "daily" || !ends) return;
    const wait = new Date(ends).getTime() - Date.now();
    if (!(wait > 0) || wait > 24 * 3600_000) return;
    const timer = window.setTimeout(() => setRound((n) => n + 1), wait + 5000);
    return () => window.clearTimeout(timer);
  }, [period, ends]);
  async function remove(row: GameBoardRow) {
    if (!window.confirm(`Remove ${row.username}'s ${label} record, all time and daily? This cannot be undone.`)) return;
    const res = await resetGameScores(row.discord_id, game);
    toast(res.note);
    if (res.ok) setRound((n) => n + 1);
  }
  const today = period === "daily";
  const prizes = daily?.prizes ?? [];
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-volt">{today ? (daily ? dayText(daily.day) : "Today") : "All time"}</p>
          <h1 className="mt-2 font-wordmark text-4xl">{label}</h1>
        </div>
        <BlockTabs tabs={PERIODS} value={period} onChange={onPeriod} label="Period" small />
      </div>
      <p className="mt-2 max-w-lg text-sm text-mute">
        {golf
          ? `${today ? "Lowest round of the day. The board starts again at 23:00 UTC." : "Top 25 by lowest round."} Nine holes of stroke play on Pro or Legend, shown to par with the strokes in brackets.`
          : today
          ? wins
            ? prizes.length ? "Shows won today. The top three at 23:00 UTC win Discord Points, then the board starts again." : "Shows won today. The board starts again at 23:00 UTC."
            : prizes.length ? "Best score of the day. The top three at 23:00 UTC win Discord Points, then the board starts again." : "Best score of the day. The board starts again at 23:00 UTC."
          : wins
            ? "Top 25 by shows won. A win counts when you take the crown, solo or online."
            : "Top 25 by best score. A score is saved when your game ends, so finish the run to get on the board."}
      </p>
      {today && daily ? (
        <div className="mt-4 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          <div className="rounded-xl bg-ink-2 px-4 py-3">
            <p className="text-[10px] font-bold uppercase tracking-widest text-mute">Resets in</p>
            <p className="mt-0.5 font-wordmark text-xl">{untilText(daily.ends, now)}</p>
          </div>
          {prizes.slice(0, 3).map((points, i) => (
            <div key={i} className="rounded-xl bg-ink-2 px-4 py-3">
              <p className="text-[10px] font-bold uppercase tracking-widest text-mute">{["1st place", "2nd place", "3rd place"][i]}</p>
              <p className="mt-0.5 font-wordmark text-xl text-volt">{formatPts(points)}</p>
            </div>
          ))}
        </div>
      ) : null}
      {rows === null ? <p className="mt-6 text-sm text-mute">Loading the board…</p> : null}
      {note ? <p className="mt-6 text-sm text-volt">{note}</p> : null}
      {rows && rows.length === 0 && !note ? (
        <p className="mt-6 text-sm text-mute">{today ? (wins ? "No wins yet today. Take the crown and first place is yours." : "No scores yet today. Finish a run and first place is yours.") : wins ? "No wins yet. Take the crown and you're first." : "No scores yet. Play a game and you're first."}</p>
      ) : null}
      <ol className="mt-6 space-y-1.5">
        {(rows ?? []).map((m, i) => {
          const mine = Boolean(me?.discordId && m.discord_id === me.discordId);
          const badge = Boolean(mine && roles.some((r) => r.badge && me?.roles[r.id]));
          const picture = (mine && me?.avatarUrl) || (m.avatar_url.startsWith("https://") ? m.avatar_url : null);
          return (
            <BoardRow key={m.discord_id} place={i + 1} mine={mine}>
              <Avatar seed={m.discord_id || m.username} url={picture} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 truncate font-semibold">
                  {m.username}
                  {badge ? <BadgeCheck /> : null}
                  {m.country ? <Flag code={m.country} /> : null}
                </p>
                <p className="text-xs text-mute">
                  {today && prizes[i] ? `In line for ${formatPts(prizes[i])} points` : wins ? "" : `${formatPts(m.plays)} ${golf ? (m.plays === 1 ? "round" : "rounds") : m.plays === 1 ? "game" : "games"} played${today ? " today" : ""}`}
                </p>
              </div>
              <span className="font-semibold text-volt">{wins ? `${formatPts(m.wins)} ${m.wins === 1 ? "win" : "wins"}` : boardScore(game, m.best)}</span>
              {me?.isAdmin && !mine ? (
                <button type="button" onClick={() => void remove(m)} className="min-h-11 rounded-md px-2 text-xs text-mute hover:text-volt" aria-label={`Remove ${m.username}'s record`}>
                  Remove
                </button>
              ) : null}
            </BoardRow>
          );
        })}
      </ol>
      {today && daily && daily.paid.length > 0 ? (
        <div className="mt-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-mute">Winners of {dayText(daily.paidDay)}</p>
          <ol className="mt-3 grid gap-1.5 sm:grid-cols-3">
            {daily.paid.map((p) => (
              <li key={p.place} className="rounded-xl bg-ink-2 px-4 py-3">
                <p className="text-[10px] font-bold uppercase tracking-widest text-mute">{["1st", "2nd", "3rd"][p.place - 1] ?? `#${p.place}`} · {wins ? `${formatPts(p.score)} ${p.score === 1 ? "win" : "wins"}` : boardScore(game, p.score)}</p>
                <p className="mt-0.5 truncate font-semibold">{p.username}</p>
                <p className="text-sm text-volt">+{formatPts(p.points)} points</p>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </>
  );
}
