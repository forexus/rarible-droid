import { useEffect, useRef } from "react";
import { walletHandoffCode } from "./floor-api";
import { useFloor } from "./store";

/**
 * Keeps a fresh one-time wallet-app code on hand. Opening a wallet app has to happen inside the
 * tap (iOS blocks it after an await), so the code is fetched ahead of time and renewed before it
 * expires. Returns a function that hands out the current code and fetches the next one.
 */
export function useWalletHandoff(): () => string {
  const code = useRef("");
  const linked = useFloor((s) => s.discordLinked && !!s.verifyS);
  useEffect(() => {
    if (!linked) return;
    let alive = true;
    const fetchCode = () => void walletHandoffCode().then((next) => { if (alive && next) code.current = next; });
    fetchCode();
    const timer = window.setInterval(fetchCode, 8 * 60 * 1000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [linked]);
  return () => {
    const current = code.current;
    void walletHandoffCode().then((next) => { if (next) code.current = next; });   // each code works once
    return current;
  };
}
