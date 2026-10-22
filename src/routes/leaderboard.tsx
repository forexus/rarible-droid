import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Avatar, BadgeCheck } from "@/components/bits";
import { Shell } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import { loadBoard, type BoardRow } from "@/lib/floor-api";
import { Flag } from "@/lib/flags";
import { useFloor, useMe } from "@/lib/store";

export const Route = createFileRoute("/leaderboard")({ component: BoardPage });

function BoardPage() {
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
    <Shell>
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
    </Shell>
  );
}
