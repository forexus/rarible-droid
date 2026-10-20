import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { AppErrorComponent } from "@/lib/error-component";
import { Toaster } from "sonner";
import appCss from "../styles.css?url";

const APP_NAME = "Rarible Droid";

function publicAppHost(hostHeader: string | undefined): string {
  const host = String(hostHeader ?? "")
    .split(",")[0]
    .trim()
    .split(":")[0]
    .toLowerCase();
  if (!host || !/^[a-z0-9.-]+$/.test(host) || !host.includes(".")) return "";
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return "";
  if (host === "vercel.app" || host.endsWith(".vercel.app") || host === "vercel.com" || host.endsWith(".vercel.com")) return "";
  return host;
}

function shareHost(): string {
  const fromEnv = publicAppHost(import.meta.env.VITE_PUBLIC_HOSTNAME as string | undefined);
  if (fromEnv) return fromEnv;
  const fromRequest = publicAppHost(readRequestHost());
  if (fromRequest) return fromRequest;
  if (typeof window === "undefined") return "";
  return publicAppHost(window.location.host);
}

function readRequestHost(): string {
  try {
    const storage = (globalThis as Record<symbol, { getStore?: () => { h3Event?: { req?: { headers?: { get?: (name: string) => string | null } } } } } | undefined>)[
      Symbol.for("tanstack-start:event-storage")
    ];
    const headers = storage?.getStore?.()?.h3Event?.req?.headers;
    if (!headers?.get) return "";
    return headers.get("x-forwarded-host") || headers.get("host") || "";
  } catch {
    return "";
  }
}

// A reload while route scripts are still loading aborts them, and the browser
// reports that as "Failed to fetch dynamically imported module". Drop a stale
// service worker and cache, but do not reload from here.
const RECOVER_STUCK_BUILD = `(function(){try{var b="8";var k="rd-purge-"+b;if(sessionStorage.getItem(k)==="done")return;sessionStorage.setItem(k,"done");var jobs=[];if(navigator.serviceWorker)jobs.push(navigator.serviceWorker.getRegistrations().then(function(rs){return Promise.all((rs||[]).map(function(r){return r.unregister()}))}));if(window.caches)jobs.push(caches.keys().then(function(keys){return Promise.all((keys||[]).map(function(key){return caches.delete(key)}))}));Promise.all(jobs).catch(function(){})}catch(e){}})();`;

export const Route = createRootRoute({
  errorComponent: AppErrorComponent,
  notFoundComponent: () => (
    <main className="grid min-h-screen place-items-center bg-ink px-6 text-center text-paper">
      <p className="font-wordmark text-2xl">That page is not on the floor.</p>
    </main>
  ),
  head: () => {
    const host = shareHost();
    const xBanner = host ? `https://${host}/x-banner.jpg` : "";
    return {
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: APP_NAME },
      {
        name: "description",
        content:
          "Rarible Droid — roles, points, raffles, and floor games for the Rarible Discord.",
      },
      { name: "theme-color", content: "#fbf000" },
      ...(xBanner ? [{ property: "x:game:image", content: xBanner }] : []),
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/__grok/icon-180.png" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Outfit:wght@400;500;600;700&family=Syne:wght@600;700;800&display=swap",
      },
    ],
    };
  },
  component: () => (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: RECOVER_STUCK_BUILD }} />
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <AuthProvider>
          <Outlet />
        </AuthProvider>
        <Toaster
          theme="dark"
          position="top-center"
          toastOptions={{
            style: {
              background: "#111111",
              color: "#ffffff",
              border: "1px solid #2c2c2c",
            },
          }}
        />
        <Scripts />
      </body>
    </html>
  ),
});
