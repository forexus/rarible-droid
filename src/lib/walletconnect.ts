import { waitForWalletConnect } from "./walletconnect-session";
import { createClientOnlyFn } from "@tanstack/react-start";
import { proveEvm, type EthProvider } from "./wallet-connect";

let appKit: Promise<import("@reown/appkit").AppKit> | undefined;
let pending: Promise<string> | undefined;

function getAppKit() {
  if (!appKit) {
    appKit = (async () => {
      const [{ createAppKit }, { EthersAdapter }, { mainnet, base, polygon, arbitrum, ronin }] = await Promise.all([
        import("@reown/appkit"),
        import("@reown/appkit-adapter-ethers"),
        import("@reown/appkit/networks"),
      ]);
      return createAppKit({
        projectId: import.meta.env.VITE_WALLETCONNECT_PROJECT_ID || "f1a147aa13cb0491a9b4d7b0f788cc57",
        adapters: [new EthersAdapter()],
        networks: [mainnet, base, polygon, arbitrum, ronin],
        metadata: {
          name: "Rarible Droid",
          description: "Connect a public wallet address for Rarible Discord role checks.",
          url: window.location.origin,
          icons: [new URL("/rarible-mark.jpg", window.location.origin).href],
        },
        themeMode: "dark",
        themeVariables: { "--w3m-accent": "#fbf000", "--w3m-z-index": 1000 },
        enableInjected: false,
        enableEIP6963: false,
        enableCoinbase: false,
        features: { analytics: false, email: false, socials: [], swaps: false, onramp: false, send: false, receive: false, history: false },
      });
    })().catch((error) => { appKit = undefined; throw error; });
  }
  return appKit;
}

export const connectWithWalletConnect = createClientOnlyFn((discordId = ""): Promise<string> => {
  if (!pending) {
    pending = getAppKit()
      .then(async (modal) => {
        const address = await waitForWalletConnect(modal);
        const provider = modal.getProvider<EthProvider>("eip155");
        if (provider) await proveEvm(provider, address, discordId);
        return address;
      })
      .finally(() => { pending = undefined; });
  }
  return pending;
});
