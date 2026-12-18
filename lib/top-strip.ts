/** Pure helpers for the top status strip (18 Dec 2026). */

export type RiskRow = { side: string; size: number | null; mark: number | null; stop: number | null; trail: number | null };

/**
 * Money lost if every open position hit its stop from the current mark, as % of equity, per side.
 * A stop already past the mark in the position's favour (locked profit) counts as 0 risk.
 * Positions with no stop and no trailing stop are counted in noStop and add nothing (their risk is open-ended).
 */
export function riskAtStop(rows: RiskRow[], equity: number | null | undefined) {
  let long = 0;
  let short = 0;
  let noStop = 0;
  for (const row of rows) {
    if (row.size == null || row.mark == null || !Number.isFinite(row.size) || !Number.isFinite(row.mark) || row.size === 0) continue;
    const stop = row.stop ?? row.trail;
    if (stop == null || !Number.isFinite(stop)) {
      noStop += 1;
      continue;
    }
    const size = Math.abs(row.size);
    if (row.side === "short") short += size * Math.max(0, stop - row.mark);
    else long += size * Math.max(0, row.mark - stop);
  }
  const ok = equity != null && Number.isFinite(equity) && equity > 0;
  return {
    longPct: ok ? (long / (equity as number)) * 100 : null,
    shortPct: ok ? (short / (equity as number)) * 100 : null,
    longUsd: long,
    shortUsd: short,
    noStop,
  };
}

/** Milliseconds until the next UTC-anchored close of an n-hour bar (1h closes on the hour, 4h at 00/04/08/12/16/20 UTC). */
export function msToNextClose(now: number, hours: number) {
  const period = hours * 3_600_000;
  const next = Math.floor(now / period) * period + period;
  return next - now;
}

/** 61 s -> "1:01", 3 h 2 m 5 s -> "3:02:05". */
export function formatCountdown(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}
