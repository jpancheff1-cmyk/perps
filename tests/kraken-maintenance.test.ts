import assert from "node:assert/strict";
import test from "node:test";
import { parseKrakenAccount } from "../lib/kraken.ts";

test("flex maintenanceMargin is read for the liquidation estimate", () => {
  const parsed = parseKrakenAccount(
    { accounts: { cash: { maintenanceMargin: 99 }, flex: { portfolioValue: 1300, maintenanceMargin: 21.5, availableMargin: 900 } } },
    { openPositions: [{ symbol: "PF_ONDOUSD", side: "short", size: 1289, price: 0.206 }] },
    1,
  );
  assert.equal(parsed.maintenanceMargin, 21.5);
  assert.equal(parsed.positions[0].liquidationPrice, null);
  const none = parseKrakenAccount({ accounts: { flex: { portfolioValue: 1300 } } }, { openPositions: [] }, 2);
  assert.equal(none.maintenanceMargin, null);
});
