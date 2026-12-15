import assert from "node:assert/strict";
import test from "node:test";
import { closeWindow, countedTrades, realizedDays, strategyPanelRows, withSofiaDayStats } from "../lib/apex-live.ts";
import { strategyBoard } from "../lib/strategy-board.ts";
import { snapshotClosedTrades } from "../lib/apex-snapshot.ts";
import { retainKnownFees, volumeFills, volumeInPeriod } from "../lib/apex-volume.ts";
import type { FillInput, LedgerInput } from "../lib/performance.ts";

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
