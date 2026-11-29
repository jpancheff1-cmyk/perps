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

type Lot = {
  side: "long" | "short";
  pos: number;
  peak: number;
  openedAt: number;
  openQty: number;
  openNotional: number;
  closeQty: number;
  closeNotional: number;
  fillIds: string[];
  realized: number;
  realizedKnown: boolean;
};

function cashOf(row: LedgerInput) {
  return (row.realizedPnl ?? 0) + (row.realizedFunding ?? 0) + signedFee(row.fee) + signedFee(row.liquidationFee);
}

function flat(position: number, peak: number) {
  return Math.abs(position) <= 1e-8 * Math.max(1, peak);
}

/** Account-log cash for this trip. Each ledger row is used once. Price math is only a fallback when the log has no row. */
function tripPnl(lot: Lot, symbol: string, closedAt: number, ledger: LedgerInput[], used: Set<string>) {
  let sum = 0;
  let matched = false;
  for (const row of ledger) {
    if (used.has(row.id)) continue;
    const contract = (row.contract ?? "").toUpperCase();
    const byFill = row.execution != null && lot.fillIds.includes(row.execution);
    if (contract && contract !== symbol) continue;
    if (!byFill && !contract) continue;
    const inWindow = row.time >= lot.openedAt - 2_000 && row.time <= closedAt + 2_000;
    if (!byFill && !inWindow) continue;
    used.add(row.id);
    sum += cashOf(row);
    matched = true;
  }
  if (matched) return sum;
  if (lot.realizedKnown) return lot.realized;
  const dir = lot.side === "long" ? 1 : -1;
  const entry = lot.openQty > 0 ? lot.openNotional / lot.openQty : 0;
  const exit = lot.closeQty > 0 ? lot.closeNotional / lot.closeQty : entry;
  return dir * (exit - entry) * lot.closeQty;
}

function finish(lot: Lot, symbol: string, closedAt: number, ledger: LedgerInput[], used: Set<string>, since: number, out: RecentClose[]) {
  if (lot.closeQty <= 0 || lot.openQty <= 0 || closedAt < since) return;
  out.push({
    coin: coinFromPerp(symbol),
    side: lot.side,
    entry: lot.openNotional / lot.openQty,
    exit: lot.closeNotional / lot.closeQty,
    pnlUsd: tripPnl(lot, symbol, closedAt, ledger, used),
    closedAt,
  });
}

/**
 * Flat-to-flat trips. Entry and exit are volume-weighted. Net P&L is the account log
 * (realized P&L, funding, and fees) for that trip, not a price difference.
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
  const used = new Set<string>();
  const out: RecentClose[] = [];
  for (const [symbol, list] of bySymbol) {
    list.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
    let lot: Lot | null = null;
    for (const fill of list) {
      const delta = fill.side === "buy" ? fill.size : -fill.size;
      if (!lot || flat(lot.pos, lot.peak)) {
        lot = {
          side: delta > 0 ? "long" : "short",
          pos: delta,
          peak: Math.abs(delta),
          openedAt: fill.time,
          openQty: Math.abs(delta),
          openNotional: fill.price * Math.abs(delta),
          closeQty: 0,
          closeNotional: 0,
          fillIds: [fill.id],
          realized: fill.realizedPnl ?? 0,
          realizedKnown: fill.realizedPnl != null,
        };
        continue;
      }
      const same = Math.sign(lot.pos) === Math.sign(delta);
      if (same) {
        const qty = Math.abs(delta);
        lot.openNotional += fill.price * qty;
        lot.openQty += qty;
        lot.pos += delta;
        lot.peak = Math.max(lot.peak, Math.abs(lot.pos));
        lot.fillIds.push(fill.id);
        if (fill.realizedPnl != null) {
          lot.realized += fill.realizedPnl;
          lot.realizedKnown = true;
        }
        continue;
      }
      const closeQty = Math.min(Math.abs(lot.pos), Math.abs(delta));
      lot.closeQty += closeQty;
      lot.closeNotional += fill.price * closeQty;
      lot.fillIds.push(fill.id);
      if (fill.realizedPnl != null) {
        lot.realized += fill.realizedPnl;
        lot.realizedKnown = true;
      }
      const nextPos: number = lot.pos + delta;
      const peak = Math.max(lot.peak, Math.abs(delta));
      if (!(flat(nextPos, peak) || Math.sign(nextPos) !== Math.sign(lot.pos))) {
        lot.pos = nextPos;
        continue;
      }
      finish(lot, symbol, fill.time, ledger, used, since, out);
      if (flat(nextPos, peak)) {
        lot = null;
        continue;
      }
      const remain = Math.abs(nextPos);
      lot = {
        side: nextPos > 0 ? "long" : "short",
        pos: nextPos,
        peak: remain,
        openedAt: fill.time,
        openQty: remain,
        openNotional: fill.price * remain,
        closeQty: 0,
        closeNotional: 0,
        fillIds: [fill.id],
        realized: 0,
        realizedKnown: false,
      };
    }
  }
  return out.sort((a, b) => b.closedAt - a.closedAt || a.coin.localeCompare(b.coin) || a.side.localeCompare(b.side));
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
  return { trades: recentCloses(history.fills, history.ledger), lastFillAt: latestFillAt(history.fills) };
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
