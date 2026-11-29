import type { ActivityItem } from "./types";

/** Timestamp of the latest Paperboy brief. Briefs are the 4h feed posts. */
export function lastPaperboyScan(items: ActivityItem[]): number | null {
  let best: number | null = null;
  for (const item of items) {
    if (item.source !== "paperboy" || item.type !== "brief") continue;
    if (best == null || item.ts > best) best = item.ts;
  }
  return best;
}
