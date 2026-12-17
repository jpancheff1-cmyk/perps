import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { parseStrategyBoard } from "../lib/strategy-board.ts";
import { readStrategyBoard, resetStrategyBoardForTests, writeStrategyBoard } from "../lib/strategy-board-store.ts";
import { todaySummary } from "../lib/today-summary.ts";
import type { AccountPosition, RecentClose } from "../lib/types.ts";

const NOW = Date.parse("2026-12-03T13:50:00Z"); // 15:50 Sofia on 3 Dec
const MIDNIGHT = Date.parse("2026-12-02T22:00:00Z");

function close(coin: string, pnlUsd: number, closedAt: number, estimate = false): RecentClose {
  return { coin, side: "short", entry: 1, exit: 1, pnlUsd, closedAt, size: 1, openedAt: closedAt - 3_600_000, estimate, strategy: null };
}

const POSITION = (size: number | null): AccountPosition => ({ symbol: "PF_ETHUSD", side: "short", size, entryPrice: 1534, unrealizedPnl: 6.1, leverage: 5, liquidationPrice: null, markPrice: 1525, openedAt: null });

test("SINCE 3 DEC numbers come from live closes since 3 Dec 00:00 Sofia: net after fees, W/L, rate, best, worst", () => {
  // the six real closes of 3 Dec (account-log cash, after fees and funding) plus one from yesterday that must not count
  const closes = [
    close("DOGE", 10.7053, Date.parse("2026-12-02T23:22:09Z")),
    close("PORTAL", 32.0395, Date.parse("2026-12-03T09:39:12Z")),
    close("STRK", -30.7414, Date.parse("2026-12-03T10:22:52Z")),
    close("SOL", 9.0934, Date.parse("2026-12-03T10:50:41Z")),
    close("LTC", 16.9873, Date.parse("2026-12-03T11:11:05Z")),
    close("ASTER", 7.5722, Date.parse("2026-12-03T11:12:23Z")),
    close("NEAR", -20.246, MIDNIGHT - 1),
  ];
  const s = todaySummary({ closes, account: { connected: true, positions: [POSITION(0.692), POSITION(null)], unrealizedPnl: 6.1 }, entries: 6, entriesCap: 20, now: NOW });
  assert.equal(s.closed, 6);
  assert.ok(Math.abs((s.net ?? 0) - 45.6563) < 1e-9);
  assert.equal(s.wins, 5);
  assert.equal(s.losses, 1);
  assert.ok(Math.abs((s.winRate ?? 0) - (5 / 6) * 100) < 1e-9);
  assert.deepEqual(s.best, { coin: "PORTAL", pnl: 32.0395 });
  assert.deepEqual(s.worst, { coin: "STRK", pnl: -30.7414 });
  assert.equal(s.open, 1);
  assert.equal(s.unrealized, 6.1);
  assert.equal(s.entries, 6);
  assert.equal(s.entriesCap, 20);
});


test("after Sofia midnight on 4 Dec, Closed trades and SINCE 3 DEC still include 3 Dec live closes, not 30 Nov", () => {
  const dec4 = Date.parse("2026-12-04T07:23:00+02:00");
  const closes = [
    close("SUI", -12.2701, Date.parse("2026-12-03T20:05:25+02:00")),
    close("DOGE", -11.5389, Date.parse("2026-12-03T20:05:25+02:00")),
    close("ONDO", -8.8842, Date.parse("2026-12-03T20:05:25+02:00")),
    close("AAVE", -8.0964, Date.parse("2026-12-03T20:05:24+02:00")),
    close("ETH", -30.7319, Date.parse("2026-12-03T16:11:09+02:00")),
    close("ASTER", 7.3799, Date.parse("2026-12-03T13:12:23+02:00")),
    close("LTC", 16.5907, Date.parse("2026-12-03T13:11:05+02:00")),
    close("SOL", 8.9639, Date.parse("2026-12-03T12:50:41+02:00")),
    close("STRK", -30.7413, Date.parse("2026-12-03T12:22:52+02:00")),
    close("PORTAL", 31.9145, Date.parse("2026-12-03T11:39:12+02:00")),
    close("DOGE", 10.7053, Date.parse("2026-12-03T01:22:09+02:00")),
    close("NEAR", -19.8079, Date.parse("2026-11-30T14:20:10+02:00")),
  ];
  const s = todaySummary({ closes, account: { connected: true, positions: [], unrealizedPnl: 0 }, entries: 0, entriesCap: 20, now: dec4 });
  assert.equal(s.closed, 11);
  assert.ok(Math.abs((s.net ?? 0) - -26.7085) < 1e-6);
  assert.equal(s.wins, 5);
  assert.equal(s.losses, 6);
  assert.ok(Math.abs((s.winRate ?? 0) - (5 / 11) * 100) < 1e-9);
  assert.deepEqual(s.best, { coin: "PORTAL", pnl: 31.9145 });
  assert.deepEqual(s.worst, { coin: "STRK", pnl: -30.7413 });
  assert.equal(s.entries, 0);
  assert.equal(s.entriesCap, 20);
});

test("TODAY shows dashes, not zeros, when a value is missing", () => {
  const s = todaySummary({ closes: [], account: null, entries: null, entriesCap: null, now: NOW });
  assert.equal(s.net, null);
  assert.equal(s.closed, 0);
  assert.equal(s.wins, null);
  assert.equal(s.losses, null);
  assert.equal(s.winRate, null);
  assert.equal(s.best, null);
  assert.equal(s.worst, null);
  assert.equal(s.open, null);
  assert.equal(s.unrealized, null);
  assert.equal(s.entries, null);
  const off = todaySummary({ closes: [], account: { connected: false, positions: [], unrealizedPnl: null }, entries: null, entriesCap: null, now: NOW });
  assert.equal(off.open, null);
  const flat = todaySummary({ closes: [], account: { connected: true, positions: [], unrealizedPnl: 0 }, entries: 0, entriesCap: 20, now: NOW });
  assert.equal(flat.open, 0);
  assert.equal(flat.entries, 0);
  // a breakeven trade is neither a win nor a loss but stays in the win-rate denominator
  const even = todaySummary({ closes: [close("ETH", 0, NOW - 1000), close("SOL", 4, NOW - 500)], account: null, entries: null, entriesCap: null, now: NOW });
  assert.equal(even.wins, 1);
  assert.equal(even.losses, 0);
  assert.equal(even.winRate, 50);
});

const EMPTY_EQUITY = { pnl: null, equity_now: null, equity_midnight: null, baseline_source: null, pnl_day: null };

test("the box posts entries used today and the desk keeps it with the board", () => {
  const ok = parseStrategyBoard({ strategies: [], today: { entries: 6, entries_cap: 20 } });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.board.today, { entries: 6, entries_cap: 20, ...EMPTY_EQUITY });
  const bad = parseStrategyBoard({ strategies: [], today: { entries: "many", entries_cap: -1 } });
  assert.equal(bad.ok, true);
  if (bad.ok) assert.deepEqual(bad.board.today, { entries: null, entries_cap: null, ...EMPTY_EQUITY });
  const none = parseStrategyBoard({ strategies: [] });
  assert.equal(none.ok, true);
  if (none.ok) assert.equal(none.board.today, null);
});

test("the box equity change since Sofia midnight stays on the board /api/state serves", () => {
  const posted = parseStrategyBoard({
    strategies: [],
    today: {
      entries: 5,
      entries_cap: 30,
      pnl: -120.11,
      pnl_equity: -1,
      equity_now: 2194.22,
      equity_midnight: 2314.328597,
      baseline_source: "reconstructed",
      pnl_day: "2026-12-17",
    },
  });
  assert.equal(posted.ok, true);
  if (!posted.ok) return;
  assert.deepEqual(posted.board.today, {
    entries: 5,
    entries_cap: 30,
    pnl: -120.11,
    equity_now: 2194.22,
    equity_midnight: 2314.328597,
    baseline_source: "reconstructed",
    pnl_day: "2026-12-17",
  });

  const camel = parseStrategyBoard({
    strategies: [],
    today: { entries: 1, entriesCap: 30, pnlEquity: -3.5, equityNow: 10, equityMidnight: 13.5, baselineSource: " snapshot ", pnlDay: " 2026-12-17 " },
  });
  assert.equal(camel.ok, true);
  if (camel.ok) {
    assert.equal(camel.board.today?.pnl, -3.5);
    assert.equal(camel.board.today?.equity_now, 10);
    assert.equal(camel.board.today?.equity_midnight, 13.5);
    assert.equal(camel.board.today?.baseline_source, "snapshot");
    assert.equal(camel.board.today?.pnl_day, "2026-12-17");
  }

  const junk = parseStrategyBoard({
    strategies: [],
    today: { entries: 2, entries_cap: 30, pnl: "nope", equity_now: Number.POSITIVE_INFINITY, baseline_source: "  ", pnl_day: "" },
  });
  assert.equal(junk.ok, true);
  if (junk.ok) {
    assert.equal(junk.board.today?.entries, 2);
    assert.equal(junk.board.today?.pnl, null);
    assert.equal(junk.board.today?.equity_now, null);
    assert.equal(junk.board.today?.baseline_source, null);
    assert.equal(junk.board.today?.pnl_day, null);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-today-pnl-"));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  resetStrategyBoardForTests();
  try {
    writeStrategyBoard({ ...posted.board, received_at: 1 });
    resetStrategyBoardForTests();
    const view = readStrategyBoard();
    assert.deepEqual(view.today, {
      entries: 5,
      entriesCap: 30,
      pnl: -120.11,
      equityNow: 2194.22,
      equityMidnight: 2314.328597,
      baselineSource: "reconstructed",
      pnlDay: "2026-12-17",
    });
    const state = fs.readFileSync(new URL("../app/api/state/route.ts", import.meta.url), "utf8");
    assert.match(state, /strategyBoard: readStrategyBoard\(\)/);
  } finally {
    if (previous == null) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    resetStrategyBoardForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the old Last scan / Last trade line is gone and the TODAY strip keeps the page fixed", () => {
  const panel = fs.readFileSync(new URL("../components/desk-panels.tsx", import.meta.url), "utf8");
  for (const label of ["Since 3 Dec 00:00 Sofia", "Net P&L", "Trades closed", "Wins / losses", "Win rate", "Best trade", "Worst trade", "Open positions", "Entries today", "data-today"]) {
    assert.equal(panel.includes(label), true, label);
  }
  assert.equal(panel.includes("Last scan"), false);
  assert.equal(panel.includes("lastPaperboyScan"), false);
  const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.g-pipeline \{ grid-area: 4 \/ 1 \/ 5 \/ 2; min-height: 0; overflow: auto; \}/);
});
