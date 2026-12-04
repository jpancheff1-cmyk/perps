import { startOfSofiaDay } from "./time";

/** 00:00 Europe/Sofia on 3 Dec 2026 (EET, UTC+2). Closed trades and the SINCE 3 DEC strip start here. */
export const PANEL_CLOSES_SINCE_MS = Date.parse("2026-12-03T00:00:00+02:00");

/** 00:00 Europe/Sofia for the day that contains `now`. December is EET, UTC+2. */
export function sofiaMidnight(now = Date.now()) {
  return startOfSofiaDay(new Date(now));
}

/** Trades whose close is at or after `since`, newest close first. Opening earlier does not drop a trip. There is no count cap. */
export function closesSince<T extends { closedAt: number | null }>(rows: readonly T[], since: number): T[] {
  return rows
    .filter((row): row is T & { closedAt: number } => row.closedAt != null && row.closedAt >= since)
    .sort((a, b) => b.closedAt - a.closedAt);
}

/** Live Closed trades and the SINCE 3 DEC stats: every close at or after 00:00 Sofia on 3 Dec 2026. */
export function closesSincePanelStart<T extends { closedAt: number | null }>(rows: readonly T[]): T[] {
  return closesSince(rows, PANEL_CLOSES_SINCE_MS);
}

/**
 * Trades whose close is at or after Sofia midnight, newest close first.
 * Opening earlier does not drop a trip. There is no count cap.
 */
export function closesSinceSofiaMidnight<T extends { closedAt: number | null }>(rows: readonly T[], now = Date.now()): T[] {
  return closesSince(rows, sofiaMidnight(now));
}
