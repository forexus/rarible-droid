// Acceptance tests for the website findings in docs/security/FINDINGS.md (H1, H3, H4, M3, L3, L5).
// Offline only: global fetch is replaced before any module is loaded, so nothing can reach the
// live site, the bot, Rarible or a wallet company.
//
// Run: node --import ./scripts/security-review.hooks.mjs --test scripts/security-review.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import "./security-review.hooks.mjs";

const ROOT = new URL("..", import.meta.url).pathname;

// ---- offline guard: every fetch is answered here, and counted ---------------------------
const upstream = [];
globalThis.fetch = async (input) => {
  upstream.push(String(typeof input === "string" ? input : input.url));
  return new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } });
};

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

// ---- H1 ------------------------------------------------------------------------------------
// Verified fixed when: a test builds the link for every wallet, and the output never contains the
// signature or stamp values in any form, encoded or not.
test("H1 wallet links never carry the verify stamp or signature, in any encoding", async () => {
  const { walletTarget, walletBrowseLink } = await import("../src/lib/wallet-mobile.ts");
  const { WALLETS } = await import("../src/lib/wallet-connect.ts").catch(() => ({ WALLETS: [] }));
  const stamp = "1765432109";
  const signature = "9f2c7d1e5a8b3c6d0e4f7a1b2c5d8e0f3a6b9c2d5e8f1a4b7c0d3e6f9a2b5c8d";
  const forms = (v) => {
    const once = encodeURIComponent(v);
    return [v, once, encodeURIComponent(once), Buffer.from(v).toString("base64"), Buffer.from(v).toString("base64url")];
  };
  const secrets = [...forms(stamp), ...forms(signature)];
  const ids = new Set(["metamask", "metamask-sol", "phantom", "phantom-evm", "solflare", "backpack", "okx", "okx-sol", ...WALLETS.map((w) => w.id)]);
  let built = 0;
  for (const id of ids) {
    for (const back of [undefined, "profile"]) {
      const target = walletTarget("https://rarible-droid.grok.me", id, {
        discordId: "123456789012345678", name: "Collector", stamp, signature,
        handoff: "Hx3kQ9vT2mN8pL5rW7yZ1aB4cD6eF0gJ", back,
      });
      const link = walletBrowseLink(id, target);
      for (const out of [target, link].filter(Boolean)) {
        built++;
        for (const s of secrets) assert.ok(!out.includes(s), `${id}: link contains ${s.slice(0, 12)}…\n${out}`);
      }
    }
  }
  assert.ok(built >= 16, `built ${built} links`);
});

// ---- H3 ------------------------------------------------------------------------------------
// Verified fixed when: a test calls loadFloorTape("anything") twice quickly with the upstream
// fetch mocked, and the upstream is hit only once.
test("H3 a browser-sent key cannot skip the sales-feed cache", async () => {
  process.env.RARIBLE_API_KEY = "server-key-used-only-by-this-test";
  const { loadFloorTape } = await import("../src/lib/tape.server.ts");
  upstream.length = 0;
  await loadFloorTape("anything");
  const first = upstream.length;
  await loadFloorTape("anything");
  const second = upstream.length - first;
  console.log(`[H3] first call: ${first} upstream requests; second call: ${second}`);
  assert.ok(first > 0, "the mock never saw the first fetch");
  assert.equal(second, 0, `second call made ${second} more upstream requests`);
});

// ---- H4 ------------------------------------------------------------------------------------
// Verified fixed when: the tables are removed, or a test sends a request for another member's
// discord_id without that member's signature and it is refused.
test("H4 the unauthenticated website card tables (playTable) are removed", () => {
  for (const f of ["src/lib/pit.ts", "src/lib/pit.server.ts", "src/lib/pit-engine.server.ts"]) {
    assert.ok(!existsSync(join(ROOT, f)), `${f} still exists`);
  }
  const users = walk(join(ROOT, "src")).filter((f) => /\.(ts|tsx)$/.test(f) && /\bplayTable\b|pit-engine|from "\.\/pit"|lib\/pit"/.test(readFileSync(f, "utf8")));
  assert.deepEqual(users, [], `still referenced in: ${users.join(", ")}`);
});

// ---- M3 ------------------------------------------------------------------------------------
// Verified fixed when: a test sends a request with a fake cf-connecting-ip and the IP used is the
// real one, not the fake.
test("M3 a fake cf-connecting-ip is ignored", async () => {
  const { trustedClientIp } = await import("../src/lib/client-ip.ts");
  const real = "93.184.216.34";
  const fake = "1.2.3.4";
  for (const via of ["x-real-ip", "x-vercel-forwarded-for", "x-forwarded-for"]) {
    const headers = new Map([[via, real], ["cf-connecting-ip", fake]]);
    const used = trustedClientIp((name) => headers.get(name) ?? null);
    assert.equal(used, real, `with ${via}: used ${used}`);
  }
});

// ---- M2 ------------------------------------------------------------------------------------
// Verified fixed when: no `create policy` for anon on profiles, user_roles or raffle_tickets
// remains in any SQL file. Running schema.sql then security-hardening.sql, in either order,
// leaves anon unable to read profiles. (Runs the real files in PGlite, an in-process Postgres,
// with Supabase-style roles; no real database is touched.)
const sqlFiles = () => walk(ROOT).filter((f) => f.endsWith(".sql") && !f.includes("node_modules") && !f.includes("/.vercel/"));

test("M2 no anon read policy on profiles, user_roles or raffle_tickets in any SQL file", () => {
  const bad = [];
  for (const f of sqlFiles()) {
    const text = readFileSync(f, "utf8").replace(/--.*$/gm, "");
    for (const m of text.matchAll(/create\s+policy\s+\w+\s+on\s+(?:public\.)?(\w+)[^;]*?\bto\s+anon\b/gis)) {
      if (["profiles", "user_roles", "raffle_tickets"].includes(m[1].toLowerCase())) bad.push(`${f.slice(ROOT.length)}: ${m[0].replace(/\s+/g, " ")}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("M2 anon cannot read profiles after schema.sql and security-hardening.sql, in either order", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { pgcrypto } = await import("@electric-sql/pglite/contrib/pgcrypto");
  const file = (name) => readFileSync(join(ROOT, "deploy/supabase", name), "utf8");
  // An existing database runs one more file: hardening after schema, or schema re-run after hardening.
  for (const order of [["schema.sql", "security-hardening.sql"], ["schema.sql", "security-hardening.sql", "schema.sql"]]) {
    const db = new PGlite({ extensions: { pgcrypto } });
    await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
      grant usage on schema public to anon, authenticated, service_role;
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`);
    for (const name of order) await db.exec(file(name));
    await db.exec(`insert into profiles (discord_id, username, country, wallet_evm) values ('1', 'u', 'CO', '0xabc')`);
    await db.exec("set role anon");
    let rows = [];
    try {
      rows = (await db.query("select discord_id, wallet_evm, country from profiles")).rows;
    } catch {
      rows = [];   // permission denied also means "cannot read"
    }
    await db.close();
    assert.deepEqual(rows, [], `after ${order.join(" -> ")} anon read: ${JSON.stringify(rows)}`);
  }
});

// ---- L3 ------------------------------------------------------------------------------------
// Fix: delete finishDiscordLogin (no "Verified" line in FINDINGS).
test("L3 finishDiscordLogin is gone from the website", () => {
  const users = walk(join(ROOT, "src")).filter((f) => /\.(ts|tsx)$/.test(f) && readFileSync(f, "utf8").includes("finishDiscordLogin"));
  assert.deepEqual(users, [], `still in: ${users.join(", ")}`);
});

// ---- L5 ------------------------------------------------------------------------------------
// Fix: delete public/deploy.json and drop the import (no "Verified" line in FINDINGS).
test("L5 the bot address is not published under public/", () => {
  assert.ok(!existsSync(join(ROOT, "public/deploy.json")), "public/deploy.json still exists");
  const published = walk(join(ROOT, "public")).filter((f) => /\.(json|js|html|txt|webmanifest)$/.test(f) && /herokuapp\.com/.test(readFileSync(f, "utf8")));
  assert.deepEqual(published, [], `bot address in: ${published.join(", ")}`);
  // If a build exists, the files served to browsers must not contain it either.
  const leaked = walk(join(ROOT, ".vercel/output/static")).filter((f) => /\.(js|html|json|css)$/.test(f) && /herokuapp\.com/.test(readFileSync(f, "utf8")));
  assert.deepEqual(leaked, [], `bot address in built browser files: ${leaked.join(", ")}`);
});
