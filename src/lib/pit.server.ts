import { playTableState } from "./pit-engine.server";

export function askTable(body: Record<string, unknown>): Record<string, unknown> {
  try {
    return playTableState(body);
  } catch {
    return { ok: false, error: "The table stalled." };
  }
}
