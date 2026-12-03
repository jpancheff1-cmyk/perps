import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { priceBoard } from "../lib/price-board.ts";
import { UNIVERSE } from "../lib/universe.ts";

test("the live feed is a scrolling price board for the strategy universe", () => {
  const cells = priceBoard(
    [
      { symbol: "PF_ETHUSD", price: 3180 },
      { symbol: "PF_XBTUSD", price: 64250 },
    ],
    [
      { coin: "ETH", price: 1, change24: -1.25 },
      { coin: "SOL", price: 148, change24: 4.5 },
    ],
    new Set(["ETH"]),
  );
  assert.equal(cells.length, UNIVERSE.length);
  assert.deepEqual(cells.map((cell) => cell.coin), [...UNIVERSE].sort((a, b) => a.localeCompare(b)));
  const eth = cells.find((cell) => cell.coin === "ETH");
  const btc = cells.find((cell) => cell.coin === "BTC");
  const sol = cells.find((cell) => cell.coin === "SOL");
  const ldo = cells.find((cell) => cell.coin === "LDO");
  assert.ok(eth && btc && sol && ldo);
  assert.equal(eth.price, 3180);
  assert.equal(eth.change24, -1.25);
  assert.equal(eth.open, true);
  assert.equal(btc.price, 64250);
  assert.equal(btc.symbol, "PF_XBTUSD");
  assert.equal(btc.change24, null);
  assert.equal(sol.price, 148);
  assert.equal(sol.change24, 4.5);
  assert.equal(ldo.price, null);
  assert.equal(ldo.change24, null);
  const desk = fs.readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.equal(desk.includes("Live feed"), false);
  assert.equal(desk.includes("liquidationFeedLines"), false);
  assert.match(desk, /<PriceBoard/);
  assert.match(desk, /prices=\{state\?\.tickerPrices/);
  assert.match(desk, /quotes=\{state\?\.quotes/);
  const view = fs.readFileSync(new URL("../components/price-board.tsx", import.meta.url), "utf8");
  assert.match(view, /trade-scroll min-h-0 flex-1 overflow-y-auto/);
  assert.match(view, /data-price-coin=\{cell\.coin\}/);
});
