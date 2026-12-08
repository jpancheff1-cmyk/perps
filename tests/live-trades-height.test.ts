import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { closesSincePanelStart, closesSinceSofiaMidnight, PANEL_CLOSES_SINCE_MS, sofiaMidnight } from "../lib/closed-window.ts";
import { CLOSES_SINCE_MS, recentCloses } from "../lib/recent-closes.ts";
import type { FillInput } from "../lib/performance.ts";

const ROWS = "max-content 32px minmax(0, 1.2fr) minmax(210px, 0.5fr) 72px";

test("live trades scroll inside the list and the screen stays fixed", () => {
  const panel = fs.readFileSync(new URL("../components/trades-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /h-full min-h-0/);
  assert.match(panel, /trade-scroll min-h-0 flex-1 space-y-1 overflow-y-auto/);
  assert.equal(panel.includes("min-h-full"), false);

  const desk = fs.readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  const trades = desk.match(/className="g-trades[^"]*"/);
  assert.ok(trades);
  assert.equal(trades[0], 'className="g-trades h-full min-h-0 overflow-hidden"');
  assert.equal(trades[0].includes("overflow-auto"), false);
  assert.equal(desk.includes("settled="), false);
  assert.equal(desk.includes("closesSinceSofiaMidnight"), false);
  assert.match(desk, /<DeskPanels/);
  assert.match(desk, /state\?\.recentCloses/);
  assert.equal(desk.includes(".slice(0, 4)"), false);

  const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const desktop = css.slice(css.indexOf("@media (min-width: 1180px)"), css.indexOf("@media (max-width: 1179px)"));
  const screen = desktop.match(/\.fui-screen \{[^}]*\}/);
  assert.ok(screen);
  assert.match(screen[0], /overflow:\s*hidden/);
  assert.equal(screen[0].includes("overflow-y"), false);
  assert.match(screen[0], /height:\s*calc\(100vh - 4px\)/);
  assert.match(screen[0], /margin-bottom:\s*4px/);
  // the bottom rule must be inset by the 4px screen padding so it meets the
  // left and right panel verticals instead of crossing past them
  assert.equal(screen[0].includes("border-bottom"), false);
  assert.match(css, /\.fui-screen::after \{[^}]*left:\s*4px;[^}]*right:\s*4px;[^}]*bottom:\s*0;[^}]*height:\s*1px;[^}]*background:\s*#1c3b55/);
  assert.match(css, /\.fui-panel \{[^}]*border:\s*1px solid #1c3b55/);
  assert.equal(desk.includes("border-b border-solid border-[#1c3b55]"), false);
  assert.match(desktop, /\.g-trades \{ grid-area: 3 \/ 3 \/ 4 \/ 4; min-height: 0; \}/);
  assert.match(css, /\.trade-scroll \{[^}]*scrollbar-width:\s*thin/);
  assert.match(css, /scrollbar-color:\s*#2b6f99\s+#071018/);
  assert.match(css, /\.trade-scroll::-webkit-scrollbar-thumb \{[^}]*background:\s*#2b6f99/);
  assert.equal(css.includes(`grid-template-rows: ${ROWS}`), true);
  // row 5 must be at least as tall as .g-shell (96px) or Trading.exe overlaps Open risk
  assert.match(desktop, /\.g-shell \{ grid-area: 5 \/ 3 \/ 6 \/ 4; min-height:\s*72px/);
  assert.equal(ROWS.includes("minmax(84px"), false);
  // row 4 has no 268px floor: shorter viewports (~730px) must not overflow
  // .fui-screen and clip the Live trades bottom border
  assert.equal(ROWS.includes("minmax(268px"), false);
  assert.match(screen[0], /minmax\(0, 1\.2fr\)/);
  assert.match(desktop, /\.g-wallet \{[^}]*min-height:\s*0/);

});

function fill(id: string, symbol: string, side: "buy" | "sell", size: number, price: number, time: number): FillInput {
  return { id, symbol, side, size, price, time, realizedPnl: null };
}

test("Live Trades lists only open positions and no closed rows", () => {
  const panel = fs.readFileSync(new URL("../components/trades-panel.tsx", import.meta.url), "utf8");
  const desk = fs.readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(panel, /data-trade-row=\{row\.symbol\}/);
  assert.equal(panel.includes("Settled"), false);
  assert.equal(panel.includes("settled"), false);
  assert.equal(panel.includes("closed.map"), false);
  assert.equal(desk.includes("settled="), false);
  assert.match(desk, /<DeskPanels/);
  assert.match(desk, /state\?\.recentCloses/);
});

test("Sofia midnight keeps a trip opened yesterday and closed after 00:00", () => {
  const now = Date.parse("2026-12-03T12:30:00+02:00");
  const midnight = sofiaMidnight(now);
  assert.equal(midnight, Date.parse("2026-12-02T22:00:00.000Z"));
  assert.equal(new Date(midnight).toISOString(), "2026-12-02T22:00:00.000Z");

  const opened = Date.parse("2026-12-01T18:00:00Z");
  const dogeClose = Date.parse("2026-12-02T23:22:09.719Z");
  const portalClose = Date.parse("2026-12-03T09:39:00Z");
  const strkClose = Date.parse("2026-12-03T10:22:00Z");
  const beforeMidnight = midnight - 60_000;
  const book = recentCloses(
    [
      fill("doge-open", "PF_DOGEUSD", "sell", 6222, 0.06, opened),
      fill("doge-close", "PF_DOGEUSD", "buy", 6222, 0.05753, dogeClose),
      fill("portal-open", "PF_PORTALUSD", "buy", 10, 0.04, opened),
      fill("portal-close", "PF_PORTALUSD", "sell", 10, 0.05, portalClose),
      fill("strk-open", "PF_STRKUSD", "buy", 20, 0.2, opened),
      fill("strk-close", "PF_STRKUSD", "sell", 20, 0.18, strkClose),
      fill("early-open", "PF_ETHUSD", "buy", 1, 100, opened),
      fill("early-close", "PF_ETHUSD", "sell", 1, 110, beforeMidnight),
    ],
    [],
    CLOSES_SINCE_MS,
  );
  assert.equal(book.some((trip) => trip.coin === "ETH"), true);
  const today = closesSinceSofiaMidnight(book, now);
  assert.deepEqual(
    today.map((trip) => trip.coin),
    ["STRK", "PORTAL", "DOGE"],
  );
  const doge = today.find((trip) => trip.coin === "DOGE");
  assert.ok(doge);
  assert.equal(doge.side, "short");
  assert.ok(doge.openedAt < midnight);
  assert.equal(doge.closedAt, dogeClose);
  assert.equal(doge.exit, 0.05753);
  assert.equal(today.some((trip) => trip.closedAt < midnight), false);
  assert.equal(today.length, 3);

  const many = Array.from({ length: 8 }, (_, index) => ({
    coin: `C${index}`,
    closedAt: midnight + (index + 1) * 1_000,
    openedAt: midnight - 86_400_000,
  }));
  const uncapped = closesSinceSofiaMidnight(many, now);
  assert.equal(uncapped.length, 8);
  assert.ok(uncapped[0].closedAt > uncapped[1].closedAt);
});

test("Closed trades keep every live trip closed at or after 3 Dec 00:00 Sofia, with no today-only cut or count cap", () => {
  assert.equal(PANEL_CLOSES_SINCE_MS, Date.parse("2026-12-03T00:00:00+02:00"));
  const afterMidnight = Date.parse("2026-12-04T07:23:00+02:00");
  const opened = Date.parse("2026-12-02T16:00:00Z");
  const sui = Date.parse("2026-12-03T20:05:25+02:00");
  const doge = Date.parse("2026-12-03T01:22:09+02:00");
  const before = Date.parse("2026-11-30T14:20:10+02:00");
  const book = recentCloses(
    [
      fill("sui-open", "PF_SUIUSD", "buy", 1, 0.66, opened),
      fill("sui-close", "PF_SUIUSD", "sell", 1, 0.63, sui),
      fill("doge-open", "PF_DOGEUSD", "sell", 1, 0.06, opened),
      fill("doge-close", "PF_DOGEUSD", "buy", 1, 0.057, doge),
      fill("near-open", "PF_NEARUSD", "buy", 1, 2, before - 3_600_000),
      fill("near-close", "PF_NEARUSD", "sell", 1, 1.9, before),
    ],
    [],
    CLOSES_SINCE_MS,
  );
  const panel = closesSincePanelStart(book);
  assert.deepEqual(
    panel.map((trip) => trip.coin),
    ["SUI", "DOGE"],
  );
  assert.equal(panel.some((trip) => trip.coin === "NEAR"), false);
  assert.ok(panel.find((trip) => trip.coin === "SUI")!.openedAt < PANEL_CLOSES_SINCE_MS);
  // a today-only filter on 4 Dec would drop these; the panel window must not
  const todayOnly = closesSinceSofiaMidnight(book, afterMidnight);
  assert.equal(todayOnly.length, 0);
  assert.ok(panel.length >= 2);

  const many = Array.from({ length: 12 }, (_, index) => ({
    coin: `C${index}`,
    closedAt: PANEL_CLOSES_SINCE_MS + (index + 1) * 1_000,
    openedAt: PANEL_CLOSES_SINCE_MS - 86_400_000,
  }));
  const uncapped = closesSincePanelStart(many);
  assert.equal(uncapped.length, 12);
  assert.ok(uncapped[0].closedAt > uncapped[1].closedAt);

  const recent = fs.readFileSync(new URL("../lib/recent-closes.ts", import.meta.url), "utf8");
  assert.match(recent, /closesSincePanelStart\(book\.trips\)/);
  assert.equal(recent.includes("closesSinceSofiaMidnight(book"), false);
  const panels = fs.readFileSync(new URL("../components/desk-panels.tsx", import.meta.url), "utf8");
  assert.match(panels, /trade-scroll min-h-0 flex-1 overflow-y-auto/);
  assert.match(panels, /LIVE KRAKEN/);
  assert.equal(panels.includes("paper"), false);
});

