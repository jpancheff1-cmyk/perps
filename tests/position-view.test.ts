import assert from "node:assert/strict";
import test from "node:test";
import { formatUsdAmount, positionValue, signedSize, tpSlParts } from "../lib/position-view.ts";

test("value, signed size and money format", () => {
  assert.equal(positionValue(1289, 0.2042), 1289 * 0.2042);
  assert.equal(positionValue(-56.1, 4.7339), 56.1 * 4.7339);
  assert.equal(positionValue(null, 1), null);
  assert.equal(signedSize("short", 247), -247);
  assert.equal(signedSize("long", -0.61), 0.61);
  assert.equal(formatUsdAmount(263.2156), "$263.22");
  assert.equal(formatUsdAmount(-12), "$12.00");
  assert.equal(formatUsdAmount(null), "—");
});

test("TP / SL cell", () => {
  assert.deepEqual(tpSlParts(0.198, 0.215, null), { tp: "0.1980", sl: "0.2150", trailing: false });
  assert.deepEqual(tpSlParts(null, null, 4.9), { tp: "—", sl: "4.90", trailing: true });
  assert.deepEqual(tpSlParts(null, null, null), { tp: "—", sl: "—", trailing: false });
});

import { estimateLiquidations } from "../lib/position-view.ts";

test("estimated liquidation prices on a cross-margin account", () => {
  const rows = [
    { id: "ONDO-short", side: "short", size: 1289, mark: 0.2042 },
    { id: "SOL-long", side: "long", size: 1.85, mark: 99.12 },
  ];
  const est = estimateLiquidations(rows, 1300, 20);
  const notional = 1289 * 0.2042 + 1.85 * 99.12;
  const r = 20 / notional;
  // short: equity falls by size*(L-mark) while maintenance margin grows with L
  const lShort = est.get("ONDO-short")!;
  assert.ok(Math.abs(lShort - (0.2042 + 1280 / (1289 * (1 + r)))) < 1e-9);
  const equityAt = 1300 - 1289 * (lShort - 0.2042);
  const mmAt = 20 - r * 1289 * 0.2042 + r * 1289 * lShort;
  assert.ok(Math.abs(equityAt - mmAt) < 1e-6);
  // a small long on a big account cannot be liquidated by that coin alone
  assert.equal(est.get("SOL-long"), null);
  // a large long gets a positive price
  const big = estimateLiquidations([{ id: "BTC-long", side: "long", size: 0.05, mark: 90000 }], 1300, 45);
  const lLong = big.get("BTC-long")!;
  assert.ok(lLong > 0 && lLong < 90000);
  assert.ok(Math.abs((1300 + 0.05 * (lLong - 90000)) - (45 / 4500) * 0.05 * lLong) < 1e-6);
  // missing inputs -> no estimate at all (the cell keeps "—")
  assert.equal(estimateLiquidations(rows, null, 20).size, 0);
  assert.equal(estimateLiquidations(rows, 1300, null).size, 0);
  // equity already at or below maintenance -> liquidation at the mark
  assert.equal(estimateLiquidations(rows, 20, 20).get("SOL-long"), 99.12);
});
