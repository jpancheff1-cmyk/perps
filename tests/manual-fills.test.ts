import assert from "node:assert/strict";
import test from "node:test";
import { parseFills } from "../lib/kraken-history.ts";
import { baseCid, isManualCid, isManualFill, excludeManualHistory } from "../lib/manual-fills.ts";
import { buildRoundTrips, type FillInput, type LedgerInput } from "../lib/performance.ts";
import { closedTradeBook } from "../lib/recent-closes.ts";
import { todaySummary } from "../lib/today-summary.ts";

const T0 = Date.parse("2026-12-03T14:10:58.967Z");
const T1 = Date.parse("2026-12-03T14:22:50.452Z");
const PIPE_OPEN = Date.parse("2026-12-03T16:00:05Z"); // later pipeline AAVE, after the manual close
const PIPE_CLOSE = Date.parse("2026-12-03T16:30:00Z");
const DOGE_CLOSE = Date.parse("2026-12-02T23:22:09Z"); // 3 Dec 01:22 Sofia

function fill(partial: Partial<FillInput> & Pick<FillInput, "id" | "symbol" | "side">): FillInput {
  return {
    size: 1,
    price: 100,
    time: T0,
    realizedPnl: 0,
    ...partial,
  };
}

test("te-man- cids and the listed order/fill ids are manual; a later te-fade-AAVE is not", () => {
  assert.equal(isManualCid("te-man-AAVE-20261203161058"), true);
  assert.equal(isManualCid("te-man-ONDO-20261203161241-mclose"), true);
  assert.equal(isManualCid("te-man-XYZ-20261204120000"), true);
  assert.equal(isManualCid("te-fade-AAVE-20261203180000"), false);
  assert.equal(isManualCid("te-cu-ETH-20261203120529"), false);
  assert.equal(isManualFill({ id: "1c6d0fd1-8ffb-45c4-944a-47c3514fa1da" }), true);
  assert.equal(isManualFill({ orderId: "a35f8906-ab8a-4a16-8237-5de169e0e706" }), true);
  assert.equal(isManualFill({ id: "unrelated", orderId: "unrelated", cliOrdId: "te-fade-AAVE-20261203180000" }), false);
});

test("parseFills keeps cliOrdId and orderId", () => {
  const parsed = parseFills({
    fills: [
      {
        fill_id: "fill-1",
        symbol: "PF_AAVEUSD",
        side: "buy",
        order_id: "a35f886a-6d46-4860-bf11-eab7b3ceb944",
        cliOrdId: "te-man-AAVE-20261203161058",
        size: 9.85,
        price: 90.79,
        fillTime: "2026-12-03T14:10:58.967Z",
        fillType: "taker",
        realized_pnl: 0,
      },
    ],
  });
  assert.equal(parsed[0].cliOrdId, "te-man-AAVE-20261203161058");
  assert.equal(parsed[0].orderId, "a35f886a-6d46-4860-bf11-eab7b3ceb944");
  assert.equal(isManualFill(parsed[0]), true);
});

test("closed trades, TODAY, and Performance drop te-man- trips but keep a later pipeline AAVE", () => {
  const fills: FillInput[] = [
    fill({
      id: "8d503a28-fa5a-41d1-b62a-9c7a94314704",
      symbol: "PF_AAVEUSD",
      side: "buy",
      size: 9.85,
      price: 90.79,
      time: T0,
      cliOrdId: "te-man-AAVE-20261203161058",
      orderId: "a35f886a-6d46-4860-bf11-eab7b3ceb944",
    }),
    fill({
      id: "1c6d0fd1-8ffb-45c4-944a-47c3514fa1da",
      symbol: "PF_AAVEUSD",
      side: "sell",
      size: 9.85,
      price: 89.82,
      time: T1,
      realizedPnl: -9.5551,
      cliOrdId: "te-man-AAVE-20261203161058-mclose",
      orderId: "a35f8ca8-10f3-4236-8ae8-1a153d70ddbc",
    }),
    fill({
      id: "ondo-open",
      symbol: "PF_ONDOUSD",
      side: "buy",
      size: 3412,
      price: 0.2658,
      time: T0 + 100_000,
      cliOrdId: "te-man-ONDO-20261203161241",
      orderId: "a35f8906-ab8a-4a16-8237-5de169e0e706",
    }),
    fill({
      id: "ondo-close",
      symbol: "PF_ONDOUSD",
      side: "sell",
      size: 3412,
      price: 0.2644,
      time: T1 + 200,
      realizedPnl: -4.9791,
      cliOrdId: "te-man-ONDO-20261203161241-mclose",
      orderId: "a35f8ca8-68ad-49b4-8323-f991bceb0087",
    }),
    fill({
      id: "doge-close",
      symbol: "PF_DOGEUSD",
      side: "buy",
      size: 6222,
      price: 0.05753,
      time: DOGE_CLOSE,
      realizedPnl: 10.8885,
      cliOrdId: "te-fade-DOGE-20261201101220-tp",
    }),
    fill({
      id: "doge-open",
      symbol: "PF_DOGEUSD",
      side: "sell",
      size: 6222,
      price: 0.05928,
      time: Date.parse("2026-12-01T08:12:21Z"),
      cliOrdId: "te-fade-DOGE-20261201101220",
    }),
    fill({
      id: "pipe-aave-open",
      symbol: "PF_AAVEUSD",
      side: "buy",
      size: 2,
      price: 90,
      time: PIPE_OPEN,
      cliOrdId: "te-fade-AAVE-20261203180000",
      orderId: "pipeline-aave-order",
    }),
    fill({
      id: "pipe-aave-close",
      symbol: "PF_AAVEUSD",
      side: "sell",
      size: 2,
      price: 92,
      time: PIPE_CLOSE,
      realizedPnl: 4,
      cliOrdId: "te-fade-AAVE-20261203180000-tp",
      orderId: "pipeline-aave-close",
    }),
  ];
  const ledger: LedgerInput[] = [
    {
      id: "man-aave-cash",
      kind: "trade",
      execution: "1c6d0fd1-8ffb-45c4-944a-47c3514fa1da",
      contract: "PF_AAVEUSD",
      asset: "USD",
      time: T1,
      fee: 0.44,
      realizedPnl: -9.5551,
      realizedFunding: 0,
      liquidationFee: null,
      tradePrice: 89.82,
    },
    {
      id: "pipe-aave-cash",
      kind: "trade",
      execution: "pipe-aave-close",
      contract: "PF_AAVEUSD",
      asset: "USD",
      time: PIPE_CLOSE,
      fee: 0.1,
      realizedPnl: 4,
      realizedFunding: 0,
      liquidationFee: null,
      tradePrice: 92,
    },
  ];

  const book = closedTradeBook(fills, ledger);
  const coins = book.trips.map((trip) => trip.coin).sort();
  assert.deepEqual(coins, ["AAVE", "DOGE"]);
  const aave = book.trips.find((trip) => trip.coin === "AAVE");
  assert.ok(aave);
  assert.equal(aave.openedAt, PIPE_OPEN);
  assert.ok(Math.abs(aave.pnlUsd - 3.9) < 1e-9); // 4 realized minus 0.1 fee
  assert.equal(book.trips.some((trip) => trip.openedAt === T0 || trip.openedAt === T0 + 100_000), false);

  const today = todaySummary({ closes: book.trips, account: null, entries: 6, entriesCap: 20, now: PIPE_CLOSE });
  assert.equal(today.closed, 2); // DOGE + later pipeline AAVE; manuals gone
  assert.equal(today.wins, 2);
  assert.equal(today.losses, 0);
  assert.equal(today.entries, 6);

  const perf = buildRoundTrips(fills, ledger);
  assert.equal(perf.trades.some((trade) => trade.symbol === "PF_ONDOUSD"), false);
  assert.equal(perf.trades.filter((trade) => trade.symbol === "PF_AAVEUSD").length, 1);
  assert.equal(perf.trades.find((trade) => trade.symbol === "PF_AAVEUSD")?.openedAt, PIPE_OPEN);
  // manual close cash must not leak in as an orphan
  assert.equal(perf.orphans.some((cash) => Math.abs(cash.pnlUsd + 9.9951) < 0.01), false);
});

test("excludeManualHistory drops listed fills even without a te-man- cid", () => {
  const fills: FillInput[] = [
    fill({
      id: "1c6d0fd1-8ffb-45c4-944a-47c3514fa1da",
      symbol: "PF_AAVEUSD",
      side: "sell",
      orderId: "a35f8ca8-10f3-4236-8ae8-1a153d70ddbc",
    }),
    fill({ id: "keep", symbol: "PF_ETHUSD", side: "sell", cliOrdId: "te-cu-ETH-20261203120529" }),
  ];
  const cleaned = excludeManualHistory(fills, []);
  assert.equal(cleaned.fills.length, 1);
  assert.equal(cleaned.fills[0].id, "keep");
});

const HYPE_OPEN = Date.parse("2026-12-04T17:08:06.088Z"); // 19:08:06 Europe/Sofia
const HYPE_CLOSE = Date.parse("2026-12-04T19:03:57Z"); // 21:03:57 Europe/Sofia
const HYPE_ENTRY_ORDER = "a361cabe-1021-4f7d-9a47-9dd5cbe2a4c9";
const HYPE_CLOSE_ORDER = "edd306f9-1b92-4b1a-afa2-68ab580d1023";

test("the 4 Dec manual HYPE short is excluded by order/fill id, not by coin", () => {
  assert.equal(isManualFill({ orderId: HYPE_ENTRY_ORDER }), true);
  assert.equal(isManualFill({ orderId: HYPE_CLOSE_ORDER }), true);
  assert.equal(isManualFill({ id: "cacdff4d-0a20-4630-96f2-80746ce5afc1" }), true);
  assert.equal(isManualFill({ id: "55bd2092-9b4a-48f3-9550-9f10b59d1b66" }), true);
  assert.equal(isManualFill({ id: "159ee069-9aa4-4d80-ae9e-b0a8e8321dce" }), true);
  assert.equal(isManualFill({ id: "e7b3bb3e-64f8-4f98-9189-e08fff96b13b" }), true);
  assert.equal(isManualFill({ id: "9c0b19b0-5975-4d5f-b3e1-0f57a2372855" }), true);
  // a later pipeline HYPE still counts; never match on the coin alone
  assert.equal(isManualFill({ id: "later-hype", orderId: "later-hype-order", cliOrdId: "te-fade-HYPE-20261205000000" }), false);
  assert.equal(isManualCid("te-o3-HYPE-20261204210003"), false);

  const fills: FillInput[] = [
    fill({
      id: "cacdff4d-0a20-4630-96f2-80746ce5afc1",
      symbol: "PF_HYPEUSD",
      side: "sell",
      size: 31.8,
      price: 62.056,
      time: HYPE_OPEN,
      orderId: HYPE_ENTRY_ORDER,
    }),
    fill({
      id: "9c0b19b0-5975-4d5f-b3e1-0f57a2372855",
      symbol: "PF_HYPEUSD",
      side: "sell",
      size: 2,
      price: 62.055,
      time: HYPE_OPEN,
      orderId: HYPE_ENTRY_ORDER,
    }),
    fill({
      id: "e7b3bb3e-64f8-4f98-9189-e08fff96b13b",
      symbol: "PF_HYPEUSD",
      side: "buy",
      size: 1.4,
      price: 63.001,
      time: HYPE_CLOSE,
      realizedPnl: -1.32308284024,
      orderId: HYPE_CLOSE_ORDER,
    }),
    fill({
      id: "159ee069-9aa4-4d80-ae9e-b0a8e8321dce",
      symbol: "PF_HYPEUSD",
      side: "buy",
      size: 7.4,
      price: 63.005,
      time: HYPE_CLOSE,
      realizedPnl: -7.02303786982,
      orderId: HYPE_CLOSE_ORDER,
    }),
    fill({
      id: "55bd2092-9b4a-48f3-9550-9f10b59d1b66",
      symbol: "PF_HYPEUSD",
      side: "buy",
      size: 25,
      price: 63.005,
      time: HYPE_CLOSE,
      realizedPnl: -23.72647928994,
      orderId: HYPE_CLOSE_ORDER,
    }),
    fill({
      id: "doge-close",
      symbol: "PF_DOGEUSD",
      side: "buy",
      size: 6222,
      price: 0.05753,
      time: DOGE_CLOSE,
      realizedPnl: 10.8885,
      cliOrdId: "te-fade-DOGE-20261201101220-tp",
    }),
    fill({
      id: "doge-open",
      symbol: "PF_DOGEUSD",
      side: "sell",
      size: 6222,
      price: 0.05928,
      time: Date.parse("2026-12-01T08:12:21Z"),
      cliOrdId: "te-fade-DOGE-20261201101220",
    }),
    fill({
      id: "pipe-hype-open",
      symbol: "PF_HYPEUSD",
      side: "sell",
      size: 10,
      price: 60,
      time: Date.parse("2026-12-05T10:00:00Z"),
      cliOrdId: "te-fade-HYPE-20261205120000",
      orderId: "pipeline-hype-order",
    }),
    fill({
      id: "pipe-hype-close",
      symbol: "PF_HYPEUSD",
      side: "buy",
      size: 10,
      price: 59,
      time: Date.parse("2026-12-05T12:00:00Z"),
      realizedPnl: 10,
      cliOrdId: "te-fade-HYPE-20261205120000-tp",
      orderId: "pipeline-hype-close",
    }),
  ];

  const book = closedTradeBook(fills, []);
  assert.equal(book.trips.some((trip) => trip.coin === "HYPE" && trip.openedAt === HYPE_OPEN), false);
  assert.equal(book.trips.some((trip) => trip.coin === "DOGE"), true);
  const later = book.trips.find((trip) => trip.coin === "HYPE");
  assert.ok(later);
  assert.equal(later.openedAt, Date.parse("2026-12-05T10:00:00Z"));
  assert.ok(later.pnlUsd > 0);

  const today = todaySummary({ closes: book.trips, account: null, entries: 1, entriesCap: 20, now: Date.parse("2026-12-04T22:00:00+02:00") });
  assert.equal(today.closed, 2); // DOGE + later pipeline HYPE; manual HYPE gone
  assert.equal(today.wins, 2);
  assert.equal(today.losses, 0);
  assert.equal(book.trips.some((trip) => trip.openedAt === HYPE_OPEN), false);

  const perf = buildRoundTrips(fills, []);
  assert.equal(perf.trades.some((trade) => trade.openedAt === HYPE_OPEN), false);
  assert.equal(perf.trades.some((trade) => trade.symbol === "PF_HYPEUSD" && trade.openedAt === Date.parse("2026-12-05T10:00:00Z")), true);
});

test("the 5 Dec te-man-XRP short is manual and stays out, along with other te-man- cids", () => {
  assert.equal(isManualCid("te-man-XRP-20261205005610"), true);
  assert.equal(isManualCid("te-man-XRP-20261205005610-tp1"), true);
  assert.equal(isManualCid("te-man-XRP-20261205005610-tp2"), true);
  assert.equal(isManualCid("te-man-XRP-20261205005610-mclose"), true);
  assert.equal(isManualCid("te-man-AAVE-20261203161058"), true);
  assert.equal(isManualCid("te-man-AAVE-20261203161058-tp1"), true);
  assert.equal(isManualCid("te-man-ONDO-20261203161241-mclose"), true);
  assert.equal(isManualFill({ orderId: "a362473c-6308-4c33-93a9-d6468c7a4d5c", cliOrdId: "te-man-XRP-20261205005610" }), true);
  for (const suffix of ["tp", "tp1", "tp2", "tp3", "sl", "slb2", "mclose", "trail", "tstop", "close"]) {
    assert.equal(baseCid(`te-o3-PUMP-20261204180000-${suffix}`), "te-o3-PUMP-20261204180000", suffix);
  }

  const xrp = "te-man-XRP-20261205005610";
  const open = Date.parse("2026-12-04T22:56:10Z");
  const fills: FillInput[] = [
    fill({ id: "xrp-o", symbol: "PF_XRPUSD", side: "sell", size: 3, price: 2, time: open, cliOrdId: xrp, orderId: "a362473c-6308-4c33-93a9-d6468c7a4d5c" }),
    fill({ id: "xrp-1", symbol: "PF_XRPUSD", side: "buy", size: 1, price: 1.9, time: open + 60_000, realizedPnl: 4.4528, cliOrdId: `${xrp}-tp1` }),
    fill({ id: "xrp-2", symbol: "PF_XRPUSD", side: "buy", size: 1, price: 1.8, time: open + 120_000, realizedPnl: 8.8451, cliOrdId: `${xrp}-tp2` }),
    fill({ id: "xrp-3", symbol: "PF_XRPUSD", side: "buy", size: 1, price: 1.7, time: open + 180_000, realizedPnl: 5.6991, cliOrdId: `${xrp}-mclose` }),
    fill({ id: "aave-o", symbol: "PF_AAVEUSD", side: "buy", size: 1, price: 90, time: T0, cliOrdId: "te-man-AAVE-20261203161058" }),
    fill({ id: "aave-c", symbol: "PF_AAVEUSD", side: "sell", size: 1, price: 89, time: T1, realizedPnl: -9, cliOrdId: "te-man-AAVE-20261203161058-mclose" }),
  ];
  const ledger: LedgerInput[] = [
    { id: "lx1", kind: "trade", execution: "xrp-1", contract: "PF_XRPUSD", asset: "USD", time: open + 60_000, fee: 0, realizedPnl: 4.4528, realizedFunding: 0, liquidationFee: 0, tradePrice: 1.9 },
    { id: "lx2", kind: "trade", execution: "xrp-2", contract: "PF_XRPUSD", asset: "USD", time: open + 120_000, fee: 0, realizedPnl: 8.8451, realizedFunding: 0, liquidationFee: 0, tradePrice: 1.8 },
    { id: "lx3", kind: "trade", execution: "xrp-3", contract: "PF_XRPUSD", asset: "USD", time: open + 180_000, fee: 0, realizedPnl: 5.6991, realizedFunding: 0, liquidationFee: 0, tradePrice: 1.7 },
  ];
  const book = closedTradeBook(fills, ledger);
  assert.equal(book.trips.some((trip) => trip.coin === "XRP"), false);
  assert.equal(book.trips.some((trip) => trip.coin === "AAVE"), false);

  const summary = todaySummary({ closes: book.trips, account: null, entries: null, entriesCap: null, now: open + 200_000 });
  assert.equal(summary.closed, 0);
  assert.equal(summary.wins, null);
  assert.equal(summary.losses, null);

  const perf = buildRoundTrips(fills, ledger);
  assert.equal(perf.trades.some((trade) => trade.symbol === "PF_XRPUSD"), false);
  assert.equal(perf.trades.some((trade) => trade.symbol === "PF_AAVEUSD"), false);
});

test("three take-profit exits of one entry are one closed trade, win or loss on the sum", () => {
  const cid = "te-o3-PUMP-20261204180000";
  const t0 = Date.parse("2026-12-04T16:00:00Z");
  const fills: FillInput[] = [
    fill({ id: "e1", symbol: "PF_PUMPUSD", side: "sell", size: 3, price: 1, time: t0, cliOrdId: cid }),
    fill({ id: "c1", symbol: "PF_PUMPUSD", side: "buy", size: 3, price: 0.9, time: t0 + 60_000, realizedPnl: 10, cliOrdId: `${cid}-tp1` }),
    fill({ id: "e2", symbol: "PF_PUMPUSD", side: "sell", size: 2, price: 0.9, time: t0 + 61_000, cliOrdId: cid }),
    fill({ id: "c2", symbol: "PF_PUMPUSD", side: "buy", size: 2, price: 0.8, time: t0 + 120_000, realizedPnl: -4, cliOrdId: `${cid}-tp2` }),
    fill({ id: "e3", symbol: "PF_PUMPUSD", side: "sell", size: 1, price: 0.8, time: t0 + 121_000, cliOrdId: cid }),
    fill({ id: "c3", symbol: "PF_PUMPUSD", side: "buy", size: 1, price: 0.7, time: t0 + 180_000, realizedPnl: 30.9445, cliOrdId: `${cid}-tp3` }),
  ];
  const book = closedTradeBook(fills, []);
  const rows = book.trips.filter((trip) => trip.coin === "PUMP");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].strategy, "trend_off3");
  assert.equal(rows[0].side, "short");
  assert.ok(rows[0].pnlUsd > 0);
  const summary = todaySummary({ closes: book.trips, account: null, entries: null, entriesCap: null, now: t0 + 200_000 });
  assert.equal(summary.closed, 1);
  assert.equal(summary.wins, 1);
  assert.equal(summary.losses, 0);

  const losing: FillInput[] = [
    fill({ id: "le1", symbol: "PF_PUMPUSD", side: "sell", size: 2, price: 1, time: t0, cliOrdId: "te-o3-PUMP-20261204190000" }),
    fill({ id: "lc1", symbol: "PF_PUMPUSD", side: "buy", size: 2, price: 1.1, time: t0 + 60_000, realizedPnl: 4, cliOrdId: "te-o3-PUMP-20261204190000-tp1" }),
    fill({ id: "le2", symbol: "PF_PUMPUSD", side: "sell", size: 2, price: 1.1, time: t0 + 61_000, cliOrdId: "te-o3-PUMP-20261204190000" }),
    fill({ id: "lc2", symbol: "PF_PUMPUSD", side: "buy", size: 2, price: 1.4, time: t0 + 120_000, realizedPnl: -12, cliOrdId: "te-o3-PUMP-20261204190000-tp2" }),
  ];
  const lost = closedTradeBook(losing, []);
  assert.equal(lost.trips.length, 1);
  assert.ok(lost.trips[0].pnlUsd < 0);
  const lostSummary = todaySummary({ closes: lost.trips, account: null, entries: null, entriesCap: null, now: t0 + 200_000 });
  assert.equal(lostSummary.wins, 0);
  assert.equal(lostSummary.losses, 1);

  const perf = buildRoundTrips(fills, []);
  assert.equal(perf.trades.filter((trade) => trade.symbol === "PF_PUMPUSD").length, 1);
  assert.ok(perf.trades[0].pnlUsd > 0);
});

test("later te-man- FET cash does not leak into the same-day tsmom short", () => {
  const manual = "te-man-FET-20261207082705";
  const tsmom = "te-tm-FET-20261207180006";
  const manOpen = Date.parse("2026-12-07T06:27:07Z");
  const manClose = Date.parse("2026-12-07T13:33:56Z");
  const tmOpen = Date.parse("2026-12-07T16:00:07Z");
  const tp1At = Date.parse("2026-12-07T17:34:28Z");
  const stopAt = Date.parse("2026-12-07T22:00:19Z");
  const fills: FillInput[] = [
    fill({ id: "man-open", symbol: "PF_FETUSD", side: "buy", size: 1884, price: 0.09437, time: manOpen, cliOrdId: manual }),
    fill({
      id: "man-close",
      symbol: "PF_FETUSD",
      side: "sell",
      size: 1884,
      price: 0.09206,
      time: manClose,
      realizedPnl: -4.352,
      cliOrdId: `${manual}-close`,
    }),
    fill({ id: "tm-open", symbol: "PF_FETUSD", side: "sell", size: 1086, price: 0.09386, time: tmOpen, cliOrdId: tsmom }),
    fill({
      id: "tp1",
      symbol: "PF_FETUSD",
      side: "buy",
      size: 362,
      price: 0.09097,
      time: tp1At,
      realizedPnl: 1.0462,
      cliOrdId: `${tsmom}-tp1`,
    }),
    fill({
      id: "sl-a",
      symbol: "PF_FETUSD",
      side: "buy",
      size: 438,
      price: 0.09415,
      time: stopAt,
      realizedPnl: -0.127,
      cliOrdId: `${tsmom}-slb1`,
    }),
    fill({
      id: "sl-b",
      symbol: "PF_FETUSD",
      side: "buy",
      size: 286,
      price: 0.09414,
      time: stopAt,
      realizedPnl: -0.0801,
      cliOrdId: `${tsmom}-slb1`,
    }),
  ];
  const cash = (
    id: string,
    time: number,
    fee: number | null,
    realizedPnl: number | null,
    realizedFunding: number | null,
    execution: string | null,
    kind: LedgerInput["kind"] = "trade",
  ): LedgerInput => ({
    id,
    kind,
    execution,
    contract: "pf_fetusd",
    asset: "USD",
    time,
    fee,
    realizedPnl,
    realizedFunding,
    liquidationFee: null,
    tradePrice: null,
  });
  const ledger: LedgerInput[] = [
    cash("man-open", manOpen, 0.0889, 0, 0, "man-open"),
    cash("man-close", manClose, 0.0867, -4.352, 0.0025, "man-close"),
    cash("tm-open", tmOpen, 0.051, 0, 0, "tm-open"),
    cash("tp1", tp1At, 0.0066, 1.0462, -0.0045, "tp1"),
    cash("sl-a", stopAt, 0.0206, -0.127, 0, "sl-a"),
    cash("sl-b", stopAt, 0.0135, -0.0801, 0, "sl-b"),
    cash("fund-17", Date.parse("2026-12-07T17:00:00Z"), null, null, -0.0131, null, "funding"),
    cash("fund-22", Date.parse("2026-12-07T22:00:00Z"), null, null, -0.0019, null, "funding"),
  ];

  const book = closedTradeBook(fills, ledger);
  const fet = book.trips.filter((trip) => trip.coin === "FET");
  assert.equal(fet.length, 1);
  assert.equal(fet[0].side, "short");
  assert.equal(fet[0].strategy, "tsmom");
  assert.ok(Math.abs(fet[0].pnlUsd - 0.7279) < 1e-6);
});

test("the 17 Dec 2026 LTC long counts in Win Rate and the trade total; other manual trades still do not", () => {
  assert.equal(isManualCid("te-man-LTC-20261217143000"), false);
  assert.equal(isManualCid("te-man-LTC-20261217143000-close"), false);
  assert.equal(isManualCid("te-man-LTC-20261218090000"), true);
  assert.equal(isManualCid("te-man-ETH-20261217143000"), true);

  const open = Date.parse("2026-12-17T12:30:00Z"); // 14:30 Sofia
  const close = Date.parse("2026-12-17T16:00:00Z");
  const viaCid = closedTradeBook([
    fill({ id: "l1", symbol: "PF_LTCUSD", side: "buy", size: 5, price: 80, time: open, cliOrdId: "te-man-LTC-20261217143000" }),
    fill({ id: "l2", symbol: "PF_LTCUSD", side: "sell", size: 5, price: 82, time: close, cliOrdId: "te-man-LTC-20261217143000-close" }),
  ]).trips;
  assert.equal(viaCid.length, 1);
  assert.equal(viaCid[0].strategy, "manual");
  assert.equal(viaCid[0].side, "long");

  const direct = closedTradeBook([
    fill({ id: "d1", symbol: "PF_LTCUSD", side: "buy", size: 5, price: 80, time: open }),
    fill({ id: "d2", symbol: "PF_LTCUSD", side: "sell", size: 5, price: 79, time: close }),
  ]).trips;
  assert.equal(direct[0].strategy, "manual");

  const otherDay = closedTradeBook([
    fill({ id: "o1", symbol: "PF_LTCUSD", side: "buy", size: 5, price: 80, time: Date.parse("2026-12-16T12:00:00Z") }),
    fill({ id: "o2", symbol: "PF_LTCUSD", side: "sell", size: 5, price: 81, time: Date.parse("2026-12-16T14:00:00Z") }),
  ]).trips;
  assert.equal(otherDay[0].strategy, null);

  const shortSameDay = closedTradeBook([
    fill({ id: "s1", symbol: "PF_LTCUSD", side: "sell", size: 5, price: 80, time: open }),
    fill({ id: "s2", symbol: "PF_LTCUSD", side: "buy", size: 5, price: 79, time: close }),
  ]).trips;
  assert.equal(shortSameDay[0].strategy, null);

  const tagged = closedTradeBook([
    fill({ id: "t1", symbol: "PF_LTCUSD", side: "buy", size: 5, price: 80, time: open, cliOrdId: "te-sq-LTC-20261217123000" }),
    fill({ id: "t2", symbol: "PF_LTCUSD", side: "sell", size: 5, price: 81, time: close, cliOrdId: "te-sq-LTC-20261217123000-tp" }),
  ]).trips;
  assert.equal(tagged[0].strategy, "squeeze_g7");
});
