import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { POST as postChat } from "../app/api/chat/route.ts";
import { applyIngest, readFeed, resetStoreForTests } from "../lib/activity-store.ts";
import { botsView } from "../lib/bots.ts";
import { equityPlot, equityStats } from "../lib/equity-math.ts";
import { readEquity, recordEquity, resetEquityForTests } from "../lib/equity-store.ts";
import { idleFeedLine, lastSofia4h, liquidationFeedLines, liveFeedLines, positionLiqLines } from "../lib/live-feed.ts";
import { parseHistory } from "../lib/market-liqs.ts";
import { alignToBtc, bollinger, ema, fadeFromCandles, nextSofia4h, rankFades, scoreFade, scoreSignal, signalFromCandles } from "../lib/signals.ts";
import { REFRESH_MS, keepSignalRows } from "../lib/signal-poller.ts";
import { perpSymbol, UNIVERSE } from "../lib/universe.ts";
import { atr14, entriesToday, openRisk } from "../lib/open-risk.ts";
import type { ActivityItem } from "../lib/types.ts";
import { SESSION_COOKIE, checkPassword, readSessionToken, signSession } from "../lib/auth.ts";
import { resetChatGateForTests } from "../lib/chat.ts";
import { activityMatches, waitingForReply } from "../lib/feed.ts";
import { fetchKrakenAccount, parseKrakenAccount, signKrakenRequest } from "../lib/kraken.ts";
import { marginBreakdown, positionInitialMargin } from "../lib/margin.ts";
import { realizedSeries } from "../lib/pnl.ts";
import { ACCOUNT_POLL_MS, CLIENT_POLL_MS, LIQUIDATION_POLL_MS } from "../lib/poll.ts";
import { formatSofiaTime, startOfSofiaDay } from "../lib/time.ts";
import type { Trade } from "../lib/types.ts";

test("Sofia midnight is 00:00 in Europe/Sofia in winter and summer", () => {
  for (const iso of ["2026-01-15T12:00:00Z", "2026-07-15T12:00:00Z"]) {
    const start = startOfSofiaDay(new Date(iso));
    assert.equal(formatSofiaTime(start), "00:00:00");
    assert.ok(start <= new Date(iso).getTime());
  }
});

test("session cookie uses SESSION_PASSWORD when set, and the login password stays separate", () => {
  const previousPassword = process.env.DASHBOARD_PASSWORD;
  const previousSession = process.env.SESSION_PASSWORD;
  try {
    process.env.DASHBOARD_PASSWORD = "desk-pass";
    delete process.env.SESSION_PASSWORD;
    const fromPassword = signSession(1_700_000_000_000);
    assert.equal(readSessionToken(fromPassword, 1_700_000_000_000), true);
    process.env.SESSION_PASSWORD = "session-secret";
    assert.equal(readSessionToken(fromPassword, 1_700_000_000_000), false);
    const fromSession = signSession(1_700_000_000_000);
    assert.equal(readSessionToken(fromSession, 1_700_000_000_000), true);
    assert.equal(checkPassword("desk-pass"), true);
    assert.equal(checkPassword("session-secret"), false);
  } finally {
    if (previousPassword == null) delete process.env.DASHBOARD_PASSWORD;
    else process.env.DASHBOARD_PASSWORD = previousPassword;
    if (previousSession == null) delete process.env.SESSION_PASSWORD;
    else process.env.SESSION_PASSWORD = previousSession;
  }
});

test("Kraken signature matches the published HMAC construction and stays read-only", () => {
  const secret = Buffer.from("test-secret-key").toString("base64");
  const signature = signKrakenRequest(secret, "", "1700000000000", "/api/v3/accounts");
  assert.equal(signature, "3s3UEwTCsaFu1maXY1AF6Kh8bLrdCSycQPFiHllhTmsmF0aNyTVu6KLkeE/FjuCR9aFMQMezWc5X4xqh8bHohQ==");
  const source = fs.readFileSync(new URL("../lib/kraken.ts", import.meta.url), "utf8");
  for (const forbidden of ["sendorder", "cancelorder", "cancelall", "withdrawal", "batchorder", "editorder"]) {
    assert.equal(source.toLowerCase().includes(forbidden), false);
  }
  const paths = [...new Set(source.match(/\/api\/v3\/[a-z]+/g) ?? [])].sort();
  assert.deepEqual(paths, ["/api/v3/accounts", "/api/v3/openorders", "/api/v3/openpositions"]);
});

test("Kraken account parser reads flex value, cash USDC, and positions", () => {
  const parsed = parseKrakenAccount(
    {
      accounts: {
        flex: {
          portfolioValue: 1200,
          availableMargin: 800,
          totalUnrealized: -15,
          currencies: { USDC: { quantity: 50 } },
        },
        cash: { type: "cashAccount", balances: { usdc: 25 } },
      },
    },
    { openPositions: [{ symbol: "PF_XBTUSD", side: "long", size: 0.01, price: 60000 }] },
    10,
  );
  assert.equal(parsed.connected, true);
  assert.equal(parsed.portfolioValue, 1200);
  assert.equal(parsed.availableMargin, 800);
  assert.equal(parsed.unrealizedPnl, -15);
  assert.equal(parsed.usdcWallet, 25);
  assert.equal(parsed.usdcSource, "cash");
  assert.equal(parsed.positions[0].symbol, "PF_XBTUSD");
  assert.equal(parsed.updatedAt, 10);

  const marginEquity = parseKrakenAccount({ accounts: { flex: { marginEquity: 3325.5, totalUnrealized: 12 } } }, { openPositions: [] }, 3);
  assert.equal(marginEquity.connected, true);
  assert.equal(marginEquity.portfolioValue, 3325.5);
  assert.equal(marginEquity.unrealizedPnl, 12);
  const balanceValue = parseKrakenAccount({ accounts: { cash: { balanceValue: 50 }, flex: { balanceValue: 3100 } } }, { openPositions: [] }, 4);
  assert.equal(balanceValue.portfolioValue, 3100);
  const directWins = parseKrakenAccount({ accounts: { flex: { portfolioValue: 4000, marginEquity: 1, balanceValue: 2 } } }, { openPositions: [] }, 5);
  assert.equal(directWins.portfolioValue, 4000);
  const marginBeforeBalance = parseKrakenAccount({ accounts: { flex: { marginEquity: 20, balanceValue: 3 } } }, { openPositions: [] }, 6);
  assert.equal(marginBeforeBalance.portfolioValue, 20);
  const missing = parseKrakenAccount({ accounts: { flex: { availableMargin: 10 } } }, { openPositions: [] }, 7);
  assert.equal(missing.connected, false);
  assert.equal(missing.reason, "error");
  assert.equal(missing.portfolioValue, null);
  assert.match(missing.message ?? "", /no portfolio value/);
});

test("a failed Kraken account read logs the public error and not the key", async () => {
  const previous = {
    key: process.env.KRAKEN_FUTURES_API_KEY,
    secret: process.env.KRAKEN_FUTURES_API_SECRET,
  };
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const lines: string[] = [];
  process.env.KRAKEN_FUTURES_API_KEY = "futures-read-key";
  process.env.KRAKEN_FUTURES_API_SECRET = Buffer.from("futures-account-secret").toString("base64");
  console.error = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  };
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/api/v3/accounts")) return Response.json({ result: "error", error: "apiLimitExceeded" }, { status: 200 });
    return Response.json({ openPositions: [], openOrders: [] });
  };
  try {
    const failed = await fetchKrakenAccount();
    assert.equal(failed.connected, false);
    assert.equal(failed.reason, "error");
    assert.match(failed.message ?? "", /apiLimitExceeded/);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /\[kraken-account\] error: Kraken Futures apiLimitExceeded/);
    assert.equal(lines[0].includes("futures-read-key"), false);
    assert.equal(lines[0].includes("futures-account-secret"), false);
    assert.equal(lines[0].toLowerCase().includes("authent"), false);
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
    if (previous.key == null) delete process.env.KRAKEN_FUTURES_API_KEY;
    else process.env.KRAKEN_FUTURES_API_KEY = previous.key;
    if (previous.secret == null) delete process.env.KRAKEN_FUTURES_API_SECRET;
    else process.env.KRAKEN_FUTURES_API_SECRET = previous.secret;
  }
});

test("overlapping account reads share one futures fetch", async () => {
  const previous = {
    key: process.env.KRAKEN_FUTURES_API_KEY,
    secret: process.env.KRAKEN_FUTURES_API_SECRET,
  };
  const originalFetch = globalThis.fetch;
  let calls = 0;
  process.env.KRAKEN_FUTURES_API_KEY = "futures-read-key";
  process.env.KRAKEN_FUTURES_API_SECRET = Buffer.from("futures-account-secret").toString("base64");
  const seen: { url: string; nonce?: string; authent?: string }[] = [];
  globalThis.fetch = async (input, init) => {
    calls += 1;
    const headers = init?.headers as { Nonce?: string; Authent?: string } | undefined;
    seen.push({ url: String(input), nonce: headers?.Nonce, authent: headers?.Authent });
    await new Promise((resolve) => setTimeout(resolve, 40));
    const url = String(input);
    if (url.endsWith("/api/v3/accounts")) return Response.json({ accounts: { flex: { portfolioValue: 3392.68, marginEquity: 1 } } });
    return Response.json({ openPositions: [], openOrders: [] });
  };
  try {
    const [first, second] = await Promise.all([fetchKrakenAccount(), fetchKrakenAccount()]);
    assert.equal(first.portfolioValue, 3392.68);
    assert.equal(second.portfolioValue, 3392.68);
    assert.equal(calls, 3);
    const accountCall = seen.find((call) => call.url.endsWith("/api/v3/accounts"));
    assert.equal(accountCall?.nonce, undefined);
    assert.equal(accountCall?.authent, signKrakenRequest(process.env.KRAKEN_FUTURES_API_SECRET ?? "", "", "", "/api/v3/accounts"));
    assert.equal(seen.every((call) => call.nonce == null), true);
  } finally {
    globalThis.fetch = originalFetch;
    if (previous.key == null) delete process.env.KRAKEN_FUTURES_API_KEY;
    else process.env.KRAKEN_FUTURES_API_KEY = previous.key;
    if (previous.secret == null) delete process.env.KRAKEN_FUTURES_API_SECRET;
    else process.env.KRAKEN_FUTURES_API_SECRET = previous.secret;
  }
});

test("an empty flex book uses initial margin, not the collateral haircut", () => {
  const parsed = parseKrakenAccount(
    {
      accounts: {
        flex: {
          portfolioValue: 3250.7713,
          availableMargin: 3234.5174,
          initialMargin: 0,
          initialMarginWithOrders: 0,
        },
      },
    },
    { openPositions: [] },
    1,
    { openOrders: [] },
  );
  assert.equal(parsed.initialMargin, 0);
  const flat = marginBreakdown(parsed);
  assert.equal(flat.marginUsed, 0);
  assert.ok(Math.abs(flat.haircut - (3250.7713 - 3234.5174)) < 1e-6);
  assert.equal(flat.showHaircut, true);
  const ignored = marginBreakdown({
    portfolioValue: 3250.7713,
    availableMargin: 3234.5174,
    initialMargin: 16.25,
    positions: [],
    orders: [],
  });
  assert.equal(ignored.marginUsed, 0);
  const reserved = parseKrakenAccount(
    { accounts: { flex: { portfolioValue: 1000, availableMargin: 900, initialMargin: 10, initialMarginWithOrders: 40 } } },
    { openPositions: [{ symbol: "PF_SOLUSD", side: "long", size: 1, price: 100 }] },
    2,
    { openOrders: [] },
  );
  assert.equal(reserved.initialMargin, 40);
  const open = marginBreakdown(reserved);
  assert.equal(open.marginUsed, 40);
  assert.ok(Math.abs(open.haircut - 60) < 1e-9);
  assert.equal(positionInitialMargin(10, 100, 5), 200);
  const tiny = marginBreakdown({
    portfolioValue: 100,
    availableMargin: 99.7,
    initialMargin: 0,
    positions: [],
    orders: [],
  });
  assert.equal(tiny.showHaircut, false);
});

test("the Trading.exe avatar stays, the chat composer is gone, and the chat panel stays hidden", () => {
  const desk = fs.readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(desk, /title="Trading\.exe"/);
  assert.match(desk, /WireGlobe reduced=\{reduced\} spit=\{spit\} compact/);
  assert.match(desk, /Live tape/);
  assert.equal(desk.includes('aria-label="Open chat"'), false);
  assert.equal(desk.includes("Message Trading.exe"), false);
  assert.equal(desk.includes('placeholder="Message Trading.exe"'), false);
  assert.match(desk, /<section id="chat" className="g-chat" hidden \/>/);
  assert.match(css, /\.g-chat \{ grid-area: 5 \/ 2 \/ 6 \/ 3; display: none; \}/);
  assert.match(css, /\.g-chat \{[\s\S]*?display:\s*none/);
});

test("the sweep keeps nine stat rectangles, the new wordmark, and the Fact-grid open positions", () => {
  const desk = fs.readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  const panel = fs.readFileSync(new URL("../components/trades-panel.tsx", import.meta.url), "utf8");
  assert.match(desk, /Crypto Matrix Smart Stream One/);
  assert.equal(desk.includes("LIVE · Kraken Futures"), false);
  assert.equal(desk.includes("Watcher"), false);
  assert.equal(desk.includes(">Paper<"), false);
  assert.equal(desk.includes("24h high"), false);
  assert.equal(desk.includes("Next hour"), false);
  assert.match(desk, /<ForceStop/);
  for (const label of ["Funding", "Today P&L", "Futures", "Wallet", "Kraken Earn", "Unrealized", "Available", "Open", "Total profit"]) {
    assert.match(desk, new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.match(panel, /bn-pos-stats/);
  for (const label of ["Side", "Size", "Entry", "Mark", "PnL %"]) assert.match(panel, new RegExp(`k="${label.replace("%", "\\%")}"`));
});

test("wallet shows Kraken Earn and the shell is Trading.exe", () => {
  const desk = fs.readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.equal(/neural shell/i.test(desk), false);
  assert.match(desk, /title="Trading\.exe"/);
  assert.match(desk, /label="Futures"/);
  assert.match(desk, /label="Kraken Earn"/);
  assert.match(desk, /return "key needed"/);
  const wallet = desk.slice(desk.indexOf('className="g-wallet'), desk.indexOf('className="g-osc'));
  assert.equal(wallet.includes('label="Today"'), false);
  assert.match(wallet, /Kraken Earn/);
});

test("poll intervals stay on the desk clock", () => {
  assert.equal(ACCOUNT_POLL_MS, 10_000);
  assert.equal(LIQUIDATION_POLL_MS, 30_000);
  assert.equal(CLIENT_POLL_MS, 5_000);
  assert.ok(CLIENT_POLL_MS <= 60_000);
});

test("ingest writes activity and trades, and the same trade id updates in place", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-data-"));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  resetStoreForTests();
  try {
    assert.equal(applyIngest({ type: "brief", title: "Hourly" }).ok, false);
    assert.equal(applyIngest({ source: "paperboy", type: "order", title: "Nope" }).ok, false);

    const brief = applyIngest({ source: "paperboy", type: "brief", title: "Hourly", body: "Range held.", ts: 1_700_000_000 });
    assert.equal(brief.ok, true);
    const backtest = applyIngest({ source: "paperboy", type: "backtest", title: "15m stack", body: "Net +12.4%." });
    assert.equal(backtest.ok, true);
    const status = applyIngest({ source: "paperboy", type: "status", title: "Feed", body: "Running." });
    assert.equal(status.ok, true);

    const opened = applyIngest({
      source: "trading.exe",
      type: "order",
      title: "Opened BTC long",
      ts: 1_700_000_100_000,
      trade: { id: "btc-1", coin: "btc", side: "Long", leverage: "5", size: 0.1, entry: 64000, stop: 62800, target: 67000, status: "open" },
    });
    assert.equal(opened.ok, true);
    const filled = applyIngest({
      source: "trading.exe",
      type: "fill",
      title: "BTC long filled",
      ts: 1_700_000_150_000,
      trade: { id: "btc-1", entry: 64010 },
    });
    assert.equal(filled.ok, true);
    const moved = applyIngest({
      source: "trading.exe",
      type: "move",
      title: "Stop to entry",
      ts: 1_700_000_200_000,
      trade: { id: "btc-1", stop: 64000 },
    });
    assert.equal(moved.ok, true);
    const closed = applyIngest({
      source: "trading.exe",
      type: "close",
      title: "Closed BTC long",
      body: "Target hit.",
      ts: 1_700_000_300_000,
      trade: { id: "btc-1", exit: 66840, pnlUsd: 283, pnlPct: 4.42 },
    });
    assert.equal(closed.ok, true);
    assert.equal(applyIngest({ source: "trading.exe", type: "order", title: "Missing fields", trade: { id: "new" } }).ok, false);

    const feed = readFeed();
    assert.equal(feed.trades.length, 1);
    assert.equal(feed.trades[0].coin, "BTC");
    assert.equal(feed.trades[0].side, "long");
    assert.equal(feed.trades[0].entry, 64010);
    assert.equal(feed.trades[0].stop, 64000);
    assert.equal(feed.trades[0].exit, 66840);
    assert.equal(feed.trades[0].status, "closed");
    assert.equal(feed.trades[0].pnlUsd, 283);
    assert.equal(feed.items.length, 7);
    assert.equal(feed.items.some((item) => item.source === "paperboy" && item.type === "brief"), true);
    assert.equal(activityMatches(feed.items.find((item) => item.type === "close")!, "trades"), true);
    assert.equal(activityMatches(feed.items.find((item) => item.type === "brief")!, "paperboy"), true);
    assert.equal(activityMatches(feed.items.find((item) => item.type === "brief")!, "trades"), false);

    resetStoreForTests();
    const reloaded = readFeed();
    assert.equal(reloaded.trades.length, 1);
    assert.equal(reloaded.trades[0].pnlPct, 4.42);
    assert.equal(fs.existsSync(path.join(dir, "activity.json")), true);
    assert.equal(fs.existsSync(path.join(dir, "trades.json")), true);

    const series = realizedSeries(reloaded.trades);
    assert.equal(series.length, 1);
    assert.equal(series[0].cum, 283);
  } finally {
    if (previous == null) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    resetStoreForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("realized series steps only closed trades and keeps close order", () => {
  const trades: Trade[] = [
    trade("b", "closed", 5, 2, 2),
    trade("a", "closed", 10, 1, 1),
    trade("c", "open", 99, 3, null),
    trade("d", "closed", null, 4, 4),
  ];
  const series = realizedSeries(trades);
  assert.deepEqual(
    series.map((point) => point.cum),
    [10, 15],
  );
  assert.deepEqual(
    series.map((point) => point.id),
    ["a", "b"],
  );
});

test("chat route requires a session, stores without a relay, and forwards both headers", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-chat-"));
  const previous = {
    DATA_DIR: process.env.DATA_DIR,
    DASHBOARD_PASSWORD: process.env.DASHBOARD_PASSWORD,
    SESSION_PASSWORD: process.env.SESSION_PASSWORD,
    ASSISTANT_WEBHOOK_URL: process.env.ASSISTANT_WEBHOOK_URL,
    ASSISTANT_WEBHOOK_KEY: process.env.ASSISTANT_WEBHOOK_KEY,
  };
  const originalFetch = globalThis.fetch;
  process.env.DATA_DIR = dir;
  process.env.DASHBOARD_PASSWORD = "desk-pass";
  delete process.env.SESSION_PASSWORD;
  delete process.env.ASSISTANT_WEBHOOK_URL;
  delete process.env.ASSISTANT_WEBHOOK_KEY;
  resetStoreForTests();
  resetChatGateForTests();
  try {
    const anon = await postChat(chatRequest(null, "hello"));
    assert.equal(anon.status, 401);

    const token = signSession();
    const missing = await postChat(chatRequest(token, "  Hello Paperboy  "));
    assert.equal(missing.status, 200);
    const missingJson = await missing.json();
    assert.deepEqual(missingJson, { ok: true, forwarded: false });
    const stored = readFeed().items.find((item) => item.body === "Hello Paperboy");
    assert.ok(stored);
    assert.equal(stored.source, "you");
    assert.equal(stored.type, "chat");
    assert.equal(stored.title, "You");
    assert.equal(waitingForReply(readFeed().items, stored), true);

    await new Promise((resolve) => setTimeout(resolve, 5));
    resetChatGateForTests();
    const calls: { url: string; authorization: string | null; webhook: string | null; body: string }[] = [];
    globalThis.fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(input),
        authorization: headers.get("authorization"),
        webhook: headers.get("x-webhook-key"),
        body: String(init?.body ?? ""),
      });
      return new Response("ok", { status: 200 });
    };
    process.env.ASSISTANT_WEBHOOK_URL = "https://assistant.example/hook";
    process.env.ASSISTANT_WEBHOOK_KEY = "secret-key";
    const sent = await postChat(chatRequest(token, "Status?"));
    assert.equal(sent.status, 200);
    const sentJson = await sent.json();
    assert.deepEqual(sentJson, { ok: true, forwarded: true });
    assert.equal(JSON.stringify(sentJson).includes("secret-key"), false);
    assert.equal(JSON.stringify(sentJson).includes("assistant.example"), false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://assistant.example/hook");
    assert.equal(calls[0].authorization, "Bearer secret-key");
    assert.equal(calls[0].webhook, "secret-key");
    const forwarded = JSON.parse(calls[0].body) as { message: string; ts: number; from: string };
    assert.equal(forwarded.message, "Status?");
    assert.equal(forwarded.from, "dashboard");
    assert.equal(typeof forwarded.ts, "number");

    const latest = readFeed().items.find((item) => item.body === "Status?");
    assert.ok(latest);
    assert.equal(waitingForReply(readFeed().items, latest), true);
    assert.equal(waitingForReply(readFeed().items, stored), false);
    const reply = applyIngest({ source: "paperboy", type: "reply", title: "Paperboy", body: "All quiet.", ts: latest.ts + 1 });
    assert.equal(reply.ok, true);
    assert.equal(waitingForReply(readFeed().items, latest), false);
    assert.equal(activityMatches(latest, "chat"), true);
    assert.equal(applyIngest({ source: "trading.exe", type: "reply", title: "No" }).ok, false);
    assert.equal(applyIngest({ source: "you", type: "chat", title: "You", body: "From ingest" }).ok, true);

    await new Promise((resolve) => setTimeout(resolve, 5));
    resetChatGateForTests();
    globalThis.fetch = async () => new Response("no", { status: 503 });
    const failed = await postChat(chatRequest(token, "Again"));
    assert.equal(failed.status, 503);
    const failedJson = await failed.json();
    assert.equal(failedJson.ok, false);
    assert.equal(failedJson.status, 503);
    assert.equal(JSON.stringify(failedJson).includes("secret-key"), false);
    assert.equal(readFeed().items.some((item) => item.body === "Again"), true);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
    resetStoreForTests();
    resetChatGateForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bybit feed, indicators, and the ws client are gone", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  for (const relative of ["lib/bybit.ts", "lib/indicators.ts", "lib/engine.ts", "lib/coins.ts"]) {
    assert.equal(fs.existsSync(path.join(root, relative)), false, relative);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  assert.equal(pkg.dependencies?.ws, undefined);
  assert.equal(pkg.devDependencies?.["@types/ws"], undefined);
  const hits: string[] = [];
  for (const folder of ["app", "lib", "components"]) walk(path.join(root, folder), hits);
  for (const file of ["README.md", ".env.example"]) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    if (/bybit/i.test(text)) hits.push(file);
  }
  assert.deepEqual(hits, []);
});

test("ingest stores xstocks and dca spot without a tape event", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-bots-"));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  resetStoreForTests();
  const now = 1_700_000_000_000;
  try {
    const empty = botsView(new Map(), now);
    assert.equal(empty.dca.status, "not_started");
    assert.equal(empty.xstocks.signalsToday, null);
    assert.equal(empty.dca.buys, null);

    const saved = applyIngest({
      xstocks: {
        scanned_at: now - 60_000,
        signals: [
          { ts: Math.floor((now - 1_000) / 1000), ticker: "nvda", side: "buy", leverage: 10, status: "sent" },
          { ts: now - 8 * 86_400_000, ticker: "AAPL", side: "short", status: "sent" },
        ],
        positions: [{ ticker: "NVDA", side: "long", entry: 140, leverage: 10, notional: 2000, upnl: 40 }],
        trades: [
          { ticker: "NVDA", leverage: 10, pnl_usd: 10, closed_at: now - 2_000 },
          { ticker: "AAPL", leverage: 5, pnl_usd: -4, closed_at: now - 3_000 },
        ],
      },
      dca_spot: {
        status: "running",
        next_run: "2026-11-27T16:00:00Z",
        total_invested_usd: 50,
        holdings: [{ coin: "ZBCN", qty: 1000, invested_usd: 25 }],
        buys: [{ timestamp_utc: "2026-11-26T12:00:00Z", coin: "zbcn", usd_spent: 25, qty: 1000 }],
      },
    });
    assert.equal(saved.ok, true);
    const view = botsView(new Map([["ZBCN", 0.03]]), now);
    assert.equal(view.xstocks.signalsToday, 1);
    assert.equal(view.xstocks.signalsWeek, 1);
    assert.equal(view.xstocks.positions[0]?.ticker, "NVDA");
    assert.equal(view.xstocks.winRate, 50);
    assert.equal(view.xstocks.realizedPnl, 6);
    assert.equal(view.xstocks.tradesAt10x, 1);
    assert.equal(view.dca.status, "running");
    assert.equal(view.dca.buys, 1);
    assert.equal(view.dca.recent[0]?.coin, "ZBCN");
    assert.equal(view.dca.recent[0]?.usdSpent, 25);
    assert.equal(view.dca.coins.find((coin) => coin.coin === "ZBCN")?.avgCost, 0.025);
    assert.equal(view.dca.coins.find((coin) => coin.coin === "ZBCN")?.valueUsd, 30);
    assert.equal(view.dca.coins.find((coin) => coin.coin === "ZBCN")?.upnl, 5);
    assert.equal(view.dca.upnl, -20);

    const kept = applyIngest({ dcaSpot: { status: "not_started", holdings: [], buys: [] } });
    assert.equal(kept.ok, true);
    assert.equal(botsView(new Map(), now).xstocks.positions.length, 1);
    assert.equal(botsView(new Map(), now).dca.status, "not_started");

    assert.equal(applyIngest({ xstocks: { signals: "nope" } }).ok, false);
    assert.equal(botsView(new Map(), now).xstocks.positions.length, 1);
    assert.equal(applyIngest({ source: "paperboy", type: "order", title: "Nope", xstocks: { signals: [], positions: [], trades: [] } }).ok, false);
    assert.equal(botsView(new Map(), now).xstocks.signalsToday, 1);
  } finally {
    if (previous == null) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    resetStoreForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("live feed uses trade fields and leaves chat out", () => {
  const now = Date.parse("2026-11-27T08:30:00Z");
  const close = lastSofia4h(now);
  assert.equal(idleFeedLine(now).includes("4h close · no signals"), true);
  assert.equal(idleFeedLine(now).startsWith(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Sofia", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(close)).slice(0, 5)), true);
  const items: ActivityItem[] = [
    { id: "c", source: "you", type: "chat", title: "You", body: "status?", tradeId: null, trade: null, ts: now },
    { id: "r", source: "paperboy", type: "reply", title: "Paperboy", body: "book is quiet.", tradeId: null, trade: null, ts: now - 1_000 },
    { id: "n", source: "paperboy", type: "status", title: "Paperboy", body: null, tradeId: null, trade: null, ts: now - 2_000 },
    {
      id: "f",
      source: "trading.exe",
      type: "fill",
      title: "BTC long filled",
      body: null,
      tradeId: "t",
      trade: { coin: "BTC", side: "long", leverage: 3, size: 0.2, entry: 64250, exit: null, stop: 62000, target: 67000, pnlUsd: null, pnlPct: null, status: "open" },
      ts: now - 3_000,
    },
    {
      id: "x",
      source: "trading.exe",
      type: "close",
      title: "ETH short settled",
      body: null,
      tradeId: "e",
      trade: { coin: "ETH", side: "short", leverage: 4, size: 1.5, entry: 3200, exit: 3100, stop: 3300, target: 3100, pnlUsd: 10, pnlPct: 1, status: "closed" },
      ts: now - 4_000,
    },
    { id: "s", source: "paperboy", type: "brief", title: "4h close", body: "0 signals", tradeId: null, trade: null, ts: now - 5_000 },
    { id: "b", source: "paperboy", type: "status", title: "scan", body: "feed down", tradeId: null, trade: null, ts: now - 6_000 },
  ];
  const lines = liveFeedLines(items);
  assert.equal(lines.some((line) => line.includes("You") || line.includes("quiet")), false);
  assert.equal(lines[0]?.includes("BTC long fill 0.2 @"), true);
  assert.equal(lines.some((line) => line.includes("ETH short target 1.5 @")), true);
  assert.equal(lines.some((line) => line.includes("4h close · 0 signals")), true);
  assert.equal(lines.some((line) => line.includes("scan · feed down")), true);
  assert.equal(liveFeedLines([]).length, 0);
});

test("equity plot keeps one clean line and the latest value", () => {
  const raw = Array.from({ length: 180 }, (_, index) => ({
    ts: 1_000 + index * 1_000,
    equity: 3250 + Math.sin(index) * 8 + index * 0.05,
  }));
  const line = equityPlot(raw);
  assert.equal(line.length, 24);
  const rawSpan = Math.max(...raw.map((point) => point.equity)) - Math.min(...raw.map((point) => point.equity));
  const lineSpan = Math.max(...line.map((point) => point.equity)) - Math.min(...line.map((point) => point.equity));
  assert.ok(lineSpan < rawSpan * 0.55, `line span ${lineSpan} is still the raw wobble ${rawSpan}`);
  assert.ok((line.at(-1)?.equity ?? 0) > line[0].equity);
  const steps = [
    { ts: 1, equity: 100 },
    { ts: 2, equity: 110 },
    { ts: 3, equity: 90 },
  ];
  assert.deepEqual(equityPlot(steps), steps);
});

test("equity snapshots keep peak, drawdown, and today's change", () => {
  const now = Date.parse("2026-11-27T10:00:00Z");
  const day = startOfSofiaDay(new Date(now));
  const stats = equityStats(
    [
      { ts: day - 3_600_000, equity: 1000 },
      { ts: day + 3_600_000, equity: 1200 },
      { ts: now, equity: 900 },
    ],
    now,
  );
  assert.equal(stats.current, 900);
  assert.equal(stats.peak, 1200);
  assert.equal(stats.maxDrawdownPct, -25);
  assert.equal(stats.todayPnl, -100);
  assert.equal(equityStats([], now).current, null);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-equity-"));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  resetStoreForTests();
  try {
    assert.equal(applyIngest({ equity: [{ ts: now - 1_000, usd: 1000 }, { ts: now, equity: 1100 }] }).ok, true);
    assert.equal(readEquity().length, 2);
    recordEquity(1100, now + 1_000);
    assert.equal(readEquity().length, 2);
    assert.equal(applyIngest({ source: "paperboy", type: "order", title: "Nope", equity: 5 }).ok, false);
    assert.equal(readEquity().at(-1)?.equity, 1100);
  } finally {
    if (previous == null) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    resetEquityForTests();
    resetStoreForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("signal rules mark a 4h trend only when ADX and the daily side agree", () => {
  assert.equal(ema([2, 2, 2, 2], 3), 2);
  assert.deepEqual(
    [...UNIVERSE],
    ["BTC", "ETH", "BNB", "XRP", "SOL", "HYPE", "ZEC", "DOGE", "LINK", "ADA", "XLM", "NEAR", "BCH", "LTC", "AVAX", "UNI", "SUI", "HBAR", "TAO", "AAVE", "PEPE", "CRV", "INJ", "ENA", "FET", "SEI", "DOT", "ARB", "POL", "STRK", "FIL", "TIA", "PUMP", "DASH", "ONDO", "RUNE", "TRUMP", "PORTAL", "ICP", "ATOM", "ALGO", "MON", "LDO", "APT", "RENDER", "ASTER"],
  );
  const atTenFiftyTwoSofia = Date.parse("2026-11-27T08:52:00Z");
  const next = nextSofia4h(atTenFiftyTwoSofia);
  assert.equal(next, Date.parse("2026-11-27T12:00:00Z"));
  assert.equal(formatSofiaTime(next).slice(0, 5), "14:00");
  assert.equal(next - atTenFiftyTwoSofia, 3 * 3_600_000 + 8 * 60_000);
  const summer = Date.parse("2026-07-15T07:52:00Z");
  assert.equal(formatSofiaTime(nextSofia4h(summer)).slice(0, 5), "11:00");
  const names = UNIVERSE as readonly string[];
  for (const excluded of ["CRO", "QNT", "XMR", "TRX", "SHIB"]) assert.equal(names.includes(excluded), false);
  const ready = scoreSignal({ close: 120, ema20: 110, ema50: 100, prevEma20: 99, prevEma50: 100, adx: 40, dailyEma: 90, inPosition: false });
  assert.equal(ready.trend, "up");
  assert.equal(ready.dailySide, true);
  assert.equal(ready.status, "ready");
  assert.deepEqual(ready.missing, []);
  const held = scoreSignal({ close: 120, ema20: 110, ema50: 100, prevEma20: 108, prevEma50: 100, adx: 40, dailyEma: 90, inPosition: false });
  assert.equal(held.status, "near");
  assert.deepEqual(held.missing, ["cross"]);
  const near = scoreSignal({ close: 101, ema20: 100, ema50: 99, prevEma20: 99.5, prevEma50: 99, adx: 20, dailyEma: 100, inPosition: false });
  assert.equal(near.status, "near");
  assert.deepEqual(near.missing, ["cross", "adx"]);
  assert.equal(scoreSignal({ close: 200, ema20: 90, ema50: 100, prevEma20: 95, prevEma50: 100, adx: 10, dailyEma: 50, inPosition: false }).status, "no");
  assert.equal(scoreSignal({ close: 120, ema20: 110, ema50: 100, prevEma20: 99, prevEma50: 100, adx: 40, dailyEma: 90, inPosition: true }).status, "in");
  for (const coin of UNIVERSE) assert.equal(fs.existsSync(new URL(`../public/coins/${coin.toLowerCase()}.svg`, import.meta.url)), true, coin);
  assert.equal(UNIVERSE.length, 46);
  assert.equal(perpSymbol("APT"), "PF_APTUSD");
  assert.equal(perpSymbol("RENDER"), "PF_RENDERUSD");
  assert.equal(perpSymbol("ASTER"), "PF_ASTERUSD");
  assert.equal(perpSymbol("BTC"), "PF_XBTUSD");
  assert.equal(perpSymbol("LDO"), "PF_LDOUSD");
  assert.equal(REFRESH_MS, 60_000);

  const thin = signalFromCandles("PUMP", [{ t: 1, h: 2, l: 1, c: 1 }], [{ t: 1, h: 2, l: 1, c: 1 }], false, Date.parse("2026-11-27T12:00:00Z"));
  assert.equal(thin.status, "no");
  assert.deepEqual(thin.missing, ["history"]);

  const readyLong = {
    coin: "ETH",
    price: 100,
    change24: 1,
    trend: "up" as const,
    dailySide: true,
    adx: 40,
    score: 90,
    status: "ready" as const,
    missing: [] as const,
    preview: false,
  };
  // Alignment is off: a ready/near alt keeps its own status even when BTC is on the other side.
  assert.equal(alignToBtc(readyLong, "up").status, "ready");
  const againstBtc = alignToBtc(readyLong, "down");
  assert.equal(againstBtc.status, "ready");
  assert.deepEqual(againstBtc.missing, []);
  assert.equal(alignToBtc({ ...readyLong, coin: "BTC" }, "down").status, "ready");
  const nearShort = { ...readyLong, coin: "SOL", trend: "down" as const, status: "near" as const, missing: ["adx" as const] };
  assert.equal(alignToBtc(nearShort, "down").status, "near");
  assert.deepEqual(alignToBtc(nearShort, "up").missing, ["adx"]);
  assert.equal(alignToBtc(nearShort, "up").status, "near");

  const kept = keepSignalRows([readyLong], [{ coin: "ETH", ok: false, row: thin }]);
  assert.equal(kept.keptPrevious, true);
  assert.equal(kept.rows[0]?.status, "ready");
  const partial = keepSignalRows([readyLong], [
    { coin: "ETH", ok: true, row: { ...readyLong, score: 10 } },
    { coin: "SOL", ok: false, row: thin },
  ]);
  assert.equal(partial.keptPrevious, false);
  assert.equal(partial.rows[0]?.score, 10);
  assert.equal(partial.rows[1]?.status, "no");
  assert.deepEqual(partial.rows[1]?.missing, ["history"]);
});

test("FET-like numbers are not READY without a closed cross, closed ADX, and the daily side", () => {
  // 11:15 UTC PF_FETUSD. Forming bar: EMA20 0.1155 < EMA50 0.1163, ADX 31.9.
  // Last closed bar ADX is 29.96. Daily close 0.1289 sits under daily EMA50 0.1506, so a long is blocked.
  const closed = scoreSignal({
    close: 0.12495,
    ema20: 0.1141,
    ema50: 0.1158,
    prevEma20: 0.113,
    prevEma50: 0.1154,
    adx: 29.96,
    dailyEma: 0.1515,
    inPosition: false,
  });
  assert.notEqual(closed.status, "ready");
  assert.equal(closed.status, "near");
  assert.deepEqual(closed.missing, ["cross", "adx"]);

  const forming = scoreSignal({
    close: 0.1289,
    ema20: 0.1155,
    ema50: 0.1163,
    prevEma20: 0.1141,
    prevEma50: 0.1158,
    adx: 31.9,
    dailyEma: 0.1506,
    inPosition: false,
  });
  assert.notEqual(forming.status, "ready");
  assert.equal(forming.status, "near");
  assert.deepEqual(forming.missing, ["cross"]);

  const longBlocked = scoreSignal({
    close: 0.1289,
    ema20: 0.1163,
    ema50: 0.1155,
    prevEma20: 0.1154,
    prevEma50: 0.1156,
    adx: 31.9,
    dailyEma: 0.1506,
    inPosition: false,
  });
  assert.notEqual(longBlocked.status, "ready");
  assert.equal(longBlocked.status, "no");
  assert.deepEqual(longBlocked.missing, ["daily"]);

  const fourH = 4 * 3_600_000;
  const day = 86_400_000;
  const stamp = Date.parse("2026-11-27T11:15:00Z");
  let price = 40;
  const closes: number[] = [];
  for (let index = 0; index < 80; index += 1) {
    price += 1.2;
    closes.push(price);
  }
  for (let index = 0; index < 16; index += 1) {
    price -= 4;
    closes.push(price);
  }
  closes.push(148.87);
  const start = stamp - closes.length * fourH;
  const four = closes.map((close, index) => ({ t: start + index * fourH, h: close * 1.02, l: close * 0.98, c: close }));
  let dailyPrice = 30;
  const daily = Array.from({ length: 80 }, (_, index) => {
    dailyPrice += 0.15;
    const close = dailyPrice;
    return { t: stamp - 80 * day + index * day, h: close * 1.01, l: close * 0.99, c: close };
  });
  const open = four[four.length - 1].t;
  const during = signalFromCandles("FET", four, daily, false, open + 1000);
  const after = signalFromCandles("FET", four, daily, false, open + fourH);
  assert.equal(during.preview, true);
  assert.notEqual(during.status, "ready");
  assert.equal(after.status, "ready");
  assert.equal(after.preview, false);
});

test("fade closeness uses the closed 4h Bollinger reclaim, prior RSI, and ADX under 20", () => {
  const closes = Array.from({ length: 20 }, (_, index) => index + 1);
  const band = bollinger(closes);
  assert.ok(band);
  const mean = 10.5;
  const variance = closes.reduce((sum, value) => sum + (value - mean) ** 2, 0) / 20;
  assert.ok(Math.abs(band.mid - mean) < 1e-9);
  assert.ok(Math.abs(band.upper - (mean + 2 * Math.sqrt(variance))) < 1e-9);
  assert.ok(Math.abs(band.lower - (mean - 2 * Math.sqrt(variance))) < 1e-9);

  const readyLong = scoreFade({
    close: 102,
    prevClose: 90,
    lower: 100,
    upper: 110,
    prevLower: 95,
    prevUpper: 115,
    rsi: 22,
    adx: 14,
    inPosition: false,
  });
  assert.equal(readyLong.side, "long");
  assert.equal(readyLong.status, "ready");
  assert.equal(readyLong.score, 100);
  assert.deepEqual(readyLong.missing, []);
  assert.equal("dailySide" in readyLong, false);

  const stillOut = scoreFade({
    close: 94,
    prevClose: 90,
    lower: 100,
    upper: 120,
    prevLower: 95,
    prevUpper: 125,
    rsi: 22,
    adx: 14,
    inPosition: false,
  });
  assert.equal(stillOut.status, "near");
  assert.deepEqual(stillOut.missing, ["reclaim"]);
  assert.equal(stillOut.score, 82);

  const inside = scoreFade({
    close: 105,
    prevClose: 104,
    lower: 100,
    upper: 110,
    prevLower: 99,
    prevUpper: 111,
    rsi: 22,
    adx: 14,
    inPosition: false,
  });
  assert.equal(inside.side, "long");
  assert.equal(inside.status, "no");
  assert.deepEqual(inside.missing, ["band"]);
  assert.equal(inside.score, 67);

  const adxLine = scoreFade({ close: 102, prevClose: 90, lower: 100, upper: 110, prevLower: 95, prevUpper: 115, rsi: 22, adx: 20, inPosition: false });
  assert.equal(adxLine.status, "near");
  assert.deepEqual(adxLine.missing, ["adx"]);

  const rsiLine = scoreFade({ close: 102, prevClose: 90, lower: 100, upper: 110, prevLower: 95, prevUpper: 115, rsi: 30, adx: 14, inPosition: false });
  assert.equal(rsiLine.status, "near");
  assert.deepEqual(rsiLine.missing, ["rsi"]);

  const readyShort = scoreFade({
    close: 108,
    prevClose: 130,
    lower: 90,
    upper: 110,
    prevLower: 80,
    prevUpper: 120,
    rsi: 78,
    adx: 11,
    inPosition: false,
  });
  assert.equal(readyShort.side, "short");
  assert.equal(readyShort.status, "ready");
  assert.deepEqual(readyShort.missing, []);

  const held = scoreFade({ close: 102, prevClose: 90, lower: 100, upper: 110, prevLower: 95, prevUpper: 115, rsi: 22, adx: 14, inPosition: true });
  assert.equal(held.status, "in");

  const fourH = 4 * 3_600_000;
  const start = Date.parse("2026-11-01T00:00:00Z");
  const candles = Array.from({ length: 60 }, (_, index) => ({ t: start + index * fourH, h: 101, l: 99, c: 100 }));
  candles.push({ t: start + 60 * fourH, h: 100, l: 70, c: 70 });
  candles.push({ t: start + 61 * fourH, h: 101, l: 90, c: 100 });
  const closedAt = start + 62 * fourH;
  const fromCandles = fadeFromCandles("SOL", candles, false, closedAt);
  assert.equal(fromCandles.side, "long");
  assert.ok(fromCandles.rsi != null && fromCandles.rsi < 30);
  assert.ok(fromCandles.adx != null && fromCandles.adx < 20);
  assert.equal(fromCandles.status, "ready");
  assert.deepEqual(fromCandles.missing, []);
  const during = fadeFromCandles("SOL", candles, false, candles[candles.length - 1].t + 1000);
  assert.equal(during.preview, fromCandles.status === "ready");
  assert.notEqual(during.status, "ready");
  const thin = fadeFromCandles("SOL", [{ t: 1, h: 2, l: 1, c: 1 }], false, closedAt);
  assert.equal(thin.status, "no");
  assert.deepEqual(thin.missing, ["history"]);

  const ranked = rankFades([
    { ...readyLong, coin: "BBB", price: 1, preview: false },
    { ...readyShort, coin: "AAA", price: 1, score: 100, preview: false },
    { ...inside, coin: "CCC", price: 1, preview: false },
  ]);
  assert.deepEqual(ranked.map((row) => row.coin), ["AAA", "BBB", "CCC"]);

  const names = UNIVERSE as readonly string[];
  for (const excluded of ["CRO", "QNT", "XMR", "TRX", "SHIB", "WLD", "PENGU", "WIF", "ZRO", "W"]) assert.equal(names.includes(excluded), false);
  const covered = names.map((coin) => fadeFromCandles(coin, candles, false, closedAt));
  assert.equal(covered.length, names.length);
  assert.deepEqual(covered.map((row) => row.coin), [...names]);

  const poller = fs.readFileSync(new URL("../lib/signal-poller.ts", import.meta.url), "utf8");
  const rankedLine = poller.split("\n").find((line) => line.includes("rankFades("));
  assert.equal(rankedLine?.includes("alignToBtc"), false);
  assert.match(poller, /fadeFromCandles/);
  const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.g-trace \{ grid-area: 4 \/ 2 \/ 5 \/ 3; min-height: 0; overflow-x: hidden; overflow-y: auto; \}/);
  assert.equal(css.includes(".g-state { grid-area:"), false);
  const view = fs.readFileSync(new URL("../components/signal-watch.tsx", import.meta.url), "utf8");
  const fadeUi = view.slice(view.indexOf("function FadeTable"));
  assert.equal(fadeUi.includes("D50"), false);
  assert.match(fadeUi, />BB</);
  assert.match(fadeUi, />RSI</);
});

test("public history keeps liquidation prints and drops fills", () => {
  const parsed = parseHistory("PF_XBTUSD", {
    history: [
      { type: "fill", side: "buy", size: "1", price: 100, time: "2026-11-27T08:00:00Z" },
      { type: "liquidation", side: "sell", size: "0.4", price: 61000, time: "2026-11-27T08:01:00Z" },
      { type: "partial liquidation", side: "buy", size: 0.1, price: 3200, time: "2026-11-27T08:02:00Z" },
      { type: "block", side: "sell", size: 2, price: 100, time: "2026-11-27T08:03:00Z" },
    ],
  });
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0]?.side, "sell");
  assert.equal(parsed[0]?.size, 0.4);
  assert.equal(parsed[1]?.symbol, "PF_XBTUSD");
  const tape = liquidationFeedLines([
    ...parsed,
    { symbol: "PF_CROUSD", side: "sell", size: 10, price: 0.1, time: Date.parse("2026-11-27T08:04:00Z") },
  ]);
  assert.equal(tape.length, 2);
  assert.match(tape[0], /10:02 BTC short/);
  assert.match(tape[0], /\$320\.00/);
  assert.match(tape[0], /3,200/);
  assert.match(tape[1], /10:01 BTC long/);
  assert.match(tape[1], /\$24,400\.00/);
  assert.equal(tape.some((line) => line.includes("CRO")), false);
  assert.equal(liquidationFeedLines([]).length, 0);
  const lines = positionLiqLines(
    [{ symbol: "PF_XBTUSD", side: "long", size: 0.2, entryPrice: 64000, unrealizedPnl: 1, leverage: 3, liquidationPrice: 58000, markPrice: 64000, openedAt: 1 }],
    Date.parse("2026-11-27T08:00:00Z"),
  );
  assert.equal(lines.length, 1);
  assert.match(lines[0], /BTC long liq/);
  assert.match(lines[0], /9\.4%/);
  assert.equal(fs.readFileSync(new URL("../lib/market-liqs.ts", import.meta.url), "utf8").includes("KRAKEN_FUTURES_API_KEY"), false);
});

function riskRow() {
  return {
    id: "1",
    symbol: "PF_XBTUSD",
    side: "long",
    size: 2,
    leverage: 3,
    entry: 100,
    mark: 100,
    pnlUsd: 0,
    pnlPct: 0,
    liquidation: 80,
    margin: 60,
    openedAt: 1,
    stop: 95 as number | null,
    target: null,
    trail: null,
    pending: false,
  };
}

test("open risk prices the stop in percent, ATR, and dollars", () => {
  const candles = Array.from({ length: 20 }, (_, index) => ({ t: index, o: 100, h: 101, l: 99, c: 100 }));
  assert.equal(atr14(candles), 2);
  const risk = openRisk(
    [
      {
        id: "1",
        symbol: "PF_XBTUSD",
        side: "long",
        size: 2,
        leverage: 3,
        entry: 100,
        mark: 100,
        pnlUsd: 0,
        pnlPct: 0,
        liquidation: 80,
        margin: 60,
        openedAt: 1,
        stop: 95,
        target: null,
        pending: false,
      },
    ],
    [{ symbol: "PF_XBTUSD", candles, rsi: null, support: null, resistance: null, liqClusters: [], last: 100 }],
    1000,
  );
  assert.equal(risk.rows[0]?.coin, "BTC");
  assert.equal(risk.rows[0]?.stop, 95);
  assert.equal(risk.rows[0]?.price, 100);
  assert.equal(risk.rows[0]?.stopPct, 5);
  assert.equal(risk.rows[0]?.riskUsd, 10);
  assert.equal(risk.rows[0]?.riskPct, 1);
  assert.equal(risk.totalPct, 1);
  assert.equal(risk.slots, 1);
  assert.equal(risk.maxSlots, 10);
  assert.equal(risk.notional, 200);
  assert.equal(risk.notionalCap, 1000);
  assert.equal(risk.rows[0]?.sharePct, 100);
  const fromEngine = openRisk(
    [{ ...riskRow(), stop: null, mark: 110 }],
    [{ symbol: "PF_XBTUSD", candles, rsi: null, support: null, resistance: null, liqClusters: [], last: 110 }],
    1000,
    [{ coin: "BTC", side: "long", stop: 90, ts: 2 }],
  );
  assert.equal(fromEngine.rows[0]?.stop, 90);
  const older = openRisk(
    [{ ...riskRow(), stop: null }],
    [{ symbol: "PF_XBTUSD", candles, rsi: null, support: null, resistance: null, liqClusters: [], last: 100 }],
    1000,
    [
      { coin: "BTC", side: "long", stop: 80, ts: 1 },
      { coin: "BTC", side: "long", stop: 92, ts: 5 },
    ],
  );
  assert.equal(older.rows[0]?.stop, 92);
  const fromAtr = openRisk(
    [{ ...riskRow(), stop: null, entry: 100, mark: 100 }],
    [{ symbol: "PF_XBTUSD", candles, rsi: null, support: null, resistance: null, liqClusters: [], last: 100 }],
    1000,
  );
  assert.equal(fromAtr.rows[0]?.stop, 96);
  assert.equal(fromAtr.rows[0]?.stopPct, 4);
  assert.equal(fromAtr.rows[0]?.riskUsd, 8);
  const bare = openRisk([{ ...riskRow(), stop: null, mark: 100 }], [], 1000);
  assert.equal(bare.rows[0]?.stop, null);
  assert.equal(bare.rows[0]?.riskUsd, null);
  assert.equal(bare.rows[0]?.sharePct, 0);
  assert.equal(bare.totalUsd, null);
  const now = Date.parse("2026-11-27T10:00:00Z");
  assert.equal(
    entriesToday(
      [
        { id: "a", source: "trading.exe", type: "fill", title: "x", body: null, tradeId: null, trade: null, ts: now },
        { id: "b", source: "trading.exe", type: "fill", title: "y", body: null, tradeId: null, trade: null, ts: now - 3 * 86_400_000 },
      ],
      now,
    ),
    1,
  );
});

function chatRequest(token: string | null, message: string) {
  const headers = new Headers({ "content-type": "application/json" });
  if (token) headers.set("cookie", `${SESSION_COOKIE}=${token}`);
  return new NextRequest("http://127.0.0.1/api/chat", {
    method: "POST",
    headers,
    body: JSON.stringify({ message }),
  });
}

function trade(id: string, status: Trade["status"], pnlUsd: number | null, openedAt: number, closedAt: number | null): Trade {
  return {
    id,
    coin: "BTC",
    side: "long",
    leverage: 2,
    size: 1,
    entry: 10,
    exit: status === "closed" ? 11 : null,
    stop: null,
    target: null,
    pnlUsd,
    pnlPct: null,
    status,
    openedAt,
    closedAt,
    updatedAt: openedAt,
  };
}

function walk(dir: string, hits: string[]) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, hits);
    else if (/\.(ts|tsx|js|mjs|css|md)$/.test(entry.name)) {
      const text = fs.readFileSync(full, "utf8");
      if (/bybit/i.test(text) || /from ["']ws["']/.test(text)) hits.push(full);
    }
  }
}
