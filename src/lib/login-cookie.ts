import { createServerFn } from "@tanstack/react-start";

// The login from /verify lives in the page's own storage, and browsers empty that now and then. This
// keeps a second copy in a cookie the server sets, which lasts, so nobody has to run /verify again for it.
export type SavedLogin = { d: string; t: string; s: string };

export const LOGIN_DAYS = 30;     // the bot accepts a login this long (LOGIN_MAX_AGE in rarible_droid.py)
const LOGIN = "__Host-rd_login";  // the login itself: scripts on the page cannot read it
const MARK = "rd_login_at";       // when that login was made: tells the page that there is a copy, nothing more

export function parseLogin(raw: unknown): SavedLogin | null {
  const found = typeof raw === "string" ? /^(\d{15,22})\.(\d{9,11})\.([0-9a-f]{64})$/.exec(raw) : null;
  return found ? { d: found[1]!, t: found[2]!, s: found[3]! } : null;
}

/** Days the login still has, 0 when it is over. */
export function loginLeft(t: string, now = Date.now()): number {
  return Math.max(0, LOGIN_DAYS - (now / 1000 - Number(t)) / 86_400);
}

const loginCookie = createServerFn({ method: "POST" })
  .validator((input: unknown): { keep: SavedLogin | null; drop: boolean } => {
    const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    return { keep: parseLogin(raw.keep), drop: raw.drop === true };
  })
  .handler(async ({ data }): Promise<SavedLogin | null> => {
    const { getCookie, setCookie } = await import("@tanstack/react-start/server");
    const write = (value: string, mark: string, seconds: number) => {
      const base = { secure: true, sameSite: "lax", path: "/", maxAge: seconds } as const;
      setCookie(LOGIN, value, { ...base, httpOnly: true });
      setCookie(MARK, mark, base);
    };
    if (data.keep) {
      const left = Math.floor(loginLeft(data.keep.t) * 86_400);
      if (left > 0) write(`${data.keep.d}.${data.keep.t}.${data.keep.s}`, data.keep.t, left);
      return null;
    }
    const saved = parseLogin(getCookie(LOGIN));
    if (data.drop || !saved) {
      write("", "", 0);
      return null;
    }
    return saved;
  });

function mark(): string {
  return typeof document === "undefined" ? "" : (new RegExp(`(?:^|; )${MARK}=(\\d+)`).exec(document.cookie)?.[1] ?? "");
}

/** Saves the login once; later visits with the same login ask nothing. */
export async function keepLogin(login: SavedLogin): Promise<void> {
  if (mark() === login.t || loginLeft(login.t) <= 0) return;
  await loginCookie({ data: { keep: `${login.d}.${login.t}.${login.s}` } }).catch(() => null);
}

/** The saved login, when the page has lost its own. Visitors who never verified cost no request. */
export async function savedLogin(): Promise<SavedLogin | null> {
  return mark() ? loginCookie({ data: {} }).catch(() => null) : null;
}

/** Forgets a login the bot no longer accepts. */
export async function dropLogin(): Promise<void> {
  if (mark()) await loginCookie({ data: { drop: true } }).catch(() => null);
}
