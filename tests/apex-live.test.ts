import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { resetRememberedFeesForTests } from "../lib/apex-fee-store.ts";
import { closeWindow, countedTrades, equityTodayPnl, realizedDays, strategyPanelRows, winTradeTotalText, withSofiaDayStats, type BookTrade } from "../lib/apex-live.ts";
import { strategyBoard } from "../lib/strategy-board.ts";
import { snapshotClosedTrades } from "../lib/apex-snapshot.ts";
import { retainKnownFees, volumeFeesForCard, volumeFills, volumeInPeriod, volumeToday } from "../lib/apex-volume.ts";
import type { FillInput, LedgerInput } from "../lib/performance.ts";
import { estimatedFillFee, FILLS_CACHE_MS, loadRecentCloses, resetRecentClosesForTests } from "../lib/recent-closes.ts";
import { startOfSofiaDay } from "../lib/time.ts";

const AS_OF = Date.parse("2026-12-15T19:11:00+02:00");

test("the closed-trade snapshot is the 125-row Kraken book", () => {
  const rows = countedTrades(snapshotClosedTrades());
  assert.equal(rows.length, 125);
  assert.equal(rows[0].coin, "ASTER");
  assert.ok(rows.every((row, index) => index === 0 || rows[index - 1].closedAt >= row.closedAt));
  const net = rows.reduce((sum, row) => sum + row.pnlUsd, 0);
  assert.ok(Math.abs(net - 233.41) < 0.02, String(net));
});

test("a 30 day window of that book is the desk net and win rate", () => {
  const stats = closeWindow(countedTrades(snapshotClosedTrades()), AS_OF, "30 days");
  assert.equal(stats.count, 125);
  assert.ok(stats.net != null && Math.abs(stats.net - 233.41) < 0.02);
  assert.equal(stats.wins, 86);
  assert.equal(stats.losses, 39);
  assert.ok(stats.winRate != null && Math.abs(stats.winRate - (86 / 125) * 100) < 0.01);
  assert.equal(stats.changePct, null);
  assert.equal(stats.compare.kind, "before-book");
  assert.equal(stats.windowLabel, "Live since 3 Dec");
  assert.equal(stats.winRateDelta, null);
  assert.ok(stats.today != null);
  assert.equal(winTradeTotalText(stats), "125 trades");
});

test("the win rate total is the selected window's counted closes, including breakeven", () => {
  const now = AS_OF;
  const trades: BookTrade[] = [
    { closedAt: now - 2 * 60 * 60 * 1000, pnlUsd: 10, strategy: "trend" },
    { closedAt: now - 3 * 60 * 60 * 1000, pnlUsd: -4, strategy: "bb_fade" },
    { closedAt: now - 4 * 60 * 60 * 1000, pnlUsd: 0, strategy: "tsmom" },
    { closedAt: now - 5 * 60 * 60 * 1000, pnlUsd: 8, strategy: null },
    { closedAt: now - 20 * 24 * 60 * 60 * 1000, pnlUsd: 50, strategy: "trend" },
  ];
  const day = closeWindow(countedTrades(trades), now, "24 hours");
  const month = closeWindow(countedTrades(trades), now, "30 days");
  assert.equal(day.count, 3);
  assert.equal(day.wins, 1);
  assert.equal(day.losses, 1);
  assert.equal(winTradeTotalText(day), "3 trades");
  assert.equal(month.count, 4);
  assert.equal(winTradeTotalText(month), "4 trades");
  const one = closeWindow(countedTrades(trades).slice(0, 1), now, "24 hours");
  assert.equal(winTradeTotalText(one), "1 trade");
  const dash = fs.readFileSync(new URL("../components/apex/dashboard.tsx", import.meta.url), "utf8");
  const winCard = dash.slice(dash.indexOf('label="Win Rate"'), dash.indexOf('label="Trading Volume"'));
  const pnlCard = dash.slice(dash.indexOf('label="Total PnL"'), dash.indexOf('label="Win Rate"'));
  assert.equal(dash.includes("no data before"), false);
  assert.match(winCard, /winTradeTotalText\(win\)/);
  assert.match(pnlCard, /<PnlCompare period=\{pnlPeriod\} stats=\{pnl\} \/>/);
  assert.match(pnlCard, /Today: \{todayFigure == null \? "Unavailable"/);
  assert.match(dash, /const todayFigure = equityTodayPnl\(strategyToday, now\) \?\? pnl\.today;/);
  const volumeCard = dash.slice(dash.indexOf('label="Trading Volume"'), dash.indexOf('label="Active Positions"'));
  assert.equal(volumeCard.includes("winTradeTotalText"), false);
  assert.equal(volumeCard.includes("vs previous {volumePeriod}: unavailable"), false);
  assert.match(volumeCard, /Today: \{volumeTodayUsd == null \? "Unavailable"/);
  const pnl = fs.readFileSync(new URL("../lib/apex-live.ts", import.meta.url), "utf8");
  assert.equal(pnl.includes("no data before"), false);
  assert.match(pnl, /if \(stats\.compare\.kind === "before-book"\) return winTradeTotalText\(stats\);/);
});

test("Total PnL Today uses the posted futures equity change for this Sofia day", () => {
  const now = Date.parse("2026-12-17T08:31:00+02:00");
  const midnight = Date.parse("2026-12-17T00:00:00+02:00");
  const justBefore = Date.parse("2026-12-16T23:59:59+02:00");
  assert.equal(equityTodayPnl({ pnl: -120.11, pnlDay: "2026-12-17" }, now), -120.11);
  assert.equal(equityTodayPnl({ pnl: -120.11, pnlDay: "2026-12-17" }, midnight), -120.11);
  assert.equal(equityTodayPnl({ pnl: -120.11, pnlDay: null }, now), -120.11);
  assert.equal(equityTodayPnl({ pnl: 0, pnlDay: "2026-12-17" }, now), 0);
  assert.equal(equityTodayPnl({ pnl: -120.11, pnlDay: "2026-12-16" }, now), null);
  assert.equal(equityTodayPnl({ pnl: -1, pnlDay: "2026-12-17" }, justBefore), null);
  assert.equal(equityTodayPnl({ pnl: Number.NaN, pnlDay: "2026-12-17" }, now), null);
  assert.equal(equityTodayPnl(null, now), null);
  const closed = closeWindow([{ closedAt: now - 60_000, pnlUsd: -28.26, strategy: "tsmom" }], now, "24 hours").today;
  assert.equal(equityTodayPnl({ pnl: -120.11, pnlDay: "2026-12-17" }, now) ?? closed, -120.11);
  assert.equal(equityTodayPnl({ pnl: null, pnlDay: "2026-12-17" }, now) ?? closed, closed);
  assert.equal(equityTodayPnl({ pnl: -120.11, pnlDay: "2026-12-16" }, now) ?? closed, closed);
});

test("volume today uses Sofia midnight and the card's notional, with paper left out", () => {
  const now = Date.parse("2026-12-16T18:30:00+02:00");
  const day = startOfSofiaDay(new Date(now));
  assert.equal(day, Date.parse("2026-12-16T00:00:00+02:00"));
  const fills = volumeFills(
    [
      { id: "before", symbol: "PF_ETHUSD", side: "sell", size: 2, price: 1000, time: day - 1, realizedPnl: null },
      { id: "open", symbol: "PF_ETHUSD", side: "buy", size: 2, price: 3000, time: day, realizedPnl: null },
      { id: "close", symbol: "PF_ETHUSD", side: "sell", size: 2, price: 3100, time: now, realizedPnl: 200 },
      { id: "paper-1", symbol: "PF_ETHUSD", side: "buy", size: 9, price: 3000, time: now - 1000, realizedPnl: null },
      { id: "later", symbol: "PF_ETHUSD", side: "buy", size: 1, price: 5000, time: now + 1, realizedPnl: null },
    ],
    [],
  );
  assert.equal(volumeToday(fills, now), 2 * 3000 + 2 * 3100);
  assert.equal(volumeToday([], now), 0);
});

test("traded volume sums both sides of a fill and the fee on that fill", () => {
  const open: FillInput = { id: "open-1", symbol: "PF_ETHUSD", side: "buy", size: 2, price: 3000, time: Date.parse("2026-12-14T10:00:00+02:00"), realizedPnl: null };
  const close: FillInput = { id: "close-1", symbol: "PF_ETHUSD", side: "sell", size: 2, price: 3100, time: Date.parse("2026-12-14T12:00:00+02:00"), realizedPnl: 200 };
  const paper: FillInput = { id: "paper-1", symbol: "PF_ETHUSD", side: "buy", size: 9, price: 3000, time: Date.parse("2026-12-14T11:00:00+02:00"), realizedPnl: null };
  const ledger: LedgerInput[] = [
    { id: "log-1", kind: "trade", execution: "open-1", contract: "PF_ETHUSD", asset: "USD", time: open.time, fee: 1.5, realizedPnl: null, realizedFunding: null, liquidationFee: null, tradePrice: 3000 },
    { id: "log-2", kind: "trade", execution: "close-1", contract: "PF_ETHUSD", asset: "USD", time: close.time, fee: 1.25, realizedPnl: 200, realizedFunding: null, liquidationFee: 0.25, tradePrice: 3100 },
  ];
  const fills = volumeFills([open, close, paper], ledger);
  assert.equal(fills.length, 2);
  const now = Date.parse("2026-12-15T19:00:00+02:00");
  const day = volumeInPeriod(fills, now, "24 hours");
  assert.equal(day.volume, 0);
  assert.equal(day.fees, 0);
  const week = volumeInPeriod(fills, now, "7 days");
  assert.equal(week.volume, 2 * 3000 + 2 * 3100);
  assert.equal(week.fees, 1.5 + 1.25 + 0.25);
  const failed = volumeFills([open, close], []);
  const kept = retainKnownFees(failed, true, { "open-1": 1.5, "close-1": 1.5 });
  assert.deepEqual(kept.map((fill) => fill.notional), failed.map((fill) => fill.notional));
  assert.deepEqual(kept.map((fill) => fill.feePaid), [1.5, 1.5]);
  const unknown = retainKnownFees(failed, true, null);
  assert.deepEqual(unknown.map((fill) => fill.feePaid), [0, 0]);
  const openEstimate = 2 * 3000 * 0.0005;
  const closeEstimate = 2 * 3100 * 0.0002;
  const guessed = retainKnownFees(failed, true, null, { "open-1": openEstimate, "close-1": closeEstimate });
  assert.deepEqual(guessed.map((fill) => fill.notional), failed.map((fill) => fill.notional));
  assert.deepEqual(guessed.map((fill) => fill.feePaid), [openEstimate, closeEstimate]);
  const mixed = retainKnownFees(failed, true, { "open-1": 1.5, "close-1": 0 }, { "open-1": openEstimate, "close-1": closeEstimate });
  assert.deepEqual(mixed.map((fill) => fill.feePaid), [1.5, closeEstimate]);
  const untouched = retainKnownFees(failed, false, null, { "open-1": openEstimate, "close-1": closeEstimate });
  assert.deepEqual(untouched.map((fill) => fill.feePaid), [0, 0]);
  const logged = volumeFills([open], [{ ...ledger[0], execution: "OPEN-1" }]);
  assert.equal(logged[0].feePaid, 1.5);
  assert.equal(logged[0].notional, 6000);
  const unrelated: LedgerInput = { id: "other", kind: "trade", execution: "someone-else", contract: "PF_ETHUSD", asset: "USD", time: open.time, fee: 9, realizedPnl: null, realizedFunding: null, liquidationFee: null, tradePrice: 3000 };
  const estimated = volumeFeesForCard([open, close, paper], [unrelated], { "close-1": 0 }, (fill) => (fill.id === "open-1" ? openEstimate : closeEstimate));
  assert.deepEqual(estimated.map((fill) => fill.id), ["open-1", "close-1"]);
  assert.deepEqual(estimated.map((fill) => fill.notional), [6000, 6200]);
  assert.deepEqual(estimated.map((fill) => fill.feePaid), [openEstimate, closeEstimate]);
  const mixedSource = volumeFeesForCard([open, close], [ledger[0]], { "close-1": 0 }, () => 99);
  assert.deepEqual(mixedSource.map((fill) => fill.feePaid), [1.5, 99]);
  const rememberedActual = volumeFeesForCard([open, close], [], { "open-1": 1.5 }, () => 99);
  assert.deepEqual(rememberedActual.map((fill) => fill.feePaid), [1.5, 99]);
  const zeroFee = volumeFeesForCard([open], [{ ...ledger[0], fee: 0 }], null, () => 99);
  assert.equal(zeroFee[0].feePaid, 0);
  assert.equal(zeroFee[0].notional, 6000);
});

test("a posted strategy board keeps open, today, P&L today, and last signal", () => {
  const posted = strategyBoard(null).map((row) => ({ ...row }));
  const fade = posted.find((row) => row.id === "bb_fade");
  const fund = posted.find((row) => row.id === "short_fund");
  assert.ok(fade && fund);
  fade.open = 0;
  fade.closedToday = 1;
  fade.pnlToday = 9.33;
  fade.lastSignal = Date.parse("2026-12-15T14:00:00+02:00");
  fund.open = 2;
  fund.closedToday = 6;
  fund.pnlToday = 71.73;
  fund.lastSignal = Date.parse("2026-12-15T18:00:00+02:00");
  const book = countedTrades(snapshotClosedTrades());
  const closeStats = posted.map((row) => ({ ...row, trades: row.id === "short_fund" ? 18 : row.trades, pnlAll: row.id === "bb_fade" ? -21.04 : row.pnlAll }));
  const shown = strategyPanelRows(posted, closeStats, book, AS_OF, new Map([["short_fund", 9]]));
  const shownFade = shown.find((row) => row.id === "bb_fade");
  const shownFund = shown.find((row) => row.id === "short_fund");
  assert.equal(shownFade?.open, 0);
  assert.equal(shownFade?.closedToday, 1);
  assert.equal(shownFade?.pnlToday, 9.33);
  assert.equal(shownFade?.lastSignal, fade.lastSignal);
  assert.equal(shownFade?.pnlAll, -21.04);
  assert.equal(shownFund?.open, 2);
  assert.equal(shownFund?.closedToday, 6);
  assert.equal(shownFund?.pnlToday, 71.73);
});

test("Sofia-day strategy stats count today's closes and leave last signal posted", () => {
  const rows = strategyBoard(null);
  const book = countedTrades(snapshotClosedTrades());
  const filled = withSofiaDayStats(rows, book, AS_OF, null);
  const fade = filled.find((row) => row.id === "bb_fade");
  assert.ok(fade);
  assert.equal(fade.open, null);
  assert.equal(fade.lastSignal, null);
  assert.equal(typeof fade.closedToday, "number");
  assert.equal(typeof fade.pnlToday, "number");
  const today = book.filter((trade) => trade.strategy === "bb_fade" && trade.closedAt >= Date.parse("2026-12-15T00:00:00+02:00") && trade.closedAt <= AS_OF);
  assert.equal(fade.closedToday, today.length);
  assert.ok(Math.abs((fade.pnlToday ?? 0) - today.reduce((sum, trade) => sum + trade.pnlUsd, 0)) < 0.001);
  const withOpen = withSofiaDayStats(rows, book, AS_OF, new Map([["bb_fade", 2]]));
  assert.equal(withOpen.find((row) => row.id === "bb_fade")?.open, 2);
  assert.equal(withOpen.find((row) => row.id === "trend")?.open, 0);
});

test("realized bars for this week are seven Sofia days and use the book", () => {
  const rows = countedTrades(snapshotClosedTrades());
  const bars = realizedDays(rows, AS_OF, "This week");
  assert.equal(bars.length, 7);
  assert.equal(bars[0].label, "Mon");
  assert.equal(bars[6].label, "Sun");
  const shown = bars.reduce((sum, bar) => sum + bar.value, 0);
  const weekStart = Date.parse("2026-12-14T00:00:00+02:00");
  const weekEnd = Date.parse("2026-12-21T00:00:00+02:00");
  const expected = rows.filter((row) => row.closedAt >= weekStart && row.closedAt < weekEnd).reduce((sum, row) => sum + row.pnlUsd, 0);
  assert.ok(Math.abs(shown - expected) < 0.02);
});

test("fills refresh inside 10 seconds and the account log is reused", async () => {
  const dash = fs.readFileSync(new URL("../components/apex/dashboard.tsx", import.meta.url), "utf8");
  const screen = fs.readFileSync(new URL("../components/apex/screen.tsx", import.meta.url), "utf8");
  const route = fs.readFileSync(new URL("../app/api/state/route.ts", import.meta.url), "utf8");
  assert.match(dash, /setFills\(payload\.volumeFills\)/);
  assert.equal(dash.includes("const fills = initialFills"), false);
  assert.match(dash, /CLIENT_POLL_MS/);
  assert.equal(screen.includes("fetchKrakenHistory"), false);
  assert.match(screen, /loadRecentCloses/);
  assert.match(route, /volumeFills: closes\.volumeFills/);

  const previous = { key: process.env.KRAKEN_FUTURES_API_KEY, secret: process.env.KRAKEN_FUTURES_API_SECRET, data: process.env.DATA_DIR };
  const originalFetch = globalThis.fetch;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apex-fees-"));
  process.env.DATA_DIR = dir;
  process.env.KRAKEN_FUTURES_API_KEY = "read-key";
  process.env.KRAKEN_FUTURES_API_SECRET = Buffer.from("history-test-secret").toString("base64");
  resetRecentClosesForTests();
  resetRememberedFeesForTests();
  let logMode: "ok" | "limited" = "ok";
  let fillCalls = 0;
  let logCalls = 0;
  let includeNew = false;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("/api/v3/fills")) {
      fillCalls += 1;
      const fills = [
        { fill_id: "old-1", symbol: "PF_ETHUSD", side: "buy", size: 1, price: 100, fillTime: "2026-11-20T10:00:00.000Z", fillType: "taker" },
        { fill_id: "vol-1", symbol: "PF_ETHUSD", side: "buy", size: 2, price: 3000, fillTime: "2026-12-10T10:00:00.000Z", fillType: "taker" },
        { fill_id: "vol-2", symbol: "PF_ETHUSD", side: "sell", size: 2, price: 3100, fillTime: "2026-12-10T12:00:00.000Z", fillType: "maker" },
        { fill_id: "paper-1", symbol: "PF_ETHUSD", side: "buy", size: 9, price: 3000, fillTime: "2026-12-10T11:00:00.000Z", fillType: "taker" },
      ];
      if (includeNew) {
        fills.push({ fill_id: "vol-3", symbol: "PF_ETHUSD", side: "buy", size: 1, price: 100, fillTime: "2026-12-10T13:00:00.000Z", fillType: "taker" });
      }
      return Response.json({ result: "success", fills });
    }
    if (url.includes("/account-log")) {
      logCalls += 1;
      if (logMode === "limited") return new Response("slow", { status: 429 });
      return Response.json({
        logs: [
          {
            booking_uid: "fee-1",
            date: "2026-12-10T10:00:00.000Z",
            info: "futures trade",
            asset: "usd",
            contract: "PF_ETHUSD",
            execution: "vol-1",
            fee: 1.25,
            realized_pnl: 0,
          },
          {
            booking_uid: "fee-2",
            date: "2026-12-10T12:00:00.000Z",
            info: "futures trade",
            asset: "usd",
            contract: "PF_ETHUSD",
            execution: "vol-2",
            fee: 0.4,
            realized_pnl: 200,
          },
        ],
      });
    }
    throw new Error(`unexpected ${url}`);
  };
  try {
    const clock = Date.parse("2026-12-15T20:41:00+02:00");
    const first = await loadRecentCloses(clock);
    const byId = Object.fromEntries((first.volumeFills ?? []).map((fill) => [fill.id, fill]));
    assert.equal(first.volumeFills?.some((fill) => fill.id === "old-1"), false);
    assert.equal(first.volumeFills?.some((fill) => fill.id === "paper-1"), false);
    assert.equal(byId["vol-1"].notional, 6000);
    assert.equal(byId["vol-1"].feePaid, 1.25);
    assert.equal(byId["vol-2"].notional, 6200);
    assert.equal(byId["vol-2"].feePaid, 0.4);
    const fillsAfterFirst = fillCalls;
    const logsAfterFirst = logCalls;
    assert.ok(fillsAfterFirst > 0);
    assert.equal(logsAfterFirst, 1);
    const again = await loadRecentCloses(clock + 1_000);
    assert.equal(fillCalls, fillsAfterFirst);
    assert.equal(logCalls, logsAfterFirst);
    assert.equal(again.volumeFills?.find((fill) => fill.id === "vol-1")?.feePaid, 1.25);

    includeNew = true;
    const refreshed = await loadRecentCloses(clock + FILLS_CACHE_MS + 1_000);
    assert.equal(logCalls, logsAfterFirst);
    assert.ok(fillCalls > fillsAfterFirst);
    assert.equal(refreshed.volumeFills?.find((fill) => fill.id === "vol-3")?.notional, 100);
    assert.equal(refreshed.volumeFills?.find((fill) => fill.id === "vol-3")?.feePaid, 100 * 0.0005);
    assert.equal(refreshed.volumeFills?.find((fill) => fill.id === "vol-1")?.feePaid, 1.25);

    logMode = "limited";
    const limited = await loadRecentCloses(clock + 120_000);
    const kept = Object.fromEntries((limited.volumeFills ?? []).map((fill) => [fill.id, fill]));
    assert.ok(logCalls > logsAfterFirst);
    assert.equal(kept["vol-1"].feePaid, 1.25);
    assert.equal(kept["vol-2"].feePaid, 0.4);
    assert.equal(kept["vol-1"].notional, 6000);
    assert.notEqual(kept["vol-1"].feePaid, 6000 * 0.0005);
  } finally {
    globalThis.fetch = originalFetch;
    resetRecentClosesForTests();
    resetRememberedFeesForTests();
    if (previous.key == null) delete process.env.KRAKEN_FUTURES_API_KEY;
    else process.env.KRAKEN_FUTURES_API_KEY = previous.key;
    if (previous.secret == null) delete process.env.KRAKEN_FUTURES_API_SECRET;
    else process.env.KRAKEN_FUTURES_API_SECRET = previous.secret;
    if (previous.data == null) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous.data;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a rate-limited account log estimates fees from the fills", async () => {
  const previous = { key: process.env.KRAKEN_FUTURES_API_KEY, secret: process.env.KRAKEN_FUTURES_API_SECRET, data: process.env.DATA_DIR };
  const originalFetch = globalThis.fetch;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apex-fees-"));
  process.env.DATA_DIR = dir;
  process.env.KRAKEN_FUTURES_API_KEY = "read-key";
  process.env.KRAKEN_FUTURES_API_SECRET = Buffer.from("history-test-secret").toString("base64");
  resetRecentClosesForTests();
  resetRememberedFeesForTests();
  let logMode: "ok" | "limited" = "limited";
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("/api/v3/fills")) {
      return Response.json({
        result: "success",
        fills: [
          { fill_id: "old-1", symbol: "PF_ETHUSD", side: "buy", size: 1, price: 100, fillTime: "2026-11-20T10:00:00.000Z", fillType: "taker" },
          { fill_id: "vol-1", symbol: "PF_ETHUSD", side: "buy", size: 2, price: 3000, fillTime: "2026-12-10T10:00:00.000Z", fillType: "taker" },
          { fill_id: "vol-2", symbol: "PF_ETHUSD", side: "sell", size: 2, price: 3100, fillTime: "2026-12-10T12:00:00.000Z", fillType: "maker" },
          { fill_id: "edit-1", symbol: "PF_ETHUSD", side: "sell", size: 1, price: 200, fillTime: "2026-12-15T18:00:00.000Z", fillType: "takerAfterEdit" },
          { fill_id: "bare-1", symbol: "PF_ETHUSD", side: "buy", size: 1, price: 100, fillTime: "2026-12-15T10:00:00.000Z" },
          { fill_id: "paper-1", symbol: "PF_ETHUSD", side: "buy", size: 9, price: 3000, fillTime: "2026-12-10T11:00:00.000Z", fillType: "taker" },
        ],
      });
    }
    if (url.includes("/account-log")) {
      if (logMode === "limited") return new Response("slow", { status: 429 });
      return Response.json({
        logs: [
          { booking_uid: "fee-1", date: "2026-12-10T10:00:00.000Z", info: "futures trade", asset: "usd", contract: "PF_ETHUSD", execution: "VOL-1", fee: 1.25, realized_pnl: 0 },
          { booking_uid: "fee-2", date: "2026-12-10T12:00:00.000Z", info: "futures trade", asset: "usd", contract: "PF_ETHUSD", execution: "vol-2", fee: 0.4, realized_pnl: 200 },
        ],
      });
    }
    throw new Error(`unexpected ${url}`);
  };
  try {
    const clock = Date.parse("2026-12-15T20:41:00+02:00");
    const first = await loadRecentCloses(clock);
    const byId = Object.fromEntries((first.volumeFills ?? []).map((fill) => [fill.id, fill]));
    assert.equal(byId["old-1"], undefined);
    assert.equal(byId["paper-1"], undefined);
    assert.equal(byId["vol-1"].notional, 6000);
    assert.equal(byId["vol-1"].feePaid, 6000 * 0.0005);
    assert.equal(byId["vol-2"].notional, 6200);
    assert.equal(byId["vol-2"].feePaid, 6200 * 0.0002);
    assert.equal(byId["edit-1"].feePaid, 200 * 0.0005);
    assert.equal(byId["bare-1"].feePaid, 100 * 0.0005);
    const sources = [
      { id: "vol-1", symbol: "PF_ETHUSD", side: "buy" as const, size: 2, price: 3000, time: Date.parse("2026-12-10T10:00:00.000Z"), realizedPnl: null, fillType: "taker" as const },
      { id: "vol-2", symbol: "PF_ETHUSD", side: "sell" as const, size: 2, price: 3100, time: Date.parse("2026-12-10T12:00:00.000Z"), realizedPnl: null, fillType: "maker" as const },
      { id: "edit-1", symbol: "PF_ETHUSD", side: "sell" as const, size: 1, price: 200, time: Date.parse("2026-12-15T18:00:00.000Z"), realizedPnl: null, fillType: "taker" as const },
      { id: "bare-1", symbol: "PF_ETHUSD", side: "buy" as const, size: 1, price: 100, time: Date.parse("2026-12-15T10:00:00.000Z"), realizedPnl: null },
    ];
    assert.equal(byId["vol-1"].feePaid, estimatedFillFee(sources[0]));
    assert.equal(byId["vol-2"].feePaid, estimatedFillFee(sources[1]));
    assert.equal(byId["edit-1"].feePaid, estimatedFillFee(sources[2]));
    assert.equal(byId["bare-1"].feePaid, estimatedFillFee(sources[3]));
    const fills = first.volumeFills ?? [];
    const day = volumeInPeriod(fills, clock, "24 hours");
    const week = volumeInPeriod(fills, clock, "7 days");
    const month = volumeInPeriod(fills, clock, "30 days");
    const quarter = volumeInPeriod(fills, clock, "90 days");
    assert.equal(day.fees, 0.1 + 0.05);
    assert.equal(day.volume, 300);
    assert.equal(week.fees, 3 + 1.24 + 0.1 + 0.05);
    assert.equal(week.volume, 12500);
    assert.equal(month.fees, week.fees);
    assert.equal(quarter.fees, week.fees);

    logMode = "ok";
    const logged = await loadRecentCloses(clock + 61_000);
    const actual = Object.fromEntries((logged.volumeFills ?? []).map((fill) => [fill.id, fill]));
    assert.equal(actual["vol-1"].feePaid, 1.25);
    assert.equal(actual["vol-2"].feePaid, 0.4);
    assert.equal(actual["vol-1"].notional, 6000);
    assert.equal(actual["edit-1"].feePaid, 200 * 0.0005);
    assert.equal(actual["bare-1"].feePaid, 100 * 0.0005);
    assert.notEqual(actual["vol-1"].feePaid, 6000 * 0.0005);

    logMode = "limited";
    const kept = await loadRecentCloses(clock + 61_000 + 120_000);
    const again = Object.fromEntries((kept.volumeFills ?? []).map((fill) => [fill.id, fill]));
    assert.equal(again["vol-1"].feePaid, 1.25);
    assert.equal(again["vol-2"].feePaid, 0.4);
    assert.equal(again["vol-1"].notional, 6000);
  } finally {
    globalThis.fetch = originalFetch;
    resetRecentClosesForTests();
    resetRememberedFeesForTests();
    if (previous.key == null) delete process.env.KRAKEN_FUTURES_API_KEY;
    else process.env.KRAKEN_FUTURES_API_KEY = previous.key;
    if (previous.secret == null) delete process.env.KRAKEN_FUTURES_API_SECRET;
    else process.env.KRAKEN_FUTURES_API_SECRET = previous.secret;
    if (previous.data == null) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous.data;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
