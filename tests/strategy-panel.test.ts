import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { strategyBoard, STRATEGIES } from "../lib/strategy-board.ts";

const NAMES = ["trend (4h)", "bb_fade", "btc_catchup", "trend_8h", "trend_off1", "trend_off2", "trend_off3"];

test("equity panel is gone and the merged panel keeps the page fixed", () => {
  const desk = fs.readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const desktop = css.slice(css.indexOf("@media (min-width: 1180px)"), css.indexOf("@media (max-width: 1179px)"));
  const screen = desktop.match(/\.fui-screen \{[^}]*\}/);
  assert.equal(desk.includes("Equity & drawdown"), false);
  assert.match(desk, /Strategies & Signal watch/);
  assert.match(desk, /<StrategyRows \/>/);
  assert.match(desk, /<SignalWatchPanel /);
  assert.match(desk, /className="trade-scroll min-h-0 flex-1 overflow-y-auto"/);
  assert.ok(screen);
  assert.match(screen[0], /overflow:\s*hidden/);
  assert.match(desktop, /\.g-trace \{ grid-area: 4 \/ 2 \/ 5 \/ 5; min-height: 0; overflow: hidden; \}/);
  assert.equal(desktop.includes(".g-state {"), false);
  assert.match(desktop, /grid-template-rows: max-content auto minmax\(120px, 160px\) minmax\(212px, 1\.05fr\) minmax\(96px, 0\.22fr\) minmax\(134px, 0\.62fr\)/);
  assert.match(css, /\.g-trace \.signal-list \{ overflow: visible; \}/);
});

test("the merged panel lists all seven strategies and does not invent their stats", () => {
  assert.deepEqual(STRATEGIES.map((strategy) => strategy.name), NAMES);
  const rows = strategyBoard();
  assert.equal(rows.length, 7);
  for (const row of rows) {
    assert.equal(row.open, null);
    assert.equal(row.closedToday, null);
    assert.equal(row.winRate, null);
    assert.equal(row.pnlToday, null);
    assert.equal(row.pnlAll, null);
    assert.equal(row.lastSignal, null);
  }
  const view = fs.readFileSync(new URL("../components/strategy-board.tsx", import.meta.url), "utf8");
  assert.match(view, /data-strategy=\{row\.id\}/);
  assert.match(view, /\{row\.name\}/);
  for (const name of NAMES) assert.equal(STRATEGIES.some((strategy) => strategy.name === name), true);
});
