import { closesSincePanelStart } from "./closed-window";
import { STRATEGIES, type StrategyStat } from "./strategy-board";
import type { RecentClose } from "./types";

export type LiveStrategyStats = {
  trades: number;
  wins: number;
  losses: number;
  /** 0–1 fraction, or null when there are no closed trades. */
  winRate: number | null;
  pnlAll: number;
};

function emptyStats(): LiveStrategyStats {
  return { trades: 0, wins: 0, losses: 0, winRate: null, pnlAll: 0 };
}

/**
 * Live Kraken closed-trade counts, win rate and P&L all, per strategy, in the
 * same window as the Closed trades panel (since 3 Dec 2026 00:00 Sofia).
 * Manual / untagged trips are not assigned to a strategy.
 */
export function liveStrategyStats(closes: readonly RecentClose[]): Record<string, LiveStrategyStats> {
  const by: Record<string, LiveStrategyStats> = Object.fromEntries(STRATEGIES.map((strategy) => [strategy.id, emptyStats()]));
  for (const trip of closesSincePanelStart(closes)) {
    if (!trip.strategy || !by[trip.strategy]) continue;
    const row = by[trip.strategy];
    row.trades += 1;
    row.pnlAll += trip.pnlUsd;
    if (trip.pnlUsd > 0) row.wins += 1;
    else if (trip.pnlUsd < 0) row.losses += 1;
  }
  for (const row of Object.values(by)) {
    row.winRate = row.trades > 0 ? row.wins / row.trades : null;
  }
  return by;
}

/** Overlay TRADES, WIN % and P&L ALL from the live close window. OPEN, TODAY, P&L TODAY and LAST SIGNAL stay as posted. */
export function applyLiveCloseStats(rows: readonly StrategyStat[], closes: readonly RecentClose[]): StrategyStat[] {
  const by = liveStrategyStats(closes);
  return rows.map((row) => {
    const stats = by[row.id] ?? emptyStats();
    return { ...row, trades: stats.trades, winRate: stats.winRate, pnlAll: stats.pnlAll };
  });
}
