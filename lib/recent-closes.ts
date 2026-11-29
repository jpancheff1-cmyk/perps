import { fetchKrakenHistory } from "./kraken-history";
import { signedFee, type FillInput, type LedgerInput } from "./performance";
import type { RecentClose } from "./types";
import { coinFromPerp } from "./universe";

export type { RecentClose };

const CACHE_MS = 60_000;

/** 00:00 on 1 Nov 2026 in Europe/Sofia (EET, UTC+2). */
export const CLOSES_SINCE_MS = Date.parse("2026-11-01T00:00:00+02:00");

export type RecentBook = { trades: RecentClose[]; lastFillAt: number | null };

let cache: { at: number; book: RecentBook } | null = null;
let inflight: Promise<RecentBook> | null = null;

export function resetRecentClosesForTests() {
  cache = null;
  inflight = null;
}

type OpenTrip = {
  side: "long" | "short";
  pos: number;
  peak: number;
  openedAt: number;
  openQty: number;
  openNotional: number;
  closeQty: number;
  closeNotional: number;
  pricePnl: number;
};

/** Fee paid is a positive cost. Funding and realized P&L are already signed. */
export function logCash(row: LedgerInput) {
  return (row.realizedPnl ?? 0) + (row.realizedFunding ?? 0) + signedFee(row.fee) + signedFee(row.liquidationFee);
}

function atZero(position: number) {
  return Math.abs(position) <= 1e-8;
}

function sameContract(row: LedgerInput, symbol: string) {
  return (row.contract ?? "").toUpperCase() === symbol;
}

/**
 * Flat-to-flat trips from a signed position. Entry and exit are volume-weighted.
 * Net P&L is account-log cash inside the trip window. Price math is only used when that window has no log rows.
 */
export function recentCloses(fills: FillInput[], ledger: LedgerInput[] = [], since = CLOSES_SINCE_MS): RecentClose[] {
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
  for (const [symbol, list] of bySymbol) {
    list.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
    let trip: OpenTrip | null = null;
    const emit = (closedAt: number) => {
      if (!trip || trip.closeQty <= 0 || trip.openQty <= 0 || closedAt < since) {
        trip = null;
        return;
      }
      const rows = ledger.filter((row) => !claimed.has(row.id) && sameContract(row, symbol) && row.time >= trip!.openedAt && row.time <= closedAt);
      for (const row of rows) claimed.add(row.id);
      const estimate = rows.length === 0;
      out.push({
        coin: coinFromPerp(symbol),
        side: trip.side,
        entry: trip.openNotional / trip.openQty,
        exit: trip.closeNotional / trip.closeQty,
        pnlUsd: estimate ? trip.pricePnl : rows.reduce((sum, row) => sum + logCash(row), 0),
        closedAt,
        openedAt: trip.openedAt,
        size: trip.peak,
        estimate,
      });
      trip = null;
    };
    for (const fill of list) {
      const delta = fill.side === "buy" ? fill.size : -fill.size;
      if (!trip || atZero(trip.pos)) {
        trip = {
          side: delta > 0 ? "long" : "short",
          pos: 0,
          peak: 0,
          openedAt: fill.time,
          openQty: 0,
          openNotional: 0,
          closeQty: 0,
          closeNotional: 0,
          pricePnl: 0,
        };
      }
      const increasing = Math.sign(delta) === (trip.side === "long" ? 1 : -1) || atZero(trip.pos);
      if (increasing && Math.sign(trip.pos + delta) !== (trip.side === "long" ? -1 : 1)) {
        const qty = Math.abs(delta);
        trip.openNotional += fill.price * qty;
        trip.openQty += qty;
        trip.pos += delta;
        trip.peak = Math.max(trip.peak, Math.abs(trip.pos));
        continue;
      }
      const closeQty = Math.min(Math.abs(trip.pos), Math.abs(delta));
      const entry = trip.openQty > 0 ? trip.openNotional / trip.openQty : fill.price;
      const dir = trip.side === "long" ? 1 : -1;
      trip.pricePnl += dir * (fill.price - entry) * closeQty;
      trip.closeQty += closeQty;
      trip.closeNotional += fill.price * closeQty;
      const nextPos: number = trip.pos + delta;
      if (atZero(nextPos)) {
        emit(fill.time);
        continue;
      }
      if (Math.sign(nextPos) !== Math.sign(trip.pos)) {
        const closedAt = fill.time;
        emit(closedAt);
        const remain = Math.abs(nextPos);
        trip = {
          side: nextPos > 0 ? "long" : "short",
          pos: nextPos,
          peak: remain,
          openedAt: fill.time,
          openQty: remain,
          openNotional: fill.price * remain,
          closeQty: 0,
          closeNotional: 0,
          pricePnl: 0,
        };
        continue;
      }
      trip.pos = nextPos;
    }
  }
  return out.sort((a, b) => b.closedAt - a.closedAt || a.coin.localeCompare(b.coin) || a.side.localeCompare(b.side));
}

export function reconcileClosedTrades(trips: RecentClose[], ledger: LedgerInput[], since = CLOSES_SINCE_MS) {
  const rows = ledger.filter((row) => row.time >= since);
  const log = rows.reduce((sum, row) => sum + logCash(row), 0);
  const sum = trips.reduce((total, trip) => total + trip.pnlUsd, 0);
  const unmatched = rows.filter((row) => {
    const symbol = (row.contract ?? "").toUpperCase();
    if (!symbol) return true;
    const coin = coinFromPerp(symbol);
    return !trips.some((trip) => trip.coin === coin && row.time >= trip.openedAt && row.time <= trip.closedAt);
  });
  return { sum, log, diff: sum - log, unmatched };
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

async function readBook(): Promise<RecentBook | null> {
  const history = await fetchKrakenHistory({ since: CLOSES_SINCE_MS, pageCap: 80, paceMs: 200 });
  if (!history.ok) {
    console.error(`[kraken-fills] ${history.message}`);
    return null;
  }
  const trades = recentCloses(history.fills, history.ledger);
  const check = reconcileClosedTrades(trades, history.ledger);
  const money = (value: number) => value.toFixed(2);
  console.info(`closed-trades reconcile: trips=${trades.length} sum=${money(check.sum)} log=${money(check.log)} diff=${money(check.diff)}`);
  if (Math.abs(check.diff) > 1) console.warn(`closed-trades reconcile: diff exceeds $1`);
  for (const row of check.unmatched) {
    console.info(`closed-trades unmatched: contract=${row.contract ?? ""} time=${row.time} realized=${row.realizedPnl ?? 0} fee=${row.fee ?? 0} funding=${row.realizedFunding ?? 0}`);
  }
  return { trades, lastFillAt: latestFillAt(history.fills) };
}

/** Read-only. A missing key or a failed history read is an empty book, not a made-up trade. A failure is not cached. */
export async function loadRecentCloses(now = Date.now()): Promise<RecentBook> {
  if (cache && now >= cache.at && now - cache.at < CACHE_MS) return cache.book;
  if (inflight) return inflight;
  const empty = { trades: [], lastFillAt: null };
  inflight = readBook()
    .then((book) => {
      if (book) cache = { at: Date.now(), book };
      return book ?? cache?.book ?? empty;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
