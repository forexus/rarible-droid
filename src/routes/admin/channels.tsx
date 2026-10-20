import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, Panel } from "@/components/bits";
import { useFloor } from "@/lib/store";
import type { Channels } from "@/lib/types";

export const Route = createFileRoute("/admin/channels")({ component: ChannelsPage });

const fields: { key: keyof Channels; label: string; hint: string }[] = [
  { key: "verify", label: "Verify / roles", hint: "Where /verify is explained." },
  { key: "gacha", label: "Gacha pulls", hint: "Not used. Heroku GACHA_CHANNEL_ID posts these." },
  { key: "sales", label: "Rarible sales", hint: "Marketplace sales feed." },
  { key: "leaderboard", label: "Leaderboard", hint: "Not used. Heroku LEADERBOARD_CHANNEL_ID posts the top 10." },
  { key: "raffles", label: "Live raffles", hint: "Not used. Heroku RAFFLE_CHANNEL_ID posts these." },
  { key: "stage", label: "Stage", hint: "Voice channel scored for attendance." },
];

function ChannelsPage() {
  const channels = useFloor((s) => s.channels);
  const setChannel = useFloor((s) => s.setChannel);
  const [draft, setDraft] = useState(channels);
  return (
    <Panel className="space-y-4">
      <p className="text-sm text-mute">Gacha posts already use the GACHA_CHANNEL_ID on Heroku. You do not need to enter that channel here. These other boxes are only saved in this browser.</p>
      {fields.map((f) => (
        <Field
          key={f.key}
          label={`${f.label} — ${f.hint}`}
          value={draft[f.key]}
          onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
          placeholder="Channel ID"
        />
      ))}
      <Button
        onClick={() => {
          for (const f of fields) {
            const v = draft[f.key].trim();
            if (v && !/^\d{5,22}$/.test(v)) {
              toast(`${f.label} should be a Discord channel ID.`);
              return;
            }
            setChannel(f.key, v);
          }
          toast("Channel IDs saved on this device.");
        }}
      >
        Save channels
      </Button>
    </Panel>
  );
}
