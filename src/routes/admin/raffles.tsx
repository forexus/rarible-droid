import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, Panel } from "@/components/bits";
import { announceRaffle } from "@/lib/floor-api";
import { useFloor } from "@/lib/store";

export const Route = createFileRoute("/admin/raffles")({ component: AdminRaffles });

function AdminRaffles() {
  const raffles = useFloor((s) => s.raffles);
  const roles = useFloor((s) => s.roles);
  const members = useFloor((s) => s.members);
  const create = useFloor((s) => s.createRaffle);
  const draw = useFloor((s) => s.drawRaffle);
  const remove = useFloor((s) => s.removeRaffle);
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [image, setImage] = useState("");
  const [link, setLink] = useState("");
  const [roleId, setRoleId] = useState("");
  const [hours, setHours] = useState(48);
  return (
    <div className="space-y-4">
      <Panel className="space-y-3">
        <h2 className="font-wordmark text-2xl">New raffle</h2>
        <p className="text-sm text-mute">Up to three machines. A role is optional. Use it so only collectors with real Rarible history can press.</p>
        <Field label="NFT name" value={title} onChange={(e) => setTitle(e.target.value)} />
        <label className="block text-sm">
          <span className="mb-1 block text-mute">Description</span>
          <textarea value={detail} onChange={(e) => setDetail(e.target.value)} rows={3} className="w-full rounded-lg border border-line bg-ink px-3 py-2 text-paper" />
        </label>
        <Field label="Picture link" value={image} onChange={(e) => setImage(e.target.value)} placeholder="https://" />
        <Field label="Link to the NFT" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
        <label className="block text-sm">
          <span className="mb-1 block text-mute">Role needed</span>
          <select className="min-h-11 w-full rounded-lg border border-line bg-ink px-3" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            <option value="">None — any linked collector</option>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>{role.name}</option>
            ))}
          </select>
        </label>
        <Field label="Hours until draw" type="number" min={1} value={hours} onChange={(e) => setHours(Number(e.target.value))} />
        <Button
          onClick={() => {
            const endsAt = Date.now() + Math.max(1, hours) * 3600000;
            const res = create({ title, detail, image, link, roleId, endsAt });
            if (!res.ok) {
              toast(res.note ?? "Could not create");
              return;
            }
            void announceRaffle({ title, detail, image, link, endsAt }).then((posted) => {
              toast(posted.ok ? "Raffle open. Posted in Discord." : `Raffle is open on the site. ${posted.note}`);
            });
            setTitle("");
            setDetail("");
            setImage("");
            setLink("");
            setRoleId("");
          }}
        >
          Open raffle
        </Button>
      </Panel>
      {raffles.map((r) => {
        const role = roles.find((role) => role.id === r.roleId);
        const winning = r.draw ? r.entries.find((entry) => entry.ticket === r.draw?.winningTicket) : undefined;
        const winner = members.find((member) => member.id === r.draw?.winnerId);
        const evm = r.draw?.winnerEvm || winning?.walletEvm || winner?.walletEvm || "";
        const sol = r.draw?.winnerSol || winning?.walletSol || winner?.walletSol || "";
        const name = r.draw?.winnerName || winning?.name || winner?.name || "unknown";
        const discordId = r.draw?.winnerDiscordId || winning?.discordId || winner?.discordId || "";
        return (
          <Panel key={r.id}>
            <div className="flex gap-3">
              {r.image ? <img src={r.image} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover" /> : null}
              <div className="min-w-0">
                <p className="text-xs text-volt">{r.status}{role ? ` · ${role.name}` : ""}</p>
                <h3 className="truncate font-wordmark text-2xl">{r.title}</h3>
                <p className="text-sm text-mute">{r.entries.length} tickets · {r.detail || "No description"}</p>
                {r.status === "drawn" && r.draw ? (
                  <div className="mt-2 space-y-1 text-sm">
                    <p>Winner {name}{discordId ? ` · ${discordId}` : ""}</p>
                    <p className="break-all text-mute">EVM {evm || "not saved"}</p>
                    <p className="break-all text-mute">Solana {sol || "not saved"}</p>
                  </div>
                ) : null}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {r.status === "open" ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    void draw(r.id).then((res) => toast(res.note ?? (res.ok ? "Drawn" : "No")));
                  }}
                >
                  Draw now
                </Button>
              ) : null}
              <Button
                variant="ghost"
                onClick={() => {
                  const res = remove(r.id);
                  toast(res.note ?? (res.ok ? "Removed" : "No"));
                }}
              >
                {r.status === "open" ? "Delete and refund" : "Release machine"}
              </Button>
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
