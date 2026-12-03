import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { formatCompact, formatPrice, formatQty } from "../lib/format.ts";
import {
  MAX_RISK_SLOTS,
  openRisk,
  openRiskRowItems,
  openRiskSummaryItems,
} from "../lib/open-risk.ts";

const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
const openRiskSection = desk.slice(desk.indexOf('id="balances"'), desk.indexOf("function PanelHead"));

function usd(value: number) {
  return `$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

test("open risk summary and row stats wrap only between whole items", () => {
  const summary = openRiskSummaryItems(
    { slots: 4, maxSlots: 10, totalUsd: 152.1, totalPct: 7.7, notional: 2040, notionalCap: 1980 },
    usd,
    formatCompact,
  );
  assert.deepEqual(summary, ["4/10 slots", "risk $152.10", "7.7% eq", "notional 2.04K / 1.98K"]);
  assert.equal(summary.some((item) => item.startsWith("/ ")), false);
  assert.equal(summary.at(-1)?.includes("2.04K / 1.98K"), true);

  const items = openRiskRowItems(
    { size: 667, entry: 0.6531, price: 0.6503, stop: 0.5943, stopPct: 8.6, riskUsd: 37.33, riskPct: 1.9 },
    { qty: formatQty, price: formatPrice, usd },
  );
  assert.deepEqual(
    items.map((item) => item.text),
    ["sz 667", "entry 0.6531", "px 0.6503", "stop 0.5943 · 8.6%", "risk $37.33 1.9%"],
  );
  assert.equal(items.some((item) => item.text === "8.6%"), false);

  const bare = openRiskRowItems(
    { size: 1, entry: 10, price: 10, stop: null, stopPct: null, riskUsd: null, riskPct: null },
    { qty: formatQty, price: formatPrice, usd },
  );
  assert.deepEqual(
    bare.map((item) => ({ text: item.text, warn: item.warn ?? false })),
    [
      { text: "sz 1", warn: false },
      { text: "entry 10.00", warn: false },
      { text: "px 10.00", warn: false },
      { text: "no stop", warn: true },
    ],
  );
});

test("open risk panel keeps whole items together and scrolls leftover rows", () => {
  assert.match(openRiskSection, /whitespace-nowrap/);
  assert.equal(openRiskSection.includes("break-words"), false);
  assert.match(openRiskSection, /trade-scroll/);
  assert.match(openRiskSection, /overflow-y-auto/);
  assert.match(openRiskSection, /min-h-0 flex-1/);
  assert.match(openRiskSection, /shrink-0/);
  // title tag and summary both use the same slot count / MAX_RISK_SLOTS cap
  assert.equal(MAX_RISK_SLOTS, 10);
  assert.match(openRiskSection, /risk\.slots\}\/\$\{risk\.maxSlots\}/);
  const risk = openRisk(
    [
      {
        id: "1",
        symbol: "PF_SUIUSD",
        side: "long",
        size: 667,
        leverage: 3,
        entry: 0.6531,
        mark: 0.6503,
        pnlUsd: -1,
        pnlPct: -0.4,
        liquidation: 0.5,
        margin: 40,
        openedAt: 1,
        stop: 0.5943,
        target: null,
        pending: false,
      },
    ],
    [],
    1980,
  );
  assert.equal(risk.slots, 1);
  assert.equal(risk.maxSlots, MAX_RISK_SLOTS);
  const tag = `${risk.slots}/${risk.maxSlots}`;
  const items = openRiskSummaryItems(risk, usd, formatCompact);
  assert.equal(tag, "1/10");
  assert.equal(items[0], "1/10 slots");
});
