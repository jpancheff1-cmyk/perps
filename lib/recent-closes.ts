import { fetchKrakenHistory } from "./kraken-history";
import { buildRoundTrips, type FillInput, type LedgerInput } from "./performance";
import type { RecentClose } from "./types";
import { coinFromPerp } from "./universe";

export type { RecentClose };

const CACHE_MS = 60_000;
const LIMIT = 10;

export type RecentBook = { trades: RecentClose[]; lastFillAt: number | null };

let cache: { at: number; book: RecentBook } | null = null;
let inflight: Promise<RecentBook> | null = null;

export function resetRecentClosesForTests() {
  cache = null;
  inflight = null;
}

/** Last closed round trips from fills. Rows without an entry and exit price are left out. */
export function recentCloses(fills: FillInput[], ledger: LedgerInput[] = [], limit = LIMIT): RecentClose[] {
  const built = buildRoundTrips(fills, ledger);
  return built.trades
    .filter((trade): trade is typeof trade & { entry: number; exit: number } => trade.entry != null && trade.exit != null && Number.isFinite(trade.entry) && Number.isFinite(trade.exit))
    .sort((a, b) => b.closedAt - a.closedAt || b.openedAt - a.openedAt || a.symbol.localeCompare(b.symbol))
    .slice(0, limit)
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

async function readBook(): Promise<RecentBook> {
  const history = await fetchKrakenHistory();
  if (!history.ok) return { trades: [], lastFillAt: null };
  return { trades: recentCloses(history.fills, history.ledger), lastFillAt: latestFillAt(history.fills) };
}

/** Read-only. A missing key or a failed history read is an empty book, not a made-up trade. */
export async function loadRecentCloses(now = Date.now()): Promise<RecentBook> {
  if (cache && now >= cache.at && now - cache.at < CACHE_MS) return cache.book;
  if (inflight) return inflight;
  inflight = readBook()
    .then((book) => {
      cache = { at: Date.now(), book };
      return book;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
