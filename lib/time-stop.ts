import { baseCid } from "./manual-fills";
import type { BoxPosition } from "./strategy-board";

const SOFIA = "Europe/Sofia";

/** "8 Dec 16:00" in Europe/Sofia. The column header carries the timezone. A missing deadline stays a dash. */
export function formatTimeStop(ms: number | null, now = Date.now()): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  // Donchian 55 has no time stop. The box sends a placeholder about ten years out.
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() + 1);
  if (ms > cutoff.getTime()) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: SOFIA,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const hour = pick("hour") === "24" ? "00" : pick("hour");
  return `${pick("day")} ${pick("month")} ${hour}:${pick("minute")}`;
}

/**
 * The box time stop for one open position.
 * A Kraken order cid wins (te-tm-…-sl matches the entry cid). With no cid, a single
 * coin-and-side record is used. Two matches, or no record, stay unset.
 */
export function timeStopForPosition(
  position: { coin: string; side: string; cids?: readonly (string | null | undefined)[] },
  records: readonly BoxPosition[],
): number | null {
  const wanted = new Set(
    (position.cids ?? []).flatMap((cid) => {
      const text = cid?.trim();
      return text ? [baseCid(text)] : [];
    }),
  );
  if (wanted.size > 0) {
    for (const row of records) {
      if (row.timeStop == null) continue;
      if (wanted.has(baseCid(row.cid))) return row.timeStop;
    }
    return null;
  }
  const side = position.side.toLowerCase();
  const coin = position.coin.toUpperCase();
  const same = records.filter((row) => row.timeStop != null && row.coin?.toUpperCase() === coin && row.side?.toLowerCase() === side);
  return same.length === 1 ? same[0].timeStop : null;
}
