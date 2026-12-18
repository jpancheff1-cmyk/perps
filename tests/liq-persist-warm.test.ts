// Restart with a saved snapshot: served at once from the volume, no network call, no waiting.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("a restart serves the saved snapshot at once", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "liq-warm-"));
  process.env.DATA_DIR = dir;
  const saved = { mark: 45_000, step: 250, rangePct: 10, above: null, below: null, topAbove: [], topBelow: [], totalAbove: 1, totalBelow: 2, positions: 3, btcPositions: 4, wallets: 600, updatedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(dir, "liq-clusters.json"), JSON.stringify(saved));
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    throw new Error("no network in this test");
  }) as typeof fetch;
  const { getLiqClusters } = await import("../lib/liq-clusters-server.ts");
  const started = Date.now();
  const got = getLiqClusters();
  assert.ok(Date.now() - started < 50, "answered without waiting");
  assert.equal(got?.totalBelow, 2);
  assert.equal(calls, 0, "a fresh snapshot does not trigger a rebuild");
});
