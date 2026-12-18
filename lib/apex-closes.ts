import { formatSofiaStamp } from "@/lib/time";
import type { RecentClose } from "@/lib/types";

/** One row of the desk closed-trades list, newest close first. */
export type ApexCloseRow = {
  coin: string;
  side: "long" | "short";
  entry: number;
  exit: number;
  pnlUsd: number;
  closedAt: number;
  closedLabel: string;
  estimate: boolean;
  /** Live desk strategy from the te- client id. Null means the entry was not a tagged bot trade. */
  strategy: string | null;
  /** When the round trip opened (Kraken fills). Absent on the 15 Dec snapshot rows. Feeds the Active Positions sparkline. */
  openedAt?: number | null;
};

export function liveClosedTrades(trades: RecentClose[]): ApexCloseRow[] {
  return trades
    .slice()
    .sort((a, b) => b.closedAt - a.closedAt)
    .map((trade) => ({
      coin: trade.coin,
      side: trade.side,
      entry: trade.entry,
      exit: trade.exit,
      pnlUsd: trade.pnlUsd,
      closedAt: trade.closedAt,
      closedLabel: formatSofiaStamp(trade.closedAt),
      estimate: trade.estimate,
      strategy: trade.strategy,
      openedAt: Number.isFinite(trade.openedAt) ? trade.openedAt : null,
    }));
}
