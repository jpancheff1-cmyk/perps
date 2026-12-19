import assert from "node:assert/strict";
import test from "node:test";
import { earnTotalFaceValue } from "../lib/kraken-spot.ts";

const item = (asset: string, native: string, converted: string | null) => ({
  native_asset: asset,
  amount_allocated: { total: { native, converted } },
});

test("USDC allocation counts at face value, like Kraken's Earn screen", () => {
  const json = { result: { total_allocated: "8013.86", items: [item("USDC", "8016.6686", "8013.86")] } };
  assert.equal(earnTotalFaceValue(json), 8016.6686);
});

test("other coins keep Kraken's USD value; stables at face value", () => {
  const json = { result: { total_allocated: "8053.86", items: [item("USDC", "8016.6686", "8013.86"), item("DOT", "10", "40")] } };
  assert.equal(Number(earnTotalFaceValue(json)?.toFixed(4)), 8056.6686);
});

test("falls back to Kraken's total when items are missing or a coin has no USD value", () => {
  assert.equal(earnTotalFaceValue({ result: { total_allocated: "49.24" } }), 49.24);
  assert.equal(earnTotalFaceValue({ result: { total_allocated: "100", items: [item("XYZ", "5", null)] } }), 100);
  assert.equal(earnTotalFaceValue(null), null);
});
