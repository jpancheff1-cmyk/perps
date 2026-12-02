import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST as forceStop } from "../app/api/force-stop/route.ts";
import { applyIngest, readFeed, resetStoreForTests } from "../lib/activity-store.ts";
import { SESSION_COOKIE, signSession } from "../lib/auth.ts";
import { readLevels } from "../lib/levels.ts";
import { buildOpenFutures, futuresPnlPct, futuresSide, sideBadge, withLivePrices } from "../lib/futures-book.ts";
import { botsView, resetBotsForTests, withMarketDca } from "../lib/bots.ts";
import { DCA_BALANCE, DCA_EMPTY, DCA_NO_EARN } from "../lib/dca-copy.ts";
import { fetchKrakenEarn, fetchKrakenOpenOrders, fetchKrakenSpot, parseEarnAllocations, parseEarnHoldings, parseOpenOrders, parseSpotBalances, signSpotRequest } from "../lib/kraken-spot.ts";

test("spot signature matches Kraken's documented AddOrder vector", () => {
  const secret = "kQH5HW/8p1uGOVjbgWA7FunAmGO8lsSUXNsu3eow76sz84Q18fWxnyRzBHCd3pd5nE9qa99HAZtuZuj6F1huXg==";
  const postData = "nonce=1616492376594&ordertype=limit&pair=XBTUSD&price=37500&type=buy&volume=1.25";
  const signature = signSpotRequest(secret, "/0/private/AddOrder", "1616492376594", postData);
  assert.equal(signature, "4/dpxb3iT4tp/ZCVEwSnEsLxx0bqyhLpdfOpc6fn7OR8+UClSV5n9E6aSS8MPtnRfp32bAb0nmbRn6H8ndwLUQ==");
});

test("BalanceEx permission denial falls back to Balance and Earn stays separate", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-spot-"));
  const previous = {
    DATA_DIR: process.env.DATA_DIR,
    KRAKEN_SPOT_API_KEY: process.env.KRAKEN_SPOT_API_KEY,
    KRAKEN_SPOT_API_SECRET: process.env.KRAKEN_SPOT_API_SECRET,
  };
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const logged: string[] = [];
  const calls: { url: string; body: string; type: string | null; key: string | null }[] = [];
  process.env.DATA_DIR = dir;
  fs.writeFileSync(path.join(dir, "kraken-spot-nonce"), "42");
  process.env.KRAKEN_SPOT_API_KEY = " spot-key \n";
  process.env.KRAKEN_SPOT_API_SECRET = " c3BvdC1zZWNyZXQ= \n";
  globalThis.fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    const url = String(input);
    calls.push({ url, body: String(init?.body ?? ""), type: headers.get("content-type"), key: headers.get("api-key") });
    if (url.endsWith("/0/private/BalanceEx")) return Response.json({ error: ["EGeneral:Permission denied"], result: {} });
    if (url.endsWith("/0/private/Balance")) return Response.json({ error: [], result: { ZUSD: "4" } });
    if (url.includes("/0/public/Ticker")) return Response.json({ error: [], result: {} });
    if (url.endsWith("/0/private/Earn/Allocations")) return Response.json({ error: ["EGeneral:Permission denied"], result: {} });
    throw new Error(`unexpected ${url}`);
  };
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
  try {
    const [spot, earn] = await Promise.all([fetchKrakenSpot(), fetchKrakenEarn()]);
    assert.equal(spot.connected, true);
    assert.equal(spot.assets.find((asset) => asset.asset === "ZUSD")?.balance, 4);
    assert.equal(earn.connected, false);
    assert.match(earn.message ?? "", /needs Earn query permission/);
    assert.match(earn.message ?? "", /EGeneral:Permission denied/);
    assert.match(earn.message ?? "", /HTTP 200/);
    const extended = calls.find((call) => call.url.endsWith("/0/private/BalanceEx"));
    const plain = calls.find((call) => call.url.endsWith("/0/private/Balance"));
    const earned = calls.find((call) => call.url.endsWith("/0/private/Earn/Allocations"));
    assert.equal(extended?.type, "application/x-www-form-urlencoded");
    assert.match(extended?.body ?? "", /^nonce=\d+$/);
    const sentNonce = BigInt((extended?.body.match(/^nonce=(\d+)$/) ?? [])[1] ?? "0");
    assert.ok(sentNonce >= BigInt(Date.now() - 60_000) * 1000000n);
    assert.ok(sentNonce > 42n);
    assert.equal(plain?.type, "application/x-www-form-urlencoded");
    assert.equal(earned?.type, "application/json");
    assert.match(earned?.body ?? "", /"converted_asset":"USD"/);
    const privateCalls = calls.filter((call) => call.url.includes("/0/private/"));
    assert.equal(privateCalls.every((call) => call.key === "spot-key"), true);
    assert.equal(logged.some((line) => line.includes("EGeneral:Permission denied")), true);
    assert.equal(logged.some((line) => line.includes("c3BvdC1zZWNyZXQ") || line.includes("spot-key")), false);
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
    for (const [key, value] of Object.entries(previous)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("open spot orders parse notional and permission denial", async () => {
  const parsed = parseOpenOrders({
    result: {
      open: {
        OOLDER: {
          status: "open",
          opentm: 1700000000,
          vol: "0.1",
          vol_exec: "0.025",
          descr: { pair: "XBTUSD", type: "buy", ordertype: "limit", price: "60000", price2: "0" },
        },
        ONEW: {
          status: "open",
          opentm: 1700001000,
          vol: "2",
          vol_exec: "0",
          descr: { pair: "ETHUSD", type: "sell", ordertype: "stop-loss-limit", price: "0", price2: "3000" },
        },
      },
    },
  });
  assert.equal(parsed[0].id, "ONEW");
  assert.equal(parsed[0].side, "sell");
  assert.equal(parsed[0].type, "stop-loss-limit");
  assert.equal(parsed[0].usdValue, 6000);
  assert.equal(parsed[1].filled, 0.025);
  assert.equal(parsed[1].price, 60000);
  assert.equal(parsed[1].usdValue, 6000);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-orders-"));
  const previous = {
    DATA_DIR: process.env.DATA_DIR,
    KRAKEN_SPOT_API_KEY: process.env.KRAKEN_SPOT_API_KEY,
    KRAKEN_SPOT_API_SECRET: process.env.KRAKEN_SPOT_API_SECRET,
  };
  const originalFetch = globalThis.fetch;
  process.env.DATA_DIR = dir;
  process.env.KRAKEN_SPOT_API_KEY = "spot-key";
  process.env.KRAKEN_SPOT_API_SECRET = Buffer.from("spot-secret").toString("base64");
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/0/private/OpenOrders")) return Response.json({ error: ["EGeneral:Permission denied"], result: {} });
    throw new Error(`unexpected ${url}`);
  };
  try {
    const denied = await fetchKrakenOpenOrders();
    assert.equal(denied.connected, false);
    assert.equal(denied.orders.length, 0);
    assert.equal(denied.message, "needs Query Open Orders & Trades permission");
    const source = fs.readFileSync(new URL("../lib/kraken-spot.ts", import.meta.url), "utf8");
    assert.equal(/AddOrder|CancelOrder/.test(source), false);
    assert.equal(source.includes("/0/private/OpenOrders"), true);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("position side badge follows long and short, including Kraken buy/sell and a negative size", () => {
  assert.equal(futuresSide("short", 12), "short");
  assert.equal(futuresSide("sell", 12), "short");
  assert.equal(futuresSide("long", 12), "long");
  assert.equal(futuresSide("buy", 12), "long");
  assert.equal(futuresSide("long", -4), "short");
  assert.equal(futuresSide("SHORT", 1), "short");
  assert.equal(sideBadge("short"), "SELL");
  assert.equal(sideBadge("sell", 3), "SELL");
  assert.equal(sideBadge("long"), "BUY");
  assert.equal(sideBadge("buy", 3), "BUY");
  assert.equal(sideBadge("long", -1), "SELL");
  const book = buildOpenFutures(
    [{ symbol: "PF_HYPEUSD", side: "short", size: 61.7, entryPrice: 40, markPrice: 39, unrealizedPnl: -2, leverage: 5, liquidationPrice: null, openedAt: null }],
    [
      { id: "sl", symbol: "PF_HYPEUSD", side: "buy", orderType: "stp", limitPrice: null, stopPrice: 42, size: 61.7, reduceOnly: true, receivedTime: 1 },
      { id: "tp", symbol: "PF_HYPEUSD", side: "buy", orderType: "take_profit", limitPrice: 30, stopPrice: null, size: 0.6, reduceOnly: true, receivedTime: 2 },
      { id: "raw", symbol: "PF_HYPEUSD", side: "short", orderType: "stop", limitPrice: null, stopPrice: 99, size: 0.6, reduceOnly: false, receivedTime: 4 },
      { id: "trail", symbol: "PF_HYPEUSD", side: "buy", orderType: "trailing_stop", limitPrice: null, stopPrice: 41, size: 61.7, reduceOnly: true, receivedTime: 5 },
      { id: "entry", symbol: "PF_SOLUSD", side: "buy", orderType: "lmt", limitPrice: 140, stopPrice: null, size: 2, reduceOnly: false, receivedTime: 3 },
    ],
  );
  assert.equal(book.rows.length, 1);
  assert.equal(book.rows[0].symbol, "PF_HYPEUSD");
  assert.equal(book.rows[0].side, "short");
  assert.equal(book.rows[0].pending, false);
  assert.equal(sideBadge(book.rows[0].side, book.rows[0].size), "SELL");
  assert.equal(book.rows[0].stop, 42);
  assert.equal(book.rows[0].target, 30);
  assert.equal(book.rows[0].trail, 41);
  assert.equal(book.rows.some((row) => row.symbol === "PF_SOLUSD"), false);
});

test("open futures rows link reduce-only stop and target orders", () => {
  const book = buildOpenFutures(
    [
      {
        symbol: "PF_XBTUSD",
        side: "long",
        size: 0.1,
        entryPrice: 60000,
        markPrice: 61000,
        unrealizedPnl: 100,
        leverage: 5,
        liquidationPrice: 50000,
        openedAt: 1700000000000,
      },
    ],
    [
      { id: "s", symbol: "PF_XBTUSD", side: "sell", orderType: "stp", limitPrice: null, stopPrice: 58000, size: 0.1, reduceOnly: true, receivedTime: null },
      { id: "t", symbol: "PF_XBTUSD", side: "sell", orderType: "take_profit", limitPrice: 65000, stopPrice: 65000, size: 0.1, reduceOnly: true, receivedTime: null },
      { id: "e", symbol: "PF_ETHUSD", side: "buy", orderType: "lmt", limitPrice: 3000, stopPrice: null, size: 1, reduceOnly: false, receivedTime: 1700001000000 },
    ],
  );
  assert.equal(book.count, 1);
  assert.equal(book.rows[0].stop, 58000);
  assert.equal(book.rows[0].target, 65000);
  assert.equal(book.rows[0].pnlPct, ((61000 - 60000) / 60000) * 5 * 100);
  assert.equal(book.totalPnl, 100);
  assert.equal(book.totalMargin, (0.1 * 61000) / 5);
  assert.equal(book.rows.length, 1);
  assert.equal(book.rows.some((row) => row.symbol === "PF_ETHUSD"), false);
  assert.equal(buildOpenFutures([], []).rows.length, 0);
});

test("a reduce-only limit on the closing side is that position's take-profit", () => {
  const doge = buildOpenFutures(
    [
      {
        symbol: "PF_DOGEUSD",
        side: "short",
        size: 6222,
        entryPrice: 0.05928,
        markPrice: 0.059,
        unrealizedPnl: 1.74,
        leverage: 2,
        liquidationPrice: null,
        openedAt: null,
      },
    ],
    [
      {
        id: "a35b165a-a299-4fbb-94fc-0f37e75bf16a",
        symbol: "PF_DOGEUSD",
        side: "buy",
        orderType: "lmt",
        limitPrice: 0.05753,
        stopPrice: null,
        size: 6222,
        reduceOnly: true,
        receivedTime: null,
      },
      {
        id: "a35b1657-a153-4e78-b2d8-070cc65d27e8",
        symbol: "PF_DOGEUSD",
        side: "buy",
        orderType: "stop",
        limitPrice: null,
        stopPrice: 0.06164,
        size: 6222,
        reduceOnly: true,
        receivedTime: null,
      },
    ],
  );
  assert.equal(doge.rows.length, 1);
  assert.equal(doge.rows[0].side, "short");
  assert.equal(doge.rows[0].target, 0.05753);
  assert.equal(doge.rows[0].stop, 0.06164);
  assert.equal(doge.rows[0].trail, null);

  const long = buildOpenFutures(
    [
      {
        symbol: "PF_XBTUSD",
        side: "long",
        size: 0.2,
        entryPrice: 60000,
        markPrice: 61000,
        unrealizedPnl: 200,
        leverage: 5,
        liquidationPrice: null,
        openedAt: null,
      },
    ],
    [
      { id: "partial", symbol: "PF_XBTUSD", side: "sell", orderType: "post", limitPrice: 64000, stopPrice: null, size: 0.05, reduceOnly: true, receivedTime: 1 },
      { id: "full", symbol: "PF_XBTUSD", side: "sell", orderType: "limit", limitPrice: 66000, stopPrice: null, size: 0.2, reduceOnly: true, receivedTime: 2 },
      { id: "sl", symbol: "PF_XBTUSD", side: "sell", orderType: "stop", limitPrice: null, stopPrice: 58000, size: 0.2, reduceOnly: true, receivedTime: 3 },
      { id: "same-side", symbol: "PF_XBTUSD", side: "buy", orderType: "lmt", limitPrice: 59000, stopPrice: null, size: 0.2, reduceOnly: true, receivedTime: 4 },
      { id: "entry", symbol: "PF_XBTUSD", side: "sell", orderType: "lmt", limitPrice: 70000, stopPrice: null, size: 0.2, reduceOnly: false, receivedTime: 5 },
      { id: "other", symbol: "PF_ETHUSD", side: "sell", orderType: "lmt", limitPrice: 3000, stopPrice: null, size: 1, reduceOnly: true, receivedTime: 6 },
    ],
  );
  assert.equal(long.rows[0].target, 66000);
  assert.equal(long.rows[0].stop, 58000);

  const explicit = buildOpenFutures(
    [
      {
        symbol: "PF_SOLUSD",
        side: "long",
        size: 2,
        entryPrice: 140,
        markPrice: 141,
        unrealizedPnl: 2,
        leverage: 3,
        liquidationPrice: null,
        openedAt: null,
      },
    ],
    [
      { id: "lmt", symbol: "PF_SOLUSD", side: "sell", orderType: "lmt", limitPrice: 150, stopPrice: null, size: 2, reduceOnly: true, receivedTime: 1 },
      { id: "tp", symbol: "PF_SOLUSD", side: "sell", orderType: "take_profit", limitPrice: null, stopPrice: 160, size: 1, reduceOnly: true, receivedTime: 2 },
    ],
  );
  assert.equal(explicit.rows[0].target, 160);
});

test("a missing mark becomes the public price and client uPnL follows that price", () => {
  const book = buildOpenFutures(
    [
      {
        symbol: "PF_NEARUSD",
        side: "short",
        size: 1749,
        entryPrice: 3.005,
        markPrice: null,
        unrealizedPnl: 4.44,
        leverage: 2,
        liquidationPrice: null,
        openedAt: null,
      },
      {
        symbol: "PI_XBTUSD",
        side: "long",
        size: 10,
        entryPrice: 60000,
        markPrice: null,
        unrealizedPnl: 12,
        leverage: 3,
        liquidationPrice: null,
        openedAt: null,
      },
    ],
    [],
  );
  assert.equal(book.rows[0].mark, null);
  const priced = withLivePrices(book.rows, [{ symbol: "pf_nearusd", price: 3.001 }]);
  assert.equal(priced[0].mark, 3.001);
  assert.equal(priced[0].pnlUsd, (3.005 - 3.001) * 1749);
  assert.equal(priced[0].pnlPct, futuresPnlPct("short", 3.005, 3.001, 2));
  assert.equal(priced[1].mark, null);
  assert.equal(priced[1].pnlUsd, 12);
  const inverse = withLivePrices(priced, [{ symbol: "PI_XBTUSD", price: 61000 }]);
  assert.equal(inverse[1].mark, 61000);
  assert.equal(inverse[1].pnlUsd, 12);
  assert.equal(inverse[1].pnlPct, futuresPnlPct("long", 60000, 61000, 3));
});

test("spot balances prefer BalanceEx and price them from the ticker", () => {
  const parsed = parseSpotBalances(
    { result: { ZUSD: "25", XXBT: "0.01", XETH: "1" } },
    { result: { XXBT: { balance: "0.02", hold_trade: "0.01" }, USDC: { balance: "10" }, ZUSD: { balance: "30" } } },
    { result: { XXBTZUSD: { c: ["60000", "1"] }, USDCUSD: { c: ["1", "1"] } } },
  );
  const byAsset = Object.fromEntries(parsed.assets.map((asset) => [asset.asset, asset]));
  assert.equal(byAsset.XXBT.balance, 0.02);
  assert.equal(byAsset.XXBT.usd, 1200);
  assert.equal(byAsset.USDC.usd, 10);
  assert.equal(byAsset.ZUSD.usd, 30);
  assert.equal(byAsset.XETH.balance, 1);
  assert.equal(byAsset.XETH.usd, null);
  assert.equal(parsed.totalUsd, 1240);
  assert.deepEqual(parseEarnAllocations({ result: { total_allocated: "49.24", total_rewarded: "0.07", converted_asset: "USD" } }), {
    totalUsd: 49.24,
    rewardedUsd: 0.07,
  });
});

test("DCA spot explains an empty bot report and keeps a Kraken balance when one exists", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-dca-"));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  resetBotsForTests();
  const empty = botsView();
  const spot = { connected: true, assets: [], totalUsd: 0, updatedAt: 1 };
  const earn = { connected: true, totalUsd: 0, rewardedUsd: 0, holdings: [], updatedAt: 1 };
  const quiet = withMarketDca(empty, spot, earn);
  assert.equal(quiet.dca.note, DCA_EMPTY);
  assert.equal(quiet.dca.coins.length, 0);
  assert.equal(quiet.dca.recent.length, 0);
  const held = withMarketDca(empty, { ...spot, assets: [{ asset: "ZBCN.S", balance: 12000, usd: 109.2 }] }, earn);
  assert.equal(held.dca.coins[0]?.coin, "ZBCN");
  assert.equal(held.dca.coins[0]?.qty, 12000);
  assert.equal(held.dca.valueUsd, 109.2);
  assert.equal(held.dca.note, DCA_BALANCE);
  assert.equal(held.dca.nextRun, null);
  const staked = withMarketDca(
    empty,
    spot,
    { ...earn, holdings: parseEarnHoldings({ result: { items: [{ native_asset: "PEAQ", amount_allocated: { total: { native: "2200", converted: "110.9" } } }] } }) },
  );
  assert.equal(staked.dca.coins[0]?.coin, "PEAQ");
  assert.equal(staked.dca.coins[0]?.valueUsd, 110.9);
  const unread = withMarketDca(empty, { connected: false, assets: [], totalUsd: null, updatedAt: null }, { connected: false, totalUsd: null, rewardedUsd: null, updatedAt: null });
  assert.match(unread.dca.note ?? "", /not connected/);
  const noEarn = withMarketDca(empty, spot, { connected: false, totalUsd: null, rewardedUsd: null, updatedAt: null });
  assert.equal(noEarn.dca.note, DCA_NO_EARN);
  const reported = withMarketDca(
    { ...empty, dca: { ...empty.dca, buys: 1, coins: [{ coin: "VELO", qty: 10, investedUsd: 4, avgCost: 0.4, price: 0.5, valueUsd: 5, upnl: 1 }], recent: [{ ts: 10, coin: "VELO", usdSpent: 4, qty: 10 }] } },
    { ...spot, assets: [{ asset: "ZBCN", balance: 1, usd: 1 }] },
    earn,
  );
  assert.equal(reported.dca.coins[0]?.coin, "VELO");
  assert.equal(reported.dca.note, null);
  if (previous == null) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previous;
  resetBotsForTests();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("levels ingest keeps the latest book per coin", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-levels-"));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  resetStoreForTests();
  try {
    assert.equal(applyIngest({ source: "trading.exe", type: "levels", title: "nope" }).ok, false);
    assert.equal(applyIngest({ source: "paperboy", type: "levels", title: "missing" }).ok, false);
    const first = applyIngest({
      source: "paperboy",
      type: "levels",
      title: "BTC levels",
      levels: { coin: "btc", support: [100, 90], resistance: [120], liqClusters: [{ price: 80, usd: 1000, side: "long" }] },
    });
    assert.equal(first.ok, true);
    const second = applyIngest({
      source: "paperboy",
      type: "levels",
      title: "BTC levels again",
      levels: { coin: "BTC", support: [110], resistance: [], liqClusters: [{ price: 70, usd: 5, side: "short" }] },
    });
    assert.equal(second.ok, true);
    const book = readLevels().find((level) => level.coin === "BTC");
    assert.ok(book);
    assert.deepEqual(book.support, [110]);
    assert.equal(book.liqClusters[0].side, "short");
    assert.equal(fs.existsSync(path.join(dir, "levels.json")), true);
  } finally {
    if (previous == null) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    resetStoreForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("force stop stays gated and closes with reduce-only orders", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-stop-"));
  const previous = {
    DATA_DIR: process.env.DATA_DIR,
    DASHBOARD_PASSWORD: process.env.DASHBOARD_PASSWORD,
    SESSION_PASSWORD: process.env.SESSION_PASSWORD,
    FORCE_STOP_ENABLED: process.env.FORCE_STOP_ENABLED,
    KRAKEN_FUTURES_TRADE_API_KEY: process.env.KRAKEN_FUTURES_TRADE_API_KEY,
    KRAKEN_FUTURES_TRADE_API_SECRET: process.env.KRAKEN_FUTURES_TRADE_API_SECRET,
  };
  const originalFetch = globalThis.fetch;
  const calls: { url: string; body: string; method: string }[] = [];
  process.env.DATA_DIR = dir;
  process.env.DASHBOARD_PASSWORD = "desk-pass";
  delete process.env.SESSION_PASSWORD;
  delete process.env.FORCE_STOP_ENABLED;
  delete process.env.KRAKEN_FUTURES_TRADE_API_KEY;
  delete process.env.KRAKEN_FUTURES_TRADE_API_SECRET;
  resetStoreForTests();
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), body: String(init?.body ?? ""), method: String(init?.method ?? "GET") });
    const url = String(input);
    if (url.includes("cancelallorders")) return Response.json({ result: "success", cancelStatus: { cancelledOrders: [] } });
    if (url.includes("openpositions")) {
      return Response.json({ result: "success", openPositions: [{ symbol: "PF_XBTUSD", side: "long", size: 2, price: 100 }] });
    }
    if (url.includes("sendorder")) return Response.json({ result: "success", sendStatus: { order_id: "abc" } });
    throw new Error(`unexpected ${url}`);
  };
  try {
    const anon = await forceStop(stopRequest(null));
    assert.equal(anon.status, 401);
    assert.equal(calls.length, 0);

    const token = signSession();
    const disarmed = await forceStop(stopRequest(token));
    assert.equal(disarmed.status, 403);
    assert.equal(calls.length, 0);

    process.env.FORCE_STOP_ENABLED = "true";
    process.env.KRAKEN_FUTURES_TRADE_API_KEY = "trade-key";
    process.env.KRAKEN_FUTURES_TRADE_API_SECRET = Buffer.from("test-secret-key").toString("base64");
    const armed = await forceStop(stopRequest(token));
    assert.equal(armed.status, 200);
    const body = await armed.json();
    assert.equal(body.ok, true);
    assert.equal(body.cancel.ok, true);
    assert.equal(body.positions[0].ok, true);
    assert.equal(body.positions[0].symbol, "PF_XBTUSD");
    assert.equal(calls.some((call) => call.url.includes("cancelallorders")), true);
    const order = calls.find((call) => call.url.includes("sendorder"));
    assert.ok(order);
    assert.match(order.body, /reduceOnly=true/);
    assert.match(order.body, /side=sell/);
    assert.equal(calls.some((call) => /withdraw|transfer|earn/i.test(call.url)), false);
    assert.equal(readFeed().items.some((item) => item.title === "Force stop"), true);

    const tradeSource = fs.readFileSync(new URL("../lib/kraken-trade.ts", import.meta.url), "utf8");
    const spotSource = fs.readFileSync(new URL("../lib/kraken-spot.ts", import.meta.url), "utf8");
    const readSource = fs.readFileSync(new URL("../lib/kraken.ts", import.meta.url), "utf8");
    assert.equal(/withdrawal|transfer/i.test(tradeSource), false);
    assert.equal(/AddOrder|CancelOrder|Withdraw|Earn\/Deallocate/i.test(spotSource), false);
    assert.equal(readSource.includes("sendorder"), false);
    const route = fs.readFileSync(new URL("../app/api/force-stop/route.ts", import.meta.url), "utf8");
    assert.equal(route.includes("confirm"), false);
    assert.equal(route.includes("Type FORCE STOP"), false);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
    resetStoreForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function stopRequest(token: string | null) {
  const headers = new Headers({ "content-type": "application/json" });
  if (token) headers.set("cookie", `${SESSION_COOKIE}=${token}`);
  return new NextRequest("http://127.0.0.1/api/force-stop", {
    method: "POST",
    headers,
    body: JSON.stringify({}),
  });
}
