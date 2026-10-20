import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, Panel } from "@/components/bits";
import { parseDiscordEvent, publishStage } from "@/lib/stage";
import { useFloor } from "@/lib/store";

export const Route = createFileRoute("/admin/stage")({ component: StageAdmin });

function StageAdmin() {
  const events = useFloor((s) => s.events);
  const create = useFloor((s) => s.createEvent);
  const setActive = useFloor((s) => s.setEventActive);
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  const [points, setPoints] = useState(25);
  const [busy, setBusy] = useState(false);
  const listed = events.filter((event) => event.eventId);

  async function publish() {
    const parsed = parseDiscordEvent(link);
    if (!parsed) {
      toast("Paste a Discord event link.");
      return;
    }
    if (!Number.isFinite(points) || points < 1) {
      toast("Set the points for attending.");
      return;
    }
    setBusy(true);
    const saved = await publishStage({ url: link.trim(), points, name: name.trim() });
    setBusy(false);
    if (!saved.ok) {
      toast(saved.note);
      return;
    }
    create(saved.name || name.trim() || "Stage", points, link.trim(), parsed.guildId, parsed.eventId);
    setName("");
    setLink("");
    toast("Event is live for anyone in the stage.");
  }

  return (
    <div className="space-y-4">
      <Panel className="space-y-3">
        <h2 className="font-wordmark text-2xl">New stage event</h2>
        <p className="text-sm text-mute">Paste the Discord event link and the points. Nothing shows on the floor until this is published. The bot pays only while that person is in the live stage.</p>
        <Field label="Event link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://discord.com/events/…" />
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional. Discord's event name is used if you leave this blank." />
        <Field label="Points" type="number" value={points} onChange={(e) => setPoints(Number(e.target.value))} />
        <Button disabled={busy} onClick={() => void publish()}>
          {busy ? "Publishing…" : "Publish event"}
        </Button>
      </Panel>
      {listed.map((e) => (
        <Panel key={e.id}>
          <h3 className="font-wordmark text-2xl">{e.name}</h3>
          <p className="text-sm text-mute">{e.active ? "Open" : "Closed"} · +{e.points} · {e.attendees.length} claimed</p>
          <a href={e.url} target="_blank" rel="noreferrer" className="mt-1 block truncate text-xs text-volt">{e.url}</a>
          <Button
            className="mt-3"
            variant="ghost"
            onClick={() => {
              const next = !e.active;
              setActive(e.id, next);
              void publishStage({ url: e.url, points: e.points, name: e.name, active: next }).then((res) => {
                if (!res.ok) toast(res.note);
              });
            }}
          >
            {e.active ? "Close" : "Reopen"}
          </Button>
        </Panel>
      ))}
    </div>
  );
}
