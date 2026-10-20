import { createFileRoute } from "@tanstack/react-router";
import { Panel } from "@/components/bits";
import { formatPts } from "@/lib/cards";
import { banActive, useFloor } from "@/lib/store";

export const Route = createFileRoute("/admin/")({ component: Overview });

function Overview() {
  const members = useFloor((s) => s.members);
  const raffles = useFloor((s) => s.raffles);
  const roles = useFloor((s) => s.roles);
  const events = useFloor((s) => s.events);
  const ledger = useFloor((s) => s.ledger);
  const points = members.reduce((n, m) => n + m.points, 0);
  const paused = members.filter((m) => banActive(m)).length;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Panel>
        <p className="text-xs text-mute">Collectors</p>
        <p className="font-wordmark text-3xl">{members.length}</p>
      </Panel>
      <Panel>
        <p className="text-xs text-mute">Points in circulation</p>
        <p className="font-wordmark text-3xl text-volt">{formatPts(points)}</p>
      </Panel>
      <Panel>
        <p className="text-xs text-mute">Raffle machines</p>
        <p className="font-wordmark text-3xl">{raffles.length} / 3</p>
      </Panel>
      <Panel>
        <p className="text-xs text-mute">Paused accounts</p>
        <p className="font-wordmark text-3xl">{paused}</p>
      </Panel>
      <Panel>
        <p className="text-xs text-mute">Role catalog</p>
        <p className="font-wordmark text-3xl">{roles.length}</p>
      </Panel>
      <Panel>
        <p className="text-xs text-mute">Live stages</p>
        <p className="font-wordmark text-3xl">{events.filter((e) => e.active).length}</p>
      </Panel>
      <Panel className="sm:col-span-2">
        <p className="text-xs text-mute">Latest ledger</p>
        <ul className="mt-2 space-y-1 text-sm">
          {ledger.slice(0, 6).map((row) => (
            <li key={row.id} className="flex justify-between gap-3">
              <span className="truncate">{row.reason}</span>
              <span className={row.delta >= 0 ? "text-volt" : "text-mute"}>{row.delta}</span>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
