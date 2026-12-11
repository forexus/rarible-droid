/**
 * The visitor's IP address, from headers a visitor cannot set.
 *
 * The host (Vercel) writes x-real-ip and x-vercel-forwarded-for itself.
 * cf-connecting-ip is believed only when the request really came through
 * Cloudflare, i.e. the address the host saw is a Cloudflare edge address.
 * Anything else a browser sends in these headers is ignored.
 */

// Published at https://www.cloudflare.com/ips/
const CLOUDFLARE = [
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
  "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
  "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
  "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32",
  "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
];

function v4(text: string): bigint | null {
  const parts = text.split(".");
  if (parts.length !== 4) return null;
  let out = 0n;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part) || Number(part) > 255) return null;
    out = (out << 8n) | BigInt(Number(part));
  }
  return out;
}

function v6(text: string): bigint | null {
  if (!/^[0-9a-fA-F:]+$/.test(text) || (text.match(/::/g) ?? []).length > 1) return null;
  const [head, tail] = text.includes("::") ? text.split("::") : [text, undefined];
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const fill = tail === undefined ? 0 : 8 - left.length - right.length;
  if (fill < 0) return null;
  const groups = [...left, ...Array(fill).fill("0"), ...right];
  if (groups.length !== 8) return null;
  let out = 0n;
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
    out = (out << 16n) | BigInt(parseInt(group, 16));
  }
  return out;
}

function parse(ip: string): { value: bigint; bits: number } | null {
  const text = ip.trim().replace(/^\[|\]$/g, "").split("%")[0] ?? "";
  const four = v4(text);
  if (four !== null) return { value: four, bits: 32 };
  const six = v6(text);
  return six === null ? null : { value: six, bits: 128 };
}

export function inCidr(ip: string, cidr: string): boolean {
  const [base, sizeText] = cidr.split("/");
  const addr = parse(ip);
  const net = parse(base ?? "");
  const size = Number(sizeText);
  if (!addr || !net || addr.bits !== net.bits || !Number.isInteger(size)) return false;
  const shift = BigInt(addr.bits - size);
  return addr.value >> shift === net.value >> shift;
}

export function isCloudflare(ip: string): boolean {
  return CLOUDFLARE.some((cidr) => inCidr(ip, cidr));
}

function first(value: string | null): string {
  const ip = (value ?? "").split(",")[0]?.trim() ?? "";
  return parse(ip) ? ip : "";
}

// The proxy pool that sits between Cloudflare and the app on rarible-droid.grok.me (seen in the
// IP log as 64.63.31.x). Override with TRUSTED_PROXY_CIDRS (comma separated) if the host changes it.
const FRONT_PROXIES = ["64.63.31.0/24"];

function frontProxies(): string[] {
  const extra = (typeof process !== "undefined" ? process.env.TRUSTED_PROXY_CIDRS ?? "" : "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return extra.length ? extra : FRONT_PROXIES;
}

/**
 * One address for the visitor, or "" when none can be found.
 *
 * On the normal address the request passes Cloudflare (which overwrites cf-connecting-ip with the
 * visitor's real address) and then the host's proxy pool. cf-connecting-ip is believed only when
 * the address the app saw is Cloudflare or that proxy pool. A request that reaches the app another
 * way could carry any cf-connecting-ip it likes, so there the address the app saw is used instead.
 */
export function trustedClientIp(header: (name: string) => string | null): string {
  const seen = first(header("x-real-ip")) || first(header("x-vercel-forwarded-for")) || first(header("x-forwarded-for"));
  const viaFront = !!seen && (isCloudflare(seen) || frontProxies().some((cidr) => inCidr(seen, cidr)));
  const visitor = first(header("cf-connecting-ip"));
  if (viaFront && visitor && !isCloudflare(visitor)) return visitor;
  if (seen && isCloudflare(seen)) return "";
  return seen;
}
