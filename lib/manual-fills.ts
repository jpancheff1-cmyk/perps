/**
 * Stats-only filter for manual one-off Kraken Futures trades.
 *
 * The user opened the 3 Dec 2026 AAVE and ONDO longs by hand (Trading.exe te-man- cids),
 * the 4 Dec 2026 HYPE short directly on Kraken (no te-man- cid), and the 5 Dec 2026 XRP
 * short (te-man-XRP-20261205005610). Closed trades, the SINCE 3 DEC strip, and live
 * Performance share this helper so those trips do not count. A later pipeline trade on
 * the same coin (e.g. te-fade-AAVE-… or te-o3-HYPE-…) still counts: matching is by order
 * id, fill id, or the te-man- cliOrdId prefix, never by coin.
 */

export const MANUAL_CIDS = new Set([
  "te-man-AAVE-20261203161058",
  "te-man-ONDO-20261203161241",
]);

export const MANUAL_ORDER_IDS = new Set([
  "a361cabe-1021-4f7d-9a47-9dd5cbe2a4c9", // HYPE 4 Dec short entry
  "edd306f9-1b92-4b1a-afa2-68ab580d1023", // HYPE 4 Dec short close
  "a35f886a-6d46-4860-bf11-eab7b3ceb944", // AAVE entry
  "a35f8ca8-10f3-4236-8ae8-1a153d70ddbc", // AAVE mclose
  "a35f886b-15dd-418d-80ab-7e455710fb2f", // AAVE sl (unfilled)
  "a35f886d-3f44-41e8-8fdb-2fed7c99d338", // AAVE tp (unfilled)
  "a35f8906-ab8a-4a16-8237-5de169e0e706", // ONDO entry
  "a35f8ca8-68ad-49b4-8323-f991bceb0087", // ONDO mclose
  "a35f8907-3f95-4f54-8159-e6bc88ea2544", // ONDO sl (unfilled)
  "a35f8909-6e25-4ba6-9c94-dc4c5d3bf6fd", // ONDO tp (unfilled)
]);

export const MANUAL_FILL_IDS = new Set([
  "9c0b19b0-5975-4d5f-b3e1-0f57a2372855", // HYPE 4 Dec short entry
  "cacdff4d-0a20-4630-96f2-80746ce5afc1",
  "55bd2092-9b4a-48f3-9550-9f10b59d1b66", // HYPE 4 Dec short close
  "159ee069-9aa4-4d80-ae9e-b0a8e8321dce",
  "e7b3bb3e-64f8-4f98-9189-e08fff96b13b",
  "8d503a28-fa5a-41d1-b62a-9c7a94314704", // AAVE entry
  "a76129fa-54ff-458e-9f73-33393d7e0a95",
  "e1cfc744-2be3-4b6b-8ea5-1ae6f6db0687",
  "1c6d0fd1-8ffb-45c4-944a-47c3514fa1da", // AAVE mclose
  "d7e552b9-c3d4-4e13-9951-889ecadd7a46", // ONDO entry
  "6814fb5e-4030-47c3-a08a-b86e17551f51",
  "4b313cb7-4094-4e16-8fc4-da8cd7ec91e4", // ONDO mclose
  "618ec7e2-81c1-4834-8eba-3fc7edbcec59",
  "d2e1da0a-b8bf-45e1-8ebe-c34988455420",
]);

const CLOSE_SUFFIX = /-(?:tp\d*|slb\d+|sl|mclose|trail|tstop|slr|slg|tpg|close|gclose|tclose)$/i;
const WINDOW_PAD_MS = 120_000;

export type ManualFillRef = {
  id?: string | null;
  orderId?: string | null;
  cliOrdId?: string | null;
  symbol?: string | null;
  time?: number | null;
};

export type ManualLedgerRef = {
  execution?: string | null;
  contract?: string | null;
  time: number;
};

export function baseCid(cid: string): string {
  let body = cid;
  for (;;) {
    const next = body.replace(CLOSE_SUFFIX, "");
    if (next === body) return body;
    body = next;
  }
}

/**
 * Manual trades the user asked to count in Win Rate and the trade total anyway (18 Dec 2026: "add ltc long to the win rate
 * and trades number" = the 17 Dec 2026 LTC long). Matched by the Trading.exe manual cid (Sofia timestamp) or, for a trade
 * placed straight on Kraken with no cid, by coin + side + the Sofia day the trip opened. Only trips with no bot tag are touched.
 */
export const COUNTED_MANUAL = [{ coin: "LTC", side: "long", sofiaDay: "2026-12-17", cidPrefix: "te-man-LTC-20261217" }] as const;

export function isCountedManualCid(cid: string | null | undefined): boolean {
  if (!cid) return false;
  const body = baseCid(cid);
  return COUNTED_MANUAL.some((rule) => body.startsWith(rule.cidPrefix));
}

function sofiaDay(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

/** True for an untagged trip the user asked to count (see COUNTED_MANUAL). */
export function isCountedManualTrip(coin: string, side: string, openedAt: number): boolean {
  if (!Number.isFinite(openedAt)) return false;
  const day = sofiaDay(openedAt);
  return COUNTED_MANUAL.some((rule) => rule.coin === coin.toUpperCase() && rule.side === side && rule.sofiaDay === day);
}

export function isManualCid(cid: string | null | undefined): boolean {
  if (!cid) return false;
  if (isCountedManualCid(cid)) return false;
  const body = baseCid(cid);
  if (MANUAL_CIDS.has(body) || MANUAL_CIDS.has(cid)) return true;
  return /^te-man-/i.test(cid);
}

function sameId(left: string | null | undefined, right: string): boolean {
  return left != null && left.toLowerCase() === right.toLowerCase();
}

export function isManualFill(fill: ManualFillRef): boolean {
  if (isManualCid(fill.cliOrdId)) return true;
  if (fill.orderId && [...MANUAL_ORDER_IDS].some((id) => sameId(fill.orderId, id))) return true;
  if (fill.id && [...MANUAL_FILL_IDS].some((id) => sameId(fill.id, id))) return true;
  return false;
}

function executionIsManual(execution: string): boolean {
  if ([...MANUAL_FILL_IDS].some((id) => sameId(execution, id))) return true;
  return false;
}

/** Drop ledger rows that belong to excluded fills (by execution id, or funding in that trip's window). */
export function excludeManualLedger<T extends ManualLedgerRef, F extends ManualFillRef>(ledger: readonly T[], manualFills: readonly F[]): T[] {
  const windows = new Map<string, { start: number; end: number }>();
  // 8 Dec FET leak: later te-man- fill ids are not in MANUAL_FILL_IDS, so their
  // account-log cash (keyed by execution) landed on the nearest pipeline trip.
  const droppedIds = new Set(manualFills.map((fill) => fill.id?.trim().toLowerCase()).filter((id): id is string => Boolean(id)));
  for (const fill of manualFills) {
    const symbol = fill.symbol?.trim().toUpperCase();
    const time = fill.time;
    if (!symbol || time == null || !Number.isFinite(time)) continue;
    const prev = windows.get(symbol);
    if (!prev) windows.set(symbol, { start: time - WINDOW_PAD_MS, end: time + WINDOW_PAD_MS });
    else {
      prev.start = Math.min(prev.start, time - WINDOW_PAD_MS);
      prev.end = Math.max(prev.end, time + WINDOW_PAD_MS);
    }
  }
  return ledger.filter((row) => {
    if (row.execution && executionIsManual(row.execution)) return false;
    if (row.execution && droppedIds.has(row.execution.trim().toLowerCase())) return false;
    if (row.execution) return true;
    const contract = (row.contract ?? "").toUpperCase();
    const window = contract ? windows.get(contract) : undefined;
    if (window && row.time >= window.start && row.time <= window.end) return false;
    return true;
  });
}

/** Strip manual fills and their account-log cash so they cannot land as trips or orphans. */
export function excludeManualHistory<F extends ManualFillRef, L extends ManualLedgerRef>(
  fills: readonly F[],
  ledger: readonly L[] = [],
): { fills: F[]; ledger: L[] } {
  const dropped = fills.filter((fill) => isManualFill(fill));
  return {
    fills: fills.filter((fill) => !isManualFill(fill)),
    ledger: excludeManualLedger(ledger, dropped),
  };
}
