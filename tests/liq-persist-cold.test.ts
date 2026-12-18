// First start ever: null at once, the rebuild runs in the background and is saved; a later leaderboard
// failure falls back to the saved account list.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const A = `0x${"1".repeat(40)}`;
const B = `0x${"2".repeat(40)}`;

test("cold start: answers null at once, builds in the background, saves snapshot and accounts", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "liq-cold-"));
  process.env.DATA_DIR = dir;
  const seen: string[] = [];
  globalThis.fetch = (async (url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) : null;
    seen.push(body?.type ?? "leaderboard");
    const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
    if (String(url).includes("leaderboard")) return json({ leaderboardRows: [{ ethAddress: A, accountValue: "5000000" }, { ethAddress: B, accountValue: "900000" }] });
    if (body.type === "allMids") return json({ BTC: "45000" });
    if (body.user === A) return json({ assetPositions: [{ position: { coin: "BTC", szi: "-2", liquidationPx: "46100", positionValue: "90000" } }] });
    return json({ assetPositions: [{ position: { coin: "BTC", szi: "3", liquidationPx: "43050", positionValue: "135000" } }] });
  }) as typeof fetch;
  const { getLiqClusters } = await import("../lib/liq-clusters-server.ts");
  const started = Date.now();
  assert.equal(getLiqClusters(), null);
  assert.ok(Date.now() - started < 50, "answered without waiting");
  const file = path.join(dir, "liq-clusters.json");
  for (let i = 0; i < 60 && !fs.existsSync(file); i += 1) await new Promise((r) => setTimeout(r, 100));
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(saved.above.usd, 90000);
  assert.equal(saved.below.usd, 135000);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "liq-wallets.json"), "utf8")).list, [A, B]);
  assert.equal(getLiqClusters()?.below?.usd, 135000);
  assert.ok(seen.includes("leaderboard") && seen.filter((t) => t === "clearinghouseState").length === 2);
});
