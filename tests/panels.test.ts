import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { formatUsd } from "../lib/format.ts";
import { fetchKrakenHistory, nextFillPageCursor } from "../lib/kraken-history.ts";
import { signKrakenRequest } from "../lib/kraken.ts";
import { lastPaperboyScan } from "../lib/pipeline.ts";
import { buildRoundTrips, type FillInput, type LedgerInput } from "../lib/performance.ts";
import { closedTradeBook, CLOSES_SINCE_MS, estimatedFillFee, latestFillAt, logCash, recentCloses, reconcileClosedTrades } from "../lib/recent-closes.ts";
import { todaySummary } from "../lib/today-summary.ts";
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
  assert.ok(Math.abs(rows[0].pnlUsd - (20 - estimatedFillFee(fills.find((row) => row.id === "so")!) - estimatedFillFee(fills.find((row) => row.id === "sc")!))) < 1e-9);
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
  const estimated = fills.reduce((sum, row) => sum + estimatedFillFee(row), 0);
  assert.ok(Math.abs(priceOnly[0].pnlUsd - (leg - estimated)) < 1e-6);
  assert.equal(priceOnly[0].estimate, true);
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

test("a reversal stays one trade until flat, and two flats stay separate", () => {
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
  assert.equal(flip.length, 1);
  assert.equal(flip[0].side, "long");
  assert.equal(flip[0].size, 5);
  assert.equal(flip[0].entry, 100);
  assert.equal(flip[0].openedAt, t0);
  assert.equal(flip[0].closedAt, t0 + 2_000);
  assert.ok(Math.abs(flip[0].exit - (5 * 110 + 3 * 100) / 8) < 1e-6);
  assert.ok(Math.abs(flip[0].pnlUsd - 79.6) < 1e-6);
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
  const estimateFills = [fill("o", "PF_HYPEUSD", "buy", 2, 10, t0), fill("c", "PF_HYPEUSD", "sell", 2, 11, t0 + 1_000)];
  const estimate = recentCloses(estimateFills, []);
  assert.equal(estimate[0].estimate, true);
  assert.ok(Math.abs(estimate[0].pnlUsd - (2 - estimateFills.reduce((sum, row) => sum + estimatedFillFee(row), 0))) < 1e-9);
});

test("a nearby account-log row replaces price math, and estimates are not added into the reconcile sum", () => {
  const t0 = CLOSES_SINCE_MS + 86_400_000;
  const fills = [fill("o", "PF_HYPEUSD", "buy", 2, 10, t0), fill("c", "PF_HYPEUSD", "sell", 2, 11, t0 + 1_000)];
  const near = log("near", "PF_HYPEUSD", t0 + 1_000 + 90_000, 4, 0.25);
  const book = closedTradeBook(fills, [near]);
  assert.equal(book.trips[0].estimate, false);
  assert.ok(Math.abs(book.trips[0].pnlUsd - 3.75) < 1e-6);
  const check = reconcileClosedTrades(book.trips, [near], CLOSES_SINCE_MS, book.matchedIds);
  assert.equal(check.est, 0);
  assert.equal(check.matched, 1);
  assert.equal(check.unmatched.length, 0);
  assert.ok(Math.abs(check.diff) < 1e-6);

  const priced = closedTradeBook(fills, []);
  const pricedCheck = reconcileClosedTrades(priced.trips, [], CLOSES_SINCE_MS, priced.matchedIds);
  assert.equal(priced.trips[0].estimate, true);
  assert.ok(Math.abs(priced.trips[0].pnlUsd - (2 - fills.reduce((sum, row) => sum + estimatedFillFee(row), 0))) < 1e-9);
  assert.equal(pricedCheck.sum, 0);
  assert.equal(pricedCheck.est, 1);
  assert.equal(pricedCheck.diff, 0);

  const byId = closedTradeBook(fills, [log("by-id", "PF_HYPEUSD", t0 + 86_400_000, 7, 0.5, 0, "C")]);
  assert.equal(byId.trips[0].estimate, false);
  assert.ok(Math.abs(byId.trips[0].pnlUsd - 6.5) < 1e-6);

  const later = log("later", "PF_HYPEUSD", t0 + 3_600_000, 0, 0, -1.25);
  const flat = closedTradeBook(fills, [near, later]);
  const flatCheck = reconcileClosedTrades(flat.trips, [near, later], CLOSES_SINCE_MS, flat.matchedIds);
  assert.equal(flatCheck.unmatched.length, 0);
  assert.ok(Math.abs(flatCheck.diff) < 1e-6);
  assert.ok(Math.abs(flatCheck.sum - (3.75 - 1.25)) < 1e-6);

  const openBook = closedTradeBook(
    [...fills, fill("o2", "PF_HYPEUSD", "buy", 1, 12, t0 + 10_000)],
    [log("close-cash", "PF_HYPEUSD", t0 + 1_000, 4, 0.25), log("open-fund", "PF_HYPEUSD", t0 + 400_000, 0, 0, -2)],
  );
  const openCheck = reconcileClosedTrades(openBook.trips, [log("close-cash", "PF_HYPEUSD", t0 + 1_000, 4, 0.25), log("open-fund", "PF_HYPEUSD", t0 + 400_000, 0, 0, -2)], CLOSES_SINCE_MS, openBook.matchedIds);
  assert.equal(openBook.trips.length, 1);
  assert.equal(openBook.trips[0].estimate, false);
  assert.ok(Math.abs(openBook.trips[0].pnlUsd - 3.75) < 1e-6);
  assert.equal(openCheck.unmatched.length, 1);
  assert.ok(Math.abs(openCheck.diff - 2) < 1e-6);
});

test("the account log is paged by id until the raw page is short, and every P&L row since 1 Nov is kept", async () => {
  const previous = { key: process.env.KRAKEN_FUTURES_API_KEY, secret: process.env.KRAKEN_FUTURES_API_SECRET };
  const originalFetch = globalThis.fetch;
  process.env.KRAKEN_FUTURES_API_KEY = "read-key";
  process.env.KRAKEN_FUTURES_API_SECRET = Buffer.from("history-test-secret").toString("base64");
  const calls: string[] = [];
  const after = new Date(CLOSES_SINCE_MS + 86_400_000).toISOString();
  const before = new Date(CLOSES_SINCE_MS - 86_400_000).toISOString();
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("/api/v3/fills")) return Response.json({ result: "success", fills: [] });
    if (!url.includes("/account-log")) throw new Error(`unexpected ${url}`);
    calls.push(url);
    const from = Number(new URL(url).searchParams.get("from"));
    if (from === 1) {
      const logs = Array.from({ length: 1000 }, (_, index) => ({
        id: index + 1,
        booking_uid: `d-${index + 1}`,
        date: before,
        info: "deposit",
        asset: "usd",
        fee: 0,
      }));
      return Response.json({ logs });
    }
    if (from === 1001) {
      return Response.json({
        logs: [
          { id: 1001, booking_uid: "t1", date: after, info: "futures trade", asset: "usd", contract: "PF_ETHUSD", fee: 1, realized_pnl: -500, realized_funding: 0 },
          { id: 1002, booking_uid: "f1", date: after, info: "funding rate change", asset: "usd", contract: "PF_ETHUSD", fee: 0, realized_funding: -3 },
          { id: 1003, booking_uid: "l1", date: after, info: "futures liquidation", asset: "usd", contract: "PF_ETHUSD", fee: 0, realized_pnl: -10, liquidation_fee: 4 },
          { id: 1004, booking_uid: "a1", date: after, info: "admin adjustment", asset: "usd", contract: "PF_ETHUSD", fee: 2.5, realized_pnl: 0 },
          { id: 1005, booking_uid: "old", date: before, info: "futures trade", asset: "usd", contract: "PF_ETHUSD", fee: 0, realized_pnl: 99 },
          { id: 1006, booking_uid: "inv", date: after, info: "futures trade", asset: "xbt", contract: "PI_XBTUSD", fee: 1, realized_pnl: -50 },
        ],
      });
    }
    throw new Error(`unexpected from ${from}`);
  };
  try {
    const history = await fetchKrakenHistory({ since: CLOSES_SINCE_MS, pageCap: 5, paceMs: 0 });
    assert.equal(history.ok, true);
    if (!history.ok) return;
    assert.equal(history.logFetched, 1006);
    assert.equal(history.truncated, false);
    assert.deepEqual(history.ledger.map((row) => row.id), ["t1", "f1", "l1", "a1"]);
    const cash = history.ledger.reduce((sum, row) => sum + logCash(row), 0);
    assert.ok(Math.abs(cash - (-500 - 1 - 3 - 10 - 4 - 2.5)) < 1e-6);
    assert.equal(calls.length, 2);
    assert.match(calls[0], /count=1000&from=1&sort=asc/);
    assert.match(calls[1], /from=1001/);
    assert.equal(JSON.stringify(history).includes("history-test-secret"), false);
  } finally {
    globalThis.fetch = originalFetch;
    if (previous.key == null) delete process.env.KRAKEN_FUTURES_API_KEY;
    else process.env.KRAKEN_FUTURES_API_KEY = previous.key;
    if (previous.secret == null) delete process.env.KRAKEN_FUTURES_API_SECRET;
    else process.env.KRAKEN_FUTURES_API_SECRET = previous.secret;
  }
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

test("the pipeline lib still finds the latest Paperboy brief and Kraken fill, and the strip shows TODAY instead", () => {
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
  assert.equal(panel.includes("Last scan:"), false);
  assert.equal(panel.includes("Last trade:"), false);
  assert.match(panel, /Since 3 Dec 00:00 Sofia/);
  assert.equal(panel.includes("San Holo"), false);
  assert.equal(panel.includes("Last signal"), false);
  assert.equal(panel.includes("Shuriken"), false);
});

test("fills paging asks 1ms later so the fill just before the page boundary is kept", async () => {
  const previous = { key: process.env.KRAKEN_FUTURES_API_KEY, secret: process.env.KRAKEN_FUTURES_API_SECRET };
  const originalFetch = globalThis.fetch;
  process.env.KRAKEN_FUTURES_API_KEY = "read-key";
  process.env.KRAKEN_FUTURES_API_SECRET = Buffer.from("history-test-secret").toString("base64");
  const boundary = Date.parse("2026-11-16T09:50:00.505Z");
  const missed = boundary - 1;
  const older = Date.parse("2026-10-15T00:00:00.000Z");
  assert.equal(nextFillPageCursor(boundary), new Date(boundary + 1).toISOString());
  const page = Array.from({ length: 100 }, (_, index) => ({
    fill_id: `page-${index}`,
    symbol: "PF_ETHUSD",
    side: "buy" as const,
    size: 1,
    price: 100,
    fillTime: new Date(boundary + (99 - index) * 1000).toISOString(),
  }));
  page[page.length - 1].fillTime = new Date(boundary).toISOString();
  const hidden = [
    { fill_id: "near-1ms", symbol: "PF_NEARUSD", side: "sell" as const, size: 53, price: 2, fillTime: new Date(missed).toISOString() },
    { fill_id: "older", symbol: "PF_ETHUSD", side: "sell" as const, size: 1, price: 90, fillTime: new Date(older).toISOString() },
  ];
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("/api/v3/fills") && !url.includes("lastFillTime")) return Response.json({ result: "success", fills: page });
    if (url.includes("/api/v3/fills")) {
      const cursor = Date.parse(new URL(url).searchParams.get("lastFillTime") ?? "");
      // Kraken returns fills strictly before lastFillTime minus 1ms.
      const fills = [...page, ...hidden]
        .filter((fill) => Date.parse(fill.fillTime) < cursor - 1)
        .sort((a, b) => Date.parse(b.fillTime) - Date.parse(a.fillTime));
      return Response.json({ result: "success", fills });
    }
    if (url.includes("/account-log")) return Response.json({ logs: [] });
    throw new Error(`unexpected ${url}`);
  };
  try {
    const history = await fetchKrakenHistory({ since: CLOSES_SINCE_MS, pageCap: 5, paceMs: 0 });
    assert.equal(history.ok, true);
    if (!history.ok) return;
    assert.equal(history.fills.some((row) => row.id === "near-1ms"), true);
    assert.equal(history.fills.some((row) => row.id === "older"), true);
    assert.equal(history.fills.filter((row) => row.id === "page-99").length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (previous.key == null) delete process.env.KRAKEN_FUTURES_API_KEY;
    else process.env.KRAKEN_FUTURES_API_KEY = previous.key;
    if (previous.secret == null) delete process.env.KRAKEN_FUTURES_API_SECRET;
    else process.env.KRAKEN_FUTURES_API_SECRET = previous.secret;
  }
});

test("same-timestamp opposing opens are one flat-to-flat trade, and the ASTER take-profit is one win", () => {
  const opened = Date.parse("2026-12-06T16:00:05.000Z"); // 6 Dec 18:00:05 Sofia
  const flatAt = Date.parse("2026-12-06T18:01:00.000Z"); // 6 Dec 20:01 Sofia
  const ltc: FillInput[] = [
    { id: "a-buy", symbol: "PF_LTCUSD", side: "buy", size: 4, price: 80, time: opened, realizedPnl: null, cliOrdId: "te-cl-LTC-20261206180005" },
    { id: "z-sell", symbol: "PF_LTCUSD", side: "sell", size: 10, price: 80, time: opened, realizedPnl: null, cliOrdId: "te-tm-LTC-20261206180005" },
    { id: "ltc-flat", symbol: "PF_LTCUSD", side: "buy", size: 6, price: 80.1, time: flatAt, realizedPnl: null, cliOrdId: "te-tm-LTC-20261206180005-close" },
  ];
  const ltcLog: LedgerInput[] = [
    { id: "ltc-buy", kind: "trade", execution: "a-buy", contract: "PF_LTCUSD", asset: "USD", time: opened, fee: 0, realizedPnl: -0.11, realizedFunding: 0, liquidationFee: null, tradePrice: 80 },
    { id: "ltc-close", kind: "trade", execution: "ltc-flat", contract: "PF_LTCUSD", asset: "USD", time: flatAt, fee: 0, realizedPnl: -0.29, realizedFunding: 0, liquidationFee: null, tradePrice: 80.1 },
  ];
  const ltcBook = closedTradeBook(ltc, ltcLog);
  assert.equal(ltcBook.trips.length, 1);
  assert.equal(ltcBook.trips[0].coin, "LTC");
  assert.equal(ltcBook.trips[0].side, "short");
  assert.equal(ltcBook.trips[0].strategy, "tsmom");
  assert.equal(ltcBook.trips[0].closedAt, flatAt);
  assert.ok(Math.abs(ltcBook.trips[0].pnlUsd - -0.4) < 1e-9);
  const ltcPerf = buildRoundTrips(ltc, ltcLog);
  assert.equal(ltcPerf.trades.length, 1);
  assert.equal(ltcPerf.trades[0].side, "short");
  assert.ok(Math.abs(ltcPerf.trades[0].pnlUsd - -0.4) < 1e-9);

  const asterOpen = Date.parse("2026-12-15T12:00:40.000Z"); // 15 Dec 14:00:40 Sofia
  const asterClose = Date.parse("2026-12-15T12:33:36.000Z"); // 15 Dec 14:33:36 Sofia
  const aster: FillInput[] = [
    { id: "aster-a", symbol: "PF_ASTERUSD", side: "buy", size: 912, price: 0.387, time: asterOpen, realizedPnl: null, cliOrdId: "te-fade-ASTER-20261215140003" },
    { id: "aster-b", symbol: "PF_ASTERUSD", side: "buy", size: 917, price: 0.387, time: asterOpen + 1, realizedPnl: null, cliOrdId: "te-fade-ASTER-20261215140003" },
    { id: "aster-tp", symbol: "PF_ASTERUSD", side: "sell", size: 1829, price: 0.3921, time: asterClose, realizedPnl: 9.3279, cliOrdId: "te-fade-ASTER-20261215140003-tp" },
    { id: "dash-open", symbol: "PF_DASHUSD", side: "sell", size: 1, price: 40, time: asterClose + 60_000, realizedPnl: null, cliOrdId: "te-ichi-DASH-20261215150000" },
  ];
  const asterLog: LedgerInput[] = [
    { id: "aster-fee-a", kind: "trade", execution: "aster-a", contract: "PF_ASTERUSD", asset: "USD", time: asterOpen, fee: 0.14, realizedPnl: 0, realizedFunding: 0, liquidationFee: null, tradePrice: 0.387 },
    { id: "aster-close", kind: "trade", execution: "aster-tp", contract: "PF_ASTERUSD", asset: "USD", time: asterClose, fee: 0.144995, realizedPnl: 9.3279, realizedFunding: 0.0056, liquidationFee: null, tradePrice: 0.3921 },
  ];
  const book = closedTradeBook([...ltc, ...aster], [...ltcLog, ...asterLog]);
  const asterTrip = book.trips.find((trip) => trip.coin === "ASTER");
  assert.ok(asterTrip);
  assert.equal(asterTrip.side, "long");
  assert.equal(asterTrip.strategy, "bb_fade");
  assert.equal(asterTrip.closedAt, asterClose);
  assert.ok(Math.abs(asterTrip.pnlUsd - (9.3279 - 0.284995 + 0.0056)) < 1e-9);
  assert.equal(formatUsd(asterTrip.pnlUsd), "+$9.05");
  assert.equal(book.trips.some((trip) => trip.coin === "DASH"), false);
  const summary = todaySummary({
    closes: book.trips,
    account: { connected: true, positions: [{ symbol: "PF_DASHUSD", side: "short", size: 1, unrealizedPnl: -1 }], unrealizedPnl: -1 },
    entries: null,
    entriesCap: null,
    now: asterClose + 120_000,
  });
  assert.equal(summary.closed, 2);
  assert.equal(summary.wins, 1);
  assert.equal(summary.losses, 1);
  assert.equal(summary.open, 1);
  assert.equal(formatUsd(summary.net), "+$8.65");
});

test("6 Dec LTC reversal 407ms later is one short until flat, and a later reversal is too", () => {
  const sellAt = Date.parse("2026-12-06T16:00:05.345Z"); // 18:00:05.345 Sofia
  const buyAt = Date.parse("2026-12-06T16:00:05.752Z"); // 18:00:05.752 Sofia
  const flatAt = Date.parse("2026-12-06T18:01:54.823Z"); // 20:01:54.823 Sofia
  assert.equal(buyAt - sellAt, 407);
  const fills: FillInput[] = [
    { id: "ltc-s1", symbol: "PF_LTCUSD", side: "sell", size: 2.25, price: 33.82, time: sellAt, realizedPnl: null, cliOrdId: "te-tm-LTC-20261206180004" },
    { id: "ltc-s2", symbol: "PF_LTCUSD", side: "sell", size: 1.47, price: 33.82, time: sellAt, realizedPnl: null, cliOrdId: "te-tm-LTC-20261206180004" },
    { id: "ltc-b", symbol: "PF_LTCUSD", side: "buy", size: 6.8, price: 33.85, time: buyAt, realizedPnl: null, cliOrdId: "te-cl-LTC-20261206180004" },
    { id: "ltc-x", symbol: "PF_LTCUSD", side: "sell", size: 3.08, price: 33.82, time: flatAt, realizedPnl: null, cliOrdId: "te-cl-LTC-20261206180004-tp3382" },
  ];
  const ledger: LedgerInput[] = [
    { id: "ltc-short", kind: "trade", execution: "ltc-b", contract: "PF_LTCUSD", asset: "USD", time: buyAt, fee: 0, realizedPnl: -0.2896, realizedFunding: 0, liquidationFee: null, tradePrice: 33.85 },
    { id: "ltc-long", kind: "trade", execution: "ltc-x", contract: "PF_LTCUSD", asset: "USD", time: flatAt, fee: 0, realizedPnl: -0.1132, realizedFunding: 0, liquidationFee: null, tradePrice: 33.82 },
  ];
  const book = closedTradeBook(fills, ledger);
  assert.equal(book.trips.length, 1);
  assert.equal(book.trips[0].coin, "LTC");
  assert.equal(book.trips[0].side, "short");
  assert.equal(book.trips[0].strategy, "tsmom");
  assert.equal(book.trips[0].openedAt, sellAt);
  assert.equal(book.trips[0].closedAt, flatAt);
  assert.ok(Math.abs(book.trips[0].size - 3.72) < 1e-9);
  assert.ok(Math.abs(book.trips[0].pnlUsd - -0.4028) < 1e-9);
  const summary = todaySummary({ closes: book.trips, account: { connected: true, positions: [{ symbol: "PF_DASHUSD", side: "short", size: 1, entryPrice: 40, unrealizedPnl: -1, leverage: null, liquidationPrice: null, markPrice: null, openedAt: null }], unrealizedPnl: -1 }, entries: null, entriesCap: null, now: flatAt + 60_000 });
  assert.equal(summary.closed, 1);
  assert.equal(summary.wins, 0);
  assert.equal(summary.losses, 1);
  assert.equal(summary.open, 1);
  assert.ok(summary.net != null && Math.abs(summary.net - -0.4028) < 1e-9);
  const perf = buildRoundTrips(fills, ledger);
  assert.equal(perf.trades.length, 1);
  assert.equal(perf.trades[0].side, "short");
  assert.ok(Math.abs(perf.trades[0].pnlUsd - -0.4028) < 1e-9);

  const later = sellAt + 86_400_000;
  const gap = recentCloses(
    [
      fill("s", "PF_ETHUSD", "sell", 2, 100, later),
      fill("b", "PF_ETHUSD", "buy", 5, 101, later + 30_000),
      fill("x", "PF_ETHUSD", "sell", 3, 99, later + 120_000),
    ],
    [],
  );
  assert.equal(gap.length, 1);
  assert.equal(gap[0].side, "short");
  assert.equal(gap[0].openedAt, later);
  assert.equal(gap[0].closedAt, later + 120_000);
  assert.ok(gap[0].pnlUsd < 0);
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
