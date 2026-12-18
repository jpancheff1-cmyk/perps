import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { CMC_IDS, LOCAL_LOGOS, cmcLogo, localLogo, logoSources, normalizeCoin } from "../lib/coin-logos.ts";

const BOT = "BTC ETH BNB XRP SOL HYPE ZEC DOGE LINK ADA XLM NEAR BCH LTC AVAX UNI SUI HBAR TAO AAVE PEPE CRV INJ ENA FET SEI DOT ARB POL STRK FIL TIA PUMP DASH ONDO RUNE TRUMP PORTAL ICP ATOM ALGO MON LDO APT RENDER ASTER MOVR ETC VIRTUAL OP".split(" ");

test("every bot coin has a CoinMarketCap logo id, all distinct", () => {
  assert.equal(BOT.length, 50);
  assert.deepEqual(BOT.filter((coin) => !CMC_IDS[coin]), []);
  const ids = Object.values(CMC_IDS);
  assert.equal(new Set(ids).size, ids.length);
});

test("logo URLs and fallbacks", () => {
  assert.equal(cmcLogo("ONDO"), "https://s2.coinmarketcap.com/static/img/coins/64x64/21159.png");
  assert.equal(cmcLogo("xbt"), "https://s2.coinmarketcap.com/static/img/coins/64x64/1.png");
  assert.equal(cmcLogo("MATIC"), cmcLogo("POL"));
  assert.deepEqual(logoSources("BTC"), ["https://s2.coinmarketcap.com/static/img/coins/64x64/1.png", "/coins/btc.svg"]);
  assert.deepEqual(logoSources("NOPE"), []);
  assert.equal(localLogo("ONDO"), null);
  assert.equal(normalizeCoin(" sol "), "SOL");
});

test("every LOCAL_LOGOS fallback file exists and is a drawn logo", () => {
  const files = new Set(readdirSync("public/coins"));
  for (const coin of LOCAL_LOGOS) {
    const name = `${coin.toLowerCase()}.svg`;
    assert.ok(files.has(name), name);
    assert.match(readFileSync(`public/coins/${name}`, "utf8"), /<path/, name);
  }
});
