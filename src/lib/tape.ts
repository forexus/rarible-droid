import { createServerFn } from "@tanstack/react-start";

export type TapeCard = {
  id: string;
  kind: "gacha" | "sale";
  title: string;
  image: string;
  href: string;
  at: number;
  detail: string;
  meta: string;
  hint: string;
};

export type TapePayload = {
  cards: TapeCard[];
  sales: "live" | "needs-key" | "error";
  note: string;
};

export const loadTape = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const raw =
      input && typeof input === "object" && "raribleKey" in input && typeof (input as { raribleKey: unknown }).raribleKey === "string"
        ? (input as { raribleKey: string }).raribleKey.trim()
        : "";
    return { raribleKey: raw.slice(0, 180) };
  })
  .handler(async ({ data }): Promise<TapePayload> => {
    const { loadFloorTape } = await import("./tape.server");
    return loadFloorTape(data.raribleKey);
  });
