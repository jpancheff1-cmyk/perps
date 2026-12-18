import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST as postBoard } from "../app/api/strategy-board/route.ts";
import { parseStrategyBoard, STRATEGIES } from "../lib/strategy-board.ts";
import { readStrategyBoard, resetStrategyBoardForTests } from "../lib/strategy-board-store.ts";
import { BOX_OFFLINE_MS, boxOffline, clockLevel, FEED_GRID, feedLevel, lastPastClose, overallLevel, parseHealth, watcherLevel } from "../lib/strategy-health.ts";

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
  assert.deepEqual(watcherLevel(health.watcher), { tone: "ok", label: "Live" });
  assert.deepEqual(watcherLevel({ ...health.watcher!, killSwitch: true }), { tone: "bad", label: "Kill switch on" });
  assert.deepEqual(watcherLevel({ ...health.watcher!, alive: false }), { tone: "bad", label: "Stopped" });
  assert.deepEqual(watcherLevel({ ...health.watcher!, mode: "shadow" }), { tone: "warn", label: "shadow" });
  assert.deepEqual(watcherLevel(null), { tone: "idle", label: "—" });
  // a clock under 2s is OK, not a warning (the live strip was yellow WATCH at +1.2s)
  assert.deepEqual(clockLevel(0.4), { tone: "ok", label: "+0.4s vs Kraken (OK <2s)" });
  assert.deepEqual(clockLevel(1.09), { tone: "ok", label: "+1.1s vs Kraken (OK <2s)" });
  assert.deepEqual(clockLevel(1.2), { tone: "ok", label: "+1.2s vs Kraken (OK <2s)" });
  assert.deepEqual(clockLevel(-2.5), { tone: "bad", label: "−2.5s vs Kraken (over 2s)" });
  assert.deepEqual(clockLevel(null), { tone: "idle", label: "—" });
  const f = (status: string, lateS: number | null) => feedLevel({ key: "trend", close: null, printed: null, lateS, outcome: null, status: status as never });
  assert.deepEqual(f("ok", 6.4), { tone: "ok", label: "+6s" });
  assert.deepEqual(f("ok", 10), { tone: "ok", label: "+10s" });
  assert.deepEqual(f("ok", 11), { tone: "warn", label: "+11s" });
  assert.deepEqual(f("ok", 60), { tone: "warn", label: "+60s" });
  assert.deepEqual(f("late", 75.2), { tone: "bad", label: "+75s" });
  assert.deepEqual(f("missed", null), { tone: "bad", label: "missed" });
  assert.deepEqual(f("failed", null), { tone: "bad", label: "failed" });
  assert.deepEqual(f("pending", null), { tone: "idle", label: "waiting" });
  assert.deepEqual(f("none", null), { tone: "idle", label: "— not logged yet" });
  // clock +1.09s and delays of 6s are fine -> ALL OK (no yellow WATCH)
  assert.deepEqual(overallLevel(health, recv, NOW), { tone: "ok", label: "ALL OK" });
  const amber = { ...health, feeds: [{ ...health.feeds[1], status: "ok" as const, lateS: 45 }] };
  assert.deepEqual(overallLevel(amber, recv, NOW), { tone: "ok", label: "ALL OK" });
  const late = { ...health, feeds: [{ ...health.feeds[1], status: "late" as const, lateS: 90 }] };
  assert.deepEqual(overallLevel(late, recv, NOW), { tone: "bad", label: "FEED LATE" });
  const missed = { ...health, feeds: [{ ...health.feeds[0], status: "missed" as const }] };
  assert.deepEqual(overallLevel(missed, recv, NOW), { tone: "bad", label: "FEED LATE" });
  const slowHb = { ...health, watcher: { ...health.watcher!, heartbeatAgeS: 40 } };
  assert.deepEqual(overallLevel(slowHb, recv, NOW), { tone: "bad", label: "WATCHER DOWN" });
  const execDown = { ...health, watcher: { ...health.watcher!, execAlive: false } };
  assert.deepEqual(overallLevel(execDown, recv, NOW), { tone: "bad", label: "JOBS DOWN" });
  const killed = { ...health, watcher: { ...health.watcher!, killSwitch: true } };
  assert.deepEqual(overallLevel(killed, recv, NOW), { tone: "bad", label: "KILL SWITCH" });
  const clockBad = { ...health, clock: { offsetS: 2.6, checkedAt: null } };
  assert.deepEqual(overallLevel(clockBad, recv, NOW), { tone: "bad", label: "CLOCK" });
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

test("the last-close column is the most recent past close, never the next one", () => {
  const now = Date.parse("2026-12-03T14:16:00Z"); // 16:16 Sofia
  // Trend 8h last close at that moment is 08:00Z / 10:00 Sofia, not the next one at 16:00Z / 18:00
  assert.equal(lastPastClose("trend_8h", now, Date.parse("2026-12-03T08:00:00Z")), Date.parse("2026-12-03T08:00:00Z"));
  assert.equal(lastPastClose("trend_8h", now, Date.parse("2026-12-03T16:00:00Z")), Date.parse("2026-12-03T08:00:00Z"));
  assert.equal(lastPastClose("trend_8h", now, null), Date.parse("2026-12-03T08:00:00Z"));
  assert.equal(lastPastClose("btc_catchup", now, Date.parse("2026-12-03T14:00:00Z")), Date.parse("2026-12-03T14:00:00Z"));
  assert.equal(lastPastClose("trend_off2", now, null), Date.parse("2026-12-03T14:00:00Z"));
  assert.equal(lastPastClose("trend", now, null), Date.parse("2026-12-03T12:00:00Z"));
  // cap_long closes at 02/06/10/14/18/22 Sofia, same UTC grid as trend (off 0). 16:16 Sofia is after 14:00 Sofia / 12:00Z.
  assert.equal(lastPastClose("cap_long", now, null), Date.parse("2026-12-03T12:00:00Z"));
  // TSMOM long's first close is after 18:50 Sofia on 5 Dec 2026 (16:50 UTC).
  assert.equal(lastPastClose("tsmom_long", Date.parse("2026-12-05T17:00:00Z"), null), null);
  assert.equal(lastPastClose("tsmom_long", Date.parse("2026-12-07T17:00:00Z"), null), Date.parse("2026-12-07T16:00:00Z"));
  assert.equal(lastPastClose("tsmom", Date.parse("2026-12-05T17:07:00Z"), null), Date.parse("2026-12-05T16:00:00Z"));
  // VWAP rejection went live at 18:03 Sofia (16:03Z), after the 16:00Z 4h close.
  assert.equal(lastPastClose("vwap_rej", Date.parse("2026-12-08T16:30:00Z"), null), null);
  assert.equal(lastPastClose("vwap_rej", Date.parse("2026-12-08T16:30:00Z"), Date.parse("2026-12-08T16:00:00Z")), null);
  assert.equal(lastPastClose("vwap_rej", Date.parse("2026-12-08T20:30:00Z"), null), Date.parse("2026-12-08T20:00:00Z"));
  // Donchian 55 went live at 19:07 Sofia (17:07Z). The 00:00Z daily close that day is before go-live.
  assert.equal(lastPastClose("donchian55", Date.parse("2026-12-08T18:00:00Z"), null), null);
  assert.equal(lastPastClose("donchian55", Date.parse("2026-12-08T18:00:00Z"), Date.parse("2026-12-08T00:00:00Z")), null);
  assert.equal(lastPastClose("donchian55", Date.parse("2026-12-09T01:00:00Z"), null), Date.parse("2026-12-09T00:00:00Z"));
  // Cap bounce went live at 20:02 Sofia (18:02Z), after the 16:00Z 4h close.
  assert.equal(lastPastClose("cap_bounce", Date.parse("2026-12-08T18:30:00Z"), null), null);
  assert.equal(lastPastClose("cap_bounce", Date.parse("2026-12-08T18:30:00Z"), Date.parse("2026-12-08T16:00:00Z")), null);
  assert.equal(lastPastClose("cap_bounce", Date.parse("2026-12-08T20:30:00Z"), null), Date.parse("2026-12-08T20:00:00Z"));
  // ADX breakout went live at 02:25 Sofia (00:25Z), after the 00:00Z 4h close.
  assert.equal(lastPastClose("adx_brk", Date.parse("2026-12-05T00:30:00Z"), null), null);
  assert.equal(lastPastClose("adx_brk", Date.parse("2026-12-05T00:30:00Z"), Date.parse("2026-12-05T00:00:00Z")), null);
  assert.equal(lastPastClose("adx_brk", Date.parse("2026-12-05T04:10:00Z"), null), Date.parse("2026-12-05T04:00:00Z"));
  // Ichimoku TK went live at 08:29 Sofia (06:29Z), after the 04:00Z close.
  assert.equal(lastPastClose("ichi_tk", Date.parse("2026-12-09T07:00:00Z"), null), null);
  assert.equal(lastPastClose("ichi_tk", Date.parse("2026-12-09T08:30:00Z"), null), Date.parse("2026-12-09T08:00:00Z"));
  // Div hidden bear went live at 08:19 Sofia (06:19Z).
  assert.equal(lastPastClose("div_hbear", Date.parse("2026-12-11T06:30:00Z"), null), null);
  assert.equal(lastPastClose("div_hbear", Date.parse("2026-12-11T08:00:00Z"), null), Date.parse("2026-12-11T08:00:00Z"));
  // EMA50 rejection went live at 12:32:14 Sofia (10:32:14Z), after the 08:00Z close.
  assert.equal(lastPastClose("ema50_rej", Date.parse("2026-12-15T10:40:00Z"), null), null);
  assert.equal(lastPastClose("ema50_rej", Date.parse("2026-12-15T12:30:00Z"), Date.parse("2026-12-15T08:00:00Z")), Date.parse("2026-12-15T12:00:00Z"));
  assert.equal(lastPastClose("ema50_rej", Date.parse("2026-12-15T12:00:00Z"), null), Date.parse("2026-12-15T12:00:00Z"));
  // LH daily went live at 13:06:31 Sofia (11:06:31Z). The 00:00Z close that day is before go-live.
  assert.equal(lastPastClose("lh_daily", Date.parse("2026-12-15T20:00:00Z"), null), null);
  assert.equal(lastPastClose("lh_daily", Date.parse("2026-12-15T20:00:00Z"), Date.parse("2026-12-15T00:00:00Z")), null);
  assert.equal(lastPastClose("lh_daily", Date.parse("2026-12-16T00:30:00Z"), null), Date.parse("2026-12-16T00:00:00Z"));
  // Bounce catch went live at 19:06 Sofia (17:06Z) on 16 Dec 2026. The 17:00Z hour is before go-live.
  assert.equal(lastPastClose("bounce_catch", Date.parse("2026-12-16T17:30:00Z"), null), null);
  assert.equal(lastPastClose("bounce_catch", Date.parse("2026-12-16T17:30:00Z"), Date.parse("2026-12-16T17:00:00Z")), null);
  assert.equal(lastPastClose("bounce_catch", Date.parse("2026-12-16T18:10:00Z"), null), Date.parse("2026-12-16T18:00:00Z"));
  // BTC w2b, bounce catch v2, and EMA20 reclaim went live at 08:15 Sofia (06:15Z) on 17 Dec 2026.
  for (const id of ["btc_w2b", "bounce_catch_v2", "ema20_reclaim"]) {
    assert.equal(lastPastClose(id, Date.parse("2026-12-17T06:20:00Z"), null), null, id);
    assert.equal(lastPastClose(id, Date.parse("2026-12-17T06:20:00Z"), Date.parse("2026-12-17T06:00:00Z")), null, id);
    assert.equal(lastPastClose(id, Date.parse("2026-12-17T07:10:00Z"), null), Date.parse("2026-12-17T07:00:00Z"), id);
  }
  // Squeeze G7 / G4 went live at 15:50 Sofia (13:50Z) on 17 Dec 2026. The 13:00Z hour is before go-live.
  for (const id of ["squeeze_g7", "squeeze_g4"]) {
    assert.equal(lastPastClose(id, Date.parse("2026-12-17T13:55:00Z"), null), null, id);
    assert.equal(lastPastClose(id, Date.parse("2026-12-17T14:10:00Z"), null), Date.parse("2026-12-17T14:00:00Z"), id);
  }
  // RS rotation is dormant until 2099-01-01, so a close is never a miss before then.
  assert.equal(lastPastClose("rs_rot_h5", Date.parse("2026-12-15T12:00:00Z"), null), null);
  assert.equal(lastPastClose("rs_rot_h5", Date.parse("2026-12-15T12:00:00Z"), Date.parse("2026-12-15T00:00:00Z")), null);
  assert.equal(lastPastClose("rs_rot_h5", Date.parse("2098-12-31T23:00:00Z"), null), null);
  assert.equal(lastPastClose("rs_rot_h5", Date.parse("2099-01-01T00:30:00Z"), null), Date.parse("2099-01-01T00:00:00Z"));
  // exactly on an 8h close, that close is the last one
  assert.equal(lastPastClose("trend_8h", Date.parse("2026-12-03T16:00:00Z"), Date.parse("2026-12-03T16:00:00Z")), Date.parse("2026-12-03T16:00:00Z"));
});

test("every desk strategy has a feed grid, including the 1h bounce strategies", () => {
  assert.deepEqual([...Object.keys(FEED_GRID)].sort(), STRATEGIES.map((strategy) => strategy.id).sort());
  for (const id of ["adx_brk", "ichi_tk", "div_hbear", "ema50_rej"]) assert.deepEqual(FEED_GRID[id], { mod: 4, off: 0 });
  for (const id of ["bounce_catch", "btc_w2b", "bounce_catch_v2", "ema20_reclaim", "squeeze_g7", "squeeze_g4"]) assert.deepEqual(FEED_GRID[id], { mod: 1, off: 0 });
  assert.deepEqual(FEED_GRID.lh_daily, { mod: 24, off: 0 });
  assert.deepEqual(FEED_GRID.rs_rot_h5, { mod: 24, off: 0 });
  const health = parseHealth({
    feeds: [
      { key: "adx_brk", close: "2026-12-05T04:00:00Z", printed: "2026-12-05T04:00:04Z", late_s: 4, status: "ok" },
      { key: "bounce_catch", close: "2026-12-16T18:00:00Z", printed: "2026-12-16T18:00:03Z", late_s: 3, status: "ok" },
      { key: "rs_rot_h5", close: "2026-12-15T00:00:00Z", status: "missed" },
      { key: "not_a_strategy", status: "ok" },
    ],
  });
  assert.deepEqual(health?.feeds.map((feed) => feed.key), ["adx_brk", "bounce_catch", "rs_rot_h5"]);
});

test("the strip sits beside the strategy table and the page stays fixed", () => {
  const desk = fs.readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /<HealthStrip health=\{state\.strategyBoard\?\.health \?\? null\} receivedAt=\{state\.strategyBoard\?\.receivedAt \?\? null\} now=\{state\.serverTime\}/);
  assert.match(desk, /<StrategyRows/);
  assert.match(desk, /state\?\.strategyBoard\?\.rows/);
  assert.match(desk, /state\?\.recentCloses/);
  const view = fs.readFileSync(new URL("../components/health-strip.tsx", import.meta.url), "utf8");
  for (const label of ["System health", "Order watcher", "Last close processed", "Background jobs", "Clock", "Dashboard data", "Strategy", "Last close", "Line sent", "Delay", "data-feed={strategy.id}", "data-health-badge", "— not logged yet"]) {
    assert.equal(view.includes(label), true, label);
  }
  assert.match(view, /min-\[1180px\]:border-l min-\[1180px\]:border-\[#1c3b55\]/);
  assert.equal(view.includes("border-b border-solid"), false);
  assert.equal(view.includes("min-[1180px]:ml-3"), false);
  assert.match(desk, /min-\[1180px\]:grid-cols-\[minmax\(0,1fr\)_320px\] min-\[1180px\]:grid-rows-\[auto_minmax\(0,1fr\)\]/);
  const signals = fs.readFileSync(new URL("../components/signal-watch.tsx", import.meta.url), "utf8");
  assert.match(signals, /min-\[1180px\]:border-l min-\[1180px\]:border-\[#1c3b55\] min-\[1180px\]:pb-0\.5 min-\[1180px\]:pl-3/);
  assert.equal(view.includes("overflow-hidden"), false);
  assert.equal(view.includes("h-[11px]"), false);
  assert.match(view, /min-h-\[18px\]/);
  assert.match(view, /data-health-badge[\s\S]*py-0\.5/);
  assert.equal(view.includes("overflow-y"), false);
  assert.equal(view.includes("Instant watcher"), false);
  assert.equal(view.includes("Box post"), false);
  assert.equal(view.includes("Exec loop"), false);
  assert.equal(view.includes("hb "), false);
  // no wrapping legend
  assert.equal(view.includes("green ≤"), false);
  const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.g-trace \{ grid-area: 4 \/ 2 \/ 5 \/ 3; min-height: 0; overflow-x: hidden; overflow-y: auto; \}/);
});
