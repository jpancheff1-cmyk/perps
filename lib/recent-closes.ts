import { fetchKrakenHistory } from "./kraken-history";
import { buildRoundTrips, type FillInput, type LedgerInput } from "./performance";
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

/** Every closed round trip on or after `since`, newest first. Rows without an entry and exit price are left out. */
export function recentCloses(fills: FillInput[], ledger: LedgerInput[] = [], since = CLOSES_SINCE_MS): RecentClose[] {
  const built = buildRoundTrips(fills, ledger);
  return built.trades
    .filter((trade): trade is typeof trade & { entry: number; exit: number } => trade.entry != null && trade.exit != null && Number.isFinite(trade.entry) && Number.isFinite(trade.exit) && trade.closedAt >= since)
    .sort((a, b) => b.closedAt - a.closedAt || b.openedAt - a.openedAt || a.symbol.localeCompare(b.symbol))
    .map((trade) => ({
      coin: coinFromPerp(trade.symbol),
      side: trade.side,
      entry: trade.entry,
      exit: trade.exit,
      pnlUsd: trade.pnlUsd,
      closedAt: trade.closedAt,
    }));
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
