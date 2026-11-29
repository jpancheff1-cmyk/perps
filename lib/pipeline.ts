import type { ActivityItem } from "./types";

export type PipelineStage = { name: "Paperboy feed" | "San Holo" | "Shuriken" | "Trading.exe"; status: string };

export type PipelineHealth = {
  /** Timestamp of the latest Paperboy brief. Briefs are the 4h feed posts. */
  feedRun: number | null;
  /** No ingest type records a signal, so this stays null. */
  lastSignal: null;
  stages: PipelineStage[];
};

const NO_DATA = "no data";

function latest(items: ActivityItem[]) {
  return items.reduce<ActivityItem | null>((best, item) => (best == null || item.ts > best.ts ? item : best), null);
}

/** Stage status from posts the desk already stored. Missing stages stay "no data". */
export function pipelineHealth(items: ActivityItem[]): PipelineHealth {
  const paperboy = items.filter((item) => item.source === "paperboy" && (item.type === "brief" || item.type === "status"));
  const brief = latest(paperboy.filter((item) => item.type === "brief"));
  const paperboyLatest = latest(paperboy);
  const trading = latest(items.filter((item) => item.source === "trading.exe"));
  return {
    feedRun: brief?.ts ?? null,
    lastSignal: null,
    stages: [
      { name: "Paperboy feed", status: paperboyLatest ? paperboyLatest.type : NO_DATA },
      { name: "San Holo", status: NO_DATA },
      { name: "Shuriken", status: NO_DATA },
      { name: "Trading.exe", status: trading ? trading.type : NO_DATA },
    ],
  };
}
