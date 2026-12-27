import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { walletBrowseLink, walletTarget, walletIcon, isMobileBrowser } from "../src/lib/wallet-mobile.ts";

globalThis.window = new EventTarget();
const { WALLETS, evmProvider, connectWallet, discoverWallets, hasWalletProvider } = await import("../src/lib/wallet-connect.ts");
const option = id => WALLETS.find(w => w.id === id);
const evm = "0x1234567890123456789012345678901234567890";
const sol = "11111111111111111111111111111111";

test("mobile handoffs carry a one-time code, never the 7-day login, and keep the chosen chain", () => {
  const handoff = "Xy7_one-time-code-abcdefghij";
  const target = walletTarget("https://droid.example", "phantom-evm", {
    discordId: "123456789012345678", handoff,
  });
  const url = new URL(target);
  assert.equal(url.pathname, "/verify");
  assert.equal(url.search, "");
  const fragment = new URLSearchParams(url.hash.slice(1));
  assert.equal(fragment.get("h"), handoff);
  assert.equal(fragment.get("wallet"), "phantom-evm");
  for (const key of ["d", "t", "s", "u"]) assert.equal(fragment.has(key), false, `link carries ${key}`);
  assert.equal(target.includes("123456789012345678"), false, "link carries the Discord ID");
  const profile = new URL(walletTarget("https://droid.example", "solflare", { discordId: "123456789012345678", handoff, back: "profile" }));
  assert.equal(new URLSearchParams(profile.hash.slice(1)).get("back"), "profile");
  // A malformed code falls back to the plain page instead of a half-signed link.
  assert.equal(walletTarget("https://droid.example", "phantom", { discordId: "123456789012345678", handoff: "x" }),
    "https://droid.example/onboarding?wallet=phantom");
  for (const [id, prefix] of [["phantom", "https://phantom.com/ul/browse/"], ["solflare", "https://solflare.com/ul/v1/browse/"], ["backpack", "https://backpack.app/ul/v1/browse/"]]) {
    const link = new URL(walletBrowseLink(id, target));
    assert.equal(decodeURIComponent(link.href.slice(prefix.length).split("?ref=")[0]), target);
    assert.equal(link.searchParams.get("ref"), url.origin);
    assert.equal(link.hash, "");
  }
  const mm = walletBrowseLink("metamask", target);
  assert.equal(mm, `https://link.metamask.io/dapp/${target.slice(8)}`);
  // without a code there is no login to hand over: the wallet browser lands on onboarding
  assert.equal(new URL(walletTarget("https://droid.example", "phantom", { discordId: "123456789012345678" })).pathname, "/onboarding");
});

test("unsigned handoffs do not manufacture Discord verification; non-public URLs do not launch apps", () => {
  assert.equal(walletTarget("https://droid.example", "phantom"), "https://droid.example/onboarding?wallet=phantom");
  assert.equal(walletBrowseLink("rainbow", "https://droid.example/onboarding"), null);
  assert.equal(walletBrowseLink("phantom", "http://localhost:8080/onboarding"), null);
  assert.equal(walletBrowseLink("phantom", "https://127.0.0.1/onboarding"), null);
  assert.equal(isMobileBrowser("Mozilla Macintosh", 5), true);
  assert.equal(isMobileBrowser("Mozilla Windows NT", 0), false);
});

test("every displayed wallet has a local logo", () => {
  for (const wallet of WALLETS) assert.ok(existsSync(new URL(`../public${walletIcon(wallet.id)}`, import.meta.url)), wallet.id);
});

test("wallet choices never silently fall back to another wallet", async () => {
  window.ethereum = { isMetaMask: true, request: async () => [evm] };
  for (const id of ["rainbow", "rabby", "coinbase", "phantom-evm", "zerion", "ronin", "okx"]) {
    assert.equal(evmProvider(id), undefined, id);
    await assert.rejects(connectWallet(option(id)), /missing/, id);
  }
  assert.equal(await connectWallet(option("metamask")), evm);
  window.okxwallet = { request: async () => [evm], solana: { connect: async () => ({ publicKey: { toString: () => sol } }) } };
  assert.equal(await connectWallet(option("okx")), evm);
  assert.equal(await connectWallet(option("okx-sol")), sol);
  delete window.okxwallet;
  window.ethereum = { isMetaMask: true, isRabby: true, request: async () => [evm] };
  assert.equal(evmProvider("metamask"), undefined);
  assert.equal(await connectWallet(option("rabby")), evm);
  delete window.ethereum;
});

test("EIP-6963 discovery selects the requested provider among multiple extensions", async () => {
  const provider = { request: async () => [evm] };
  window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info: { rdns: "me.rainbow", name: "Rainbow" }, provider } }));
  assert.equal(evmProvider("rainbow"), provider);
  assert.equal(await connectWallet(option("rainbow")), evm);
});

test("Wallet Standard app-ready includes the registration API and supports unregister", async () => {
  let unregister;
  const wallet = { name: "MetaMask", chains: ["solana:mainnet"], features: { "standard:connect": { connect: async () => ({ accounts: [{ address: sol, chains: ["solana:mainnet"] }] }) } } };
  const listener = event => { unregister = event.detail.register(wallet); };
  window.addEventListener("wallet-standard:app-ready", listener);
  discoverWallets();
  assert.equal(hasWalletProvider(option("metamask-sol")), true);
  assert.equal(await connectWallet(option("metamask-sol")), sol);
  window.removeEventListener("wallet-standard:app-ready", listener);
  unregister();
  assert.equal(hasWalletProvider(option("metamask-sol")), false);
});

test("empty accounts, rejection, and pending requests are propagated without a fake connection", async () => {
  window.phantom = { ethereum: { request: async () => [] } };
  await assert.rejects(connectWallet(option("phantom-evm")), /no account/);
  for (const code of [4001, -32002]) {
    window.phantom.ethereum.request = async () => { throw Object.assign(new Error("wallet request"), { code }); };
    await assert.rejects(connectWallet(option("phantom-evm")), error => error.code === code);
  }
  delete window.phantom;
});
