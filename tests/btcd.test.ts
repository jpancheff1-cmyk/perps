import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { btcdSummary, closedDays, firstFires, parseCmcGlobal, stageFlags, type BtcdDay } from "../lib/btcd.ts";

const days: BtcdDay[] = readFileSync("tests/fixtures/cmc_btcd_2020_2021.csv", "utf8")
  .trim().split("\n").slice(1)
  .map((line) => { const [day, d, t] = line.split(","); return { day, btcD: Number(d), total: Number(t) }; });

test("same first fires as the box script btcd_trigger.py on 2020-21", () => {
  const f = stageFlags(days);
  assert.deepEqual(firstFires(f.watch, days), ["2021-01-17", "2021-02-17", "2021-04-02", "2021-05-03"]);
  assert.deepEqual(firstFires(f.go, days), ["2021-01-20", "2021-03-27", "2021-05-02"]);
  assert.deepEqual(firstFires(f.late, days), ["2021-05-06"]);
  // the Nov 2020 fake-out stays quiet
  assert.equal(f.watch[days.findIndex((d) => d.day === "2020-11-24")], false);
});

test("summary: latest day, 7-day change and the active stage", () => {
  const upTo = (day: string) => days.filter((d) => d.day <= day);
  const jan21 = btcdSummary(upTo("2021-01-21"))!;
  assert.equal(jan21.stage, "GO");
  assert.equal(jan21.stageSince, "2021-01-20");
  assert.ok(Math.abs(jan21.change7d! - (64.5811 - 68.905)) < 1e-9);
  assert.equal(btcdSummary(upTo("2020-12-31"))!.stage, null);
  assert.equal(btcdSummary(upTo("2021-05-10"))!.stage, "LATE");
  assert.equal(btcdSummary([]), null);
});

test("CoinMarketCap JSON parsing and closed days", () => {
  const rows = parseCmcGlobal({ data: { quotes: [
    { timestamp: "2021-01-20T23:59:59.999Z", btcDominance: 65.1071, quote: [{ totalMarketCap: 1.0329e12 }] },
    { timestamp: "2021-01-21T23:59:59.999Z", btcDominance: 64.5811, quote: { totalMarketCap: 1.0257e12 } },
    { timestamp: "bad", btcDominance: 60, quote: { totalMarketCap: 1 } },
    { timestamp: "2021-01-22T23:59:59.999Z", btcDominance: 120, quote: { totalMarketCap: 1 } },
  ] } });
  assert.deepEqual(rows.map((r) => r.day), ["2021-01-20", "2021-01-21"]);
  assert.ok(Math.abs(rows[0].total - 1032.9) < 1e-9);
  assert.deepEqual(closedDays(rows, Date.parse("2021-01-21T10:00:00Z")).map((r) => r.day), ["2021-01-20"]);
  assert.deepEqual(parseCmcGlobal({ status: "error" }), []);
});
