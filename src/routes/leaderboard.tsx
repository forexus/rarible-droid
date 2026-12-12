import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Avatar, BadgeCheck } from "@/components/bits";
import { Shell } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import { BOARD_GAMES, loadBoard, loadGameBoard, resetGameScores, type BoardGame, type BoardRow, type GameBoardRow } from "@/lib/floor-api";
import { Flag } from "@/lib/flags";
import { useFloor, useMe } from "@/lib/store";

type Tab = "weekly" | BoardGame;
const TABS: { key: Tab; label: string }[] = [{ key: "weekly", label: "Weekly" }, ...BOARD_GAMES];
const isTab = (value: unknown): value is Tab => typeof value === "string" && TABS.some((t) => t.key === value);

export const Route = createFileRoute("/leaderboard")({
  validateSearch: (search: Record<string, unknown>): { game?: Tab } => ({ game: isTab(search.game) && search.game !== "weekly" ? search.game : undefined }),
  component: BoardPage,
});

function BoardPage() {
  const { game } = Route.useSearch();
  const tab: Tab = game ?? "weekly";
  const navigate = useNavigate({ from: "/leaderboard" });
  // on a phone the tab row scrolls sideways: keep the open board's tab in view
  useEffect(() => {
    document.querySelector('[role="tab"][aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [tab]);
  return (
    <Shell>
      <div className="-mx-1 mb-6 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Leaderboards">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => void navigate({ search: t.key === "weekly" ? {} : { game: t.key }, replace: true })}
            className={`min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors ${tab === t.key ? "border-volt bg-volt text-ink" : "border-line text-mute hover:border-volt hover:text-white"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "weekly" ? <WeeklyBoard /> : <GameBoard game={tab} key={tab} />}
    </Shell>
  );
}

function WeeklyBoard() {
  const me = useMe();
  const roles = useFloor((s) => s.roles);
  const week = useFloor((s) => s.weekKey);
  const [rows, setRows] = useState<BoardRow[] | null>(null);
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
      <ol className="mt-6 space-y-2">
        {(rows ?? []).slice(0, 25).map((m, i) => {
          const mine = me?.discordId && m.discord_id === me.discordId;
          const badge = Boolean(mine && roles.some((r) => r.badge && me?.roles[r.id]));
          const picture = (mine && me?.avatarUrl) || (m.avatar_url?.startsWith("https://") ? m.avatar_url : null);
          return (
            <li key={m.discord_id} className={`flex items-center gap-3 rounded-lg border px-3 py-3 ${mine ? "border-volt" : "border-line"}`}>
              <span className="w-6 font-wordmark text-volt">{i + 1}</span>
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
            </li>
          );
        })}
      </ol>
    </>
  );
}

function GameBoard({ game }: { game: BoardGame }) {
  const me = useMe();
  const roles = useFloor((s) => s.roles);
  const label = BOARD_GAMES.find((g) => g.key === game)?.label ?? "Game";
  const wins = game === "dump-guys";
  const [rows, setRows] = useState<GameBoardRow[] | null>(null);
  const [note, setNote] = useState("");
  const [round, setRound] = useState(0);
  useEffect(() => {
    let on = true;
    void loadGameBoard(game).then((res) => {
      if (!on) return;
      setRows(res.rows);
      setNote(res.ok ? "" : res.note);
    });
    return () => {
      on = false;
    };
  }, [game, round]);
  async function remove(row: GameBoardRow) {
    if (!window.confirm(`Remove ${row.username}'s ${label} record? This cannot be undone.`)) return;
    const res = await resetGameScores(row.discord_id, game);
    toast(res.note);
    if (res.ok) setRound((n) => n + 1);
  }
  return (
    <>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">All time</p>
      <h1 className="mt-2 font-wordmark text-4xl">{label}</h1>
      <p className="mt-2 max-w-lg text-sm text-mute">
        {wins
          ? "Top 25 by shows won. A win counts when you take the crown, solo or online."
          : "Top 25 by best score. A score is saved when your game ends, so finish the run to get on the board."}
      </p>
      {rows === null ? <p className="mt-6 text-sm text-mute">Loading the board…</p> : null}
      {note ? <p className="mt-6 text-sm text-volt">{note}</p> : null}
      {rows && rows.length === 0 && !note ? <p className="mt-6 text-sm text-mute">{wins ? "No wins yet. Take the crown and you're first." : "No scores yet. Play a game and you're first."}</p> : null}
      <ol className="mt-6 space-y-2">
        {(rows ?? []).map((m, i) => {
          const mine = me?.discordId && m.discord_id === me.discordId;
          const badge = Boolean(mine && roles.some((r) => r.badge && me?.roles[r.id]));
          const picture = (mine && me?.avatarUrl) || (m.avatar_url.startsWith("https://") ? m.avatar_url : null);
          return (
            <li key={m.discord_id} className={`flex items-center gap-3 rounded-lg border px-3 py-3 ${mine ? "border-volt" : "border-line"}`}>
              <span className="w-6 font-wordmark text-volt">{i + 1}</span>
              <Avatar seed={m.discord_id || m.username} url={picture} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 truncate font-semibold">
                  {m.username}
                  {badge ? <BadgeCheck /> : null}
                  {m.country ? <Flag code={m.country} /> : null}
                </p>
                {wins ? null : <p className="text-xs text-mute">{`${formatPts(m.plays)} ${m.plays === 1 ? "game" : "games"} played`}</p>}
              </div>
              <span className="font-semibold text-volt">{wins ? `${formatPts(m.wins)} ${m.wins === 1 ? "win" : "wins"}` : formatPts(m.best)}</span>
              {me?.isAdmin && !mine ? (
                <button type="button" onClick={() => void remove(m)} className="min-h-11 rounded-md px-2 text-xs text-mute hover:text-volt" aria-label={`Remove ${m.username}'s record`}>
                  Remove
                </button>
              ) : null}
            </li>
          );
        })}
      </ol>
    </>
  );
}
