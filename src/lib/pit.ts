import { createServerFn } from "@tanstack/react-start";

export const playTable = createServerFn({ method: "POST" })
  .validator((input: unknown): { json: string } => {
    const raw = input && typeof input === "object" ? (input as { json?: unknown }).json : "";
    if (typeof raw !== "string" || raw.length > 8000) throw new Error("Bad table request.");
    return { json: raw };
  })
  .handler(async ({ data }): Promise<{ json: string }> => {
    const { askTable } = await import("./pit.server");
    const body = JSON.parse(data.json) as Record<string, unknown>;
    return { json: JSON.stringify(askTable(body)) };
  });
