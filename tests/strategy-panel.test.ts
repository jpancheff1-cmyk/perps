import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST as postBoard } from "../app/api/strategy-board/route.ts";
import { formatStrategySignal, formatWinRate, parseStrategyBoard, strategyBoard, STRATEGIES } from "../lib/strategy-board.ts";
import { readStrategyBoard, resetStrategyBoardForTests } from "../lib/strategy-board-store.ts";

const NAMES = ["trend (4h)", "bb_fade", "btc_catchup", "trend_8h", "trend_off1", "trend_off2", "trend_off3", "short_lh", "short_fund", "cap_long", "TSMOM short", "TSMOM long", "VWAP rejection", "Donchian 55", "Cap bounce", "ADX breakout", "Ichimoku TK", "Div hidden bear", "EMA50 rejection", "LH daily", "Bounce catch", "BTC w2b", "Bounce catch v2", "EMA20 reclaim", "RS rotation (dormant)"];

test("equity panel is gone and the merged panel keeps the page fixed", () => {
  const desk = fs.readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const desktop = css.slice(css.indexOf("@media (min-width: 1180px)"), css.indexOf("@media (max-width: 1179px)"));
  const screen = desktop.match(/\.fui-screen \{[^}]*\}/);
  assert.equal(desk.includes("Equity & drawdown"), false);
  assert.match(desk, /Strategies & Signal watch/);
  assert.match(desk, /<StrategyRows/);
  assert.match(desk, /state\?\.strategyBoard\?\.rows/);
  assert.match(desk, /state\?\.recentCloses/);
  assert.match(desk, /<SignalWatchPanel /);
  assert.match(desk, /<SignalClock /);
  assert.equal(desk.includes('className="trade-scroll min-h-0 flex-1 overflow-y-auto"'), false);
  assert.ok(screen);
  assert.match(screen[0], /overflow:\s*hidden/);
  assert.match(desktop, /\.g-trace \{ grid-area: 4 \/ 2 \/ 5 \/ 3; min-height: 0; overflow-x: hidden; overflow-y: auto; \}/);
  assert.equal(desktop.includes(".g-state {"), false);
  assert.match(desktop, /grid-template-rows: max-content 32px minmax\(0, 1\.2fr\) minmax\(210px, 0\.5fr\) 72px/);
  assert.equal(css.includes(".g-trace .signal-list { overflow: visible; }"), false);
  const signals = fs.readFileSync(new URL("../components/signal-watch.tsx", import.meta.url), "utf8");
  assert.match(signals, /signal-list trade-scroll min-h-0 flex-1 overflow-y-auto/);
  assert.match(signals, /signal-watch contents/);
  assert.match(desk, /grid min-h-0 flex-1 grid-cols-1 min-\[1180px\]:grid-cols-\[minmax\(0,1fr\)_320px\] min-\[1180px\]:grid-rows-\[auto_minmax\(0,1fr\)\]/);
  assert.match(desk, /<HealthStrip /);
  assert.equal(desk.includes('overflow-y-auto px-2 py-0.5'), false);
  assert.match(desk, /overflow-y-auto px-2 pb-0\.5 min-\[1180px\]:pb-0/);
  // divider uses padding, not margin, so the 1px rule is continuous through the 2px header and bottom gaps
  assert.equal(desk.includes("min-[1180px]:mb-0.5"), false);
  assert.match(signals, /border-t border-\[\#1c3b55\] pt-0\.5 min-\[1180px\]:pb-0\.5/);
  assert.match(signals, /min-\[1180px\]:border-l min-\[1180px\]:border-\[\#1c3b55\] min-\[1180px\]:pb-0\.5 min-\[1180px\]:pl-3/);
  assert.equal(desk.includes('mb-0.5 flex shrink-0 items-center justify-between gap-2">'), false);
  assert.equal(desk.includes("min-[1180px]:flex-row min-[1180px]:items-start"), false);
  assert.equal(signals.includes("min-[1180px]:grid-cols-2"), false);
  assert.equal(desk.includes("min-h-0 shrink flex-col overflow-auto"), false);
  // coin logo ticker is gone so row 1 shrinks and the strategy table plus lists can both stay on screen
  assert.equal(desk.includes("<CoinRow"), false);
  assert.match(desk, /<PriceBoard/);
  // lists must not collapse to 0px when row 4 shrinks (minmax(0, 1.2fr))
  assert.equal(desktop.includes("minmax(0, 1.2fr)"), true);

  const table = fs.readFileSync(new URL("../components/strategy-board.tsx", import.meta.url), "utf8");
  for (const label of ["Strategy", "Open", "Today", "Trades", "Win", "P&L today", "P&L all", "Last signal", "Trend 4h", "BB fade", "BTC catch-up", "Trend 8h", "Trend off1", "Trend off2", "Trend off3", "Short LH", "Short fund", "cap_long", "TSMOM short", "TSMOM long", "VWAP rejection", "Donchian 55", "Cap bounce", "ADX breakout", "Ichimoku TK", "Div hidden bear", "EMA50 rejection", "LH daily", "Bounce catch", "BTC w2b", "Bounce catch v2", "EMA20 reclaim", "RS rotation (dormant)"]) {
    assert.equal(table.includes(label), true, label);
  }
});

test("the merged panel lists every strategy and fills only posted numbers", () => {
  assert.deepEqual(STRATEGIES.map((strategy) => strategy.name), NAMES);
  const now = Date.parse("2026-12-03T11:15:33Z");
  const parsed = parseStrategyBoard({
    generated_at: "2026-12-03T11:15:33Z",
    day_start: "2026-12-02T22:00:00Z",
    strategies: [
      { key: "trend", open: 0, closesToday: 0, winRate: null, pnlToday: 0, pnlAll: 0, lastSignal: null, lastEval: "2026-12-03T08:00:00Z" },
      { key: "bb_fade", open: 0, closes_today: 1, win_rate: 1.0, pnl_today: 10.8885, pnl_all: 10.8885, last_signal: "2026-12-01T16:00:00Z", last_eval: "2026-12-03T08:00:00Z" },
      { key: "btc_catchup", open: 1, openList: ["ETH short"], closesToday: 5, winRate: 0.8, pnlToday: 38.4128, pnlAll: 38.4128, lastSignal: "2026-12-03T10:00:00Z", lastEval: "2026-12-03T11:00:00Z" },
      { name: "trend_8h", open: 0, closes_today: 0, win_rate: null, pnl_today: 0, pnl_all: 0, last_signal: null },
      { key: "vwap_rej", open: 1, closes_today: 0, win_rate: null, pnl_today: 0, pnl_all: 0, last_signal: "2026-12-08T16:03:00Z" },
      { key: "donchian55", open: 2, closesToday: 0, winRate: null, pnlToday: 0, pnlAll: 0 },
      { name: "Cap bounce", open: 0, closes_today: 0, win_rate: null, pnl_today: 0, pnl_all: 0 },
      { key: "adx_brk", open: 1, closes_today: 0, win_rate: null, pnl_today: 1.5, pnl_all: 1.5, last_signal: "2026-12-05T04:00:00Z" },
      { key: "ichi_tk", open: 0, closesToday: 1, winRate: 1, pnlToday: 2, pnlAll: 2 },
      { name: "Div hidden bear", open: 0, closes_today: 0, win_rate: null, pnl_today: 0, pnl_all: 0 },
      { key: "ema50_rej", open: 2, closes_today: 0, win_rate: null, pnl_today: 0, pnl_all: 0 },
      { key: "lh_daily", open: 0, closesToday: 0, winRate: null, pnlToday: 0, pnlAll: 0, lastSignal: "2026-12-16T00:00:00Z" },
      { key: "bounce_catch", open: 1, closes_today: 2, win_rate: 0.5, pnl_today: 4.5, pnl_all: 6.25, last_signal: "2026-12-16T18:00:00Z" },
      { name: "BTC w2b", open: 0, closes_today: 1, win_rate: 0, pnl_today: -2, pnl_all: -2 },
      { key: "bounce_catch_v2", open: 1, closesToday: 0, winRate: null, pnlToday: 0, pnlAll: 3 },
      { key: "ema20_reclaim", open: 0, closes_today: 2, win_rate: 0.5, pnl_today: 1, pnl_all: 1, lastSignal: "2026-12-17T07:00:00Z" },
      { key: "rs_rot_h5", open: 0, closes_today: 0, win_rate: null, pnl_today: 0, pnl_all: 0 },
      { key: "not_a_strategy", open: 9 },
    ],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const rows = strategyBoard(parsed.board);
  assert.deepEqual(rows.map((row) => row.name), NAMES);
  const trend = rows.find((row) => row.id === "trend");
  const fade = rows.find((row) => row.id === "bb_fade");
  const catchup = rows.find((row) => row.id === "btc_catchup");
  const missing = rows.find((row) => row.id === "trend_off1");
  assert.ok(trend && fade && catchup && missing);
  assert.equal(trend.open, 0);
  assert.equal(trend.closedToday, 0);
  assert.equal(trend.winRate, null);
  assert.equal(trend.lastSignal, null);
  assert.equal(fade.closedToday, 1);
  assert.equal(fade.winRate, 1);
  assert.equal(fade.pnlToday, 10.8885);
  assert.equal(fade.pnlAll, 10.8885);
  assert.equal(fade.lastSignal, Date.parse("2026-12-01T16:00:00Z"));
  assert.equal(formatStrategySignal(fade.lastSignal, now), "1 Dec 18:00");
  assert.equal(catchup.open, 1);
  assert.equal(catchup.closedToday, 5);
  assert.equal(catchup.winRate, 0.8);
  assert.equal(formatWinRate(catchup.winRate), "80%");
  assert.equal(formatStrategySignal(catchup.lastSignal, now), "12:00");
  assert.equal(missing.open, null);
  assert.equal(missing.closedToday, null);
  assert.equal(missing.pnlAll, null);
  const vwap = rows.find((row) => row.id === "vwap_rej");
  const donchian = rows.find((row) => row.id === "donchian55");
  const bounce = rows.find((row) => row.id === "cap_bounce");
  assert.ok(vwap && donchian && bounce);
  assert.equal(vwap.open, 1);
  assert.equal(vwap.lastSignal, Date.parse("2026-12-08T16:03:00Z"));
  assert.equal(donchian.open, 2);
  assert.equal(bounce.open, 0);
  const adx = rows.find((row) => row.id === "adx_brk");
  const ichi = rows.find((row) => row.id === "ichi_tk");
  const div = rows.find((row) => row.id === "div_hbear");
  const ema = rows.find((row) => row.id === "ema50_rej");
  const lhDaily = rows.find((row) => row.id === "lh_daily");
  const rotation = rows.find((row) => row.id === "rs_rot_h5");
  assert.ok(adx && ichi && div && ema && lhDaily && rotation);
  assert.equal(adx.open, 1);
  assert.equal(adx.pnlToday, 1.5);
  assert.equal(adx.lastSignal, Date.parse("2026-12-05T04:00:00Z"));
  assert.equal(ichi.closedToday, 1);
  assert.equal(ichi.winRate, 1);
  assert.equal(div.open, 0);
  assert.equal(ema.open, 2);
  assert.equal(lhDaily.lastSignal, Date.parse("2026-12-16T00:00:00Z"));
  const bounceCatch = rows.find((row) => row.id === "bounce_catch");
  const w2b = rows.find((row) => row.id === "btc_w2b");
  const bounceV2 = rows.find((row) => row.id === "bounce_catch_v2");
  const ema20 = rows.find((row) => row.id === "ema20_reclaim");
  assert.ok(bounceCatch && w2b && bounceV2 && ema20);
  assert.equal(bounceCatch.name, "Bounce catch");
  assert.equal(bounceCatch.open, 1);
  assert.equal(bounceCatch.closedToday, 2);
  assert.equal(bounceCatch.winRate, 0.5);
  assert.equal(bounceCatch.pnlToday, 4.5);
  assert.equal(bounceCatch.pnlAll, 6.25);
  assert.equal(bounceCatch.lastSignal, Date.parse("2026-12-16T18:00:00Z"));
  assert.equal(w2b.name, "BTC w2b");
  assert.equal(w2b.open, 0);
  assert.equal(w2b.closedToday, 1);
  assert.equal(w2b.pnlAll, -2);
  assert.equal(bounceV2.name, "Bounce catch v2");
  assert.equal(bounceV2.open, 1);
  assert.equal(bounceV2.pnlAll, 3);
  assert.equal(ema20.name, "EMA20 reclaim");
  assert.equal(ema20.closedToday, 2);
  assert.equal(ema20.winRate, 0.5);
  assert.equal(ema20.lastSignal, Date.parse("2026-12-17T07:00:00Z"));
  assert.equal(rotation.name, "RS rotation (dormant)");
  assert.equal(rotation.open, 0);
  assert.equal(rows.some((row) => row.id === "not_a_strategy"), false);
  assert.equal(parsed.board.generated_at, "2026-12-03T11:15:33Z");
  const view = fs.readFileSync(new URL("../components/strategy-board.tsx", import.meta.url), "utf8");
  assert.match(view, /data-strategy=\{row\.id\}/);
  assert.match(view, /toneClass\(row\.pnlToday\)/);
  assert.match(view, /toneClass\(row\.pnlAll\)/);
  assert.match(view, /formatStrategySignal/);
  assert.match(view, /applyLiveCloseStats/);
  assert.match(view, /count\(row\.trades\)/);
  assert.equal(fade.trades, null);
});

test("strategy board POST requires the ingest token and then stores the board", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-strategy-board-"));
  const previous = { DATA_DIR: process.env.DATA_DIR, INGEST_TOKEN: process.env.INGEST_TOKEN };
  process.env.DATA_DIR = dir;
  process.env.INGEST_TOKEN = "ingest-secret-token";
  resetStrategyBoardForTests();
  const body = {
    generated_at: "2026-12-03T11:15:33Z",
    day_start: "2026-12-02T22:00:00Z",
    strategies: [{ key: "bb_fade", open: 0, closes_today: 1, win_rate: 1, pnl_today: 10.8885, pnl_all: 10.8885, last_signal: "2026-12-01T16:00:00Z" }],
  };
  try {
    const denied = await postBoard(new NextRequest("http://127.0.0.1/api/strategy-board", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    assert.equal(denied.status, 401);
    assert.equal(readStrategyBoard().rows.find((row) => row.id === "bb_fade")?.closedToday, null);

    const saved = await postBoard(
      new NextRequest("http://127.0.0.1/api/strategy-board", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer ingest-secret-token" },
        body: JSON.stringify(body),
      }),
    );
    assert.equal(saved.status, 200);
    resetStrategyBoardForTests();
    const loaded = readStrategyBoard();
    assert.equal(loaded.generated_at, "2026-12-03T11:15:33Z");
    assert.equal(loaded.rows.find((row) => row.id === "bb_fade")?.pnlToday, 10.8885);
    assert.equal(fs.existsSync(path.join(dir, "strategy-board.json")), true);
  } finally {
    if (previous.DATA_DIR == null) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous.DATA_DIR;
    if (previous.INGEST_TOKEN == null) delete process.env.INGEST_TOKEN;
    else process.env.INGEST_TOKEN = previous.INGEST_TOKEN;
    resetStrategyBoardForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
