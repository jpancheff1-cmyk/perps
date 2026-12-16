import { periodMs, type Period } from "@/lib/apex-live";
import { PANEL_CLOSES_SINCE_MS } from "@/lib/closed-window";
import type { FillInput, LedgerInput } from "@/lib/performance";
import { startOfSofiaDay } from "@/lib/time";

/** One real Kraken futures fill. Notional is abs(size * price). Fee is the positive amount paid on that fill. */
export type VolumeFill = {
  id: string;
  time: number;
  notional: number;
  feePaid: number;
};

function paid(fee: number | null | undefined) {
  return fee != null && Number.isFinite(fee) && fee > 0 ? fee : 0;
}

/**
 * USD notional of real futures fills. Opening and closing fills both count.
 * Paper ids are left out. Fees come from the account-log row whose execution id is the fill.
 * The match ignores case. A missing row stays 0 until the caller supplies an estimate.
 */
export function volumeFills(fills: readonly FillInput[], ledger: readonly LedgerInput[] = []): VolumeFill[] {
  const fees = ledgerFees(ledger);
  const out: VolumeFill[] = [];
  for (const fill of fills) {
    if (fill.id.startsWith("paper-")) continue;
    if (!(fill.size > 0) || !(fill.price > 0) || !Number.isFinite(fill.time)) continue;
    if (fill.side !== "buy" && fill.side !== "sell") continue;
    out.push({
      id: fill.id,
      time: fill.time,
      notional: Math.abs(fill.size * fill.price),
      feePaid: fees.get(fill.id.toLowerCase()) ?? 0,
    });
  }
  return out.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
}

/**
 * When the account log failed, keep a positive fee from the last successful read.
 * A fill with no remembered fee uses `estimated` (maker 0.02%, taker 0.05%) so the card is not zero.
 * Notional is copied through unchanged. A log that was read is left as the account-log fee, including 0.
 */
export function retainKnownFees(
  fills: readonly VolumeFill[],
  logFailed: boolean,
  remembered: Readonly<Record<string, number>> | null,
  estimated: Readonly<Record<string, number>> | null = null,
): VolumeFill[] {
  if (!logFailed) return fills.map((fill) => ({ ...fill }));
  return fills.map((fill) => {
    const known = remembered?.[fill.id];
    const estimate = estimated?.[fill.id];
    const feePaid =
      fill.feePaid > 0
        ? fill.feePaid
        : known != null && Number.isFinite(known) && known > 0
          ? known
          : estimate != null && Number.isFinite(estimate)
            ? estimate
            : known != null && Number.isFinite(known)
              ? known
              : fill.feePaid;
    return { ...fill, notional: fill.notional, feePaid };
  });
}

function ledgerFees(ledger: readonly LedgerInput[]) {
  const fees = new Map<string, number>();
  for (const row of ledger) {
    if (row.kind !== "trade" || !row.execution) continue;
    const key = row.execution.trim().toLowerCase();
    fees.set(key, (fees.get(key) ?? 0) + paid(row.fee) + paid(row.liquidationFee));
  }
  return fees;
}

/**
 * Fees for the Trading Volume card.
 * A matched account-log row wins, including a real 0. A positive fee remembered from an earlier
 * match is next. Anything still unknown uses `estimate` (maker 0.02%, taker 0.05%), so a missed
 * or truncated log cannot leave the card at zero. Notional stays abs(size * price).
 */
export function volumeFeesForCard(
  fills: readonly FillInput[],
  ledger: readonly LedgerInput[],
  remembered: Readonly<Record<string, number>> | null,
  estimate: (fill: FillInput) => number,
): VolumeFill[] {
  const actual = ledgerFees(ledger);
  const priced = volumeFills(fills, ledger);
  const byId = new Map(fills.map((fill) => [fill.id, fill]));
  return priced.map((row) => {
    if (actual.has(row.id.toLowerCase())) return { ...row, notional: row.notional };
    const known = remembered?.[row.id];
    if (known != null && Number.isFinite(known) && known > 0) return { ...row, notional: row.notional, feePaid: known };
    const source = byId.get(row.id);
    return source ? { ...row, notional: row.notional, feePaid: estimate(source) } : { ...row };
  });
}

/** Actual account-log fee per fill id. Fills with no matching execution are left out, so a 0 here is a real zero. */
export function matchedFeeRecord(fills: readonly FillInput[], ledger: readonly LedgerInput[]): Record<string, number> {
  const actual = ledgerFees(ledger);
  const fees: Record<string, number> = {};
  for (const fill of fills) {
    const amount = actual.get(fill.id.toLowerCase());
    if (amount == null) continue;
    fees[fill.id] = amount;
  }
  return fees;
}

export type VolumeWindow = {
  volume: number;
  fees: number;
  changePct: number | null;
  cumulative: number[];
};

/**
 * Count fills in the selected period. Nothing before 3 Dec 2026 00:00 Sofia is included.
 * A shorter dropdown starts later. The percent uses the previous period only when that
 * whole window is also inside the desk history.
 */
export function volumeInPeriod(fills: readonly VolumeFill[], now: number, period: Period, historyStart = PANEL_CLOSES_SINCE_MS): VolumeWindow {
  const span = periodMs(period);
  const periodStart = now - span;
  const start = Math.max(historyStart, periodStart);
  const current = fills.filter((fill) => fill.time >= start && fill.time <= now);
  const previousStart = periodStart - span;
  const previousCovered = previousStart >= historyStart;
  const previous = previousCovered ? fills.filter((fill) => fill.time >= previousStart && fill.time < periodStart) : [];
  const volume = current.reduce((sum, fill) => sum + fill.notional, 0);
  const fees = current.reduce((sum, fill) => sum + fill.feePaid, 0);
  const previousVolume = previous.reduce((sum, fill) => sum + fill.notional, 0);
  let running = 0;
  return {
    volume,
    fees,
    changePct: previousCovered && previousVolume !== 0 ? ((volume - previousVolume) / Math.abs(previousVolume)) * 100 : null,
    cumulative: current.map((fill) => (running += fill.notional)),
  };
}

/** Notional since 00:00 Europe/Sofia. Same day boundary as Total PnL's Today line. Fills are already real futures notionals, paper excluded. */
export function volumeToday(fills: readonly VolumeFill[], now: number): number {
  const day = startOfSofiaDay(new Date(now));
  return fills.reduce((sum, fill) => (fill.time >= day && fill.time <= now ? sum + fill.notional : sum), 0);
}
