import { createServerFn } from "@tanstack/react-start";

export type DiscordProfile = {
  id: string;
  username: string;
  avatarUrl: string;
};

export const loadDiscordSetup = createServerFn({ method: "GET" }).handler(async () => {
  const { discordSetup } = await import("./discord.server");
  return discordSetup();
});

export const finishDiscordLogin = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    const text = (key: string, max: number) => (typeof row[key] === "string" ? row[key].trim().slice(0, max) : "");
    return {
      code: text("code", 200),
      redirectUri: text("redirectUri", 300),
      id: text("id", 22),
      username: text("username", 32),
      avatarUrl: text("avatarUrl", 300),
      t: text("t", 16),
      s: text("s", 80),
    };
  })
  .handler(async ({ data }): Promise<DiscordProfile> => {
    const { acceptSignedDiscord, exchangeDiscordCode } = await import("./discord.server");
    if (data.code) return exchangeDiscordCode(data.code, data.redirectUri);
    if (data.id) return acceptSignedDiscord(data);
    throw new Error("Discord did not return a login.");
  });
