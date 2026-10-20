import { useEffect } from "react";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";

const FALLBACK_MESSAGE = "An unexpected error occurred. Try reloading the page.";
const CHUNK_RELOAD = "rd-chunk-retry";
const CHUNK_RELOAD_AT = "rd-chunk-retry-at";
const OLD_CHUNK_RELOAD = "rarible-chunk-reload";
const CHUNK_BUST = "rd-chunk-bust";

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return FALLBACK_MESSAGE;
}

function moduleUrls(message: string): string[] {
  if (!/dynamically imported module|module script failed|ChunkLoadError/i.test(message)) return [];
  return [...message.matchAll(/https?:\/\/[^\s)'"]+/g)].map((match) => match[0]);
}

function clearRouterReloadKeys() {
  const drop: string[] = [];
  for (let i = 0; i < sessionStorage.length; i++) {
    const key = sessionStorage.key(i) || "";
    if (key.startsWith("tanstack_router_reload")) drop.push(key);
  }
  drop.forEach((key) => sessionStorage.removeItem(key));
}

async function clearStuckApp() {
  try {
    const regs = await navigator.serviceWorker?.getRegistrations();
    await Promise.all((regs ?? []).map((reg) => reg.unregister()));
  } catch {
    /* no service worker */
  }
  try {
    const keys = await window.caches?.keys();
    await Promise.all((keys ?? []).map((key) => caches.delete(key)));
  } catch {
    /* no cache storage */
  }
}

async function refreshModules(urls: string[]) {
  await clearStuckApp();
  await Promise.all(
    urls.map((url) => fetch(url, { cache: "reload", credentials: "same-origin" }).catch(() => undefined)),
  );
}

export function AppErrorComponent({ error }: ErrorComponentProps) {
  const message = errorMessage(error);
  const urls = moduleUrls(message);

  useEffect(() => {
    const found = moduleUrls(message);
    if (found.length === 0) return;
    const stamp = found.join("|");
    try {
      if (sessionStorage.getItem(CHUNK_BUST) === stamp) return;
      sessionStorage.setItem(CHUNK_BUST, stamp);
    } catch {
      return;
    }
    void refreshModules(found).finally(() => window.location.reload());
  }, [message]);

  return (
    <main
      className={
        "flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center " +
        "bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50"
      }
    >
      <span className="text-red-500" aria-hidden="true">
        <TriangleAlert className="size-10" strokeWidth={2} />
      </span>
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="max-w-md text-sm break-words text-zinc-500 dark:text-zinc-400">{message}</p>
      <button
        type="button"
        className="mt-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900"
        onClick={() => {
          try {
            sessionStorage.removeItem(CHUNK_RELOAD);
            sessionStorage.removeItem(CHUNK_RELOAD_AT);
            sessionStorage.removeItem(OLD_CHUNK_RELOAD);
            sessionStorage.removeItem(CHUNK_BUST);
            clearRouterReloadKeys();
          } catch {
            /* private mode */
          }
          void refreshModules(urls).finally(() => window.location.reload());
        }}
      >
        Reload
      </button>
    </main>
  );
}