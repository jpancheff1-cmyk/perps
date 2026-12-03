/** Seconds without a post from the box before the strip says "box offline". */
export const BOX_OFFLINE_MS = 180_000;
export const FEED_LATE_LIMIT_S = 60;
export const CLOCK_WARN_S = 1;
export const CLOCK_LIMIT_S = 2;
export const WATCHER_HB_LIMIT_S = 15;

export type FeedStatus = "ok" | "late" | "missed" | "failed" | "pending" | "none";

export type FeedHealth = {
  key: string;
  close: number | null;
  printed: number | null;
  lateS: number | null;
  outcome: string | null;
  status: FeedStatus;
};

export type WatcherHealth = {
  alive: boolean | null;
  mode: string | null;
  killSwitch: boolean;
  heartbeatAgeS: number | null;
  lastTick: number | null;
  lastTickLateS: number | null;
  fastTickOff: boolean;
  execAlive: boolean | null;
  execHeartbeatAgeS: number | null;
};

/** Box snapshot (mc_strategy_stats/health.py). Every part may be null when the box could not read it. */
export type StrategyHealth = {
  generatedAt: number | null;
  watcher: WatcherHealth | null;
  feeds: FeedHealth[];
  clock: { offsetS: number | null; checkedAt: number | null } | null;
};

const STATUSES = new Set<FeedStatus>(["ok", "late", "missed", "failed", "pending", "none"]);
/** Same ids as STRATEGIES in strategy-board.ts (not imported: that file imports this one). */
const KEYS = new Set<string>(["trend", "bb_fade", "btc_catchup", "trend_8h", "trend_off1", "trend_off2", "trend_off3"]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function pick(row: Record<string, unknown>, names: string[]): unknown {
  for (const name of names) if (Object.hasOwn(row, name)) return row[name];
  return undefined;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function bool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function time(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value < 1e12 ? Math.round(value * 1000) : Math.round(value);
  if (typeof value === "string" && value.trim()) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 40) : null;
}

/** Lenient on purpose: a bad health object must never reject the strategy numbers that came with it. */
export function parseHealth(value: unknown): StrategyHealth | null {
  const root = asRecord(value);
  if (!root) return null;
  const w = asRecord(root.watcher);
  const watcher: WatcherHealth | null = w
    ? {
        alive: bool(w.alive),
        mode: text(w.mode),
        killSwitch: w.kill_switch === true || w.killSwitch === true,
        heartbeatAgeS: num(pick(w, ["heartbeat_age_s", "heartbeatAgeS"])),
        lastTick: time(pick(w, ["last_tick", "lastTick"])),
        lastTickLateS: num(pick(w, ["last_tick_late_s", "lastTickLateS"])),
        fastTickOff: w.fast_tick_off === true || w.fastTickOff === true,
        execAlive: bool(pick(w, ["exec_alive", "execAlive"])),
        execHeartbeatAgeS: num(pick(w, ["exec_heartbeat_age_s", "execHeartbeatAgeS"])),
      }
    : null;
  const feeds: FeedHealth[] = [];
  if (Array.isArray(root.feeds)) {
    for (const item of root.feeds) {
      const row = asRecord(item);
      const key = row && typeof row.key === "string" ? row.key : "";
      if (!row || !KEYS.has(key)) continue;
      const status = typeof row.status === "string" && STATUSES.has(row.status as FeedStatus) ? (row.status as FeedStatus) : "none";
      feeds.push({
        key,
        close: time(row.close),
        printed: time(row.printed),
        lateS: num(pick(row, ["late_s", "lateS"])),
        outcome: text(row.outcome),
        status,
      });
    }
  }
  const c = asRecord(root.clock);
  return {
    generatedAt: time(pick(root, ["generated_at", "generatedAt"])),
    watcher,
    feeds,
    clock: c ? { offsetS: num(pick(c, ["offset_s", "offsetS"])), checkedAt: time(pick(c, ["checked_at", "checkedAt"])) } : null,
  };
}

export type Tone = "ok" | "warn" | "bad" | "idle";

export type HealthLevel = { tone: Tone; label: string };

/** Box has not posted for more than 3 minutes (or never). Uses the desk's own receive time, not the box clock. */
export function boxOffline(receivedAt: number | null, now: number) {
  return receivedAt == null || !Number.isFinite(receivedAt) || now - receivedAt > BOX_OFFLINE_MS;
}

export function watcherLevel(watcher: WatcherHealth | null): HealthLevel {
  if (!watcher || watcher.alive == null) return { tone: "idle", label: "—" };
  if (!watcher.alive) return { tone: "bad", label: "STOPPED" };
  if (watcher.killSwitch) return { tone: "bad", label: "KILL SWITCH" };
  if (watcher.mode && watcher.mode !== "live") return { tone: "warn", label: watcher.mode.toUpperCase() };
  return { tone: "ok", label: "LIVE" };
}

export function heartbeatTone(age: number | null, limit: number): Tone {
  if (age == null) return "idle";
  return age > limit ? "bad" : "ok";
}

export function clockLevel(offsetS: number | null): HealthLevel {
  if (offsetS == null) return { tone: "idle", label: "—" };
  const abs = Math.abs(offsetS);
  const label = `${offsetS >= 0 ? "+" : "−"}${abs.toFixed(1)}s`;
  return { tone: abs > CLOCK_LIMIT_S ? "bad" : abs > CLOCK_WARN_S ? "warn" : "ok", label };
}

export function feedLevel(feed: FeedHealth): HealthLevel {
  switch (feed.status) {
    case "ok":
      return { tone: "ok", label: `+${Math.round(feed.lateS ?? 0)}s` };
    case "late":
      return { tone: "bad", label: `+${Math.round(feed.lateS ?? 0)}s` };
    case "missed":
      return { tone: "bad", label: "missed" };
    case "failed":
      return { tone: "bad", label: "failed" };
    case "pending":
      return { tone: "warn", label: "waiting" };
    default:
      return { tone: "idle", label: "—" };
  }
}

/** Header badge: the worst thing on the strip. */
export function overallLevel(health: StrategyHealth | null, receivedAt: number | null, now: number): HealthLevel {
  if (boxOffline(receivedAt, now)) return { tone: "bad", label: "BOX OFFLINE" };
  if (!health) return { tone: "idle", label: "NO DATA" };
  const tones = [watcherLevel(health.watcher).tone, clockLevel(health.clock?.offsetS ?? null).tone, ...health.feeds.map((feed) => feedLevel(feed).tone)];
  if (health.watcher && health.watcher.execAlive === false) tones.push("bad");
  if (health.watcher && heartbeatTone(health.watcher.heartbeatAgeS, WATCHER_HB_LIMIT_S) === "bad") tones.push("bad");
  if (tones.includes("bad")) return { tone: "bad", label: "ATTENTION" };
  if (tones.includes("warn")) return { tone: "warn", label: "WATCH" };
  return { tone: "ok", label: "ALL OK" };
}
