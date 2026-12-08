import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { cn } from "@/lib/cn";
import { useMe } from "@/lib/store";

export const Route = createFileRoute("/admin")({ component: AdminLayout });

const links = [
  { to: "/admin", label: "Overview" },
  { to: "/admin/analytics", label: "Analytics" },
  { to: "/admin/board", label: "Winners" },
  { to: "/admin/roles", label: "Roles" },
  { to: "/admin/members", label: "Members" },
  { to: "/admin/bans", label: "Bans" },
  { to: "/admin/channels", label: "Channels" },
  { to: "/admin/raffles", label: "Raffles" },
  { to: "/admin/points", label: "Points" },
  { to: "/admin/stage", label: "Stage" },
  { to: "/admin/draws", label: "Draws" },
  { to: "/admin/feed", label: "Feed" },
  { to: "/admin/security", label: "Security" },
] as const;

function AdminLayout() {
  const me = useMe();
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (
    <Shell>
      {me?.isAdmin ? (
        <>
          <p className="text-xs font-semibold uppercase tracking-widest text-volt">Staff</p>
          <h1 className="mt-1 font-wordmark text-4xl">Admin deck</h1>
          <nav className="mt-4 flex gap-2 overflow-x-auto pb-2">
            {links.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                className={cn(
                  "shrink-0 rounded-md border px-3 py-2 text-sm font-semibold",
                  path === l.to ? "border-volt bg-volt text-ink" : "border-line text-paper",
                )}
              >
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="mt-4">
            <Outlet />
          </div>
        </>
      ) : (
        <div>
          <h1 className="font-wordmark text-4xl">Staff only</h1>
          <p className="mt-2 max-w-md text-sm text-mute">The deck opens for the server owner, a Discord administrator, the staff role, and the @rarible account. Run /verify with that account, then reload this page.</p>
          <Link to="/verify" className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">
            Verify as staff
          </Link>
        </div>
      )}
    </Shell>
  );
}
