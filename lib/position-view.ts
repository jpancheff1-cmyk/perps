import { formatPrice } from "./format";

/** Notional value of a futures position in USD: |size| x mark (PF_ contracts are 1 coin each). */
export function positionValue(size: number | null | undefined, mark: number | null | undefined): number | null {
  if (size == null || mark == null || !Number.isFinite(size) || !Number.isFinite(mark)) return null;
  return Math.abs(size) * mark;
}

/** "$1,234.56" with no +/- sign, for value and margin. */
export function formatUsdAmount(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Signed size the way Kraken shows it: positive for a long, negative for a short. */
export function signedSize(side: string, size: number | null | undefined): number | null {
  if (size == null || !Number.isFinite(size)) return null;
  return side === "short" ? -Math.abs(size) : Math.abs(size);
}

/** TP / SL cell: take-profit over stop-loss; a trailing stop counts as the stop. */
export function tpSlParts(target: number | null | undefined, stop: number | null | undefined, trail: number | null | undefined) {
  const sl = stop ?? trail ?? null;
  return {
    tp: target == null ? "—" : formatPrice(target),
    sl: sl == null ? "—" : formatPrice(sl),
    trailing: stop == null && trail != null,
  };
}

export type LiqInput = { id: string; side: string; size: number | null; mark: number | null };

/**
 * Estimated liquidation price per position on a cross-margin (multi-collateral) account, for positions where Kraken
 * sends none (its REST positions carry no per-position liquidation price). Assumes only that coin moves: the account
 * is liquidated when equity (portfolio value, incl. unrealized P&L) falls to the maintenance margin. The account's
 * maintenance margin is split across positions by notional, so each position's maintenance rate is r = MM / total notional.
 *   long  (size s):  L = mark - (equity - MM) / (s * (1 - r))     -> null when L <= 0 (cannot be liquidated by this coin alone)
 *   short (size s):  L = mark + (equity - MM) / (s * (1 + r))
 * Returns id -> price | null ("none") ; ids are left out when the inputs are missing.
 */
export function estimateLiquidations(rows: LiqInput[], equity: number | null | undefined, maintenanceMargin: number | null | undefined) {
  const out = new Map<string, number | null>();
  if (equity == null || maintenanceMargin == null || !Number.isFinite(equity) || !Number.isFinite(maintenanceMargin)) return out;
  const usable = rows.filter((row) => row.size != null && row.mark != null && Number.isFinite(row.size) && Number.isFinite(row.mark) && row.size !== 0 && (row.mark as number) > 0);
  const notional = usable.reduce((sum, row) => sum + Math.abs(row.size as number) * (row.mark as number), 0);
  if (notional <= 0) return out;
  const rate = maintenanceMargin / notional;
  if (!(rate >= 0 && rate < 1)) return out;
  const buffer = equity - maintenanceMargin;
  for (const row of usable) {
    const size = Math.abs(row.size as number);
    const mark = row.mark as number;
    if (buffer <= 0) {
      out.set(row.id, mark);
      continue;
    }
    const price = row.side === "short" ? mark + buffer / (size * (1 + rate)) : mark - buffer / (size * (1 - rate));
    out.set(row.id, Number.isFinite(price) && price > 0 ? price : null);
  }
  return out;
}
