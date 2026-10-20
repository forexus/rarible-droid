import { createFileRoute } from "@tanstack/react-router";
import { Button, Panel } from "@/components/bits";
import { banActive, useFloor } from "@/lib/store";

export const Route = createFileRoute("/admin/bans")({ component: BansPage });

const DURATIONS: { label: string; ms: number }[] = [
  { label: "1 day", ms: 86400000 },
  { label: "10 days", ms: 86400000 * 10 },
  { label: "30 days", ms: 86400000 * 30 },
  { label: "3 months", ms: 86400000 * 90 },
  { label: "1 year", ms: 86400000 * 365 },
];

function BansPage() {
  const members = useFloor((s) => s.members);
  const ban = useFloor((s) => s.ban);
  const lift = useFloor((s) => s.liftBan);
  return (
    <div className="space-y-3">
      <p className="max-w-lg text-sm text-mute">Paused accounts can open the tables in practice. Wins are not credited. Raffles and stage check-in stay closed.</p>
      {members.map((m) => (
        <Panel key={m.id}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold">{m.name}</p>
              <p className="text-xs text-mute">{m.discordId || m.id}</p>
              {banActive(m) && m.bannedUntil ? <p className="text-sm text-volt">Until {new Date(m.bannedUntil).toLocaleString()}</p> : null}
            </div>
            {banActive(m) ? <Button variant="ghost" onClick={() => lift(m.id)}>Lift</Button> : null}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {DURATIONS.map((d) => (
              <Button key={d.label} variant="ghost" onClick={() => ban(m.id, Date.now() + d.ms)}>
                {d.label}
              </Button>
            ))}
          </div>
        </Panel>
      ))}
    </div>
  );
}
