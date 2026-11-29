import { fetchKrakenHistory } from "./kraken-history";
import { buildRoundTrips, type FillInput, type LedgerInput } from "./performance";
import type { RecentClose } from "./types";
import { coinFromPerp } from "./universe";

export type { RecentClose };

const CACHE_MS = 60_000;
const LIMIT = 10;

let cache: { at: number; trades: RecentClose[] } | null = null;
let inflight: Promise<RecentClose[]> | null = null;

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

async function readCloses(): Promise<RecentClose[]> {
  const history = await fetchKrakenHistory();
  if (!history.ok) return [];
  return recentCloses(history.fills, history.ledger);
}

/** Read-only. A missing key or a failed history read is an empty list, not a made-up trade. */
export async function loadRecentCloses(now = Date.now()): Promise<RecentClose[]> {
  if (cache && now >= cache.at && now - cache.at < CACHE_MS) return cache.trades;
  if (inflight) return inflight;
  inflight = readCloses()
    .then((trades) => {
      cache = { at: Date.now(), trades };
      return trades;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
