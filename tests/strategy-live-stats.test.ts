import assert from "node:assert/strict";
import test from "node:test";
import { formatUsd } from "../lib/format.ts";
import { formatWinRate, strategyBoard } from "../lib/strategy-board.ts";
import { strategyFromCliOrdId, strategyFromCliOrdIds } from "../lib/strategy-cid.ts";
import { applyLiveCloseStats, liveStrategyStats } from "../lib/strategy-live-stats.ts";
import { closedTradeBook } from "../lib/recent-closes.ts";
import type { FillInput, LedgerInput } from "../lib/performance.ts";
import type { RecentClose } from "../lib/types.ts";

function close(partial: Partial<RecentClose> & Pick<RecentClose, "coin" | "pnlUsd" | "closedAt" | "strategy">): RecentClose {
  return {
    side: "short",
    entry: 1,
    exit: 1,
    size: 1,
    openedAt: partial.closedAt - 3_600_000,
    estimate: false,
    ...partial,
  };
}

/** The 11 live Kraken closes from 3 Dec 2026 00:00 Sofia, same book as the Closed trades panel. */
const LIVE_11: RecentClose[] = [
  close({ coin: "DOGE", side: "short", pnlUsd: 10.7053, closedAt: Date.parse("2026-12-03T01:22:09+02:00"), strategy: "bb_fade" }),
  close({ coin: "PORTAL", pnlUsd: 31.9145, closedAt: Date.parse("2026-12-03T11:39:12+02:00"), strategy: "btc_catchup" }),
  close({ coin: "STRK", pnlUsd: -30.7413, closedAt: Date.parse("2026-12-03T12:22:52+02:00"), strategy: "btc_catchup" }),
  close({ coin: "SOL", pnlUsd: 8.9639, closedAt: Date.parse("2026-12-03T12:50:41+02:00"), strategy: "btc_catchup" }),
  close({ coin: "LTC", pnlUsd: 16.5907, closedAt: Date.parse("2026-12-03T13:11:05+02:00"), strategy: "btc_catchup" }),
  close({ coin: "ASTER", pnlUsd: 7.3799, closedAt: Date.parse("2026-12-03T13:12:23+02:00"), strategy: "btc_catchup" }),
  close({ coin: "ETH", pnlUsd: -30.7319, closedAt: Date.parse("2026-12-03T16:11:09+02:00"), strategy: "btc_catchup" }),
  close({ coin: "AAVE", side: "long", pnlUsd: -8.0964, closedAt: Date.parse("2026-12-03T20:05:24+02:00"), strategy: "bb_fade" }),
  close({ coin: "ONDO", side: "long", pnlUsd: -8.8842, closedAt: Date.parse("2026-12-03T20:05:25+02:00"), strategy: "bb_fade" }),
  close({ coin: "DOGE", side: "long", pnlUsd: -11.5389, closedAt: Date.parse("2026-12-03T20:05:25+02:00"), strategy: "bb_fade" }),
  close({ coin: "SUI", side: "long", pnlUsd: -12.2701, closedAt: Date.parse("2026-12-03T20:05:25+02:00"), strategy: "bb_fade" }),
];

test("cliOrdId prefixes map to the live strategies; manuals and unknown tags do not", () => {
  assert.equal(strategyFromCliOrdId("te-fade-SUI-20261203180004"), "bb_fade");
  assert.equal(strategyFromCliOrdId("te-fade-DOGE-20261201101220-tp"), "bb_fade");
  assert.equal(strategyFromCliOrdId("te-fade-AAVE-20261203180004-mclose"), "bb_fade");
  assert.equal(strategyFromCliOrdId("te-cu-ETH-20261203120529"), "btc_catchup");
  assert.equal(strategyFromCliOrdId("te-cu-STRK-20261203120541-sl"), "btc_catchup");
  assert.equal(strategyFromCliOrdId("te-t8-BTC-20261204000000"), "trend_8h");
  assert.equal(strategyFromCliOrdId("te-o1-ETH-20261204000000-tp"), "trend_off1");
  assert.equal(strategyFromCliOrdId("te-o2-SOL-20261204000000-tclose"), "trend_off2");
  assert.equal(strategyFromCliOrdId("te-o3-LINK-20261204000000"), "trend_off3");
  assert.equal(strategyFromCliOrdId("te-lh-ASTER-20261205000004"), "short_lh");
  assert.equal(strategyFromCliOrdId("te-sf-INJ-20261205000004-sl"), "short_fund");
  assert.equal(strategyFromCliOrdId("te-cl-ETH-20261205020000"), "cap_long");
  assert.equal(strategyFromCliOrdId("te-cl-ETH-20261205020000-tp"), "cap_long");
  assert.equal(strategyFromCliOrdId("te-cl-ETH-20261205020000-sl"), "cap_long");
  assert.equal(strategyFromCliOrdId("te-cl-ETH-20261205020000-slb2"), "cap_long");
  assert.equal(strategyFromCliOrdId("te-cl-ETH-20261205020000-tstop"), "cap_long");
  assert.equal(strategyFromCliOrdId("te-cl-ETH-20261205020000-close"), "cap_long");
  assert.equal(strategyFromCliOrdId("te-tm-BNB-20261205180004"), "tsmom");
  assert.equal(strategyFromCliOrdId("te-tm-BNB-20261205180004-tp"), "tsmom");
  assert.equal(strategyFromCliOrdId("te-tm-BNB-20261205180004-sl"), "tsmom");
  assert.equal(strategyFromCliOrdId("te-tm-BNB-20261205180004-slb2"), "tsmom");
  assert.equal(strategyFromCliOrdId("te-tm-BNB-20261205180004-tstop"), "tsmom");
  assert.equal(strategyFromCliOrdId("te-tm-BNB-20261205180004-close"), "tsmom");
  assert.equal(strategyFromCliOrdId("te-tm-FET-20261207180004"), "tsmom");
  assert.equal(strategyFromCliOrdId("te-tl-ETH-20261205185000"), "tsmom_long");
  assert.equal(strategyFromCliOrdId("te-tl-ETH-20261205185000-tp"), "tsmom_long");
  assert.equal(strategyFromCliOrdId("te-tl-ETH-20261205185000-sl"), "tsmom_long");
  assert.equal(strategyFromCliOrdId("te-tl-ETH-20261205185000-slb2"), "tsmom_long");
  assert.equal(strategyFromCliOrdId("te-tl-ETH-20261205185000-tstop"), "tsmom_long");
  assert.equal(strategyFromCliOrdId("te-tl-ETH-20261205185000-close"), "tsmom_long");
  assert.equal(strategyFromCliOrdId("te-vr-SOL-20261208160300"), "vwap_rej");
  assert.equal(strategyFromCliOrdId("te-vr-SOL-20261208160300-tstop"), "vwap_rej");
  assert.equal(strategyFromCliOrdId("te-vr-SOL-20261208160300-trail"), "vwap_rej");
  assert.equal(strategyFromCliOrdId("te-dc-BTC-20261208170700"), "donchian55");
  assert.equal(strategyFromCliOrdId("te-dc-BTC-20261208170700-tstop"), "donchian55");
  assert.equal(strategyFromCliOrdId("te-dc-BTC-20261208170700-trail"), "donchian55");
  assert.equal(strategyFromCliOrdId("te-cb-ETH-20261208180200"), "cap_bounce");
  assert.equal(strategyFromCliOrdId("te-cb-ETH-20261208180200-tstop"), "cap_bounce");
  assert.equal(strategyFromCliOrdId("te-cb-ETH-20261208180200-trail"), "cap_bounce");
  for (const [tag, id] of [
    ["ab", "adx_brk"],
    ["ik", "ichi_tk"],
    ["dh", "div_hbear"],
    ["e5", "ema50_rej"],
    ["lhd", "lh_daily"],
    ["rr", "rs_rot_h5"],
  ] as const) {
    assert.equal(strategyFromCliOrdId(`te-${tag}-ETH-20261215103214`), id);
    for (const suffix of ["tp", "sl", "trail", "tstop", "mclose", "close", "slb2"]) {
      assert.equal(strategyFromCliOrdId(`te-${tag}-ETH-20261215103214-${suffix}`), id, `${tag}-${suffix}`);
    }
  }
  assert.equal(strategyFromCliOrdId("te-lh-ETH-20261215103214-close"), "short_lh");
  assert.equal(strategyFromCliOrdId("te-lhd-ETH-20261215110631"), "lh_daily");
  assert.equal(strategyFromCliOrdId("te-NEAR-20261129093431"), "trend");
  assert.equal(strategyFromCliOrdId("te-ETH-20261203120000-sl"), "trend");
  assert.equal(strategyFromCliOrdId("te-man-AAVE-20261203161058"), null);
  assert.equal(strategyFromCliOrdId("te-man-XRP-20261205005610"), null);
  assert.equal(strategyFromCliOrdId("te-man-XRP-20261205005610-mclose"), null);
  assert.equal(strategyFromCliOrdId("te-man-ONDO-20261203161241-mclose"), null);
  assert.equal(strategyFromCliOrdId("te-eth-scalp-timeexit"), null);
  assert.equal(strategyFromCliOrdId(null), null);
  assert.equal(strategyFromCliOrdId(""), null);
  assert.equal(strategyFromCliOrdIds(["te-fade-SUI-20261203180004", "te-fade-SUI-20261203180004-mclose"]), "bb_fade");
  assert.equal(strategyFromCliOrdIds([null, "te-cu-ETH-20261203120529-sl"]), "btc_catchup");
  assert.equal(strategyFromCliOrdIds([null, ""]), null);
});

test("TRADES, WIN % and P&L ALL use the same 11 live Kraken closes since 3 Dec 00:00 Sofia", () => {
  const before = close({ coin: "OLD", pnlUsd: 99, closedAt: Date.parse("2026-12-02T23:59:59+02:00"), strategy: "bb_fade" });
  const untagged = close({ coin: "X", pnlUsd: 5, closedAt: Date.parse("2026-12-03T12:00:00+02:00"), strategy: null });
  const by = liveStrategyStats([...LIVE_11, before, untagged]);
  assert.equal(
    Object.values(by).reduce((sum, row) => sum + row.trades, 0),
    11,
  );
  assert.equal(by.bb_fade.trades, 5);
  assert.equal(by.bb_fade.wins, 1);
  assert.equal(by.bb_fade.losses, 4);
  assert.equal(by.bb_fade.winRate, 1 / 5);
  assert.equal(Number(by.bb_fade.pnlAll.toFixed(4)), -30.0843);
  assert.equal(formatWinRate(by.bb_fade.winRate), "20%");
  assert.equal(formatUsd(by.bb_fade.pnlAll), "-$30.08");

  assert.equal(by.btc_catchup.trades, 6);
  assert.equal(by.btc_catchup.wins, 4);
  assert.equal(by.btc_catchup.losses, 2);
  assert.equal(by.btc_catchup.winRate, 4 / 6);
  assert.equal(Number(by.btc_catchup.pnlAll.toFixed(4)), 3.3758);
  assert.equal(formatWinRate(by.btc_catchup.winRate), "67%");
  assert.equal(formatUsd(by.btc_catchup.pnlAll), "+$3.38");

  for (const id of ["trend", "trend_8h", "trend_off1", "trend_off2", "trend_off3", "cap_long", "adx_brk", "ichi_tk", "div_hbear", "ema50_rej", "lh_daily", "rs_rot_h5"]) {
    assert.equal(by[id].trades, 0);
    assert.equal(by[id].wins, 0);
    assert.equal(by[id].losses, 0);
    assert.equal(by[id].winRate, null);
    assert.equal(by[id].pnlAll, 0);
    assert.equal(formatWinRate(by[id].winRate), "—");
    assert.equal(formatUsd(by[id].pnlAll), "$0.00");
  }

  const posted = strategyBoard(null).map((row) =>
    row.id === "bb_fade" ? { ...row, closedToday: 0, pnlToday: 0, pnlAll: -28.56, winRate: 0.2 } : { ...row, pnlAll: 8.66, winRate: 0.67 },
  );
  const rows = applyLiveCloseStats(posted, [...LIVE_11, before, untagged]);
  const fade = rows.find((row) => row.id === "bb_fade");
  const catchup = rows.find((row) => row.id === "btc_catchup");
  const trend = rows.find((row) => row.id === "trend");
  assert.ok(fade && catchup && trend);
  assert.equal(fade.trades, 5);
  assert.equal(fade.winRate, 1 / 5);
  assert.equal(Number(fade.pnlAll!.toFixed(4)), -30.0843);
  assert.equal(fade.closedToday, 0);
  assert.equal(fade.pnlToday, 0);
  assert.equal(catchup.trades, 6);
  assert.equal(catchup.winRate, 4 / 6);
  assert.equal(Number(catchup.pnlAll!.toFixed(4)), 3.3758);
  assert.equal(trend.trades, 0);
  assert.equal(trend.winRate, null);
  assert.equal(trend.pnlAll, 0);
});

function fill(partial: Partial<FillInput> & Pick<FillInput, "id" | "symbol" | "side">): FillInput {
  return { size: 1, price: 100, time: Date.parse("2026-12-03T10:00:00Z"), realizedPnl: 0, ...partial };
}

test("closedTradeBook tags each live trip from its te- cliOrdId and leaves manuals out", () => {
  const open = Date.parse("2026-12-03T16:00:00Z");
  const closeAt = Date.parse("2026-12-03T18:00:00Z");
  const cuOpen = Date.parse("2026-12-03T10:00:00Z");
  const cuClose = Date.parse("2026-12-03T12:00:00Z");
  const manOpen = Date.parse("2026-12-03T14:00:00Z");
  const manClose = Date.parse("2026-12-03T14:10:00Z");
  const fills: FillInput[] = [
    fill({ id: "fade-o", symbol: "PF_SUIUSD", side: "buy", size: 10, price: 0.65, time: open, cliOrdId: "te-fade-SUI-20261203180004" }),
    fill({ id: "fade-c", symbol: "PF_SUIUSD", side: "sell", size: 10, price: 0.63, time: closeAt, cliOrdId: "te-fade-SUI-20261203180004-mclose" }),
    fill({ id: "cu-o", symbol: "PF_ETHUSD", side: "sell", size: 1, price: 1500, time: cuOpen, cliOrdId: "te-cu-ETH-20261203120529" }),
    fill({ id: "cu-c", symbol: "PF_ETHUSD", side: "buy", size: 1, price: 1520, time: cuClose, cliOrdId: "te-cu-ETH-20261203120529-sl" }),
    fill({ id: "man-o", symbol: "PF_AAVEUSD", side: "buy", size: 1, price: 90, time: manOpen, cliOrdId: "te-man-AAVE-20261203161058" }),
    fill({ id: "man-c", symbol: "PF_AAVEUSD", side: "sell", size: 1, price: 89, time: manClose, cliOrdId: "te-man-AAVE-20261203161058-mclose" }),
  ];
  const ledger: LedgerInput[] = [
    { id: "l1", kind: "trade", execution: "fade-c", contract: "PF_SUIUSD", asset: "USD", time: closeAt, fee: -0.1, realizedPnl: -2, realizedFunding: 0, liquidationFee: null, tradePrice: 0.63 },
    { id: "l2", kind: "trade", execution: "cu-c", contract: "PF_ETHUSD", asset: "USD", time: cuClose, fee: -0.1, realizedPnl: -20, realizedFunding: 0, liquidationFee: null, tradePrice: 1520 },
  ];
  const book = closedTradeBook(fills, ledger);
  const byCoin = Object.fromEntries(book.trips.map((trip) => [trip.coin, trip]));
  assert.equal(book.trips.length, 2);
  assert.equal(byCoin.SUI.strategy, "bb_fade");
  assert.equal(byCoin.ETH.strategy, "btc_catchup");
  assert.equal(book.trips.some((trip) => trip.coin === "AAVE"), false);
});
