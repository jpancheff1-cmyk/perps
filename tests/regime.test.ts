import assert from "node:assert/strict";
import test from "node:test";
import { parseRegime, parseStrategyBoard } from "../lib/strategy-board.ts";

test("box regime block is optional and validated", () => {
  assert.deepEqual(parseRegime({ label: "Bull", mode: "normal", overlay: "altseason", day: "2026-12-17T00:00:00Z" }), { label: "bull", mode: "normal", overlay: "altseason", day: "2026-12-17" });
  assert.equal(parseRegime({ label: "moon" }), null);
  assert.equal(parseRegime(null), null);
  const posted = parseStrategyBoard({ generated_at: "2026-12-18T10:00:00Z", day_start: "2026-12-18", strategies: [], regime: { label: "chop", mode: "normal" } });
  assert.ok(posted.ok);
  if (posted.ok) assert.equal(posted.board.regime?.label, "chop");
  const old = parseStrategyBoard({ generated_at: "2026-12-18T10:00:00Z", day_start: "2026-12-18", strategies: [] });
  if (old.ok) assert.equal(old.board.regime, null);
});

test("box open-position caps are optional and validated", async () => {
  const { DEFAULT_CAPS, parseCaps } = await import("../lib/strategy-board.ts");
  assert.deepEqual(parseCaps({ total: 100, longs: 50, shorts: 30 }), { total: 100, longs: 50, shorts: 30 });
  assert.deepEqual(parseCaps({ total: 100, longs: null }), { total: 100, longs: null, shorts: null });
  assert.equal(parseCaps({ total: 0, longs: 50 }), null);
  assert.equal(parseCaps({ total: "100" }), null);
  assert.equal(parseCaps(null), null);
  assert.deepEqual(DEFAULT_CAPS, { total: 100, longs: 50, shorts: 30 });
  const posted = parseStrategyBoard({ generated_at: "2026-12-18T10:00:00Z", day_start: "2026-12-18", strategies: [], caps: { total: 100, longs: 50, shorts: 30 } });
  assert.equal(posted.ok, true);
  if (posted.ok) assert.equal(posted.board.caps?.total, 100);
  const old = parseStrategyBoard({ generated_at: "2026-12-18T10:00:00Z", day_start: "2026-12-18", strategies: [] });
  if (old.ok) assert.equal(old.board.caps ?? null, null);
});
