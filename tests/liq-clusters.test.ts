import assert from "node:assert/strict";
import test from "node:test";
import { bandStep, btcLiqPositions, clusterLevels, compactUsd, countCoin, kPrice, pickWallets } from "../lib/liq-clusters";

const addr = (n: number) => `0x${n.toString(16).padStart(40, "0")}`;

test("pickWallets: largest accounts plus the most active ones, skips small, invalid and duplicate addresses", () => {
  const perf = (week: string) => [["day", { pnl: "0", roi: "0", vlm: "0" }], ["week", { pnl: "0", roi: "0", vlm: week }]];
  const board = {
    leaderboardRows: [
      { ethAddress: addr(1), accountValue: "150000.5", windowPerformances: perf("100") },
      { ethAddress: addr(2), accountValue: "9000000", windowPerformances: perf("5") },
      { ethAddress: "0xnotanaddress", accountValue: "99999999", windowPerformances: perf("1e12") },
      { ethAddress: addr(3), accountValue: "5000", windowPerformances: perf("1e12") }, // below the minimum
      { ethAddress: addr(2).toUpperCase().replace("0X", "0x"), accountValue: "9000000" },
      { ethAddress: addr(4), accountValue: "2500000", windowPerformances: perf("0") },
      { ethAddress: addr(5), accountValue: "20000", windowPerformances: perf("900000000") },
      { ethAddress: addr(6), accountValue: "30000", windowPerformances: perf("50000000") },
      { ethAddress: addr(7), accountValue: "40000" },
    ],
  };
  // 2 largest: addr2, addr4; then the 2 busiest of the rest: addr5, addr6
  assert.deepEqual(pickWallets(board, 2, 2), [addr(2), addr(4), addr(5), addr(6)]);
  assert.deepEqual(pickWallets(board, 10, 0), [addr(2), addr(4), addr(1), addr(7), addr(6), addr(5)]);
  assert.deepEqual(pickWallets({}), []);
});

test("countCoin counts open BTC positions with or without a liquidation price", () => {
  const state = {
    assetPositions: [
      { position: { coin: "BTC", szi: "2", liquidationPx: null } },
      { position: { coin: "BTC", szi: "-1", liquidationPx: "97000" } },
      { position: { coin: "BTC", szi: "0", liquidationPx: null } },
      { position: { coin: "ETH", szi: "3", liquidationPx: "1" } },
    ],
  };
  assert.equal(countCoin(state), 2);
  assert.equal(countCoin(undefined), 0);
});

test("btcLiqPositions reads the documented clearinghouseState shape", () => {
  const state = {
    assetPositions: [
      { position: { coin: "BTC", szi: "2.5", entryPx: "90000", liquidationPx: "81234.5", positionValue: "223000" }, type: "oneWay" },
      { position: { coin: "BTC", szi: "-1", liquidationPx: "97000.1", positionValue: "89000" }, type: "oneWay" },
      { position: { coin: "BTC", szi: "3", liquidationPx: null, positionValue: "267000" }, type: "oneWay" },
      { position: { coin: "ETH", szi: "-10", liquidationPx: "3300", positionValue: "31000" }, type: "oneWay" },
    ],
    marginSummary: { accountValue: "1" },
  };
  assert.deepEqual(btcLiqPositions(state), [
    { side: "long", px: 81234.5, usd: 223000 },
    { side: "short", px: 97000.1, usd: 89000 },
  ]);
  assert.deepEqual(btcLiqPositions(null), []);
});

test("clusterLevels: biggest short band above, long band below, within the range", () => {
  assert.equal(bandStep(89_400), 500);
  const levels = clusterLevels(
    [
      { side: "short", px: 92_100, usd: 40e6 },
      { side: "short", px: 92_400, usd: 30e6 },
      { side: "short", px: 95_200, usd: 50e6 },
      { side: "short", px: 120_000, usd: 900e6 }, // outside +10%
      { side: "long", px: 86_050, usd: 20e6 },
      { side: "long", px: 86_499, usd: 25e6 },
      { side: "long", px: 84_000, usd: 30e6 },
      { side: "long", px: 90_000, usd: 5e6 }, // long above the mark: stale, ignored
    ],
    89_400,
  );
  assert.equal(levels.above?.price, 92_250);
  assert.equal(levels.above?.usd, 70e6);
  assert.equal(levels.above?.positions, 2);
  assert.equal(levels.below?.price, 86_250);
  assert.equal(levels.below?.usd, 45e6);
  assert.equal(levels.totalAbove, 120e6);
  assert.equal(levels.totalBelow, 75e6);
  assert.equal(levels.topAbove.length, 2);
  assert.ok(Math.abs(levels.above!.distPct - 3.19) < 0.01);
  assert.equal(clusterLevels([], 89_400).above, null);
});

test("formatting", () => {
  assert.equal(kPrice(92_250), "92.3k");
  assert.equal(kPrice(86_250), "86.3k");
  assert.equal(compactUsd(182_400_000), "$182M");
  assert.equal(compactUsd(4_250_000), "$4.3M");
  assert.equal(compactUsd(850_000), "$850K");
  assert.equal(compactUsd(1_500_000_000), "$1.5B");
});
