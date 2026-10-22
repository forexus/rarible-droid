/** One hundred Rarible Points lock one raffle ticket. */
export const TICKET_COST = 100;

/** Used when a raffle was opened before each draw had its own cap. */
export const MAX_TICKETS = 20;

export function raffleRoleIds(raffle: { roleId?: string; roleIds?: string[] }): string[] {
  const listed = Array.isArray(raffle.roleIds) ? raffle.roleIds.map((id) => id.trim()).filter(Boolean) : [];
  if (listed.length) return [...new Set(listed)];
  return raffle.roleId ? [raffle.roleId] : [];
}

export function raffleCap(raffle: { maxTickets?: number }): number {
  const n = Math.trunc(Number(raffle.maxTickets));
  if (!Number.isFinite(n) || n < 1) return MAX_TICKETS;
  return Math.min(100, n);
}

/** Two independent draws: shuffle, then an index into the shuffled order. */

function randBelow(n: number): number {
  if (n <= 1) return 0;
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / n) * n;
  let x = 0;
  do {
    crypto.getRandomValues(buf);
    x = buf[0]!;
  } while (x >= limit);
  return x % n;
}

export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function drawTickets(tickets: number[]): Promise<{
  order: number[];
  index: number;
  winningTicket: number;
  hash: string;
  sample: number[];
}> {
  const order = tickets.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = randBelow(i + 1);
    const tmp = order[i]!;
    order[i] = order[j]!;
    order[j] = tmp;
  }
  const index = randBelow(order.length);
  const winningTicket = order[index]!;
  const hash = await sha256Hex(order.join(","));
  const start = Math.max(0, index - 3);
  const sample = order.slice(start, start + 7);
  return { order, index, winningTicket, hash, sample };
}
