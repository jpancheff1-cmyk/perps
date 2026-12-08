import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { formatLeverage } from "../lib/format.ts";
import { buildOpenFutures } from "../lib/futures-book.ts";
import { parseKrakenAccount } from "../lib/kraken.ts";
import type { AccountPosition } from "../lib/types.ts";

function position(overrides: Partial<AccountPosition> = {}): AccountPosition {
  return {
    symbol: "PF_PUMPUSD",
    side: "short",
    size: 156200,
    entryPrice: 0.002502,
    unrealizedPnl: 8.5,
    leverage: 5,
    liquidationPrice: null,
    markPrice: 0.002447,
    openedAt: Date.parse("2026-12-04T21:00:07+02:00"),
    ...overrides,
  };
}

test("Live trades shows the contract leverage in a pill beside the ticker, live only", () => {
  const panel = fs.readFileSync(new URL("../components/trades-panel.tsx", import.meta.url), "utf8");
  const ticker = panel.indexOf('<h3 className="font-semibold leading-none whitespace-nowrap">{pairLabel(row.symbol)}</h3>');
  const leverage = panel.indexOf("formatLeverage(row.leverage)");
  const paperTag = panel.indexOf('{paper && <span className="text-[10px] font-bold text-[#ffcc00]">PAPER</span>}');
  assert.ok(ticker > 0);
  assert.ok(leverage > ticker, "leverage must sit right after the ticker");
  assert.ok(paperTag > leverage, "PAPER tag stays after the leverage pill");
  assert.match(panel, /import \{ formatLeverage, formatPct, formatPrice, formatQty, formatUsd, toneClass \}/);
  assert.match(panel, /\{!paper && row\.leverage != null && Number\.isFinite\(row\.leverage\) && row\.leverage > 0 && \(/);
  assert.match(panel, /data-trade-leverage=\{row\.symbol\}/);
  assert.equal(panel.includes("formatLeverage(5)"), false);
  assert.equal(panel.includes("5x"), false);
  assert.equal(panel.includes("5×"), false);
});

test("Kraken openPositions maxFixedLeverage is the leverage used for the trade", () => {
  const parsed = parseKrakenAccount(
    { accounts: { flex: { portfolioValue: 1918.45 } } },
    {
      openPositions: [
        {
          side: "short",
          symbol: "PF_PUMPUSD",
          price: 0.002502,
          size: 156200,
          unrealizedPnl: 8.5,
          maxFixedLeverage: 5.0,
          effectiveLeverage: 0.2,
        },
      ],
    },
    1,
  );
  assert.equal(parsed.positions[0].leverage, 5);

  const noFixed = parseKrakenAccount(
    { accounts: { flex: { portfolioValue: 1918.45 } } },
    { openPositions: [{ symbol: "PF_ETHUSD", side: "short", size: 0.7, price: 3000, leverage: 3, effectiveLeverage: 0.4 }] },
    2,
  );
  assert.equal(noFixed.positions[0].leverage, 3);

  const onlyEffective = parseKrakenAccount(
    { accounts: { flex: { portfolioValue: 1918.45 } } },
    { openPositions: [{ symbol: "PF_SOLUSD", side: "long", size: 1, price: 100, effectiveLeverage: 1.25 }] },
    3,
  );
  assert.equal(onlyEffective.positions[0].leverage, 1.25);

  const missing = parseKrakenAccount(
    { accounts: { flex: { portfolioValue: 1918.45 } } },
    { openPositions: [{ symbol: "PF_XBTUSD", side: "long", size: 0.01, price: 60000 }] },
    4,
  );
  assert.equal(missing.positions[0].leverage, null);
});

test("open futures rows carry the parsed contract leverage through to the panel", () => {
  const book = buildOpenFutures([position(), position({ symbol: "PF_ETHUSD", leverage: 3, size: 0.7, entryPrice: 3000 })], []);
  assert.equal(book.rows[0].symbol, "PF_PUMPUSD");
  assert.equal(book.rows[0].leverage, 5);
  assert.equal(book.rows[1].symbol, "PF_ETHUSD");
  assert.equal(book.rows[1].leverage, 3);
  assert.equal(formatLeverage(book.rows[0].leverage), "5×");
  assert.equal(formatLeverage(1.25), "1.25×");
  assert.equal(formatLeverage(null), "—");

  const unknown = buildOpenFutures([position({ leverage: null })], []);
  assert.equal(unknown.rows[0].leverage, null);
});
