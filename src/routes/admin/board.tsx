import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Panel } from "@/components/bits";
import { formatPts } from "@/lib/cards";
import { loadWeeklyWinners, type WeekWinner } from "@/lib/floor-api";

export const Route = createFileRoute("/admin/board")({ component: BoardWinners });

function BoardWinners() {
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
    <div className="space-y-4">
      <Panel className="space-y-2">
        <h2 className="font-wordmark text-2xl">Weekly winners</h2>
        <p className="max-w-2xl text-sm text-mute">
          The last 25 finished weeks. A new week starts Monday 00:00 UTC, and this open week is not listed. The score is points earned that week. Spending points does not lower it. If two people finish equal, the one who reached that score first is the winner.
        </p>
        {note ? <p className="text-sm text-volt">{note}</p> : null}
      </Panel>
      <div className="overflow-hidden rounded-card border border-line bg-ink-2">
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
    </div>
  );
}
