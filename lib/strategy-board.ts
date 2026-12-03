/** Live strategies the desk is asked to show. Stats stay null until a real tag exists. */
export const STRATEGIES = [
  { id: "trend", name: "trend (4h)" },
  { id: "bb_fade", name: "bb_fade" },
  { id: "btc_catchup", name: "btc_catchup" },
  { id: "trend_8h", name: "trend_8h" },
  { id: "trend_off1", name: "trend_off1" },
  { id: "trend_off2", name: "trend_off2" },
  { id: "trend_off3", name: "trend_off3" },
] as const;

export type StrategyStat = {
  id: string;
  name: string;
  open: number | null;
  closedToday: number | null;
  winRate: number | null;
  pnlToday: number | null;
  pnlAll: number | null;
  lastSignal: number | null;
};

/**
 * Positions, Kraken closes, and the signal feed have no strategy tag.
 * Every figure stays null so the panel shows an em dash instead of a guessed number.
 */
export function strategyBoard(): StrategyStat[] {
  return STRATEGIES.map((strategy) => ({
    id: strategy.id,
    name: strategy.name,
    open: null,
    closedToday: null,
    winRate: null,
    pnlToday: null,
    pnlAll: null,
    lastSignal: null,
  }));
}
