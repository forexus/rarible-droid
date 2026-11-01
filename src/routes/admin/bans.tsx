import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Avatar, Button, Field, Panel } from "@/components/bits";
import { formatPts } from "@/lib/cards";
import { liftServerBan, listMembers, loadBlocked, loadVisits, placeServerBan, type BlockedRow, type MemberRow, type VisitRow } from "@/lib/floor-api";
import { Flag } from "@/lib/flags";

export const Route = createFileRoute("/admin/bans")({ component: BansPage });

const DURATIONS: { label: string; days: number }[] = [
  { label: "1 day", days: 1 },
  { label: "10 days", days: 10 },
  { label: "30 days", days: 30 },
  { label: "3 months", days: 90 },
  { label: "1 year", days: 365 },
];

function BansPage() {
  const [query, setQuery] = useState("");
  const [needle, setNeedle] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<MemberRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [note, setNote] = useState("");
  const [blockedPage, setBlockedPage] = useState(1);
  const [blocked, setBlocked] = useState<BlockedRow[] | null>(null);
  const [blockedTotal, setBlockedTotal] = useState(0);
  const [blockedNote, setBlockedNote] = useState("");
  const [visitPage, setVisitPage] = useState(1);
  const [visits, setVisits] = useState<VisitRow[] | null>(null);
  const [visitTotal, setVisitTotal] = useState(0);
  const [visitNote, setVisitNote] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setNeedle(query.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!needle) {
      setRows([]);
      setTotal(0);
      setNote("");
      return;
    }
    let on = true;
    setRows(null);
    void listMembers({ page, size: 10, query: needle }).then((res) => {
      if (!on) return;
      setRows(res.members);
      setTotal(res.total);
      setNote(res.ok ? "" : res.note);
    });
    return () => {
      on = false;
    };
  }, [page, needle]);

  useEffect(() => {
    let on = true;
    setBlocked(null);
    void loadBlocked(blockedPage).then((res) => {
      if (!on) return;
      setBlocked(res.rows);
      setBlockedTotal(res.total);
      setBlockedNote(res.ok ? "" : res.note);
    });
    return () => {
      on = false;
    };
  }, [blockedPage, busy]);

  useEffect(() => {
    let on = true;
    setVisits(null);
    void loadVisits(visitPage).then((res) => {
      if (!on) return;
      setVisits(res.rows);
      setVisitTotal(res.total);
      setVisitNote(res.ok ? "" : res.note);
    });
    return () => {
      on = false;
    };
  }, [visitPage]);

  function refreshSearch() {
    if (!needle) return;
    void listMembers({ page, size: 10, query: needle }).then((res) => {
      setRows(res.members);
      setTotal(res.total);
      setNote(res.ok ? "" : res.note);
    });
  }

  const pages = Math.max(1, Math.ceil(total / 10));
  const blockedPages = Math.max(1, Math.ceil(blockedTotal / 10));
  const visitPages = Math.max(1, Math.ceil(visitTotal / 10));

  return (
    <div className="space-y-4">
      <Panel className="space-y-3">
        <h2 className="font-wordmark text-2xl">Pause an account</h2>
        <p className="max-w-xl text-sm text-mute">
          Search a name or Discord id. The pause buttons stay hidden until you do. A pause stops new points and pulls that account’s tickets out of open raffles.
        </p>
        <Field label="Find a member" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or Discord id" />
        {note ? <p className="text-sm text-volt">{note}</p> : null}
      </Panel>

      {!needle ? <p className="text-sm text-mute">Enter a name or Discord id to pause an account.</p> : null}
      {needle && rows === null && !note ? <p className="text-sm text-mute">Looking up members…</p> : null}
      {needle && rows && rows.length === 0 && !note ? <p className="text-sm text-mute">No member matches that search.</p> : null}

      <ol className="space-y-2">
        {needle
          ? (rows ?? []).map((member) => {
              const paused = member.bannedUntil > Date.now();
              return (
                <li key={member.discordId} className="rounded-lg border border-line px-3 py-3">
                  <div className="flex items-center gap-3">
                    <Avatar seed={member.discordId} url={member.avatarUrl || null} />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 truncate font-semibold">
                        {member.username}
                        {member.country ? <Flag code={member.country} /> : null}
                        {paused ? <span className="rounded-md border border-volt px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-volt">Paused</span> : null}
                      </p>
                      <p className="truncate text-xs text-mute">
                        {member.discordId} · {formatPts(member.points)} pts
                      </p>
                      {paused ? <p className="mt-1 text-xs text-volt">Until {new Date(member.bannedUntil).toLocaleString()}</p> : null}
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {DURATIONS.map((duration) => (
                      <Button
                        key={duration.days}
                        variant="ghost"
                        disabled={busy === member.discordId}
                        onClick={() => {
                          setBusy(member.discordId);
                          void placeServerBan(member.discordId, duration.days).then((res) => {
                            toast(res.note);
                            setBusy("");
                            if (res.ok) refreshSearch();
                          });
                        }}
                      >
                        {duration.label}
                      </Button>
                    ))}
                    {paused ? (
                      <Button
                        variant="ghost"
                        disabled={busy === member.discordId}
                        onClick={() => {
                          setBusy(member.discordId);
                          void liftServerBan(member.discordId).then((res) => {
                            toast(res.note);
                            setBusy("");
                            if (res.ok) refreshSearch();
                          });
                        }}
                      >
                        Lift
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })
          : null}
      </ol>
      {needle && total > 10 ? (
        <Pager page={page} pages={pages} total={total} onPage={setPage} />
      ) : null}

      <Panel className="space-y-3">
        <h2 className="font-wordmark text-2xl">Recent visits</h2>
        <p className="max-w-xl text-sm text-mute">Every signed visit, newest first. The same person can appear more than once. Ten at a time.</p>
        {visitNote ? <p className="text-sm text-volt">{visitNote}</p> : null}
      </Panel>
      {visits === null && !visitNote ? <p className="text-sm text-mute">Loading visits…</p> : null}
      {visits && visits.length === 0 && !visitNote ? <p className="text-sm text-mute">No visits yet.</p> : null}
      <ol className="space-y-2">
        {(visits ?? []).map((row) => (
          <li key={row.id} className="rounded-lg border border-line px-3 py-3">
            <div className="flex items-center gap-3">
              <Avatar seed={row.discordId} url={row.avatarUrl || null} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 truncate font-semibold">
                  {row.username}
                  {row.country ? <Flag code={row.country} /> : null}
                  {row.banned ? <span className="rounded-md border border-volt px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-volt">Paused</span> : null}
                </p>
                <p className="truncate text-xs text-mute">{row.discordId}</p>
                <p className="mt-1 break-all text-xs text-mute">{row.ip}</p>
                <p className="text-xs text-mute">{row.at ? new Date(row.at).toLocaleString() : ""}</p>
              </div>
            </div>
          </li>
        ))}
      </ol>
      {visitTotal > 10 ? <Pager page={visitPage} pages={visitPages} total={visitTotal} onPage={setVisitPage} /> : null}

      <Panel className="space-y-3">
        <h2 className="font-wordmark text-2xl">Blocked addresses</h2>
        <p className="max-w-xl text-sm text-mute">Accounts that are paused, with the address they were last seen on. Ten at a time.</p>
        {blockedNote ? <p className="text-sm text-volt">{blockedNote}</p> : null}
      </Panel>
      {blocked === null && !blockedNote ? <p className="text-sm text-mute">Loading paused accounts…</p> : null}
      {blocked && blocked.length === 0 && !blockedNote ? <p className="text-sm text-mute">No accounts are paused.</p> : null}
      <ol className="space-y-2">
        {(blocked ?? []).map((row) => (
          <li key={row.discordId} className="rounded-lg border border-line px-3 py-3">
            <div className="flex items-center gap-3">
              <Avatar seed={row.discordId} url={row.avatarUrl || null} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 truncate font-semibold">
                  {row.username}
                  {row.country ? <Flag code={row.country} /> : null}
                </p>
                <p className="truncate text-xs text-mute">{row.discordId}</p>
                <p className="mt-1 break-all text-xs text-mute">{row.ip || "No address recorded"}</p>
                <p className="text-xs text-volt">
                  {row.reason}
                  {row.until ? ` · until ${new Date(row.until).toLocaleString()}` : ""}
                </p>
              </div>
              <Button
                variant="ghost"
                disabled={busy === row.discordId}
                onClick={() => {
                  setBusy(row.discordId);
                  void liftServerBan(row.discordId).then((res) => {
                    toast(res.note);
                    setBusy("");
                  });
                }}
              >
                Lift
              </Button>
            </div>
          </li>
        ))}
      </ol>
      {blockedTotal > 10 ? <Pager page={blockedPage} pages={blockedPages} total={blockedTotal} onPage={setBlockedPage} /> : null}
    </div>
  );
}

function Pager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (page: number) => void }) {
  const from = total === 0 ? 0 : (page - 1) * 10 + 1;
  const to = Math.min(total, page * 10);
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-xs text-mute">
        {from}–{to} of {total}
      </p>
      <div className="flex gap-2">
        <Button variant="ghost" disabled={page <= 1} onClick={() => onPage(Math.max(1, page - 1))}>
          Previous
        </Button>
        <Button variant="ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}
