type Verification = { discordId?: string; name?: string; stamp?: string; signature?: string; back?: "profile" };

export function isMobileBrowser(userAgent: string, touchPoints = 0): boolean {
  return /Android|iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && touchPoints > 1);
}

export function walletIcon(id: string): string {
  const brand = id === "phantom-evm" ? "phantom" : id.replace(/-sol$/, "");
  return `/wallets/${brand === "metamask" ? "metaMask" : brand}.svg`;
}

// Only copy the existing signed Discord verification, never the browser's full
// persisted state or service credentials. Fragments stay out of HTTP requests.
export function walletTarget(origin: string, wallet: string, verification: Verification = {}): string {
  const back = verification.back === "profile" ? "/profile" : "/onboarding";
  const url = new URL(back, origin);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Unsupported site URL");
  url.searchParams.set("wallet", wallet);
  if (/^\d{15,22}$/.test(verification.discordId ?? "") && verification.stamp && verification.signature) {
    url.pathname = "/verify";
    url.search = "";
    const hash = new URLSearchParams({
      d: verification.discordId!, u: verification.name || "collector",
      t: verification.stamp, s: verification.signature, wallet,
    });
    if (verification.back === "profile") hash.set("back", "profile");
    url.hash = hash.toString();
  }
  return url.href;
}

export function walletBrowseLink(id: string, target: string): string | null {
  const url = new URL(target);
  // Wallet apps cannot reach a development server on this computer.
  if (url.protocol !== "https:" || url.hostname === "localhost" || url.hostname === "127.0.0.1") return null;
  const encoded = encodeURIComponent(url.href);
  const ref = encodeURIComponent(url.origin);
  if (id === "metamask" || id === "metamask-sol") {
    // MetaMask expects a scheme-less dapp URL; retain its query and fragment.
    return `https://link.metamask.io/dapp/${url.href.slice("https://".length)}`;
  }
  if (id === "phantom" || id === "phantom-evm") return `https://phantom.com/ul/browse/${encoded}?ref=${ref}`;
  if (id === "solflare") return `https://solflare.com/ul/v1/browse/${encoded}?ref=${ref}`;
  if (id === "backpack") return `https://backpack.app/ul/v1/browse/${encoded}?ref=${ref}`;
  if (id === "okx" || id === "okx-sol") {
    const deep = `okx://wallet/dapp/url?dappUrl=${encodeURIComponent(url.href)}`;
    return `https://www.okx.com/download?deeplink=${encodeURIComponent(deep)}`;
  }
  return null;
}
