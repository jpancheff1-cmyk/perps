import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { NextRequest } from "next/server";
import { GET } from "../app/api/debug/closed-trades/route.ts";
import { SESSION_COOKIE, signSession } from "../lib/auth.ts";
import { CLOSES_SINCE_MS } from "../lib/recent-closes.ts";

test("closed-trade debug requires a session and stays read-only", async () => {
  const source = fs.readFileSync(new URL("../app/api/debug/closed-trades/route.ts", import.meta.url), "utf8");
  const history = fs.readFileSync(new URL("../lib/kraken-history.ts", import.meta.url), "utf8");
  assert.match(source, /requireUser/);
  assert.equal(source.includes("POST"), false);
  for (const forbidden of ["sendorder", "cancelorder", "withdrawal"]) {
    assert.equal(source.toLowerCase().includes(forbidden), false, forbidden);
    assert.equal(history.toLowerCase().includes(forbidden), false, forbidden);
  }
  const previous = process.env.DASHBOARD_PASSWORD;
  process.env.DASHBOARD_PASSWORD = "desk-local-verify";
  try {
    const denied = await GET(new NextRequest("http://localhost/api/debug/closed-trades"));
    assert.equal(denied.status, 401);
    const token = signSession();
    const original = globalThis.fetch;
    process.env.KRAKEN_FUTURES_API_KEY = "read-key";
    process.env.KRAKEN_FUTURES_API_SECRET = Buffer.from("history-test-secret").toString("base64");
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.includes("/api/v3/fills")) {
        return Response.json({
          result: "success",
          fills: [
            {
              fill_id: "open",
              symbol: "PF_HYPEUSD",
              side: "buy",
              size: 10,
              price: 40,
              fillTime: new Date(CLOSES_SINCE_MS + 86_400_000).toISOString(),
              fillType: "maker",
            },
            {
              fill_id: "close",
              symbol: "PF_HYPEUSD",
              side: "sell",
              size: 10,
              price: 42,
              fillTime: new Date(CLOSES_SINCE_MS + 90_000_000).toISOString(),
              fillType: "taker",
            },
          ],
        });
      }
      if (url.includes("/account-log")) {
        return Response.json({
          logs: [
            {
              booking_uid: "h1",
              date: new Date(CLOSES_SINCE_MS + 90_000_000).toISOString(),
              info: "futures trade",
              contract: "PF_HYPEUSD",
              asset: "usd",
              fee: 0.5,
              realized_pnl: 20,
              realized_funding: 0,
              execution: "close",
            },
          ],
        });
      }
      throw new Error(`unexpected ${url}`);
    };
    try {
      const response = await GET(new NextRequest("http://localhost/api/debug/closed-trades", { headers: { cookie: `${SESSION_COOKIE}=${token}` } }));
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.fills[0].fillType, "maker");
      assert.equal(body.fills[0].symbol, "PF_HYPEUSD");
      assert.equal(body.logs[0].info, "futures trade");
      assert.equal(body.logs[0].realized_pnl, 20);
      assert.equal(body.trips.length, 1);
      assert.equal(body.trips[0].coin, "HYPE");
      assert.equal(body.trips[0].side, "long");
      assert.equal(JSON.stringify(body).includes("history-test-secret"), false);
      assert.equal(JSON.stringify(body).includes("read-key"), false);
    } finally {
      globalThis.fetch = original;
      delete process.env.KRAKEN_FUTURES_API_KEY;
      delete process.env.KRAKEN_FUTURES_API_SECRET;
    }
  } finally {
    if (previous == null) delete process.env.DASHBOARD_PASSWORD;
    else process.env.DASHBOARD_PASSWORD = previous;
  }
});
