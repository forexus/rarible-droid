import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Panel } from "@/components/bits";
import { NeedLink, Shell } from "@/components/shell";
import { claimStage } from "@/lib/stage";
import { banActive, useFloor } from "@/lib/store";

export const Route = createFileRoute("/stage")({ component: StagePage });

function StagePage() {
  const events = useFloor((s) => s.events);
  const checkIn = useFloor((s) => s.checkIn);
  const members = useFloor((s) => s.members);
  const [busy, setBusy] = useState("");
  const listed = events.filter((event) => event.active && event.eventId);
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Stage</p>
      <h1 className="mt-2 font-wordmark text-4xl">Be in the room</h1>
      <p className="mt-2 max-w-lg text-sm text-mute">
        A claim shows up only after staff publish the Discord event. Join that live stage, then claim. The bot checks the channel and pays once.
      </p>
      <div className="mt-6">
        <NeedLink>
          <div className="space-y-3">
            {listed.length === 0 ? <p className="text-sm text-mute">No stage is open.</p> : null}
            {listed.map((e) => {
              const claimed = e.attendees.includes("me");
              return (
                <Panel key={e.id}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs text-volt">Live task</p>
                      <h2 className="font-wordmark text-2xl">{e.name}</h2>
                      <p className="text-sm text-mute">+{e.points} points · {e.attendees.length} claimed</p>
                      <a href={e.url} target="_blank" rel="noreferrer" className="mt-1 block text-xs text-volt">Open the Discord event</a>
                    </div>
                    <Button
                      disabled={claimed || busy === e.id}
                      onClick={() => {
                        const state = useFloor.getState();
                        const me = state.members.find((member) => member.id === "me");
                        if (!state.onboarded) {
                          toast("Finish verification first.");
                          return;
                        }
                        if (banActive(me)) {
                          toast("Earning is paused.");
                          return;
                        }
                        setBusy(e.id);
                        void claimStage(e.eventId).then((res) => {
                          if (!res.ok) {
                            toast(res.note);
                            setBusy("");
                            return;
                          }
                          const saved = checkIn(e.id);
                          toast(saved.ok ? `+${e.points} points` : (saved.note ?? "No"));
                          setBusy("");
                        });
                      }}
                    >
                      {claimed ? "Claimed" : busy === e.id ? "Checking…" : "Claim"}
                    </Button>
                  </div>
                  <p className="mt-2 text-xs text-mute">
                    {e.attendees.map((id) => members.find((m) => m.id === id)?.name ?? id).join(", ") || "Nobody yet."}
                  </p>
                </Panel>
              );
            })}
          </div>
        </NeedLink>
      </div>
    </Shell>
  );
}
