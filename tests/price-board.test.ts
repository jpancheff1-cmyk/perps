import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { parseFuturesTickers } from "../lib/futures-quotes.ts";
import { priceBoard } from "../lib/price-board.ts";
import { perpSymbol, UNIVERSE } from "../lib/universe.ts";

test("the live feed is a scrolling price board for the strategy universe", () => {
  const cells = priceBoard(
    [
      { symbol: "PF_ETHUSD", price: 3180 },
      { symbol: "PF_XBTUSD", price: 64250, change24: 0.8 },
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
  assert.equal(btc.change24, 0.8); // the live ticker row carries its own 24h change

  assert.equal(sol.price, 148);
  assert.equal(sol.change24, 4.5);
  assert.equal(ldo.price, null);
  assert.equal(ldo.change24, null);
  assert.equal(perpSymbol("BTC"), "PF_XBTUSD");
  for (const coin of ["APT", "RENDER", "ASTER"]) {
    const cell = cells.find((item) => item.coin === coin);
    assert.ok(cell);
    assert.equal(cell.symbol, perpSymbol(coin));
    assert.equal(cell.price, null);
    assert.equal(cell.change24, null);
  }
  const quotes = parseFuturesTickers({
    tickers: [
      { symbol: "PF_ASTERUSD" },
      { symbol: "PF_APTUSD", markPrice: 4.2, change24h: -2.5 },
      { symbol: "PF_RENDERUSD", last: 3.1 },
    ],
  });
  assert.equal(quotes.find((quote) => quote.coin === "ASTER"), undefined);
  assert.equal(quotes.find((quote) => quote.coin === "RENDER"), undefined);
  assert.equal(quotes.find((quote) => quote.coin === "APT")?.price, 4.2);
  const withQuote = priceBoard([], quotes, new Set());
  assert.equal(withQuote.find((cell) => cell.coin === "APT")?.price, 4.2);
  assert.equal(withQuote.find((cell) => cell.coin === "APT")?.change24, -2.5);
  assert.equal(withQuote.find((cell) => cell.coin === "ASTER")?.price, null);
  const desk = fs.readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.equal(desk.includes("Live feed"), false);
  assert.equal(desk.includes("liquidationFeedLines"), false);
  assert.match(desk, /<PriceBoard/);
  assert.match(desk, /tickerPrices/);
  assert.match(desk, /quotes/);
  const view = fs.readFileSync(new URL("../components/price-board.tsx", import.meta.url), "utf8");
  // Dark ticker in the Binance shell. The marquee and price flash stay.
  assert.match(view, /g-feed flex min-h-11 items-center gap-3 overflow-hidden border border-\[#2B3139\] bg-\[#0B0E11\]/);
  assert.match(view, /● Live feed/);
  assert.match(view, /ticker-track/);
  assert.match(view, /duration-500/); // green and red flash when a price changes
  assert.match(view, /data-price-coin/);
  assert.match(view, /SECONDS_PER_COIN = 3/);
  assert.match(view, /animationDuration: `\$\{Math\.round\(cells\.length \* SECONDS_PER_COIN\)\}s`/);
  const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /@keyframes ticker \{[^}]*translateX\(0\)[^}]*\}[^}]*to \{[^}]*translateX\(-50%\)/);
  const binance = fs.readFileSync(new URL("../app/binance.css", import.meta.url), "utf8");
  assert.equal(binance.includes("ticker-track { animation: none"), false);
});
