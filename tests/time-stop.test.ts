import assert from "node:assert/strict";
import test from "node:test";
import { parseStrategyBoard } from "../lib/strategy-board.ts";
import { formatTimeStop, timeStopForPosition } from "../lib/time-stop.ts";

const FET = Date.parse("2026-12-08T14:00:00Z");
const ETH = Date.parse("2026-12-09T14:00:00Z");

test("a time stop maps from the order cid, then a unique coin and side, and stays blank otherwise", () => {
  const records = [
    { cid: "te-tm-FET-20261207180004", coin: "FET", side: "short", timeStop: FET },
    { cid: "te-tl-ETH-20261208160000", coin: "ETH", side: "long", timeStop: ETH },
    { cid: "te-man-XRP-20261205005610", coin: "XRP", side: "short", timeStop: null },
    { cid: "te-cl-SOL-20261208100000", coin: "SOL", side: "long", timeStop: FET },
    { cid: "te-cl-SOL-20261208140000", coin: "SOL", side: "long", timeStop: ETH },
  ];
  assert.equal(timeStopForPosition({ coin: "FET", side: "short", cids: ["te-tm-FET-20261207180004-sl"] }, records), FET);
  assert.equal(timeStopForPosition({ coin: "ETH", side: "long", cids: ["te-tl-ETH-20261208160000"] }, records), ETH);
  assert.equal(timeStopForPosition({ coin: "XRP", side: "short", cids: ["te-man-XRP-20261205005610"] }, records), null);
  assert.equal(timeStopForPosition({ coin: "BTC", side: "short", cids: ["te-o3-BTC-20261208120000"] }, records), null);
  assert.equal(timeStopForPosition({ coin: "SOL", side: "long", cids: [] }, records), null);
  assert.equal(timeStopForPosition({ coin: "DOGE", side: "long" }, [{ cid: "te-lh-DOGE-20261208000000", coin: "DOGE", side: "long", timeStop: FET }]), FET);
  assert.equal(formatTimeStop(FET), "8 Dec 16:00");
  assert.equal(formatTimeStop(null), "—");
});

test("a time stop more than a year away is a placeholder and shows as a dash", () => {
  const now = Date.parse("2026-12-08T18:00:00Z");
  const oneYear = Date.parse("2027-12-08T18:00:00Z");
  const justOver = Date.parse("2027-12-08T18:00:00.001Z");
  const placeholder = Date.parse("2036-12-08T18:00:00Z");
  assert.equal(formatTimeStop(oneYear, now), "8 Dec 20:00");
  assert.equal(formatTimeStop(justOver, now), "—");
  assert.equal(formatTimeStop(placeholder, now), "—");
  assert.equal(formatTimeStop(Date.parse("2026-12-07T18:00:00Z"), now), "7 Dec 20:00");
});

test("the strategy board keeps an optional positions list and still accepts a post without one", () => {
  const bare = parseStrategyBoard({ strategies: [] });
  assert.equal(bare.ok, true);
  if (bare.ok) assert.deepEqual(bare.board.positions, []);
  const posted = parseStrategyBoard({
    strategies: [],
    positions: [
      { cid: "te-tm-FET-20261207180004", coin: "FET", side: "short", time_stop: "2026-12-08T14:00:00Z" },
      { cid: "", time_stop: "2026-12-08T14:00:00Z" },
      { cid: "te-tl-ETH-20261208160000", coin: "ETH", side: "long", timeStop: "not-a-time" },
    ],
  });
  assert.equal(posted.ok, true);
  if (posted.ok) {
    assert.equal(posted.board.positions?.length, 1);
    assert.equal(posted.board.positions?.[0]?.cid, "te-tm-FET-20261207180004");
    assert.equal(posted.board.positions?.[0]?.timeStop, FET);
  }
});
