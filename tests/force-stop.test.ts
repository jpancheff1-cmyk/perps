// FORCE STOP against a fake Kraken (no network, no real orders).
import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

const SECRET = Buffer.from("trade-secret").toString("base64");
process.env.KRAKEN_FUTURES_API_KEY = "read-key";
process.env.KRAKEN_FUTURES_API_SECRET = Buffer.from("read-secret").toString("base64");
process.env.KRAKEN_FUTURES_TRADE_API_KEY = "trade-key";
process.env.KRAKEN_FUTURES_TRADE_API_SECRET = SECRET;

type Call = { path: string; method: string; key: string; body: string; authent: string; nonce: string };

function fakeKraken(script: { positions: unknown[][]; batch: (orders: { symbol: string }[]) => string[]; readFails?: boolean }) {
  const calls: Call[] = [];
  let reads = 0;
  globalThis.fetch = (async (url: string, init: { method?: string; headers: Record<string, string>; body?: string }) => {
    const path = new URL(String(url)).pathname.replace("/derivatives", "");
    const call = { path, method: init.method ?? "GET", key: init.headers.APIKey, body: init.body ?? "", authent: init.headers.Authent, nonce: init.headers.Nonce };
    calls.push(call);
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
    if (path === "/api/v3/openpositions") {
      if (script.readFails && call.key === "read-key") return new Response("nope", { status: 401 });
      const list = script.positions[Math.min(reads, script.positions.length - 1)];
      reads += 1;
      return json({ result: "success", openPositions: list });
    }
    if (path === "/api/v3/batchorder") {
      const orders = JSON.parse(decodeURIComponent(call.body.replace(/^json=/, ""))).batchOrder;
      return json({ result: "success", batchStatus: script.batch(orders).map((status, i) => ({ order_tag: String(i), status })) });
    }
    if (path === "/api/v3/cancelallorders") return json({ result: "success" });
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;
  return calls;
}

const BTC = { symbol: "PF_XBTUSD", side: "short", size: 0.1 };
const ETH = { symbol: "PF_ETHUSD", side: "long", size: 0.15 };
const SOL = { symbol: "PF_SOLUSD", side: "long", size: 2 };

test("closes every position in ONE batch of reduce-only market orders, then cancels all orders", async () => {
  const calls = fakeKraken({ positions: [[BTC, ETH, SOL], []], batch: (o) => o.map(() => "placed") });
  const { runForceStop } = await import("../lib/kraken-trade.ts");
  const result = await runForceStop();
  const batches = calls.filter((c) => c.path === "/api/v3/batchorder");
  assert.equal(batches.length, 1, "one request closes everything");
  const orders = JSON.parse(decodeURIComponent(batches[0].body.replace(/^json=/, ""))).batchOrder;
  assert.deepEqual(
    orders.map((o: Record<string, unknown>) => [o.symbol, o.side, o.size, o.orderType, o.reduceOnly]),
    [["PF_XBTUSD", "buy", 0.1, "mkt", true], ["PF_ETHUSD", "sell", 0.15, "mkt", true], ["PF_SOLUSD", "sell", 2, "mkt", true]],
  );
  assert.equal(batches[0].key, "trade-key");
  const expected = crypto.createHmac("sha512", Buffer.from(SECRET, "base64"))
    .update(crypto.createHash("sha256").update(batches[0].body + batches[0].nonce + "/api/v3/batchorder").digest()).digest("base64");
  assert.equal(batches[0].authent, expected, "signed over the body exactly as sent");
  assert.equal(calls.find((c) => c.path === "/api/v3/openpositions")?.key, "read-key", "positions listed with the read key");
  const cancels = calls.filter((c) => c.path === "/api/v3/cancelallorders");
  assert.deepEqual(cancels.map((c) => c.body), [""], "orders cancelled only after the closes, all at once");
  assert.ok(calls.indexOf(cancels[0]) > calls.indexOf(batches[0]));
  assert.deepEqual(result.remaining, []);
  assert.ok(result.positions.every((p) => p.ok));
});

test("a position that will not close is retried once, reported, and keeps its stop-loss", async () => {
  const calls = fakeKraken({ positions: [[BTC, ETH], [ETH], [ETH]], batch: (o) => o.map((x) => (x.symbol === "PF_ETHUSD" ? "marketIsCancelOnly" : "placed")) });
  const { runForceStop } = await import("../lib/kraken-trade.ts");
  const result = await runForceStop();
  assert.equal(calls.filter((c) => c.path === "/api/v3/batchorder").length, 2, "first batch + one retry for what is left");
  assert.deepEqual(result.remaining, ["PF_ETHUSD"]);
  assert.equal(result.positions.find((p) => p.symbol === "PF_XBTUSD")?.ok, true);
  assert.equal(result.positions.find((p) => p.symbol === "PF_ETHUSD")?.ok, false);
  assert.deepEqual(calls.filter((c) => c.path === "/api/v3/cancelallorders").map((c) => c.body), ["symbol=PF_XBTUSD"], "orders cancelled only on the closed market");
});

test("falls back to the trade key when the read key cannot list positions", async () => {
  const calls = fakeKraken({ positions: [[SOL], []], batch: (o) => o.map(() => "placed"), readFails: true });
  const { runForceStop } = await import("../lib/kraken-trade.ts");
  const result = await runForceStop();
  assert.deepEqual(result.remaining, []);
  assert.ok(calls.some((c) => c.path === "/api/v3/openpositions" && c.key === "trade-key"));
});

test("nothing open: no orders sent, orders still cancelled", async () => {
  const calls = fakeKraken({ positions: [[]], batch: () => [] });
  const { runForceStop } = await import("../lib/kraken-trade.ts");
  const result = await runForceStop();
  assert.equal(calls.filter((c) => c.path === "/api/v3/batchorder").length, 0);
  assert.deepEqual(result.remaining, []);
  assert.equal(calls.filter((c) => c.path === "/api/v3/cancelallorders").length, 1);
});
