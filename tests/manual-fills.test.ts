import assert from "node:assert/strict";
import test from "node:test";
import { parseFills } from "../lib/kraken-history.ts";
import { isManualCid, isManualFill, excludeManualHistory } from "../lib/manual-fills.ts";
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
