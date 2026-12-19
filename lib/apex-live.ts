import { PANEL_CLOSES_SINCE_MS } from "@/lib/closed-window";
import { formatPct, formatUsd } from "@/lib/format";
import { startOfSofiaDay } from "@/lib/time";
import type { StrategyStat } from "@/lib/strategy-board";
import type { AccountPayload, EarnPayload, EquityPoint, SpotPayload } from "@/lib/types";

/**
 * Figures for the /apex preview. Every number comes from the desk's closed-trade
 * book, equity series, or account snapshot. Missing reads stay null.
 */

export const PERIODS = ["24 hours", "7 days", "30 days", "90 days"] as const;
export type Period = (typeof PERIODS)[number];

const PERIOD_MS: Record<Period, number> = {
  "24 hours": 24 * 60 * 60 * 1000,
  "7 days": 7 * 24 * 60 * 60 * 1000,
  "30 days": 30 * 24 * 60 * 60 * 1000,
  "90 days": 90 * 24 * 60 * 60 * 1000,
};

export function periodMs(period: Period) {
  return PERIOD_MS[period];
}

export type BookTrade = {
  closedAt: number;
  pnlUsd: number;
  strategy: string | null;
};

/** A posted board has numbers for open, today, P&L today, or last signal. Nulls are an empty template, not zeros. */
export function strategyBoardPosted(rows: readonly StrategyStat[] | null | undefined): boolean {
  return Boolean(rows?.some((row) => row.open != null || row.closedToday != null || row.pnlToday != null || row.lastSignal != null));
}

/**
 * Posted board rows keep open, closedToday, pnlToday, and lastSignal.
 * TRADES, WIN, and P&L ALL still come from the close window via applyLiveCloseStats before this.
 * Without a posted board, TODAY and P&L TODAY fall back to the Sofia-day book, and OPEN falls back to positions.
 */
export function strategyPanelRows(
  posted: readonly StrategyStat[] | null,
  closeStats: readonly StrategyStat[],
  closes: readonly BookTrade[],
  now: number,
  openByStrategy: ReadonlyMap<string, number> | null,
): StrategyStat[] {
  if (strategyBoardPosted(posted)) return closeStats.map((row) => ({ ...row }));
  return withSofiaDayStats(closeStats, closes, now, openByStrategy);
}

/**
 * TODAY and P&L TODAY from the closed-trade book for the current Sofia day.
 * OPEN is replaced only when the live position book was read. LAST SIGNAL stays whatever the posted board sent.
 */
export function withSofiaDayStats(
  rows: readonly StrategyStat[],
  closes: readonly BookTrade[],
  now: number,
  openByStrategy: ReadonlyMap<string, number> | null,
): StrategyStat[] {
  const day = startOfSofiaDay(new Date(now));
  const today = new Map<string, { count: number; pnl: number }>();
  for (const trade of closes) {
    if (!trade.strategy || trade.closedAt < day || trade.closedAt > now) continue;
    const row = today.get(trade.strategy) ?? { count: 0, pnl: 0 };
    row.count += 1;
    row.pnl += trade.pnlUsd;
    today.set(trade.strategy, row);
  }
  return rows.map((row) => {
    const stats = today.get(row.id) ?? { count: 0, pnl: 0 };
    return {
      ...row,
      closedToday: stats.count,
      pnlToday: stats.pnl,
      open: openByStrategy == null ? row.open : (openByStrategy.get(row.id) ?? 0),
    };
  });
}

/** Desk rows already drop te-man- trades. Entries with no te- strategy id stay out of these figures. */
export function countedTrades<T extends BookTrade>(trades: readonly T[]): T[] {
  return trades.filter((trade) => trade.strategy != null && trade.strategy.trim() !== "" && Number.isFinite(trade.pnlUsd) && Number.isFinite(trade.closedAt));
}

/** A previous net smaller than this is shown as dollars. A percent of a few dollars is not a return. */
const SMALL_PREVIOUS_NET_USD = 5;

export type CloseCompare =
  | { kind: "percent"; changePct: number }
  | { kind: "dollars"; deltaUsd: number }
  | { kind: "before-book"; sinceLabel: string }
  | { kind: "unavailable" };

export type CloseWindow = {
  net: number | null;
  wins: number | null;
  losses: number | null;
  /** Wins divided by every close in the window, including breakeven. 0–100. */
  winRate: number | null;
  count: number;
  /**
   * Percent change versus the previous window. Null when that window starts before the book,
   * has no trades, or the dollar difference is the comparison that should be shown.
   */
  changePct: number | null;
  /** Dollar difference versus the previous window when a percent would mislead. Null otherwise. */
  changeUsd: number | null;
  compare: CloseCompare;
  /** The selected window starts before the book, so the net is only the live book, not a full 30 or 90 days. */
  partialWindow: boolean;
  /** "Live since 3 Dec" when partialWindow, otherwise null. */
  windowLabel: string | null;
  /** Win rate minus the previous window's win rate, in percentage points. Null when that window starts before the book. */
  winRateDelta: number | null;
  /** Sum of closes since 00:00 Sofia, using each trip's net (log cash, or price minus the estimated fee). */
  today: number | null;
  cumulative: number[];
  winRateSeries: number[];
};

function sofiaDayMonth(ms: number) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Sofia", day: "numeric", month: "short" }).format(new Date(ms));
}

export function closeWindow(trades: readonly BookTrade[], now: number, period: Period, bookStart = PANEL_CLOSES_SINCE_MS): CloseWindow {
  const span = PERIOD_MS[period];
  const start = now - span;
  const previousStart = start - span;
  const previousCovered = previousStart >= bookStart;
  const partialWindow = start < bookStart;
  const sinceLabel = sofiaDayMonth(bookStart);
  const current = trades
    .filter((trade) => trade.closedAt >= start && trade.closedAt <= now)
    .slice()
    .sort((a, b) => a.closedAt - b.closedAt);
  const previous = previousCovered ? trades.filter((trade) => trade.closedAt >= previousStart && trade.closedAt < start) : [];
  const rate = (rows: readonly BookTrade[]) => (rows.length ? (rows.filter((trade) => trade.pnlUsd > 0).length / rows.length) * 100 : null);
  const sum = (rows: readonly BookTrade[]) => rows.reduce((total, trade) => total + trade.pnlUsd, 0);
  const net = current.length ? sum(current) : null;
  const prevNet = previous.length ? sum(previous) : null;
  const winRate = rate(current);
  const prevRate = rate(previous);
  const day = startOfSofiaDay(new Date(now));
  const todayRows = trades.filter((trade) => trade.closedAt >= day && trade.closedAt <= now);
  let changePct: number | null = null;
  let changeUsd: number | null = null;
  let compare: CloseCompare;
  if (!previousCovered) {
    compare = { kind: "before-book", sinceLabel };
  } else if (net == null || prevNet == null) {
    compare = { kind: "unavailable" };
  } else {
    const pct = ((net - prevNet) / Math.abs(prevNet)) * 100;
    if (Math.abs(prevNet) < SMALL_PREVIOUS_NET_USD || Math.sign(net) !== Math.sign(prevNet) || Math.abs(pct) > 100) {
      changeUsd = net - prevNet;
      compare = { kind: "dollars", deltaUsd: changeUsd };
    } else {
      changePct = pct;
      compare = { kind: "percent", changePct };
    }
  }
  let running = 0;
  let wins = 0;
  return {
    net,
    wins: current.length ? current.filter((trade) => trade.pnlUsd > 0).length : null,
    losses: current.length ? current.filter((trade) => trade.pnlUsd < 0).length : null,
    winRate,
    count: current.length,
    changePct,
    changeUsd,
    compare,
    partialWindow,
    windowLabel: partialWindow ? `Live since ${sinceLabel}` : null,
    winRateDelta: previousCovered && winRate != null && prevRate != null ? winRate - prevRate : null,
    today: trades.length ? sum(todayRows) : null,
    cumulative: current.map((trade) => (running += trade.pnlUsd)),
    winRateSeries: current.map((trade, index) => {
      if (trade.pnlUsd > 0) wins += 1;
      return (wins / (index + 1)) * 100;
    }),
  };
}

/** The Total PnL comparison line. A previous window that starts before the book shows the counted trade total. */
export function pnlCompareText(period: Period, stats: CloseWindow): string {
  if (stats.compare.kind === "before-book") return winTradeTotalText(stats);
  if (stats.compare.kind === "dollars") return `${formatUsd(stats.compare.deltaUsd)} vs previous ${period}`;
  if (stats.compare.kind === "percent") return `${formatPct(stats.compare.changePct, 1)} vs previous ${period}`;
  return `vs previous ${period}: unavailable`;
}

/** Counted closes in the selected window, the same total the win rate divides by. One position from open until flat is one trade, including breakeven. */
export function winTradeTotalText(stats: CloseWindow): string {
  return stats.count === 1 ? "1 trade" : `${stats.count} trades`;
}

export function sparkPath(values: readonly number[]): string | null {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 100;
      const y = 4 + ((max - value) / span) * 28;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

export type BarRange = "This week" | "Last week" | "This month";

export type DayBar = { key: string; label: string; title: string; value: number };

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function shiftSofiaDays(dayStart: number, days: number) {
  const direction = days < 0 ? -1 : 1;
  let cursor = dayStart;
  for (let step = 0; step < Math.abs(days); step += 1) {
    // 28h forward from Sofia midnight is the next Sofia morning. 4h backward is the previous evening.
    const hop = direction > 0 ? 28 * 60 * 60 * 1000 : 4 * 60 * 60 * 1000;
    cursor = startOfSofiaDay(new Date(cursor + direction * hop));
  }
  return cursor;
}

function sofiaWeekdayIndex(ms: number) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Sofia", weekday: "short" }).format(new Date(ms));
  const index = WEEKDAYS.indexOf(name);
  return index < 0 ? 0 : index;
}

/** Realized P&L by Sofia day from the closed-trade book. Days with no close are zero, not a sample bar. */
export function realizedDays(trades: readonly BookTrade[], now: number, range: BarRange): DayBar[] {
  const today = startOfSofiaDay(new Date(now));
  let start = today;
  let days = 7;
  if (range === "This month") {
    const day = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Sofia", day: "numeric" }).format(new Date(now)));
    start = shiftSofiaDays(today, -(Math.max(day, 1) - 1));
    days = Math.max(day, 1);
  } else {
    const weekday = sofiaWeekdayIndex(today);
    const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
    const monday = shiftSofiaDays(today, mondayOffset);
    start = range === "Last week" ? shiftSofiaDays(monday, -7) : monday;
    days = 7;
  }
  const bars: DayBar[] = [];
  let cursor = start;
  for (let index = 0; index < days; index += 1) {
    const next = shiftSofiaDays(cursor, 1);
    const value = trades.filter((trade) => trade.closedAt >= cursor && trade.closedAt < next).reduce((total, trade) => total + trade.pnlUsd, 0);
    const stamp = new Date(cursor + 12 * 60 * 60 * 1000);
    bars.push({
      key: String(cursor),
      label: new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Sofia", weekday: "short" }).format(stamp),
      title: new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Sofia", weekday: "short", month: "short", day: "numeric" }).format(stamp),
      value,
    });
    cursor = next;
  }
  return bars;
}

export function equityInPeriod(points: readonly EquityPoint[], now: number, period: Period): EquityPoint[] {
  const start = now - PERIOD_MS[period];
  return points
    .filter((point) => Number.isFinite(point.ts) && Number.isFinite(point.equity) && point.ts >= start && point.ts <= now)
    .slice()
    .sort((a, b) => a.ts - b.ts || a.equity - b.equity);
}

export function sofiaDateLabel(now: number) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Sofia", weekday: "long", month: "short", day: "numeric" }).format(new Date(now));
}

/** Sofia calendar day as `YYYY-MM-DD`, the same form the box posts on `today.pnl_day`. */
export function sofiaDayKey(now: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Sofia",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(now));
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

/**
 * Futures equity change since 00:00 Sofia posted by the box.
 * When `pnlDay` is present it has to be today's Sofia date; a stale day is treated as missing.
 */
export function equityTodayPnl(
  today: { pnl?: number | null; pnlDay?: string | null } | null | undefined,
  now: number,
): number | null {
  const pnl = today?.pnl;
  if (typeof pnl !== "number" || !Number.isFinite(pnl)) return null;
  const day = today?.pnlDay?.trim();
  if (day && day !== sofiaDayKey(now)) return null;
  return pnl;
}

export type WalletRow = {
  name: string;
  amount: number | null;
  note: string | null;
  color: string;
  dot: string;
};

function walletNote(connected: boolean, reason: string | undefined, message: string | undefined) {
  if (connected) return null;
  if (reason === "not_configured") return "Unavailable";
  if (message && /permission|earn query/i.test(message)) return "Unavailable";
  return "Unavailable";
}

/**
 * Kraken's spot Balance also lists coins that sit in Earn, under a suffix: .S staked, .B bonded / yield-bearing,
 * .F auto-earn (flexible), .M opt-in rewards, .P parachain. Earn already counts them, so the Spot Wallet row leaves them
 * out whenever the Earn total is known (19 Dec 2026). Without an Earn total they stay in Spot, so nothing goes missing.
 */
export const EARN_IN_SPOT = /\.(S|B|F|M|P)$/i;

export function spotOutsideEarn(spot: SpotPayload | null, earnKnown: boolean): { amount: number | null; excluded: number } {
  if (!spot?.connected || spot.totalUsd == null) return { amount: null, excluded: 0 };
  if (!earnKnown) return { amount: spot.totalUsd, excluded: 0 };
  const excluded = (spot.assets ?? []).reduce((sum: number, row: { asset: string; usd: number | null }) => (EARN_IN_SPOT.test(row.asset) && row.usd != null ? sum + row.usd : sum), 0);
  return { amount: Math.max(0, spot.totalUsd - excluded), excluded };
}

/** Futures, spot, and Earn, plus available margin. These are the balances the desk already shows. */
export function walletRows(account: AccountPayload | null, spot: SpotPayload | null, earn: EarnPayload | null): WalletRow[] {
  const futuresKnown = account != null && account.portfolioValue != null && (account.connected || Boolean(account.staleAt));
  const availableKnown = account != null && account.connected && account.availableMargin != null;
  const earnKnown = Boolean(earn?.connected && earn.totalUsd != null);
  const spotOwn = spotOutsideEarn(spot, earnKnown);
  const rows: WalletRow[] = [
    {
      name: "Derivatives (Futures)",
      amount: futuresKnown ? account.portfolioValue : null,
      note: futuresKnown ? (account.staleAt ? "stale" : null) : "Unavailable",
      color: "linear-gradient(90deg,#6d78ee,#8d7cf6)",
      dot: "#7b86ee",
    },
    {
      name: "Spot Wallet",
      amount: spotOwn.amount,
      note: spotOwn.amount != null ? null : walletNote(Boolean(spot?.connected), spot?.reason, spot?.message),
      color: "#2eb6ff",
      dot: "#2eb6ff",
    },
    {
      name: "Earn (Staking)",
      amount: earn?.connected && earn.totalUsd != null ? earn.totalUsd : null,
      note: earn?.connected && earn.totalUsd != null ? null : walletNote(Boolean(earn?.connected), earn?.reason, earn?.message),
      color: "#2ee0a2",
      dot: "#2ee0a2",
    },
    {
      name: "Available margin",
      amount: availableKnown ? account.availableMargin : null,
      note: availableKnown ? null : "Unavailable",
      color: "#ff8a3c",
      dot: "#ff8a3c",
    },
  ];
  // 18 Dec 2026: the USDC wallet row is replaced by one Total balance row: everything the account holds, combined.
  // Futures portfolio value + the USDC cash wallet (a separate Kraken Futures account; a "flex" USDC balance is already
  // inside the futures value, so it is not added twice) + Spot + Earn. Available margin is part of futures and is not added.
  const usdcCash = account?.usdcSource === "cash" && account.usdcWallet != null && (account.connected || Boolean(account.staleAt)) ? account.usdcWallet : null;
  const parts: { amount: number | null; label: string }[] = [
    { amount: rows[0].amount, label: "Futures" },
    { amount: rows[1].amount, label: "Spot" },
    { amount: rows[2].amount, label: "Earn" },
  ];
  const known = parts.filter((part): part is { amount: number; label: string } => part.amount != null && Number.isFinite(part.amount));
  const missing = parts.filter((part) => part.amount == null).map((part) => part.label);
  const total = known.length ? known.reduce((sum, part) => sum + part.amount, 0) + (usdcCash ?? 0) : null;
  rows.push({
    name: "Total balance",
    amount: total,
    note: total == null ? "Unavailable" : missing.length ? `excl. ${missing.join(", ")}` : account?.staleAt ? "stale" : null,
    color: "linear-gradient(90deg,#f2f2f4,#c8c9ce)",
    dot: "#f2f2f4",
  });
  return rows;
}

/**
 * Open-position count over the chosen period, for the Active Positions sparkline (18 Dec 2026).
 * Rebuilt from trade times: a closed trade counts as open from openedAt until closedAt, an open position from its
 * openedAt (or the whole window when Kraken gave no open time) until now. The last point is the current count.
 * Trades opened and closed before bookStart are not in the book, so the series starts at bookStart at the earliest.
 */
export function openCountSeries(
  closes: readonly { openedAt?: number | null; closedAt: number | null }[],
  open: readonly { openedAt?: number | null }[],
  now: number,
  period: Period,
  bookStart = PANEL_CLOSES_SINCE_MS,
  points = 60,
): number[] {
  const start = Math.max(now - PERIOD_MS[period], bookStart);
  if (!(now > start) || points < 2) return [];
  const series: number[] = [];
  for (let i = 0; i < points; i += 1) {
    const t = start + ((now - start) * i) / (points - 1);
    let count = 0;
    for (const trade of closes) {
      if (trade.openedAt == null || trade.closedAt == null || !Number.isFinite(trade.openedAt) || !Number.isFinite(trade.closedAt)) continue;
      if (trade.openedAt <= t && t < trade.closedAt) count += 1;
    }
    for (const position of open) {
      if (position.openedAt == null || !Number.isFinite(position.openedAt) || position.openedAt <= t) count += 1;
    }
    series.push(count);
  }
  return series;
}
