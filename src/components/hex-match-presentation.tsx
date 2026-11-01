import { useEffect, useRef } from "react";

/** Mount once inside the existing Hex & Match page's Shell. */
export function HexMatchPresentation() {
  const anchor = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute("data-hex-match-page");
    const main = anchor.current?.closest("main");
    let shell: HTMLElement | null = main?.parentElement ?? null;
    while (shell && shell !== document.body && !shell.classList.contains("min-h-dvh")) shell = shell.parentElement;
    const hadClass = shell?.classList.contains("hex-match-shell");
    root.setAttribute("data-hex-match-page", "on");
    shell?.classList.add("hex-match-shell");
    return () => {
      if (previous === null) root.removeAttribute("data-hex-match-page");
      else root.setAttribute("data-hex-match-page", previous);
      if (!hadClass) shell?.classList.remove("hex-match-shell");
    };
  }, []);
  return <>
    <link rel="stylesheet" href="/games/hex-match/page-background.css?v=20261026" />
    <span ref={anchor} hidden aria-hidden="true" />
  </>;
}
