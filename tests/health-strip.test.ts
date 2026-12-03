import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST as postBoard } from "../app/api/strategy-board/route.ts";
import { parseStrategyBoard } from "../lib/strategy-board.ts";
import { readStrategyBoard, resetStrategyBoardForTests } from "../lib/strategy-board-store.ts";
import { BOX_OFFLINE_MS, boxOffline, clockLevel, feedLevel, overallLevel, parseHealth, watcherLevel } from "../lib/strategy-health.ts";

const BOX_HEALTH = {
  generated_at: "2026-12-03T13:45:59Z",
  watcher: { alive: true, pid: 1665184, mode: "live", kill_switch: false, heartbeat_age_s: 0.9, last_tick: "2026-12-03T13:00:06Z", last_tick_late_s: 6.3, fast_tick_off: false, exec_alive: true, exec_heartbeat_age_s: 4.2 },
  feeds: [
    { key: "trend", close: "2026-12-03T12:00:00Z", printed: null, late_s: null, outcome: null, status: "none" },
    { key: "btc_catchup", close: "2026-12-03T13:00:00Z", printed: "2026-12-03T13:00:05Z", late_s: 6.0, outcome: "NOTHING_TO_SEND", status: "ok" },
    { key: "trend_off1", close: "2026-12-03T13:00:00Z", printed: "2026-12-03T13:00:06Z", late_s: 6.4, outcome: "NOTHING_TO_SEND", status: "ok" },
    { key: "bogus", close: "2026-12-03T13:00:00Z", status: "ok" },
  ],
  clock: { offset_s: 1.09, checked_at: "2026-12-03T13:45:59Z", rtt_s: 0.13 },
};
const NOW = Date.parse("2026-12-03T13:46:00Z");

test("box health parses, drops unknown strategies, and never rejects the strategy numbers", () => {
  const health = parseHealth(BOX_HEALTH);
  assert.ok(health);
  assert.equal(health.watcher?.alive, true);
  assert.equal(health.watcher?.mode, "live");
  assert.equal(health.watcher?.killSwitch, false);
  assert.equal(health.watcher?.heartbeatAgeS, 0.9);
  assert.equal(health.watcher?.lastTick, Date.parse("2026-12-03T13:00:06Z"));
  assert.equal(health.watcher?.lastTickLateS, 6.3);
  assert.equal(health.watcher?.execAlive, true);
  assert.deepEqual(health.feeds.map((feed) => feed.key), ["trend", "btc_catchup", "trend_off1"]);
  assert.equal(health.feeds[1].lateS, 6);
  assert.equal(health.feeds[1].status, "ok");
  assert.equal(health.clock?.offsetS, 1.09);
  assert.equal(parseHealth(null), null);
  assert.equal(parseHealth([]), null);
  assert.equal(parseHealth("x"), null);
  const weird = parseHealth({ watcher: { alive: "yes", heartbeat_age_s: "abc" }, feeds: [{ key: "trend", status: "weird", late_s: {} }], clock: { offset_s: "oops" } });
  assert.ok(weird);
  assert.equal(weird.watcher?.alive, null);
  assert.equal(weird.watcher?.heartbeatAgeS, null);
  assert.equal(weird.feeds[0].status, "none");
  assert.equal(weird.feeds[0].lateS, null);
  assert.equal(weird.clock?.offsetS, null);
  const body = { strategies: [{ key: "bb_fade", open: 0 }], health: { watcher: 7, feeds: "nope" } };
  const parsed = parseStrategyBoard(body);
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.board.strategies.length, 1);
  const without = parseStrategyBoard({ strategies: [] });
  assert.equal(without.ok, true);
  if (without.ok) assert.equal(without.board.health, null);
});

test("levels: watcher, kill switch, clock, feed lateness, and the overall badge", () => {
  const health = parseHealth(BOX_HEALTH)!;
  const recv = NOW - 20_000;
  assert.deepEqual(watcherLevel(health.watcher), { tone: "ok", label: "LIVE" });
  assert.deepEqual(watcherLevel({ ...health.watcher!, killSwitch: true }), { tone: "bad", label: "KILL SWITCH" });
  assert.deepEqual(watcherLevel({ ...health.watcher!, alive: false }), { tone: "bad", label: "STOPPED" });
  assert.deepEqual(watcherLevel({ ...health.watcher!, mode: "shadow" }), { tone: "warn", label: "SHADOW" });
  assert.deepEqual(watcherLevel(null), { tone: "idle", label: "—" });
  assert.deepEqual(clockLevel(0.4), { tone: "ok", label: "+0.4s" });
  assert.deepEqual(clockLevel(1.09), { tone: "warn", label: "+1.1s" });
  assert.deepEqual(clockLevel(-2.5), { tone: "bad", label: "−2.5s" });
  assert.deepEqual(clockLevel(null), { tone: "idle", label: "—" });
  const f = (status: string, lateS: number | null) => feedLevel({ key: "trend", close: null, printed: null, lateS, outcome: null, status: status as never });
  assert.deepEqual(f("ok", 6.4), { tone: "ok", label: "+6s" });
  assert.deepEqual(f("ok", 60), { tone: "ok", label: "+60s" });
  assert.deepEqual(f("late", 75.2), { tone: "bad", label: "+75s" });
  assert.deepEqual(f("missed", null), { tone: "bad", label: "missed" });
  assert.deepEqual(f("failed", null), { tone: "bad", label: "failed" });
  assert.deepEqual(f("pending", null), { tone: "warn", label: "waiting" });
  assert.deepEqual(f("none", null), { tone: "idle", label: "—" });
  // clock 1.09s is a warning, everything else fine -> WATCH
  assert.deepEqual(overallLevel(health, recv, NOW), { tone: "warn", label: "WATCH" });
  const calm = { ...health, clock: { offsetS: 0.3, checkedAt: null } };
  assert.deepEqual(overallLevel(calm, recv, NOW), { tone: "ok", label: "ALL OK" });
  const late = { ...calm, feeds: [{ ...calm.feeds[1], status: "late" as const, lateS: 90 }] };
  assert.deepEqual(overallLevel(late, recv, NOW), { tone: "bad", label: "ATTENTION" });
  const slowHb = { ...calm, watcher: { ...calm.watcher!, heartbeatAgeS: 40 } };
  assert.equal(overallLevel(slowHb, recv, NOW).tone, "bad");
  const execDown = { ...calm, watcher: { ...calm.watcher!, execAlive: false } };
  assert.equal(overallLevel(execDown, recv, NOW).tone, "bad");
});

test("no post for more than 3 minutes (or never) is BOX OFFLINE", () => {
  const health = parseHealth(BOX_HEALTH)!;
  assert.equal(BOX_OFFLINE_MS, 180_000);
  assert.equal(boxOffline(NOW - 179_000, NOW), false);
  assert.equal(boxOffline(NOW - 181_000, NOW), true);
  assert.equal(boxOffline(null, NOW), true);
  assert.deepEqual(overallLevel(health, NOW - 200_000, NOW), { tone: "bad", label: "BOX OFFLINE" });
  assert.deepEqual(overallLevel(health, null, NOW), { tone: "bad", label: "BOX OFFLINE" });
  assert.deepEqual(overallLevel(null, NOW - 5_000, NOW), { tone: "idle", label: "NO DATA" });
});

test("the strategy-board POST stores health and the desk's receive time, and old posts still work", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-health-"));
  const previous = { DATA_DIR: process.env.DATA_DIR, INGEST_TOKEN: process.env.INGEST_TOKEN };
  process.env.DATA_DIR = dir;
  process.env.INGEST_TOKEN = "ingest-secret-token";
  resetStrategyBoardForTests();
  const post = (body: unknown) =>
    postBoard(new NextRequest("http://127.0.0.1/api/strategy-board", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer ingest-secret-token" }, body: JSON.stringify(body) }));
  try {
    const before = Date.now();
    const res = await post({ generated_at: "2026-12-03T13:45:59Z", strategies: [{ key: "bb_fade", open: 0, closes_today: 1, win_rate: 1, pnl_today: 10.8885, pnl_all: 10.8885 }], health: BOX_HEALTH });
    assert.equal(res.status, 200);
    resetStrategyBoardForTests();
    const view = readStrategyBoard();
    assert.equal(view.health?.watcher?.mode, "live");
    assert.equal(view.health?.feeds.length, 3);
    assert.ok(view.receivedAt != null && view.receivedAt >= before && view.receivedAt <= Date.now());
    assert.equal(view.rows.find((row) => row.id === "bb_fade")?.pnlToday, 10.8885);
    // a post without health (older box script) clears it and still stores the numbers
    const old = await post({ generated_at: "2026-12-03T13:46:59Z", strategies: [{ key: "bb_fade", open: 0, closes_today: 1, win_rate: 1, pnl_today: 11, pnl_all: 11 }] });
    assert.equal(old.status, 200);
    resetStrategyBoardForTests();
    const next = readStrategyBoard();
    assert.equal(next.health, null);
    assert.equal(next.rows.find((row) => row.id === "bb_fade")?.pnlToday, 11);
    assert.ok(next.receivedAt != null);
    // a store with nothing posted has no receive time -> BOX OFFLINE
    fs.rmSync(path.join(dir, "strategy-board.json"));
    resetStrategyBoardForTests();
    assert.equal(readStrategyBoard().receivedAt, null);
    assert.equal(readStrategyBoard().health, null);
  } finally {
    if (previous.DATA_DIR == null) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous.DATA_DIR;
    if (previous.INGEST_TOKEN == null) delete process.env.INGEST_TOKEN;
    else process.env.INGEST_TOKEN = previous.INGEST_TOKEN;
    resetStrategyBoardForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the strip sits beside the strategy table and the page stays fixed", () => {
  const desk = fs.readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /<HealthStrip health=\{state\.strategyBoard\?\.health \?\? null\} receivedAt=\{state\.strategyBoard\?\.receivedAt \?\? null\} now=\{state\.serverTime\}/);
  assert.match(desk, /<StrategyRows rows=\{state\?\.strategyBoard\?\.rows\}/);
  const view = fs.readFileSync(new URL("../components/health-strip.tsx", import.meta.url), "utf8");
  for (const label of ["System health", "Instant watcher", "Last tick", "Clock vs Kraken", "Box post", "Feed", "Close", "Printed", "Late", "data-feed={strategy.id}", "data-health-badge"]) {
    assert.equal(view.includes(label), true, label);
  }
  assert.equal(view.includes("overflow-y"), false);
  const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.g-trace \{ grid-area: 4 \/ 2 \/ 5 \/ 5; min-height: 0; overflow: hidden; \}/);
});
