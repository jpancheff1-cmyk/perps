import { closesSincePanelStart } from "./closed-window";
import type { AccountPayload, RecentClose } from "./types";

export type TodayExtreme = { coin: string; pnl: number };

export type TodaySummary = {
  /** Sum of today's closed live trips: Kraken account-log cash, so after fees and funding. Null when nothing closed yet. */
  net: number | null;
  closed: number;
  wins: number | null;
  losses: number | null;
  /** 0–100. Breakeven trades count in the denominator. */
  winRate: number | null;
  best: TodayExtreme | null;
  worst: TodayExtreme | null;
  /** Open live positions and their unrealized P&L. Null when the Kraken account is not connected. */
  open: number | null;
  unrealized: number | null;
  /** te- entries today (box rule: ledger + pending + Kraken entry fills) out of the daily cap. Null when the box has not posted it. */
  entries: number | null;
  entriesCap: number | null;
};

/**
 * SINCE 3 DEC strip numbers. Closed-trade stats use the same live Kraken rows as the Closed trades panel
 * (flat-to-flat trips from Kraken fills and the account log), from 00:00 Sofia on 3 Dec 2026 onward.
 * Entries today stay the box's daily count (the cap is per Sofia day). Open positions are the current book.
 */
export function todaySummary(input: {
  closes: readonly RecentClose[];
  account: Pick<AccountPayload, "connected" | "positions" | "unrealizedPnl"> | null;
  entries: number | null;
  entriesCap: number | null;
  now?: number;
}): TodaySummary {
  const today = closesSincePanelStart(input.closes).filter((trade) => Number.isFinite(trade.pnlUsd));
  const wins = today.filter((trade) => trade.pnlUsd > 0);
  const losses = today.filter((trade) => trade.pnlUsd < 0);
  const ordered = today.slice().sort((a, b) => b.pnlUsd - a.pnlUsd);
  const extreme = (trade: RecentClose | undefined): TodayExtreme | null => (trade ? { coin: trade.coin, pnl: trade.pnlUsd } : null);
  const account = input.account && input.account.connected ? input.account : null;
  const open = account ? account.positions.filter((position) => position.size).length : null;
  return {
    net: today.length ? today.reduce((sum, trade) => sum + trade.pnlUsd, 0) : null,
    closed: today.length,
    wins: today.length ? wins.length : null,
    losses: today.length ? losses.length : null,
    winRate: today.length ? (wins.length / today.length) * 100 : null,
    best: extreme(ordered[0]),
    worst: extreme(ordered[ordered.length - 1]),
    open,
    unrealized: account ? account.unrealizedPnl : null,
    entries: input.entries,
    entriesCap: input.entriesCap,
  };
}
