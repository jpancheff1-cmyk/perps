import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { fetchKrakenHistory } from "../lib/kraken-history.ts";
import { signKrakenRequest } from "../lib/kraken.ts";
import { lastPaperboyScan } from "../lib/pipeline.ts";
import type { FillInput, LedgerInput } from "../lib/performance.ts";
import { CLOSES_SINCE_MS, latestFillAt, recentCloses } from "../lib/recent-closes.ts";
import type { ActivityItem } from "../lib/types.ts";

function fill(id: string, symbol: string, side: "buy" | "sell", size: number, price: number, time: number): FillInput {
  return { id, symbol, side, size, price, time, realizedPnl: null };
}

function item(id: string, source: ActivityItem["source"], type: ActivityItem["type"], title: string, ts: number): ActivityItem {
  return { id, source, type, title, body: null, tradeId: null, trade: null, ts };
}

test("closed trades are every round trip since 1 Nov 2026 Sofia, newest first", () => {
  assert.equal(new Date(CLOSES_SINCE_MS).toISOString(), "2026-10-31T22:00:00.000Z");
  const fills: FillInput[] = [];
  for (let index = 0; index < 12; index += 1) {
    const open = CLOSES_SINCE_MS + (index + 1) * 3_600_000;
    fills.push(fill(`o${index}`, "PF_ETHUSD", "buy", 1, 100 + index, open));
    fills.push(fill(`c${index}`, "PF_ETHUSD", "sell", 1, 110 + index, open + 60_000));
  }
  const newest = CLOSES_SINCE_MS + 20 * 3_600_000;
  fills.push(fill("so", "PF_XBTUSD", "sell", 2, 50, newest));
  fills.push(fill("sc", "PF_XBTUSD", "buy", 2, 40, newest + 60_000));
  fills.push(fill("early-o", "PF_SOLUSD", "buy", 1, 10, CLOSES_SINCE_MS - 2 * 86_400_000));
  fills.push(fill("early-c", "PF_SOLUSD", "sell", 1, 12, CLOSES_SINCE_MS - 86_400_000));
  const rows = recentCloses(fills, []);
  assert.equal(rows.length, 13);
  assert.equal(rows.some((row) => row.coin === "SOL"), false);
  assert.equal(rows[0].coin, "BTC");
  assert.equal(rows[0].side, "short");
  assert.equal(rows[0].entry, 50);
  assert.equal(rows[0].exit, 40);
  assert.equal(rows[0].pnlUsd, 20);
  assert.equal(rows[0].closedAt, newest + 60_000);
  assert.equal(rows[1].coin, "ETH");
  assert.equal(rows[1].entry, 111);
  assert.equal(rows[1].exit, 121);
  assert.equal(recentCloses([], []).length, 0);
  const panel = fs.readFileSync(new URL("../components/desk-panels.tsx", import.meta.url), "utf8");
  assert.match(panel, /overflow-y-auto/);
  assert.match(panel, /Coin · side · entry → exit/);
  assert.match(panel, /max-h-\[160px\]/);
});

function log(id: string, contract: string, time: number, realized: number, fee: number, funding = 0, execution: string | null = null): LedgerInput {
  return {
    id,
    kind: funding !== 0 && realized === 0 ? "funding" : "trade",
    execution,
    contract,
    asset: "usd",
    time,
    fee,
    realizedPnl: realized,
    realizedFunding: funding,
    liquidationFee: null,
    tradePrice: null,
  };
}

test("HYPE scale-out uses account-log cash and a volume-weighted exit, not one price-diff row", () => {
  const open = CLOSES_SINCE_MS + 86_400_000;
  const half = open + 3_600_000;
  const stop = half + 3_600_000;
  const fills = [
    fill("o", "PF_HYPEUSD", "buy", 61.7, 40, open),
    fill("a", "PF_HYPEUSD", "sell", 30.85, 42, half),
    fill("b", "PF_HYPEUSD", "sell", 30.85, 30.292, stop),
  ];
  const priceOnly = recentCloses(fills, []);
  assert.equal(priceOnly.length, 1);
  assert.equal(priceOnly[0].side, "long");
  const leg = (42 - 40) * 30.85 + (30.292 - 40) * 30.85;
  assert.ok(Math.abs(priceOnly[0].pnlUsd - leg) < 1e-6);
  assert.ok(Math.abs(priceOnly[0].exit - 30.292) > 1);
  assert.ok(Math.abs((30.292 - 40) * 61.7 - -599) < 1);
  const ledger = [
    log("r1", "PF_HYPEUSD", half, 61.7, 1.2, 0, "a"),
    log("r2", "PF_HYPEUSD", stop, -180, 1.4, 0, "b"),
    log("f", "PF_HYPEUSD", half + 1_000, 0, 0, -3.5),
  ];
  const rows = recentCloses(fills, ledger);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].coin, "HYPE");
  assert.equal(rows[0].side, "long");
  assert.equal(rows[0].entry, 40);
  assert.ok(Math.abs(rows[0].exit - (42 * 30.85 + 30.292 * 30.85) / 61.7) < 1e-6);
  assert.ok(Math.abs(rows[0].pnlUsd - (61.7 - 1.2 - 180 - 1.4 - 3.5)) < 1e-6);
  const again = recentCloses(
    [
      ...fills,
      fill("o2", "PF_HYPEUSD", "buy", 10, 35, stop + 86_400_000),
      fill("c2", "PF_HYPEUSD", "sell", 10, 36, stop + 2 * 86_400_000),
    ],
    [...ledger, log("r3", "PF_HYPEUSD", stop + 2 * 86_400_000, 10, 0.4, 0, "c2")],
  );
  assert.equal(again.length, 2);
  assert.equal(again[0].closedAt, stop + 2 * 86_400_000);
  assert.ok(Math.abs(again[0].pnlUsd - 9.6) < 1e-6);
});

test("a flip closes one trip and opens the next, and two flats stay separate", () => {
  const t0 = CLOSES_SINCE_MS + 86_400_000;
  const flip = recentCloses(
    [
      fill("a", "PF_HYPEUSD", "buy", 5, 100, t0),
      fill("b", "PF_HYPEUSD", "sell", 8, 110, t0 + 1_000),
      fill("c", "PF_HYPEUSD", "buy", 3, 100, t0 + 2_000),
    ],
    [
      log("close-long", "PF_HYPEUSD", t0 + 1_000, 50, 0.2),
      log("close-short", "PF_HYPEUSD", t0 + 2_000, 30, 0.2),
    ],
  );
  assert.equal(flip.length, 2);
  assert.equal(flip[1].side, "long");
  assert.equal(flip[1].size, 5);
  assert.equal(flip[1].entry, 100);
  assert.equal(flip[1].exit, 110);
  assert.ok(Math.abs(flip[1].pnlUsd - 49.8) < 1e-6);
  assert.equal(flip[0].side, "short");
  assert.equal(flip[0].size, 3);
  assert.equal(flip[0].entry, 110);
  assert.equal(flip[0].exit, 100);
  assert.ok(Math.abs(flip[0].pnlUsd - 29.8) < 1e-6);
  const separate = recentCloses(
    [
      fill("o1", "PF_NEARUSD", "sell", 10, 3, t0),
      fill("c1", "PF_NEARUSD", "buy", 10, 2.8, t0 + 1_000),
      fill("o2", "PF_NEARUSD", "sell", 4, 2.5, t0 + 5_000),
      fill("c2", "PF_NEARUSD", "buy", 4, 2.4, t0 + 6_000),
    ],
    [log("n1", "pf_nearusd", t0 + 1_000, 2, 0.1), log("n2", "PF_NEARUSD", t0 + 6_000, 0.4, 0)],
  );
  assert.equal(separate.length, 2);
  assert.equal(separate[0].size, 4);
  assert.equal(separate[1].size, 10);
  assert.ok(Math.abs(separate[1].pnlUsd - 1.9) < 1e-6);
  assert.ok(Math.abs(separate[0].pnlUsd - 0.4) < 1e-6);
  const estimate = recentCloses([fill("o", "PF_HYPEUSD", "buy", 2, 10, t0), fill("c", "PF_HYPEUSD", "sell", 2, 11, t0 + 1_000)], []);
  assert.equal(estimate[0].estimate, true);
  assert.equal(estimate[0].pnlUsd, 2);
});

test("closed-trade history pages until the fills cross 1 Nov and then stops", async () => {
  const previous = { key: process.env.KRAKEN_FUTURES_API_KEY, secret: process.env.KRAKEN_FUTURES_API_SECRET };
  const originalFetch = globalThis.fetch;
  process.env.KRAKEN_FUTURES_API_KEY = "read-key";
  process.env.KRAKEN_FUTURES_API_SECRET = Buffer.from("history-test-secret").toString("base64");
  const calls: { url: string; nonce?: string; authent?: string }[] = [];
  const secret = Buffer.from("history-test-secret").toString("base64");
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const headers = init?.headers as { Nonce?: string; Authent?: string } | undefined;
    calls.push({ url, nonce: headers?.Nonce, authent: headers?.Authent });
    if (url.includes("/api/v3/fills") && !url.includes("lastFillTime")) {
      const fills = Array.from({ length: 100 }, (_, index) => ({
        fill_id: `nov-${index}`,
        symbol: "PF_ETHUSD",
        side: index % 2 ? "sell" : "buy",
        size: 1,
        price: 100,
        fillTime: new Date(CLOSES_SINCE_MS + 10 * 86_400_000 - index * 1000).toISOString(),
      }));
      return Response.json({ result: "success", fills });
    }
    if (url.includes("/api/v3/fills")) {
      return Response.json({
        result: "success",
        fills: [
          {
            fill_id: "october",
            symbol: "PF_ETHUSD",
            side: "sell",
            size: 1,
            price: 90,
            fillTime: "2026-10-15T00:00:00.000Z",
          },
        ],
      });
    }
    if (url.includes("/account-log")) return Response.json({ logs: [] });
    throw new Error(`unexpected ${url}`);
  };
  try {
    const history = await fetchKrakenHistory({ since: CLOSES_SINCE_MS, pageCap: 5, paceMs: 0 });
    assert.equal(history.ok, true);
    if (!history.ok) return;
    assert.equal(history.fills.some((row) => row.id === "october"), true);
    assert.equal(history.fills.filter((row) => row.id.startsWith("nov-")).length, 100);
    const fillCalls = calls.filter((call) => call.url.includes("/api/v3/fills"));
    assert.equal(fillCalls.length, 2);
    assert.equal(fillCalls[0].nonce, undefined);
    assert.equal(fillCalls[0].authent, signKrakenRequest(secret, "", "", "/api/v3/fills"));
    const cursor = new URL(fillCalls[1].url).searchParams.get("lastFillTime") ?? "";
    const query = `lastFillTime=${encodeURIComponent(cursor)}`;
    assert.equal(fillCalls[1].nonce, undefined);
    assert.equal(fillCalls[1].authent, signKrakenRequest(secret, query, "", "/api/v3/fills"));
    assert.equal(history.truncated, false);
    assert.equal(JSON.stringify(history).includes("history-test-secret"), false);
  } finally {
    globalThis.fetch = originalFetch;
    if (previous.key == null) delete process.env.KRAKEN_FUTURES_API_KEY;
    else process.env.KRAKEN_FUTURES_API_KEY = previous.key;
    if (previous.secret == null) delete process.env.KRAKEN_FUTURES_API_SECRET;
    else process.env.KRAKEN_FUTURES_API_SECRET = previous.secret;
  }
});

test("the pipeline line uses the latest Paperboy brief and the latest Kraken fill", () => {
  assert.equal(lastPaperboyScan([]), null);
  const now = Date.parse("2026-11-29T16:00:00Z");
  const scan = lastPaperboyScan([
    item("a", "paperboy", "status", "Feed", now - 5_000),
    item("b", "paperboy", "brief", "4h close", now - 86_400_000),
    item("c", "paperboy", "brief", "4h close", now),
    item("d", "trading.exe", "close", "ETH", now + 1_000),
  ]);
  assert.equal(scan, now);
  assert.equal(latestFillAt([]), null);
  assert.equal(latestFillAt([fill("a", "PF_ETHUSD", "buy", 1, 100, 1_000), fill("b", "PF_ETHUSD", "sell", 1, 110, 4_000)]), 4_000);
  const panel = fs.readFileSync(new URL("../components/desk-panels.tsx", import.meta.url), "utf8");
  assert.match(panel, /Last scan:/);
  assert.match(panel, /Last trade:/);
  assert.equal(panel.includes("San Holo"), false);
  assert.equal(panel.includes("Last signal"), false);
  assert.equal(panel.includes("Shuriken"), false);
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
