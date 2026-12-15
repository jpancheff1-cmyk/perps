import snapshotFile from "@/lib/apex-closed-trades-snapshot.json";
import type { ApexCloseRow } from "@/lib/apex-closes";

type SnapshotTrade = {
  coin: string;
  side: "long" | "short";
  strategy: string | null;
  entry: number;
  exit: number;
  pnlUsd: number;
  closedAtSofia: string;
  estimate: boolean;
};

const snapshotTrades = (snapshotFile as { trades: SnapshotTrade[] }).trades;

/** 15 Dec 2026 is EET (UTC+2). The snapshot stamps are Sofia wall time from that month. */
function sofiaStampMs(stamp: string): number | null {
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(stamp.trim());
  if (!match) return null;
  const parsed = Date.parse(`${match[1]}T${match[2]}:00+02:00`);
  return Number.isFinite(parsed) ? parsed : null;
}

/** The 15 Dec 2026 19:11 Sofia copy of Mission Control recentCloses. Not paper, and not a sample row. */
export function snapshotClosedTrades(): ApexCloseRow[] {
  const rows: ApexCloseRow[] = [];
  for (const trade of snapshotTrades) {
    const closedAt = sofiaStampMs(trade.closedAtSofia);
    if (closedAt == null) continue;
    rows.push({
      coin: trade.coin,
      side: trade.side,
      entry: trade.entry,
      exit: trade.exit,
      pnlUsd: trade.pnlUsd,
      closedAt,
      closedLabel: trade.closedAtSofia,
      estimate: trade.estimate,
      strategy: trade.strategy,
    });
  }
  return rows.sort((a, b) => b.closedAt - a.closedAt || a.coin.localeCompare(b.coin));
}
