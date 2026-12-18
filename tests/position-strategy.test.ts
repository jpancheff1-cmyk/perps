import assert from "node:assert/strict";
import test from "node:test";
import { positionStrategy } from "../lib/position-strategy.ts";

test("open position strategy comes from its linked order ids", () => {
  assert.equal(positionStrategy(["te-sq-FET-20261217140000-sl", "te-sq-FET-20261217140000-tp"]), "squeeze_g7");
  assert.equal(positionStrategy(["te-s4-SUI-20261217140000-sl"]), "squeeze_g4");
  assert.equal(positionStrategy(["te-sf-SUI-20261217140000-sl"]), "short_fund");
  assert.equal(positionStrategy(["te-bc-ETH-20261216170600-sl"]), "bounce_catch");
  assert.equal(positionStrategy(["", "te-er-AVAX-20261217061500-tp"]), "ema20_reclaim");
});

test("manual and untagged positions", () => {
  assert.equal(positionStrategy(["te-man-NEAR-20261129093431-sl"]), "manual");
  assert.equal(positionStrategy(["te-man-LTC-20261217143000-sl"]), "manual");
  assert.equal(positionStrategy([]), null);
  assert.equal(positionStrategy(["some-other-client-id"]), null);
});
