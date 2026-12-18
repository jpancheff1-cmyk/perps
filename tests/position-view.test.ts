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

