import assert from "node:assert/strict";
import test from "node:test";
import { formatCountdown, msToNextClose, riskAtStop } from "../lib/top-strip.ts";

test("risk at stop per side, locked-in stops count as zero, missing stops are flagged", () => {
  const r = riskAtStop([
    { side: "short", size: 247, mark: 0.7615, stop: 0.8045, trail: null },
    { side: "short", size: -39.5, mark: 4.7233, stop: 4.937, trail: null },
    { side: "long", size: 1.85, mark: 99.12, stop: 95.6, trail: null },
    { side: "long", size: 2, mark: 100, stop: 105, trail: null },
    { side: "short", size: 10, mark: 5, stop: null, trail: 5.5 },
    { side: "short", size: 10, mark: 5, stop: null, trail: null },
  ], 2141.88);
  const short = 247 * (0.8045 - 0.7615) + 39.5 * (4.937 - 4.7233) + 10 * 0.5;
  const long = 1.85 * (99.12 - 95.6);
  assert.ok(Math.abs(r.shortUsd - short) < 1e-9);
  assert.ok(Math.abs(r.longUsd - long) < 1e-9);
  assert.ok(Math.abs(r.shortPct! - (short / 2141.88) * 100) < 1e-9);
  assert.equal(r.noStop, 1);
  assert.equal(riskAtStop([], null).longPct, null);
});

test("next 1h / 4h close and countdown text", () => {
  const now = Date.parse("2026-12-18T15:53:48Z");
  assert.equal(msToNextClose(now, 1), (6 * 60 + 12) * 1000);
  assert.equal(new Date(now + msToNextClose(now, 4)).toISOString(), "2026-12-18T16:00:00.000Z");
  assert.equal(new Date(Date.parse("2026-12-18T16:00:00Z") + msToNextClose(Date.parse("2026-12-18T16:00:00Z"), 4)).toISOString(), "2026-12-18T20:00:00.000Z");
  assert.equal(formatCountdown(61_000), "1:01");
  assert.equal(formatCountdown((3 * 3600 + 2 * 60 + 5) * 1000), "3:02:05");
  assert.equal(formatCountdown(-5), "0:00");
});
