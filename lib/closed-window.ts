import { startOfSofiaDay } from "./time";

/** 00:00 Europe/Sofia for the day that contains `now`. December is EET, UTC+2. */
export function sofiaMidnight(now = Date.now()) {
  return startOfSofiaDay(new Date(now));
}

/**
 * Trades whose close is at or after Sofia midnight, newest close first.
 * Opening earlier does not drop a trip. There is no count cap.
 */
export function closesSinceSofiaMidnight<T extends { closedAt: number | null }>(rows: readonly T[], now = Date.now()): T[] {
  const since = sofiaMidnight(now);
  return rows
    .filter((row): row is T & { closedAt: number } => row.closedAt != null && row.closedAt >= since)
    .sort((a, b) => b.closedAt - a.closedAt);
}
