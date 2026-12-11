import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Panel } from "@/components/bits";
import { pullAccount } from "@/lib/floor-api";
import { pushJoin } from "@/lib/join";
import { useFloor } from "@/lib/store";
import { connectWallet, discoverWallets, hasWalletProvider, WALLETS } from "@/lib/wallet-connect";
import { isMobileBrowser, walletBrowseLink, walletIcon, walletTarget } from "@/lib/wallet-mobile";
import { useWalletHandoff } from "@/lib/wallet-handoff";

type Chain = "evm" | "solana";

/** Connect one chain from the profile. The address on the other chain is left as it is. */
export function WalletDialog({ chain, highlight, onClose }: { chain: Chain; highlight?: string; onClose: () => void }) {
  const options = WALLETS.filter((wallet) => wallet.chain === chain);
  const [pending, setPending] = useState("");
  const [note, setNote] = useState("");
  const [handoff, setHandoff] = useState("");
  const [openLink, setOpenLink] = useState("");
  const [copyLink, setCopyLink] = useState("");
  const [mobile, setMobile] = useState(false);
  const connecting = useRef(false);
  const takeHandoff = useWalletHandoff();
  const label = chain === "evm" ? "EVM" : "Solana";

  useEffect(() => {
    setMobile(isMobileBrowser(navigator.userAgent, navigator.maxTouchPoints));
    discoverWallets();
  }, []);

  async function connect(wallet: (typeof WALLETS)[number]) {
    if (connecting.current) return;
    setNote("");
    setHandoff("");
    setOpenLink("");
    setCopyLink("");
    discoverWallets();
    if (wallet.id !== "walletconnect" && !hasWalletProvider(wallet)) {
      const state = useFloor.getState();
      const member = state.members.find((item) => item.id === "me");
      const target = walletTarget(window.location.origin, wallet.id, {
        discordId: state.discordLinked ? member?.discordId : undefined,
        handoff: takeHandoff(),
        back: "profile",
      });
      const link = walletBrowseLink(wallet.id, target);
      setCopyLink(target);
      setOpenLink(link ?? "");
      if (mobile && highlight === wallet.id) {
        setNote(`${wallet.name} has not made a ${label} account available here. Unlock it and tap it again, or choose another wallet.`);
        return;
      }
      if (mobile && link) {
        setHandoff(wallet.id);
        window.location.assign(link);
        return;
      }
      setNote(link
        ? `Open this site in ${wallet.name}, or enable its browser extension and try again.`
        : `${wallet.name} is not available in this browser. Choose another wallet, or open this page inside that wallet's app.`);
      return;
    }
    connecting.current = true;
    setPending(wallet.id);
    try {
      const discordId = useFloor.getState().members.find((item) => item.id === "me")?.discordId ?? "";
      const address = wallet.id === "walletconnect"
        ? await (await import("@/lib/walletconnect")).connectWithWalletConnect(discordId)
        : await connectWallet(wallet, discordId);
      const saved = useFloor.getState().setWalletSide(chain, address);
      if (!saved.ok) {
        toast(saved.note || "That address was not saved.");
        return;
      }
      const member = useFloor.getState().members.find((item) => item.id === "me");
      if (member?.discordId && member.country) {
        const problem = await pushJoin({
          discordId: member.discordId,
          name: member.name,
          evm: saved.evm,
          sol: saved.sol,
          country: member.country,
        });
        if (problem.error) {
          toast(problem.error);
          return;
        }
        if (problem.warning) toast(problem.warning);
        void pullAccount();
      }
      toast(`${label} address saved. The other wallet was left as it was.`);
      onClose();
    } catch (err) {
      const rec = typeof err === "object" && err ? (err as { message?: unknown; code?: unknown }) : undefined;
      const msg = (err instanceof Error ? err.message : String(rec?.message ?? "")).toLowerCase();
      const code = String(rec?.code ?? "");
      const rejected = msg.includes("reject") || msg.includes("denied") || msg.includes("4001") || code === "4001";
      const busy = code === "-32002" || msg.includes("already pending");
      setNote(busy
        ? `A request is already open in ${wallet.name}. Approve or cancel it, then try again.`
        : rejected
          ? `${wallet.name} closed the request. Try again, or use another wallet.`
          : `Could not connect to ${wallet.name}. Unlock it and try again.`);
    } finally {
      connecting.current = false;
      setPending("");
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/80 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Add a ${label} wallet`}
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-ink-2 p-4"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-volt">Wallets</p>
            <h3 className="font-wordmark text-2xl">Add a {label} wallet</h3>
            <p className="mt-1 text-sm text-mute">This only updates the {label} address. The other wallet stays saved, so you can use a different app for each.</p>
          </div>
          <button type="button" className="min-h-11 rounded-lg border border-line px-3 text-sm" onClick={onClose}>Close</button>
        </div>
        {highlight ? <p className="mt-3 text-sm text-volt">You’re back. Tap {options.find((wallet) => wallet.id === highlight)?.name ?? "your wallet"} below to finish.</p> : null}
        <div className="mt-4 grid grid-cols-2 gap-2">
          {options.map((wallet) => (
            <button
              key={wallet.id}
              type="button"
              disabled={Boolean(pending)}
              onClick={() => void connect(wallet)}
              className={`flex min-h-16 items-center gap-3 rounded-lg border bg-ink px-3 py-2 text-left text-sm font-semibold hover:border-volt disabled:opacity-50 ${highlight === wallet.id ? "border-volt" : "border-line"}`}
            >
              <img src={walletIcon(wallet.id)} alt="" width="32" height="32" className="h-8 w-8 shrink-0 rounded-lg object-contain" />
              <span className="min-w-0">{wallet.name}<span className="mt-0.5 block text-xs font-normal text-mute">{pending === wallet.id ? "Approve in your wallet…" : label}</span></span>
            </button>
          ))}
        </div>
        {handoff ? (
          <Panel className="mt-3 space-y-3">
            <p className="text-sm">Continue in {options.find((wallet) => wallet.id === handoff)?.name}. If it did not open, tap below.</p>
            <a href={openLink} className="inline-flex min-h-11 items-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">Open wallet app</a>
          </Panel>
        ) : null}
        {note ? (
          <Panel className="mt-3 space-y-3">
            <p className="text-sm" role="status">{note}</p>
            {openLink ? <a href={openLink} className="inline-flex min-h-11 items-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">Open in wallet app</a> : null}
            {copyLink ? <Button variant="ghost" onClick={() => { void navigator.clipboard?.writeText(copyLink).then(() => toast("Link copied")).catch(() => toast("Could not copy the link")); }}>Copy continuation link</Button> : null}
          </Panel>
        ) : null}
      </div>
    </div>
  );
}
