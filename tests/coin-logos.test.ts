import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { COINGECKO_IDS, LOCAL_LOGOS, localLogo, logosFromMarkets, normalizeCoin, safeLogoUrl } from "../lib/coin-logos.ts";

test("every LOCAL_LOGOS file exists and is a drawn logo, not a text placeholder", () => {
  const files = new Set(readdirSync("public/coins"));
  for (const coin of LOCAL_LOGOS) {
    const name = `${coin.toLowerCase()}.svg`;
    assert.ok(files.has(name), name);
    assert.match(readFileSync(`public/coins/${name}`, "utf8"), /<path/, name);
  }
});

test("every bot coin has a logo source", () => {
  const bot = "BTC ETH BNB XRP SOL HYPE ZEC DOGE LINK ADA XLM NEAR BCH LTC AVAX UNI SUI HBAR TAO AAVE PEPE CRV INJ ENA FET SEI DOT ARB POL STRK FIL TIA PUMP DASH ONDO RUNE TRUMP PORTAL ICP ATOM ALGO MON LDO APT RENDER ASTER MOVR ETC VIRTUAL OP".split(" ");
  assert.equal(bot.length, 50);
  assert.deepEqual(bot.filter((coin) => !LOCAL_LOGOS.has(coin) && !COINGECKO_IDS[coin]), []);
});

test("local logo paths and ticker aliases", () => {
  assert.equal(localLogo("btc"), "/coins/btc.svg");
  assert.equal(localLogo("XBT"), "/coins/btc.svg");
  assert.equal(normalizeCoin(" ondo "), "ONDO");
  assert.equal(localLogo("ONDO"), null);
});

test("CoinGecko rows map to tickers; only https CoinGecko image hosts are kept", () => {
  const rows = [
    { id: "ondo-finance", image: "https://coin-images.coingecko.com/coins/images/26580/large/ONDO.png?1696525656" },
    { id: "hyperliquid", image: "http://coin-images.coingecko.com/x.png" },
    { id: "pump-fun", image: "https://evil.example.com/x.png" },
    { id: "unknown-coin", image: "https://coin-images.coingecko.com/y.png" },
    null,
  ];
  assert.deepEqual(logosFromMarkets(rows), { ONDO: "https://coin-images.coingecko.com/coins/images/26580/large/ONDO.png?1696525656" });
  assert.deepEqual(logosFromMarkets({ error: "rate limited" }), {});
  assert.equal(safeLogoUrl("javascript:alert(1)"), null);
});
