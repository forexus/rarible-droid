import { createFileRoute } from "@tanstack/react-router";
import { Panel } from "@/components/bits";

export const Route = createFileRoute("/admin/feed")({ component: FeedAdmin });

function FeedAdmin() {
  return (
    <Panel className="space-y-3">
      <h2 className="font-wordmark text-2xl">Live Activity</h2>
      <p className="text-sm text-mute">
        Live Activity reads Rarible gacha pulls from Collector Crypt. The machine prefix is <span className="text-paper">rare</span>, so only those packs show. Each row has the card photo, a link to the pull, the grade, the set, and the insured value in USD.
      </p>
      <p className="text-sm text-mute">
        Marketplace sales need a Rarible API key. Add it under Security. RWA marketplace sales are listed too, and those open the card on rwa.rarible.com. A sale shows the photo, the name, the price, and the wallet it left and the wallet it landed in.
      </p>
    </Panel>
  );
}
