import assert from "node:assert/strict";
import test from "node:test";
import { openCountSeries } from "../lib/apex-live.ts";

const H = 3_600_000;
const start = Date.parse("2026-12-10T00:00:00Z");
const now = start + 24 * H;

test("openCountSeries counts positions open at each point, ending on the current count", () => {
  const closes = [
    { openedAt: start - 5 * H, closedAt: start + 6 * H }, // open for the first quarter
    { openedAt: start + 12 * H, closedAt: start + 18 * H }, // open in the third quarter
    { openedAt: start - 50 * H, closedAt: start - 40 * H }, // closed before the window
    { openedAt: null, closedAt: start + 2 * H }, // no open time: skipped
  ];
  const open = [{ openedAt: start + 20 * H }, { openedAt: null }];
  const series = openCountSeries(closes, open, now, "24 hours", start - 100 * H, 5); // points at 0, 6, 12, 18, 24 h
  assert.deepEqual(series, [2, 1, 2, 1, 2]);
});

test("openCountSeries starts no earlier than the book start", () => {
  const series = openCountSeries([], [{ openedAt: null }], now, "30 days", now - 2 * H, 3);
  assert.deepEqual(series, [1, 1, 1]);
  assert.deepEqual(openCountSeries([], [], now, "7 days", now, 3), []);
});
