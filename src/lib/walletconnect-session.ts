import { isEvmAddress } from "./wallets.ts";

// The small interface keeps session completion/cancellation independently testable.
export type WalletConnectModal = {
  getIsConnectedState: () => boolean;
  getAddress: (namespace?: "eip155") => string | undefined;
  subscribeAccount: (callback: () => void, namespace?: "eip155") => () => void;
  subscribeState: (callback: (state: { open: boolean }) => void) => () => void;
  open: (options: { view: "Connect"; namespace: "eip155" }) => Promise<unknown>;
  close: () => Promise<void>;
};

export function waitForWalletConnect(modal: WalletConnectModal, timeoutMs = 180_000): Promise<string> {
  const account = () => {
    const address = modal.getAddress("eip155") ?? "";
    return modal.getIsConnectedState() && isEvmAddress(address) ? address : "";
  };
  const existing = account();
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    let settled = false;
    let opened = false;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribers: Array<() => void> = [];
    const finish = (error?: Error) => {
      if (settled) return;
      const address = account();
      if (!error && !address) return;
      settled = true;
      clearTimeout(timeout);
      clearTimeout(closeTimer);
      for (const unsubscribe of unsubscribers) unsubscribe();
      if (error) reject(error);
      else resolve(address);
    };
    const timeout = setTimeout(() => {
      finish(new Error("WalletConnect timed out. Open the wallet again and retry."));
      void modal.close().catch(() => undefined);
    }, timeoutMs);
    const subscribe = (unsubscribe: () => void) => {
      if (settled) unsubscribe();
      else unsubscribers.push(unsubscribe);
    };
    subscribe(modal.subscribeAccount(() => finish(), "eip155"));
    subscribe(modal.subscribeState((state) => {
      if (state.open) {
        opened = true;
        clearTimeout(closeTimer);
      } else if (opened) {
        // AppKit can close just before publishing the connected account.
        closeTimer = setTimeout(() => {
          if (account()) finish();
          else finish(Object.assign(new Error("WalletConnect request cancelled"), { code: 4001 }));
        }, 400);
      }
    }));
    if (!settled) void modal.open({ view: "Connect", namespace: "eip155" }).then(() => finish()).catch(finish);
  });
}
