import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Field, Panel } from "@/components/bits";
import { listAudienceDraws, type AudienceDraw } from "@/lib/floor-api";

export const Route = createFileRoute("/admin/draws")({ component: DrawsPage });

const STATUS: Record<string, string> = {
  pending: "Waiting on wallets",
  submitted: "Wallets in",
  timeout: "Timed out",
  dm_closed: "DMs closed",
};

function when(value: string) {
  const at = Date.parse(value);
  if (!Number.isFinite(at)) return "";
  return new Date(at).toLocaleString();
}

function DrawsPage() {
  const [rows, setRows] = useState<AudienceDraw[]>([]);
  const [note, setNote] = useState("Loading draws…");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let gone = false;
    void listAudienceDraws().then((res) => {
      if (gone) return;
      setRows(res.draws);
      setNote(res.ok ? "" : res.note);
    });
    return () => {
      gone = true;
    };
  }, []);

  const needle = query.trim().toLowerCase();
  const shown = needle
    ? rows.filter((row) =>
        [row.winnerName, row.winnerId, row.stageName, row.drawnById, row.solana, row.evm, row.status].join(" ").toLowerCase().includes(needle),
      )
    : rows;

  return (
    <div className="space-y-4">
      <Panel className="space-y-3">
        <h2 className="font-wordmark text-2xl">Audience draws</h2>
        <p className="text-sm text-mute">
          Past winners from <span className="text-paper">/audiencedraw</span>. During a live Stage, staff draw one listener. Speakers are skipped. The winner is DMed for a Solana wallet and an EVM wallet, and both are saved here.
        </p>
        <Field label="Find a winner" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, Discord id, stage, or wallet" />
        {note ? <p className="text-sm text-mute">{note}</p> : null}
      </Panel>
      {shown.length === 0 && !note ? (
        <Panel>
          <p className="text-sm text-mute">No draws yet. Run /audiencedraw in the server while a stage is live.</p>
        </Panel>
      ) : null}
      {shown.map((row) => (
        <Panel key={row.id}>
          <p className="text-xs text-volt">{STATUS[row.status] || row.status}{row.stageName ? ` · ${row.stageName}` : ""}</p>
          <h3 className="font-wordmark text-2xl">{row.winnerName}</h3>
          <p className="text-sm text-mute">
            {row.winnerId}
            {row.audienceSize ? ` · ${row.audienceSize} in the audience` : ""}
            {row.createdAt ? ` · ${when(row.createdAt)}` : ""}
          </p>
          <p className="mt-2 break-all text-sm">Solana {row.solana || "not sent"}</p>
          <p className="break-all text-sm">EVM {row.evm || "not sent"}</p>
          {row.drawnById ? <p className="mt-1 text-xs text-mute">Drawn by {row.drawnById}</p> : null}
        </Panel>
      ))}
    </div>
  );
}
