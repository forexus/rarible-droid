import { env } from "./env.server";
import type { TapeCard, TapePayload } from "./tape";

const GACHA = "https://gacha.collectorcrypt.com/api/getAllWinners?slug=rare";
const SALES = "https://api.rarible.org/v0.1/activities/search";
const ITEMS = "https://api.rarible.org/v0.1/items/";

type Json = Record<string, unknown>;

function asObj(value: unknown): Json {
  return value && typeof value === "object" ? (value as Json) : {};
}

function str(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

function trait(nft: Json, name: string): string {
  const attrs = asObj(asObj(nft.content).metadata).attributes;
  if (!Array.isArray(attrs)) return "";
  const hit = attrs.find((row) => asObj(row).trait_type === name);
  return str(asObj(hit).value);
}

function picture(nft: Json): string {
  const files = asObj(nft.content).files;
  if (Array.isArray(files)) {
    const front = files.find((file) => str(asObj(file).uri).includes("/front/")) ?? files[0];
    const url = str(asObj(front).cc_cdn) || str(asObj(front).cdn_uri) || str(asObj(front).uri);
    if (url.startsWith("http")) return url;
  }
  const image = str(asObj(asObj(nft.content).links).image);
  return image.startsWith("http") ? image : "";
}

function money(n: unknown): string {
  const value = Number(n);
  if (!Number.isFinite(value)) return "";
  if (value >= 100) return value.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (value >= 1) return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return value.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

async function gachaCards(): Promise<TapeCard[]> {
  const res = await fetch(GACHA, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`Gacha feed HTTP ${res.status}`);
  const body = asObj(await res.json());
  const rows = Array.isArray(body.data) ? body.data : [];
  const cards: TapeCard[] = [];
  for (const row of rows) {
    const item = asObj(row);
    if (str(item.memo_slug) !== "rare") continue;
    const nft = asObj(item.nft);
    const mint = str(item.nft_address);
    if (!mint) continue;
    const grade = [trait(nft, "Grading Company"), trait(nft, "The Grade")].filter(Boolean).join(" ");
    const set = trait(nft, "Set");
    const name = trait(nft, "Card Name") || str(asObj(asObj(nft.content).metadata).name) || "Pulled card";
    const insured = money(item.insuredValue);
    const at = Date.parse(str(item.created_at));
    cards.push({
      id: `gacha-${mint}-${str(item.created_at)}`,
      kind: "gacha",
      title: name,
      image: picture(nft),
      href: `https://rarible.com/gacha/items/${mint}`,
      at: Number.isFinite(at) ? at : Date.now(),
      detail: [grade || "Ungraded", set || "Set unknown"].join(" · "),
      meta: insured ? `$${insured}` : "Value pending",
      hint: "",
    });
  }
  return cards;
}

function party(value: unknown): { short: string; full: string } {
  const raw = str(value);
  const body = raw.includes(":") ? raw.split(":").slice(1).join(":") : raw;
  if (!body) return { short: "unknown", full: "unknown" };
  return body.length < 12 ? { short: body, full: body } : { short: `${body.slice(0, 4)}…${body.slice(-4)}`, full: body };
}

function itemId(nft: Json): string {
  const type = asObj(nft.type);
  const contract = str(type.contract);
  const tokenId = str(type.tokenId);
  if (!contract) return "";
  if (contract.startsWith("SOLANA:")) return tokenId && tokenId !== "0" ? `${contract}:${tokenId}` : contract;
  return tokenId ? `${contract}:${tokenId}` : contract;
}

function itemHref(id: string): string {
  const parts = id.split(":");
  const chain = (parts[0] ?? "").toLowerCase();
  const contract = parts[1] ?? "";
  const tokenId = parts.slice(2).join(":");
  if (chain === "solana") return contract ? `https://rarible.com/solana/items/${contract}` : "https://rarible.com";
  if (!chain || !contract || !tokenId) return "https://rarible.com";
  return `https://rarible.com/${chain}/items/${contract}:${tokenId}`;
}

function rwaHref(nftId: string): string {
  const mint = nftId.replace(/^SOLANA:/, "").split(":")[0] ?? "";
  return mint ? `https://rwa.rarible.com/marketplace/${mint}` : "https://rwa.rarible.com/marketplace";
}

async function rwaSales(): Promise<TapeCard[]> {
  const res = await fetch(RWA_ACTIVITY, {
    headers: {
      accept: "application/json",
      "user-agent": BROWSER["user-agent"],
      origin: "https://rwa.rarible.com",
      referer: "https://rwa.rarible.com/marketplace",
    },
  });
  if (!res.ok) throw new Error(`RWA sales HTTP ${res.status}`);
  const body = asObj(await res.json());
  const rows = Array.isArray(body.activities) ? body.activities : [];
  const seen = new Set<string>();
  const cards: TapeCard[] = [];
  for (const raw of rows) {
    const row = asObj(raw);
    const type = str(row.type);
    if (type !== "SELL" && type !== "BUY") continue;
    const tx = str(row.transactionHash);
    const key = tx || str(row.id);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const nft = asObj(row.nft);
    const id = str(nft.id);
    const price = asObj(row.price);
    const currency = asObj(price.currency);
    const amount = Number(price.amount);
    const rate = Number(currency.usdExchangeRate);
    const unit = str(currency.abbreviation).toUpperCase() || "USDC";
    const at = Date.parse(str(row.date));
    const seller = party(row.seller);
    const buyer = party(row.buyer);
    const usd = Number.isFinite(amount) && Number.isFinite(rate) ? money(amount * rate) : "";
    cards.push({
      id: `rwa-${key}`,
      kind: "sale",
      title: str(nft.name) || "RWA sale",
      image: httpImage(str(nft.image)),
      href: rwaHref(id),
      at: Number.isFinite(at) ? at : Date.now(),
      detail: [Number.isFinite(amount) ? `${money(amount)} ${unit}` : "", usd ? `$${usd}` : ""].filter(Boolean).join(" · ") || "Price pending",
      meta: `${seller.short} → ${buyer.short}`,
      hint: `${seller.full} → ${buyer.full}`,
    });
  }
  cards.sort((a, b) => b.at - a.at);
  return cards.slice(0, 12);
}

function httpImage(url: string): string {
  if (url.startsWith("ipfs://")) return `https://ipfs.io/ipfs/${url.slice("ipfs://".length).replace(/^ipfs\//, "")}`;
  return url.startsWith("http") ? url : "";
}

function symbol(payment: Json, nftContract: string): string {
  const type = str(asObj(payment.type)["@type"]);
  const chain = nftContract.split(":")[0] ?? "";
  if (type === "ETH" || type === "NATIVE") {
    if (chain === "POLYGON") return "POL";
    if (chain === "SOLANA") return "SOL";
    return "ETH";
  }
  if (type === "SOL") return "SOL";
  if (type === "ERC20" || type === "SPL") return "token";
  return type || "crypto";
}

async function rarible(url: string, key: string, body: unknown): Promise<Response> {
  const run = () =>
    fetch(url, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", "X-API-KEY": key },
      body: JSON.stringify(body),
    });
  let res = await run();
  for (let wait = 1500; res.status === 429 && wait <= 4500; wait += 1500) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    res = await run();
  }
  return res;
}

const BFF = "https://bff.rarible.com/api/market";
const RWA_COLLECTION = "SOLANA:CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac";
const RWA_ACTIVITY = `${BFF}/collections/${encodeURIComponent(RWA_COLLECTION)}/activity`;
let keyBlockedUntil = 0;

async function protocolSales(key: string): Promise<TapeCard[]> {
  if (!key || Date.now() < keyBlockedUntil) return [];
  const res = await fetch(SALES, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", "X-API-KEY": key },
    body: JSON.stringify({ size: 8, filter: { types: ["SELL"], sources: ["RARIBLE"] } }),
  });
  if (res.status === 429) {
    keyBlockedUntil = Date.now() + 6 * 60 * 60 * 1000;
    return [];
  }
  if (!res.ok) return [];
  const body = asObj(await res.json());
  const rows = Array.isArray(body.activities) ? body.activities : Array.isArray(body.items) ? body.items : [];
  const sales = rows.filter((row) => str(asObj(row)["@type"]) === "SELL" || str(asObj(row).type) === "SELL").slice(0, 8);
  if (!sales.length) return [];
  const ids = sales.map((row) => itemId(asObj(asObj(row).nft))).filter(Boolean);
  const meta = new Map<string, { title: string; image: string }>();
  if (ids.length) {
    try {
      const itemRes = await rarible(`${ITEMS}byIds`, key, { ids });
      if (itemRes.ok) {
        const bag = asObj(await itemRes.json());
        const items = Array.isArray(bag.items) ? bag.items : [];
        for (const raw of items) {
          const item = asObj(raw);
          const itemMeta = asObj(item.meta);
          const content = Array.isArray(itemMeta.content) ? itemMeta.content : [];
          const shot = content.find((file) => str(asObj(file)["@type"]).includes("IMAGE")) ?? content[0];
          meta.set(str(item.id), { title: str(itemMeta.name) || "Sale", image: httpImage(str(asObj(shot).url)) });
        }
      }
    } catch {
      /* sales still list without art */
    }
  }
  return sales.map((row) => {
    const sale = asObj(row);
    const id = itemId(asObj(sale.nft));
    const known = meta.get(id);
    const usd = money(sale.priceUsd ?? sale.amountUsd);
    const price = money(sale.price);
    const unit = symbol(asObj(sale.payment), str(asObj(asObj(sale.nft).type).contract));
    const at = Date.parse(str(sale.date));
    const seller = party(sale.seller);
    const buyer = party(sale.buyer);
    return {
      id: `sale-${str(sale.id) || id || str(sale.date)}`,
      kind: "sale" as const,
      title: known?.title || "Sale",
      image: known?.image || "",
      href: id ? itemHref(id) : "https://rarible.com",
      at: Number.isFinite(at) ? at : Date.now(),
      detail: [price ? `${price} ${unit}` : "", usd ? `$${usd}` : ""].filter(Boolean).join(" · ") || "Price pending",
      meta: `${seller.short} → ${buyer.short}`,
      hint: `${seller.full} → ${buyer.full}`,
    };
  });
}

function bffCard(row: Json): TapeCard | null {
  const type = str(row.type);
  if (type !== "SELL" && type !== "BUY") return null;
  const nft = asObj(row.nft);
  const id = str(nft.id);
  const price = asObj(row.price);
  const currency = asObj(price.currency);
  const amount = Number(price.amount);
  const rate = Number(currency.usdExchangeRate);
  const unit = str(currency.abbreviation).toUpperCase() || "ETH";
  const at = Date.parse(str(row.date));
  const seller = party(row.seller);
  const buyer = party(row.buyer);
  const usd = Number.isFinite(amount) && Number.isFinite(rate) ? money(amount * rate) : "";
  return {
    id: `sale-${str(row.id) || id || str(row.date)}`,
    kind: "sale",
    title: str(nft.name) || "Sale",
    image: httpImage(str(nft.image)),
    href: id ? itemHref(id) : "https://rarible.com",
    at: Number.isFinite(at) ? at : Date.now(),
    detail: [Number.isFinite(amount) ? `${money(amount)} ${unit}` : "", usd ? `$${usd}` : ""].filter(Boolean).join(" · ") || "Price pending",
    meta: `${seller.short} → ${buyer.short}`,
    hint: `${seller.full} → ${buyer.full}`,
  };
}

const BROWSER = {
  accept: "application/json",
  "content-type": "application/json",
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
  origin: "https://rarible.com",
  referer: "https://rarible.com/all",
};

async function bffSales(): Promise<TapeCard[]> {
  const board = await fetch(`${BFF}/collections/search`, {
    method: "POST",
    headers: BROWSER,
    body: JSON.stringify({ text: "", size: 8, blockchains: [], sort: "VOLUME_DESC" }),
  });
  if (!board.ok) throw new Error(`Sales feed HTTP ${board.status}`);
  const rows = await board.json();
  const ids = (Array.isArray(rows) ? rows : [])
    .map((row) => str(asObj(row).id))
    .filter(Boolean)
    .slice(0, 6);
  if (!ids.length) throw new Error("Sales feed returned no collections");
  const bags = await Promise.all(
    ids.map(async (id) => {
      try {
        const res = await fetch(`${BFF}/collections/${encodeURIComponent(id)}/activity`, { headers: BROWSER });
        if (!res.ok) return [];
        const body = asObj(await res.json());
        return Array.isArray(body.activities) ? body.activities : [];
      } catch {
        return [];
      }
    }),
  );
  const seen = new Set<string>();
  const cards: TapeCard[] = [];
  for (const row of bags.flat()) {
    const card = bffCard(asObj(row));
    if (!card || seen.has(card.id)) continue;
    seen.add(card.id);
    cards.push(card);
  }
  cards.sort((a, b) => b.at - a.at);
  if (!cards.length) throw new Error("Sales feed returned no sales");
  return cards.slice(0, 8);
}

async function saleCards(key: string): Promise<TapeCard[]> {
  const direct = await protocolSales(key);
  if (direct.length) return direct;
  return bffSales();
}

// One cache per key. With RARIBLE_API_KEY set on the server, a key sent from the browser is ignored,
// so nobody can skip the cache and burn the server's key (a single 429 pauses the feed for hours).
const tapeCache = new Map<string, { at: number; payload: TapePayload }>();
const tapeFlight = new Map<string, Promise<TapePayload>>();

export function loadFloorTape(clientKey: string): Promise<TapePayload> {
  const key = env("RARIBLE_API_KEY") ? "" : clientKey.trim().slice(0, 180);
  const slot = key ? `client:${key}` : "server";
  const cached = tapeCache.get(slot);
  if (cached && Date.now() - cached.at < 40_000) return Promise.resolve(cached.payload);
  const flying = tapeFlight.get(slot);
  if (flying) return flying;
  const run = fetchFloorTape(key)
    .then((payload) => {
      if (tapeCache.size > 8) tapeCache.clear();
      tapeCache.set(slot, { at: Date.now(), payload });
      return payload;
    })
    .finally(() => {
      tapeFlight.delete(slot);
    });
  tapeFlight.set(slot, run);
  return run;
}

function recentMix(pulled: TapeCard[], sold: TapeCard[], rwa: TapeCard[]): TapeCard[] {
  const now = Date.now();
  const within = (card: TapeCard, ms: number) => now - card.at <= ms;
  const recentRwa = rwa.filter((card) => within(card, 6 * 60 * 60 * 1000));
  const rwaShown = (recentRwa.length ? recentRwa : rwa).slice(0, 10);
  const kept = new Set(rwaShown.map((card) => card.id));
  const freshOthers = [...pulled, ...sold].filter((card) => !kept.has(card.id) && within(card, 90 * 60 * 1000));
  const others = (freshOthers.length ? freshOthers : [...pulled, ...sold].filter((card) => !kept.has(card.id))).sort((a, b) => b.at - a.at);
  const pool = [...rwaShown, ...others].sort((a, b) => b.at - a.at);
  const rwaIds = new Set(rwaShown.map((card) => card.id));
  const seen = new Set<string>();
  const rows: TapeCard[] = [];
  for (const card of pool) {
    if (seen.has(card.id)) continue;
    seen.add(card.id);
    rows.push(card);
  }
  while (rows.length > 16) {
    let drop = -1;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      if (!rwaIds.has(rows[i]!.id)) {
        drop = i;
        break;
      }
    }
    if (drop < 0) break;
    rows.splice(drop, 1);
  }
  return rows.slice(0, 16);
}

async function fetchFloorTape(clientKey: string): Promise<TapePayload> {
  // Server-only. Set RARIBLE_API_KEY in the site settings; a pasted admin key also works.
  const key = env("RARIBLE_API_KEY") || clientKey || "";
  const [gacha, sales, rwa] = await Promise.all([
    gachaCards().catch(() => null),
    key
      ? saleCards(key).catch((error: unknown) => {
          const message = error instanceof Error ? error.message : "error";
          return message === "key" ? "rejected" : (`error:${message}` as const);
        })
      : Promise.resolve("needs-key" as const),
    rwaSales().catch(() => [] as TapeCard[]),
  ]);
  if (!gacha && typeof sales !== "object" && rwa.length === 0) {
    return { cards: [], sales: "error", note: "The tape could not reach Collector Crypt or Rarible." };
  }
  const pulled = (gacha ?? []).sort((a, b) => b.at - a.at);
  const sold = (Array.isArray(sales) ? sales : []).sort((a, b) => b.at - a.at);
  const cards = recentMix(pulled, sold, rwa);
  const rwaNote = rwa.length ? " RWA marketplace sales are included." : "";
  if (sales === "needs-key") {
    return {
      cards,
      sales: rwa.length ? "live" : "needs-key",
      note: gacha ? `Gacha pulls are live.${rwaNote} Other marketplace sales need a free Rarible API key.` : "Gacha feed did not answer.",
    };
  }
  if (sales === "rejected") {
    return { cards, sales: rwa.length ? "live" : "error", note: `Gacha pulls are live.${rwaNote} Rarible rejected the sales key.` };
  }
  if (typeof sales === "string" && sales.startsWith("error")) {
    return {
      cards,
      sales: rwa.length ? "live" : "error",
      note: gacha ? (sales.includes("429") ? `Gacha pulls are live.${rwaNote} Other sales are refreshing.` : `Gacha pulls are live.${rwaNote} The other sales feed failed.`) : "Both feeds failed.",
    };
  }
  return { cards, sales: "live", note: `Live · gacha pulls and marketplace sales.${rwaNote}` };
}
