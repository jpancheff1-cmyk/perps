import { periodMs, type Period } from "@/lib/apex-live";
import { PANEL_CLOSES_SINCE_MS } from "@/lib/closed-window";
import type { FillInput, LedgerInput } from "@/lib/performance";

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
 */
export function volumeFills(fills: readonly FillInput[], ledger: readonly LedgerInput[] = []): VolumeFill[] {
  const fees = new Map<string, number>();
  for (const row of ledger) {
    if (row.kind !== "trade" || !row.execution) continue;
    const key = row.execution.trim();
    fees.set(key, (fees.get(key) ?? 0) + paid(row.fee) + paid(row.liquidationFee));
  }
  const out: VolumeFill[] = [];
  for (const fill of fills) {
    if (fill.id.startsWith("paper-")) continue;
    if (!(fill.size > 0) || !(fill.price > 0) || !Number.isFinite(fill.time)) continue;
    if (fill.side !== "buy" && fill.side !== "sell") continue;
    out.push({
      id: fill.id,
      time: fill.time,
      notional: Math.abs(fill.size * fill.price),
      feePaid: fees.get(fill.id) ?? 0,
    });
  }
  return out.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
}

/**
 * When the account log failed, put back the last fees we actually read for these fill ids.
 * Notional is copied through unchanged. Fills with no remembered fee stay at the value they have.
 */
export function retainKnownFees(fills: readonly VolumeFill[], logFailed: boolean, remembered: Readonly<Record<string, number>> | null): VolumeFill[] {
  if (!logFailed || !remembered) return fills.map((fill) => ({ ...fill }));
  return fills.map((fill) => {
    const known = remembered[fill.id];
    return {
      ...fill,
      notional: fill.notional,
      feePaid: known != null && Number.isFinite(known) ? known : fill.feePaid,
    };
  });
}

/** Fee paid per fill id from a successful account-log match. Not written when the log failed. */
export function rememberedFees(fills: readonly VolumeFill[]): Record<string, number> {
  const fees: Record<string, number> = {};
  for (const fill of fills) fees[fill.id] = fill.feePaid;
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
