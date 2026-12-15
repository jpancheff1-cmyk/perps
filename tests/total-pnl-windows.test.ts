import assert from "node:assert/strict";
import test from "node:test";
import { closeWindow, countedTrades, pnlCompareText, type BookTrade } from "../lib/apex-live.ts";
import { snapshotClosedTrades } from "../lib/apex-snapshot.ts";
import { PANEL_CLOSES_SINCE_MS } from "../lib/closed-window.ts";
import { formatUsd } from "../lib/format.ts";
import { parseFills } from "../lib/kraken-history.ts";
import type { FillInput, LedgerInput } from "../lib/performance.ts";
import { closedTradeBook, estimatedFillFee } from "../lib/recent-closes.ts";

const AS_OF = Date.parse("2026-12-15T19:11:00+02:00");

test("an estimated trip subtracts maker and taker fees and still tags a hand close", () => {
  const open = Date.parse("2026-12-15T12:00:00+02:00");
  const closed = open + 3_600_000;
  const fills: FillInput[] = [
    {
      id: "eth-open",
      symbol: "PF_ETHUSD",
      side: "buy",
      size: 2,
      price: 3000,
      time: open,
      realizedPnl: null,
      fillType: "maker",
      cliOrdId: "te-cu-ETH-20261215120000",
    },
    {
      id: "eth-close",
      symbol: "PF_ETHUSD",
      side: "sell",
      size: 2,
      price: 3100,
      time: closed,
      realizedPnl: 200,
      fillType: "taker",
    },
    {
      id: "sol-open",
      symbol: "PF_SOLUSD",
      side: "buy",
      size: 1,
      price: 100,
      time: open,
      realizedPnl: null,
      cliOrdId: "te-tm-SOL-20261215120000",
    },
    {
      id: "sol-close",
      symbol: "PF_SOLUSD",
      side: "sell",
      size: 1,
      price: 110,
      time: closed,
      realizedPnl: 10,
    },
    {
      id: "bare-open",
      symbol: "PF_XBTUSD",
      side: "buy",
      size: 1,
      price: 100,
      time: open,
      realizedPnl: null,
    },
    {
      id: "bare-close",
      symbol: "PF_XBTUSD",
      side: "sell",
      size: 1,
      price: 90,
      time: closed,
      realizedPnl: -10,
    },
    {
      id: "man-open",
      symbol: "PF_AAVEUSD",
      side: "buy",
      size: 1,
      price: 90,
      time: open,
      realizedPnl: null,
      fillType: "taker",
      cliOrdId: "te-man-AAVE-20261203161058",
    },
    {
      id: "man-close",
      symbol: "PF_AAVEUSD",
      side: "sell",
      size: 1,
      price: 89,
      time: closed,
      realizedPnl: -1,
      fillType: "taker",
      cliOrdId: "te-man-AAVE-20261203161058-mclose",
    },
  ];
  const book = closedTradeBook(fills, []);
  const eth = book.trips.find((trip) => trip.coin === "ETH");
  const sol = book.trips.find((trip) => trip.coin === "SOL");
  assert.ok(eth && sol);
  assert.equal(book.trips.some((trip) => trip.coin === "AAVE"), false);
  assert.equal(eth.estimate, true);
  assert.equal(eth.strategy, "btc_catchup");
  const maker = 2 * 3000 * 0.0002;
  const taker = 2 * 3100 * 0.0005;
  assert.equal(maker, estimatedFillFee(fills[0]));
  assert.equal(taker, estimatedFillFee(fills[1]));
  assert.ok(Math.abs(eth.pnlUsd - (200 - maker - taker)) < 1e-9);
  assert.equal(sol.estimate, true);
  assert.equal(sol.strategy, "tsmom");
  assert.ok(Math.abs(sol.pnlUsd - (10 - 1 * 100 * 0.0005 - 1 * 110 * 0.0005)) < 1e-9);
  const counted = countedTrades(book.trips);
  assert.equal(counted.some((trip) => trip.strategy === "btc_catchup"), true);
  assert.equal(counted.some((trip) => trip.strategy == null), false);
  const window = closeWindow(counted, closed + 60_000, "24 hours", PANEL_CLOSES_SINCE_MS);
  assert.equal(window.today, eth.pnlUsd + sol.pnlUsd);
  assert.ok(window.today != null && window.today < 210);

  const ledger: LedgerInput[] = [
    { id: "log-open", kind: "trade", execution: "eth-open", contract: "PF_ETHUSD", asset: "USD", time: open, fee: 1.2, realizedPnl: 0, realizedFunding: 0, liquidationFee: null, tradePrice: 3000 },
    { id: "log-close", kind: "trade", execution: "eth-close", contract: "PF_ETHUSD", asset: "USD", time: closed, fee: 3.1, realizedPnl: 200, realizedFunding: -0.4, liquidationFee: null, tradePrice: 3100 },
  ];
  const logged = closedTradeBook(fills.filter((fill) => fill.symbol === "PF_ETHUSD"), ledger);
  assert.equal(logged.trips[0].estimate, false);
  assert.ok(Math.abs(logged.trips[0].pnlUsd - (200 - 1.2 - 3.1 - 0.4)) < 1e-9);

  const parsed = parseFills({
    fills: [{ fill_id: "eth-open", symbol: "PF_ETHUSD", side: "buy", size: 2, price: 3000, fillTime: "2026-12-15T10:00:00.000Z", fillType: "maker" }],
  });
  assert.equal(parsed[0].fillType, "maker");
});

test("changePct is null when the previous window starts before the book", () => {
  const trades: BookTrade[] = [
    { closedAt: Date.parse("2026-12-04T12:00:00+02:00"), pnlUsd: 100, strategy: "trend" },
    { closedAt: Date.parse("2026-12-10T12:00:00+02:00"), pnlUsd: 150, strategy: "trend" },
  ];
  const cut = closeWindow(trades, AS_OF, "7 days", PANEL_CLOSES_SINCE_MS);
  assert.equal(cut.net, 150);
  assert.equal(cut.changePct, null);
  assert.equal(cut.changeUsd, null);
  assert.equal(cut.compare.kind, "before-book");
  assert.equal(cut.winRateDelta, null);
  assert.equal(pnlCompareText("7 days", cut), "vs previous 7 days: no data before 3 Dec");
  const covered = closeWindow(trades, AS_OF, "7 days", Date.parse("2026-12-01T00:00:00+02:00"));
  assert.equal(covered.compare.kind, "percent");
  assert.ok(covered.changePct != null && Math.abs(covered.changePct - 50) < 1e-9);
  assert.equal(covered.winRateDelta, 0);
});

test("a window that starts before the book is labeled since 3 Dec", () => {
  const rows = countedTrades(snapshotClosedTrades());
  const month = closeWindow(rows, AS_OF, "30 days", PANEL_CLOSES_SINCE_MS);
  const quarter = closeWindow(rows, AS_OF, "90 days", PANEL_CLOSES_SINCE_MS);
  const week = closeWindow(rows, AS_OF, "7 days", PANEL_CLOSES_SINCE_MS);
  const day = closeWindow(rows, AS_OF, "24 hours", PANEL_CLOSES_SINCE_MS);
  assert.equal(month.partialWindow, true);
  assert.equal(month.windowLabel, "Live since 3 Dec");
  assert.equal(quarter.windowLabel, "Live since 3 Dec");
  assert.equal(pnlCompareText("30 days", month), "vs previous 30 days: no data before 3 Dec");
  assert.equal(pnlCompareText("90 days", quarter), "vs previous 90 days: no data before 3 Dec");
  assert.equal(week.partialWindow, false);
  assert.equal(week.windowLabel, null);
  assert.equal(day.windowLabel, null);
  assert.equal(week.compare.kind, "before-book");
  assert.equal(week.winRateDelta, null);
});

test("a previous net under $5, or a sign flip, is a dollar difference", () => {
  const now = AS_OF;
  const small: BookTrade[] = [
    { closedAt: now - 30 * 60 * 60 * 1000, pnlUsd: 4, strategy: "trend" },
    { closedAt: now - 2 * 60 * 60 * 1000, pnlUsd: 100, strategy: "trend" },
  ];
  const stats = closeWindow(small, now, "24 hours", PANEL_CLOSES_SINCE_MS);
  assert.equal(stats.compare.kind, "dollars");
  assert.equal(stats.changePct, null);
  assert.equal(stats.changeUsd, 96);
  assert.equal(pnlCompareText("24 hours", stats), "+$96.00 vs previous 24 hours");
  assert.equal(stats.windowLabel, null);
  assert.equal(stats.winRateDelta, 0);

  const flip: BookTrade[] = [
    { closedAt: now - 30 * 60 * 60 * 1000, pnlUsd: -20, strategy: "trend" },
    { closedAt: now - 2 * 60 * 60 * 1000, pnlUsd: 50, strategy: "trend" },
  ];
  const flipped = closeWindow(flip, now, "24 hours", PANEL_CLOSES_SINCE_MS);
  assert.equal(flipped.compare.kind, "dollars");
  assert.equal(flipped.changeUsd, 70);
  assert.equal(pnlCompareText("24 hours", flipped), "+$70.00 vs previous 24 hours");

  const steady: BookTrade[] = [
    { closedAt: now - 30 * 60 * 60 * 1000, pnlUsd: 40, strategy: "trend" },
    { closedAt: now - 2 * 60 * 60 * 1000, pnlUsd: 60, strategy: "trend" },
  ];
  const percent = closeWindow(steady, now, "24 hours", PANEL_CLOSES_SINCE_MS);
  assert.equal(percent.compare.kind, "percent");
  assert.ok(percent.changePct != null && Math.abs(percent.changePct - 50) < 1e-9);
  assert.equal(percent.changeUsd, null);

  const over = closeWindow(
    [
      { closedAt: now - 30 * 60 * 60 * 1000, pnlUsd: 20, strategy: "trend" },
      { closedAt: now - 2 * 60 * 60 * 1000, pnlUsd: 50, strategy: "trend" },
    ],
    now,
    "24 hours",
    PANEL_CLOSES_SINCE_MS,
  );
  assert.equal(over.compare.kind, "dollars");
  assert.equal(over.changePct, null);
  assert.equal(over.changeUsd, 30);

  const boundary: BookTrade[] = [
    { closedAt: now - 30 * 60 * 60 * 1000, pnlUsd: 5, strategy: "trend" },
    { closedAt: now - 2 * 60 * 60 * 1000, pnlUsd: 10, strategy: "trend" },
  ];
  const atFive = closeWindow(boundary, now, "24 hours", PANEL_CLOSES_SINCE_MS);
  assert.equal(atFive.compare.kind, "percent");
  assert.ok(atFive.changePct != null && Math.abs(atFive.changePct - 100) < 1e-9);
});

test("a 24 hour move over 100 percent is the dollar difference", () => {
  const now = AS_OF;
  const stats = closeWindow(
    [
      { closedAt: now - 30 * 60 * 60 * 1000, pnlUsd: 16.43, strategy: "trend" },
      { closedAt: now - 2 * 60 * 60 * 1000, pnlUsd: 212.5, strategy: "trend" },
    ],
    now,
    "24 hours",
    PANEL_CLOSES_SINCE_MS,
  );
  assert.ok(Math.abs(16.43) > 5);
  assert.equal(stats.windowLabel, null);
  assert.equal(stats.compare.kind, "dollars");
  assert.equal(stats.changePct, null);
  assert.equal(pnlCompareText("24 hours", stats), "+$196.07 vs previous 24 hours");
});

test("takerAfterEdit pays the taker fee", () => {
  const parsed = parseFills({
    fills: [
      {
        fill_id: "edited",
        symbol: "PF_ETHUSD",
        side: "sell",
        size: 2,
        price: 3100,
        fillTime: "2026-12-15T12:00:00.000Z",
        fillType: "takerAfterEdit",
      },
    ],
  });
  assert.equal(parsed[0].fillType, "taker");
  assert.equal(estimatedFillFee(parsed[0]), 2 * 3100 * 0.0005);
});

test("the 19:11 Sofia snapshot keeps its nets and replaces the partial comparisons", () => {
  const rows = countedTrades(snapshotClosedTrades());
  const day = closeWindow(rows, AS_OF, "24 hours", PANEL_CLOSES_SINCE_MS);
  const week = closeWindow(rows, AS_OF, "7 days", PANEL_CLOSES_SINCE_MS);
  const month = closeWindow(rows, AS_OF, "30 days", PANEL_CLOSES_SINCE_MS);
  const quarter = closeWindow(rows, AS_OF, "90 days", PANEL_CLOSES_SINCE_MS);
  assert.equal(formatUsd(day.net), "+$227.46");
  assert.equal(formatUsd(week.net), "+$252.61");
  assert.equal(formatUsd(month.net), "+$233.41");
  assert.equal(formatUsd(quarter.net), "+$233.41");
  assert.equal(formatUsd(day.today), "+$124.64");
  assert.equal(pnlCompareText("24 hours", day), "+$226.59 vs previous 24 hours");
  assert.equal(pnlCompareText("7 days", week), "vs previous 7 days: no data before 3 Dec");
  assert.equal(pnlCompareText("30 days", month), "vs previous 30 days: no data before 3 Dec");
  assert.equal(pnlCompareText("90 days", quarter), "vs previous 90 days: no data before 3 Dec");
  assert.equal(day.winRateDelta != null, true);
  assert.equal(week.winRateDelta, null);
  assert.equal(month.winRateDelta, null);
  assert.equal(quarter.winRateDelta, null);
});
