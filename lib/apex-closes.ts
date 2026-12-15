import snapshotFile from "@/lib/apex-closed-trades-snapshot.json";
import { formatSofiaStamp } from "@/lib/time";
import type { RecentClose } from "@/lib/types";

/** One row of the desk closed-trades list, newest close first. */
export type ApexCloseRow = {
  coin: string;
  side: "long" | "short";
  entry: number;
  exit: number;
  pnlUsd: number;
  closedLabel: string;
  estimate: boolean;
};

type SnapshotTrade = {
  coin: string;
  side: "long" | "short";
  entry: number;
  exit: number;
  pnlUsd: number;
  closedAtSofia: string;
  estimate: boolean;
};

const snapshotTrades = (snapshotFile as { trades: SnapshotTrade[] }).trades;

/** The 15 Dec 2026 19:11 Sofia copy of Mission Control recentCloses. Not paper, not invented. */
export function snapshotClosedTrades(): ApexCloseRow[] {
  return snapshotTrades
    .slice()
    .sort((a, b) => b.closedAtSofia.localeCompare(a.closedAtSofia))
    .map((trade) => ({
      coin: trade.coin,
      side: trade.side,
      entry: trade.entry,
      exit: trade.exit,
      pnlUsd: trade.pnlUsd,
      closedLabel: trade.closedAtSofia,
      estimate: trade.estimate,
    }));
}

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
      closedLabel: formatSofiaStamp(trade.closedAt),
      estimate: trade.estimate,
    }));
}
