import { readRememberedFees, writeRememberedFees } from "./apex-fee-store";
import { matchedFeeRecord, volumeFeesForCard, type VolumeFill } from "./apex-volume";
import { closesSincePanelStart, PANEL_CLOSES_SINCE_MS } from "./closed-window";
import { fetchKrakenHistory } from "./kraken-history";
import { baseCid, excludeManualHistory, isCountedManualTrip } from "./manual-fills";
import { signedFee, type FillInput, type LedgerInput } from "./performance";
import { strategyFromCliOrdIds } from "./strategy-cid";
import type { RecentClose } from "./types";
import { coinFromPerp } from "./universe";

export type { RecentClose };

/** Newest fills are read about this often. The 5-second desk poll picks up the rebuilt book. */
export const FILLS_CACHE_MS = 8_000;
/** The account log is not read on every fills refresh. A 429 holds the last ledger for this long. */
const LOG_CACHE_MS = 60_000;
const LOG_BACKOFF_MS = 60_000;

/** 00:00 on 1 Nov 2026 in Europe/Sofia (EET, UTC+2). */
export const CLOSES_SINCE_MS = Date.parse("2026-11-01T00:00:00+02:00");

export type RecentBook = {
  trades: RecentClose[];
  lastFillAt: number | null;
  /** Null until a history read succeeds. An array is that cached book, and it may be empty. */
  volumeFills: VolumeFill[] | null;
};

type StoredBook = {
  fillsAt: number;
  logAt: number | null;
  /** While this is in the future, do not call the account log again. */
  logSkipUntil: number | null;
  fills: FillInput[];
  ledger: LedgerInput[];
  /** True only when no usable account-log rows are stored. */
  logFailed: boolean;
  book: RecentBook;
};

let cache: StoredBook | null = null;
let inflight: Promise<RecentBook> | null = null;

export function resetRecentClosesForTests() {
  cache = null;
  inflight = null;
}

const NEAR_MS = 120_000;

type OpenTrip = {
  /** Side the trip was opened on. A later reversal does not change it. */
  openedSide: "long" | "short";
  /** Side of the position right now. */
  side: "long" | "short";
  pos: number;
  peak: number;
  openedAt: number;
  openQty: number;
  openNotional: number;
  /** Working average of the current side. The opening VWAP stays in openNotional. */
  avg: number;
  closeQty: number;
  closeNotional: number;
  pricePnl: number;
  fillIds: string[];
};

type Draft = {
  symbol: string;
  side: "long" | "short";
  openedAt: number;
  closedAt: number;
  openQty: number;
  openNotional: number;
  closeQty: number;
  closeNotional: number;
  peak: number;
  pricePnl: number;
  fillIds: string[];
};

/** Fee paid is a positive cost. Funding and realized P&L are already signed. */
export function logCash(row: LedgerInput) {
  return (row.realizedPnl ?? 0) + (row.realizedFunding ?? 0) + signedFee(row.fee) + signedFee(row.liquidationFee);
}

/** This account's Kraken futures schedule. Executions report percentageFee 0.0500 on taker fills. */
export const TAKER_FEE_RATE = 0.0005;
export const MAKER_FEE_RATE = 0.0002;

/** |size| * price * rate. A missing fillType uses the taker rate so a failed account-log read cannot show gross. */
export function estimatedFillFee(fill: FillInput) {
  const rate = fill.fillType === "maker" ? MAKER_FEE_RATE : TAKER_FEE_RATE;
  return Math.abs(fill.size) * fill.price * rate;
}

function atZero(position: number) {
  return Math.abs(position) <= 1e-8;
}

function sameContract(row: LedgerInput, symbol: string) {
  return (row.contract ?? "").toUpperCase() === symbol;
}

function sameFill(execution: string | null, fillId: string) {
  return execution != null && execution.toLowerCase() === fillId.toLowerCase();
}

function take(claimed: Set<string>, bucket: LedgerInput[], row: LedgerInput) {
  if (claimed.has(row.id)) return;
  claimed.add(row.id);
  bucket.push(row);
}

/** A log row belongs to a trip when its execution id matches a fill, or its time sits in the trip window extended by two minutes and cut at the next trip. */
function assignRows(symbol: string, drafts: Draft[], ledger: LedgerInput[], claimed: Set<string>, openAt: number | null) {
  const buckets = drafts.map(() => [] as LedgerInput[]);
  for (const row of ledger) {
    const index = drafts.findIndex((draft) => draft.fillIds.some((id) => sameFill(row.execution, id)));
    if (index >= 0) take(claimed, buckets[index], row);
  }
  let prevEnd = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < drafts.length; index += 1) {
    const draft = drafts[index];
    const next = drafts[index + 1];
    const start = Math.max(draft.openedAt - NEAR_MS, prevEnd);
    const capped = next ? Math.min(draft.closedAt + NEAR_MS, next.openedAt) : openAt != null ? Math.min(draft.closedAt + NEAR_MS, openAt) : draft.closedAt + NEAR_MS;
    const end = openAt != null && !next && openAt > draft.closedAt ? Math.min(capped, openAt - 1) : capped;
    for (const row of ledger) {
      if (!sameContract(row, symbol) || row.time < start || row.time > end) continue;
      take(claimed, buckets[index], row);
    }
    prevEnd = next && end >= next.openedAt ? end + 1 : end;
  }
  if (openAt == null && drafts.length > 0) {
    const first = drafts[0].openedAt - NEAR_MS;
    for (const row of ledger) {
      if (!sameContract(row, symbol) || row.time < first) continue;
      let best = 0;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let index = 0; index < drafts.length; index += 1) {
        const draft = drafts[index];
        const dist = row.time < draft.openedAt ? draft.openedAt - row.time : row.time > draft.closedAt ? row.time - draft.closedAt : 0;
        if (dist < bestDist) {
          bestDist = dist;
          best = index;
        }
      }
      take(claimed, buckets[best], row);
    }
  }
  return buckets;
}

export type ClosedTradeBook = { trips: RecentClose[]; matchedIds: string[] };

/**
 * Flat-to-flat trips from a signed position. Entry and exit are volume-weighted.
 * Net P&L is account-log cash for the trip (realized + funding − fees).
 * A trip with no ledger rows keeps price math, then subtracts an estimated maker/taker fee, and stays estimate:true.
 * Funding is not invented. Reversals stay one trip until the symbol is flat.
 */
export function closedTradeBook(fills: FillInput[], ledger: LedgerInput[] = [], since = CLOSES_SINCE_MS): ClosedTradeBook {
  const cleaned = excludeManualHistory(fills, ledger);
  fills = cleaned.fills;
  ledger = cleaned.ledger;
  const bySymbol = new Map<string, FillInput[]>();
  for (const fill of fills) {
    if (!fill.symbol.trim() || !(fill.size > 0) || !(fill.price > 0) || !Number.isFinite(fill.time)) continue;
    if (fill.side !== "buy" && fill.side !== "sell") continue;
    const symbol = fill.symbol.toUpperCase();
    const list = bySymbol.get(symbol) ?? [];
    list.push(fill);
    bySymbol.set(symbol, list);
  }
  const claimed = new Set<string>();
  const out: RecentClose[] = [];
  const keys: (string | null)[] = [];
  const cidByFill = new Map(cleaned.fills.map((fill) => [fill.id, fill.cliOrdId]));
  const fillById = new Map(cleaned.fills.map((fill) => [fill.id, fill]));
  for (const [symbol, list] of bySymbol) {
    list.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
    let trip: OpenTrip | null = null;
    const drafts: Draft[] = [];
    const emit = (closedAt: number) => {
      if (!trip || trip.closeQty <= 0 || trip.openQty <= 0 || closedAt < since) {
        trip = null;
        return;
      }
      drafts.push({
        symbol,
        side: trip.openedSide,
        openedAt: trip.openedAt,
        closedAt,
        openQty: trip.openQty,
        openNotional: trip.openNotional,
        closeQty: trip.closeQty,
        closeNotional: trip.closeNotional,
        peak: trip.peak,
        pricePnl: trip.pricePnl,
        fillIds: trip.fillIds,
      });
      trip = null;
    };
    // Buys and sells that share a timestamp while flat are one net open. A reversal
    // at a different timestamp stays one trade too: see the flip branch in applyOne.
    const netFlat = (group: FillInput[]) => {
      const buys = group.filter((fill) => fill.side === "buy");
      const sells = group.filter((fill) => fill.side === "sell");
      const buyQty = buys.reduce((sum, fill) => sum + fill.size, 0);
      const sellQty = sells.reduce((sum, fill) => sum + fill.size, 0);
      const buyPx = buys.reduce((sum, fill) => sum + fill.price * fill.size, 0) / buyQty;
      const sellPx = sells.reduce((sum, fill) => sum + fill.price * fill.size, 0) / sellQty;
      const net = buyQty - sellQty;
      const matched = Math.min(buyQty, sellQty);
      const offsetPnl = (sellPx - buyPx) * matched;
      const time = group[0].time;
      const remainBuy = net > 0 || (Math.abs(net) <= 1e-8 && buyQty >= sellQty);
      const ordered = [
        ...group.filter((fill) => fill.side === (remainBuy ? "buy" : "sell")),
        ...group.filter((fill) => fill.side !== (remainBuy ? "buy" : "sell")),
      ];
      const fillIds = ordered.map((fill) => fill.id);
      if (Math.abs(net) <= 1e-8) {
        if (matched <= 1e-8) return;
        const side = remainBuy ? "long" as const : "short" as const;
        const entry = side === "long" ? buyPx : sellPx;
        const exit = side === "long" ? sellPx : buyPx;
        trip = {
          openedSide: side,
          side,
          pos: side === "long" ? matched : -matched,
          peak: matched,
          openedAt: time,
          openQty: matched,
          openNotional: entry * matched,
          avg: entry,
          closeQty: matched,
          closeNotional: exit * matched,
          pricePnl: offsetPnl,
          fillIds,
        };
        emit(time);
        return;
      }
      const side = net > 0 ? "long" as const : "short" as const;
      const qty = Math.abs(net);
      trip = {
        openedSide: side,
        side,
        pos: net,
        peak: qty,
        openedAt: time,
        openQty: qty,
        openNotional: (side === "long" ? buyPx : sellPx) * qty,
        avg: side === "long" ? buyPx : sellPx,
        closeQty: 0,
        closeNotional: 0,
        pricePnl: offsetPnl,
        fillIds,
      };
    };
    const applyOne = (fill: FillInput) => {
      const delta = fill.side === "buy" ? fill.size : -fill.size;
      if (!trip || atZero(trip.pos)) {
        const side = delta > 0 ? "long" : "short";
        trip = {
          openedSide: side,
          side,
          pos: 0,
          peak: 0,
          openedAt: fill.time,
          openQty: 0,
          openNotional: 0,
          avg: fill.price,
          closeQty: 0,
          closeNotional: 0,
          pricePnl: 0,
          fillIds: [],
        };
      }
      trip.fillIds.push(fill.id);
      const increasing = Math.sign(delta) === (trip.side === "long" ? 1 : -1) || atZero(trip.pos);
      if (increasing && Math.sign(trip.pos + delta) !== (trip.side === "long" ? -1 : 1)) {
        const qty = Math.abs(delta);
        const absPos = Math.abs(trip.pos);
        trip.avg = absPos > 0 ? (trip.avg * absPos + fill.price * qty) / (absPos + qty) : fill.price;
        if (atZero(trip.pos) || trip.side === trip.openedSide) {
          trip.openNotional += fill.price * qty;
          trip.openQty += qty;
        }
        trip.pos += delta;
        trip.peak = Math.max(trip.peak, Math.abs(trip.pos));
        return;
      }
      const closeQty = Math.min(Math.abs(trip.pos), Math.abs(delta));
      const dir = trip.side === "long" ? 1 : -1;
      trip.pricePnl += dir * (fill.price - trip.avg) * closeQty;
      trip.closeQty += closeQty;
      trip.closeNotional += fill.price * closeQty;
      const nextPos: number = trip.pos + delta;
      if (atZero(nextPos)) {
        emit(fill.time);
        return;
      }
      // Short to long, or long to short, is still one position until the symbol is flat.
      // 6 Dec LTC: tsmom sold at 18:00:05.345 Sofia and cap_long bought 407ms later.
      // The position only went flat at 20:01:54. That is one trade, not two.
      if (Math.sign(nextPos) !== Math.sign(trip.pos)) {
        const remain = Math.abs(nextPos);
        trip.side = nextPos > 0 ? "long" : "short";
        trip.pos = nextPos;
        trip.avg = fill.price;
        trip.peak = Math.max(trip.peak, remain);
        return;
      }
      trip.pos = nextPos;
    };
    const readTrip = (): OpenTrip | null => trip;
    let index = 0;
    while (index < list.length) {
      const time = list[index].time;
      let end = index + 1;
      while (end < list.length && list[end].time === time) end += 1;
      const group = list.slice(index, end);
      index = end;
      const live = readTrip();
      const flat = !live || atZero(live.pos);
      const bothSides = group.some((fill) => fill.side === "buy") && group.some((fill) => fill.side === "sell");
      if (flat && bothSides) {
        netFlat(group);
        continue;
      }
      for (const fill of group) applyOne(fill);
    }
    const openTrip = readTrip();
    const openAt = openTrip && !atZero(openTrip.pos) ? openTrip.openedAt : null;
    const buckets = assignRows(symbol, drafts, ledger, claimed, openAt);
    drafts.forEach((draft, index) => {
      const rows = buckets[index];
      const estimate = rows.length === 0;
      const estimatedFee = draft.fillIds.reduce((sum, id) => {
        const fill = fillById.get(id);
        return fill ? sum + estimatedFillFee(fill) : sum;
      }, 0);
      out.push({
        coin: coinFromPerp(symbol),
        side: draft.side,
        entry: draft.openNotional / draft.openQty,
        exit: draft.closeNotional / draft.closeQty,
        pnlUsd: estimate ? draft.pricePnl - estimatedFee : rows.reduce((sum, row) => sum + logCash(row), 0),
        closedAt: draft.closedAt,
        openedAt: draft.openedAt,
        size: draft.peak,
        estimate,
        strategy:
          strategyFromCliOrdIds(draft.fillIds.map((id) => cidByFill.get(id))) ??
          (isCountedManualTrip(coinFromPerp(symbol), draft.side, draft.openedAt) ? "manual" : null),
      });
      keys.push(baseKey(draft.fillIds, cidByFill));
    });
  }
  return {
    trips: mergeByEntry(out, keys),
    matchedIds: [...claimed],
  };
}

function baseKey(fillIds: readonly string[], cidByFill: Map<string, string | null | undefined>): string | null {
  for (const id of fillIds) {
    const cid = cidByFill.get(id);
    if (cid?.trim()) return baseCid(cid);
  }
  return null;
}

/** Exit fills of one entry (same base client id) are one row. Win/loss follows the summed P&L. */
function mergeByEntry(trips: RecentClose[], keys: readonly (string | null)[]): RecentClose[] {
  const groups = new Map<string, RecentClose[]>();
  const singles: RecentClose[] = [];
  trips.forEach((trip, index) => {
    const key = keys[index];
    if (!key) {
      singles.push(trip);
      return;
    }
    const bucket = groups.get(`${trip.coin}|${key}`) ?? [];
    bucket.push(trip);
    groups.set(`${trip.coin}|${key}`, bucket);
  });
  const merged = [...groups.values()].map((list) => {
    if (list.length === 1) return list[0];
    const ordered = list.slice().sort((a, b) => a.openedAt - b.openedAt || a.closedAt - b.closedAt);
    const last = ordered.reduce((best, trip) => (trip.closedAt >= best.closedAt ? trip : best));
    return {
      ...ordered[0],
      exit: last.exit,
      pnlUsd: ordered.reduce((sum, trip) => sum + trip.pnlUsd, 0),
      closedAt: last.closedAt,
      openedAt: ordered[0].openedAt,
      size: Math.max(...ordered.map((trip) => trip.size)),
      estimate: ordered.every((trip) => trip.estimate),
      strategy: ordered.find((trip) => trip.strategy)?.strategy ?? null,
    };
  });
  return [...singles, ...merged].sort((a, b) => b.closedAt - a.closedAt || a.coin.localeCompare(b.coin) || a.side.localeCompare(b.side));
}

export function recentCloses(fills: FillInput[], ledger: LedgerInput[] = [], since = CLOSES_SINCE_MS): RecentClose[] {
  return closedTradeBook(fills, ledger, since).trips;
}

export function reconcileClosedTrades(trips: RecentClose[], ledger: LedgerInput[], since = CLOSES_SINCE_MS, matchedIds: readonly string[] = []) {
  const rows = ledger.filter((row) => row.time >= since);
  const matched = new Set(matchedIds);
  const matchedRows = rows.filter((row) => matched.has(row.id));
  const unmatched = rows.filter((row) => !matched.has(row.id));
  const shown = trips.filter((trip) => !trip.estimate);
  const sum = shown.reduce((total, trip) => total + trip.pnlUsd, 0);
  const matchedSum = matchedRows.reduce((total, row) => total + logCash(row), 0);
  const unmatchedSum = unmatched.reduce((total, row) => total + logCash(row), 0);
  return {
    sum,
    log: matchedSum + unmatchedSum,
    diff: sum - (matchedSum + unmatchedSum),
    est: trips.length - shown.length,
    matched: matchedRows.length,
    matchedSum,
    unmatched,
    unmatchedSum,
  };
}

/** Newest fill time. An empty or unreadable book is null, not a guessed clock. */
export function latestFillAt(fills: FillInput[]): number | null {
  let best: number | null = null;
  for (const fill of fills) {
    if (!Number.isFinite(fill.time)) continue;
    if (best == null || fill.time > best) best = fill.time;
  }
  return best;
}

function mergeFills(previous: readonly FillInput[], fresh: readonly FillInput[]): FillInput[] {
  const byId = new Map<string, FillInput>();
  for (const fill of previous) byId.set(fill.id, fill);
  for (const fill of fresh) byId.set(fill.id, fill);
  return [...byId.values()];
}

async function readBook(now: number): Promise<RecentBook | null> {
  const haveFills = Boolean(cache && cache.fills.length > 0);
  const logBlocked = cache?.logSkipUntil != null && now < cache.logSkipUntil;
  const logFresh = cache?.logAt != null && !cache.logFailed && now - cache.logAt < LOG_CACHE_MS;
  const wantLog = !logBlocked && !logFresh;
  const history = await fetchKrakenHistory({
    since: CLOSES_SINCE_MS,
    pageCap: haveFills ? 1 : 80,
    paceMs: haveFills ? 0 : 200,
    accountLog: wantLog,
  });
  if (!history.ok) {
    console.error(`[kraken-fills] ${history.message}`);
    return null;
  }
  const fills = haveFills && cache ? mergeFills(cache.fills, history.fills) : history.fills;
  let ledger = cache?.ledger ?? [];
  let logFailed = cache?.logFailed ?? true;
  let logAt = cache?.logAt ?? null;
  let logSkipUntil = cache?.logSkipUntil ?? null;
  if (wantLog) {
    if (history.warning) {
      logSkipUntil = now + LOG_BACKOFF_MS;
      if (ledger.length === 0) logFailed = true;
      console.warn(`closed-trades reconcile: ${history.warning}`);
    } else {
      ledger = history.ledger;
      logFailed = false;
      logAt = now;
      logSkipUntil = null;
    }
  }
  const book = closedTradeBook(fills, ledger);
  const check = reconcileClosedTrades(book.trips, ledger, CLOSES_SINCE_MS, book.matchedIds);
  const shown = book.trips.filter((trip) => !trip.estimate);
  const panel = closesSincePanelStart(book.trips);
  const money = (value: number) => value.toFixed(2);
  console.info(
    `closed-trades reconcile: trips=${shown.length} sum=${money(check.sum)} log=${money(check.log)} diff=${money(check.diff)} est=${check.est} matched=${check.matched} matchedSum=${money(check.matchedSum)} unmatched=${check.unmatched.length} unmatchedSum=${money(check.unmatchedSum)} fetched=${history.logFetched} truncated=${history.truncated} logRead=${wantLog}`,
  );
  if (wantLog && !history.warning && Math.abs(check.diff) > 1) console.warn(`closed-trades reconcile: diff exceeds $1`);
  if (wantLog && !history.warning) {
    const sample = check.unmatched.slice(0, 40);
    for (const row of sample) {
      console.info(`closed-trades unmatched: contract=${row.contract ?? ""} time=${row.time} realized=${row.realizedPnl ?? 0} fee=${row.fee ?? 0} funding=${row.realizedFunding ?? 0}`);
    }
    if (check.unmatched.length > sample.length) console.info(`closed-trades unmatched: ${check.unmatched.length - sample.length} more`);
  }
  const remembered = readRememberedFees();
  const priced = volumeFeesForCard(fills, ledger, remembered, estimatedFillFee).filter((fill) => fill.time >= PANEL_CLOSES_SINCE_MS);
  if (!logFailed) {
    const matched = matchedFeeRecord(fills, ledger);
    if (Object.keys(matched).length) writeRememberedFees({ ...(remembered ?? {}), ...matched });
  }
  const recent: RecentBook = {
    trades: panel,
    lastFillAt: latestFillAt(fills),
    volumeFills: priced,
  };
  cache = { fillsAt: now, logAt, logSkipUntil, fills, ledger, logFailed, book: recent };
  return recent;
}

/** Read-only. Fills refresh about every 8 seconds. The account log is reused, and skipped while Kraken is rate limiting it. A failed fills read keeps the last book. */
export async function loadRecentCloses(now = Date.now()): Promise<RecentBook> {
  if (cache && now >= cache.fillsAt && now - cache.fillsAt < FILLS_CACHE_MS) return cache.book;
  if (inflight) return inflight;
  const empty = { trades: [], lastFillAt: null, volumeFills: null };
  inflight = readBook(now)
    .then((book) => book ?? cache?.book ?? empty)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
