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

