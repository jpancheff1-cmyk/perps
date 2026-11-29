import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { pipelineHealth } from "../lib/pipeline.ts";
import type { FillInput } from "../lib/performance.ts";
import { recentCloses } from "../lib/recent-closes.ts";
import type { ActivityItem } from "../lib/types.ts";

function fill(id: string, symbol: string, side: "buy" | "sell", size: number, price: number, time: number): FillInput {
  return { id, symbol, side, size, price, time, realizedPnl: null };
}

function item(id: string, source: ActivityItem["source"], type: ActivityItem["type"], title: string, ts: number): ActivityItem {
  return { id, source, type, title, body: null, tradeId: null, trade: null, ts };
}

test("recent closes are the last ten Kraken round trips with entry, exit, and net pnl", () => {
  const fills: FillInput[] = [];
  for (let index = 0; index < 12; index += 1) {
    const open = 10_000 + index * 1_000;
    fills.push(fill(`o${index}`, "PF_ETHUSD", "buy", 1, 100 + index, open));
    fills.push(fill(`c${index}`, "PF_ETHUSD", "sell", 1, 110 + index, open + 100));
  }
  fills.push(fill("so", "PF_XBTUSD", "sell", 2, 50, 30_000));
  fills.push(fill("sc", "PF_XBTUSD", "buy", 2, 40, 31_000));
  const rows = recentCloses(fills, []);
  assert.equal(rows.length, 10);
  assert.equal(rows[0].coin, "BTC");
  assert.equal(rows[0].side, "short");
  assert.equal(rows[0].entry, 50);
  assert.equal(rows[0].exit, 40);
  assert.equal(rows[0].pnlUsd, 20);
  assert.equal(rows[0].closedAt, 31_000);
  assert.equal(rows[1].coin, "ETH");
  assert.equal(rows[1].entry, 111);
  assert.equal(rows[1].exit, 121);
  assert.equal(recentCloses([], []).length, 0);
});

test("pipeline health uses stored posts and leaves unknown stages as no data", () => {
  const empty = pipelineHealth([]);
  assert.equal(empty.feedRun, null);
  assert.equal(empty.lastSignal, null);
  assert.deepEqual(
    empty.stages.map((stage) => stage.status),
    ["no data", "no data", "no data", "no data"],
  );
  const now = Date.parse("2026-11-28T16:00:00Z");
  const filled = pipelineHealth([
    item("a", "paperboy", "status", "Feed", now - 5_000),
    item("b", "paperboy", "brief", "4h close", now),
    item("c", "trading.exe", "close", "ETH", now - 1_000),
    item("d", "you", "chat", "hello", now + 1_000),
  ]);
  assert.equal(filled.feedRun, now);
  assert.equal(filled.lastSignal, null);
  assert.equal(filled.stages[0].status, "brief");
  assert.equal(filled.stages[1].status, "no data");
  assert.equal(filled.stages[2].status, "no data");
  assert.equal(filled.stages[3].status, "close");
});

test("the desk no longer renders xStocks or DCA spot", () => {
  const desk = fs.readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  const route = fs.readFileSync(new URL("../app/api/state/route.ts", import.meta.url), "utf8");
  const ingest = fs.readFileSync(new URL("../app/api/ingest/route.ts", import.meta.url), "utf8");
  assert.equal(desk.includes("BotPanels"), false);
  assert.equal(desk.includes("Xstocks"), false);
  assert.equal(desk.includes("DCA spot"), false);
  assert.match(desk, /DeskPanels/);
  assert.equal(route.includes("loadBotsView"), false);
  assert.match(route, /loadRecentCloses/);
  assert.match(ingest, /applyIngest/);
});
