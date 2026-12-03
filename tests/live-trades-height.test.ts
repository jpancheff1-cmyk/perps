import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const ROWS = "max-content auto minmax(120px, 160px) minmax(212px, 1.05fr) minmax(96px, 0.22fr) minmax(134px, 0.62fr)";

test("live trades grow with open rows instead of scrolling inside the panel", () => {
  const panel = fs.readFileSync(new URL("../components/trades-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /min-h-full/);
  assert.match(panel, /data-trade-row=\{row\.symbol\}/);
  assert.equal(panel.includes("overflow-y-auto"), false);
  assert.equal(panel.includes("h-full min-h-0"), false);

  const desk = fs.readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  const trades = desk.match(/className="g-trades[^"]*"/);
  assert.ok(trades);
  assert.match(trades[0], /min-h-full/);
  assert.equal(trades[0].includes("overflow-auto"), false);

  const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const desktop = css.slice(css.indexOf("@media (min-width: 1180px)"), css.indexOf("@media (max-width: 1179px)"));
  assert.match(desktop, /\.g-trades \{[^}]*overflow:\s*visible/);
  assert.match(desktop, /\.fui-screen \{[^}]*overflow-y:\s*auto/);
  assert.match(css, new RegExp(`grid-template-rows:\\s*${ROWS.replace(/[().]/g, "\\$&")}`));
  assert.equal(css.includes(`grid-template-rows: ${ROWS}`), true);
});
