import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Field, Panel } from "@/components/bits";
import { adjustPoints, loadBoard } from "@/lib/floor-api";
import { useMe } from "@/lib/store";

export const Route = createFileRoute("/admin/points")({ component: PointsPage });

type Person = { discordId: string; name: string; points: number };

function PointsPage() {
  const me = useMe();
  const [people, setPeople] = useState<Person[]>([]);
  const [discordId, setDiscordId] = useState("");
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("Staff adjustment");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    const mine: Person | null = me?.discordId ? { discordId: me.discordId, name: me.name || "You", points: me.points } : null;
    void loadBoard().then((res) => {
      setNote(res.ok ? "" : res.note);
      const rows: Person[] = res.rows
        .filter((row) => /^\d{15,22}$/.test(String(row.discord_id)))
        .map((row) => ({ discordId: String(row.discord_id), name: row.username || "collector", points: row.points }));
      if (mine && !rows.some((row) => row.discordId === mine.discordId)) rows.unshift(mine);
      setPeople(rows);
      setDiscordId((current) => current || mine?.discordId || rows[0]?.discordId || "");
    });
  }, [me?.discordId, me?.name, me?.points]);

  return (
    <Panel className="space-y-3">
      <h2 className="font-wordmark text-2xl">Adjust points</h2>
      <label className="block text-sm">
        <span className="mb-1 block text-mute">Member</span>
        <select className="min-h-11 w-full rounded-lg border border-line bg-ink px-3" value={discordId} onChange={(e) => setDiscordId(e.target.value)}>
          {people.map((person) => (
            <option key={person.discordId} value={person.discordId}>
              {person.name} · {person.points}
            </option>
          ))}
        </select>
      </label>
      <Field label="Points to add or remove" type="number" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="25 or -25" />
      <Field label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      <Button
        disabled={busy || !discordId}
        onClick={() => {
          if (busy || !discordId) return;
          const amount = Math.trunc(Number(delta));
          if (!amount) {
            toast("Enter a delta other than zero.");
            return;
          }
          setBusy(true);
          void adjustPoints({ discordId, delta: amount, reason: reason || "Staff adjustment" }).then((res) => {
            setBusy(false);
            toast(res.ok ? res.note : res.note);
            if (!res.ok) return;
            setPeople((rows) => rows.map((person) => (person.discordId === discordId ? { ...person, points: res.points } : person)));
          });
        }}
      >
        {busy ? "Saving…" : "Apply"}
      </Button>
      {note ? <p className="text-sm text-volt">{note}</p> : null}
      <p className="text-xs text-mute">Every saved account is in that list. The number you type is the change, not a member. A pause is ignored. The weekly board does not move from this dial.</p>
    </Panel>
  );
}