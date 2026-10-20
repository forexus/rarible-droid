import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Avatar, Button, Field, Panel } from "@/components/bits";
import { formatPts } from "@/lib/cards";
import { listMembers, type MemberRow } from "@/lib/floor-api";
import { Flag } from "@/lib/flags";
import { useFloor } from "@/lib/store";

export const Route = createFileRoute("/admin/members")({ component: MembersPage });

const SIZES = [10, 25, 100] as const;

function MembersPage() {
  const roles = useFloor((s) => s.roles);
  const [size, setSize] = useState<(typeof SIZES)[number]>(10);
  const [page, setPage] = useState(1);
  const [role, setRole] = useState("");
  const [query, setQuery] = useState("");
  const [needle, setNeedle] = useState("");
  const [rows, setRows] = useState<MemberRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [note, setNote] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setNeedle(query.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let on = true;
    setRows(null);
    void listMembers({ page, size, role, query: needle }).then((res) => {
      if (!on) return;
      setRows(res.members);
      setTotal(res.total);
      setNote(res.ok ? "" : res.note);
    });
    return () => {
      on = false;
    };
  }, [page, size, role, needle]);

  const pages = Math.max(1, Math.ceil(total / size));
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  const names = new Map(roles.map((roleDef) => [roleDef.id, roleDef.name]));

  return (
    <div className="space-y-4">
      <Panel className="space-y-3">
        <h2 className="font-wordmark text-2xl">Members</h2>
        <p className="max-w-xl text-sm text-mute">
          Saved accounts and the roles the bot granted them. A role appears after that member connects a wallet and the rules are checked.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Find a member" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or Discord id" />
          <label className="block text-sm">
            <span className="mb-1 block text-mute">Role</span>
            <select
              className="min-h-11 w-full rounded-lg border border-line bg-ink px-3"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All roles</option>
              {roles.map((roleDef) => (
                <option key={roleDef.id} value={roleDef.id}>
                  {roleDef.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-mute">Per page</span>
          {SIZES.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => {
                setSize(option);
                setPage(1);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide ${size === option ? "bg-volt text-ink" : "border border-line text-mute"}`}
            >
              {option}
            </button>
          ))}
        </div>
        {note ? <p className="text-sm text-volt">{note}</p> : null}
      </Panel>
      {rows === null && !note ? <p className="text-sm text-mute">Loading members…</p> : null}
      {rows && rows.length === 0 && !note ? <p className="text-sm text-mute">No members on this page.</p> : null}
      <ol className="space-y-2">
        {(rows ?? []).map((member) => (
          <li key={member.discordId} className="rounded-lg border border-line px-3 py-3">
            <div className="flex items-center gap-3">
              <Avatar seed={member.discordId} url={member.avatarUrl || null} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 truncate font-semibold">
                  {member.username}
                  {member.country ? <Flag code={member.country} /> : null}
                </p>
                <p className="truncate text-xs text-mute">
                  {member.discordId} · {formatPts(member.points)} pts
                </p>
                <p className="mt-1 break-all text-xs text-mute">EVM · {member.walletEvm || "not linked"}</p>
                <p className="break-all text-xs text-mute">Solana · {member.walletSol || "not linked"}</p>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {member.roles.length ? (
                member.roles.map((id) => (
                  <span key={id} className="rounded-md border border-volt px-2 py-1 text-xs font-semibold text-volt">
                    {names.get(id) || id}
                  </span>
                ))
              ) : (
                <span className="text-xs text-mute">No roles recorded</span>
              )}
            </div>
          </li>
        ))}
      </ol>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-mute">
          {from}–{to} of {total}
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>
            Previous
          </Button>
          <Button variant="ghost" disabled={page >= pages} onClick={() => setPage((current) => current + 1)}>
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
