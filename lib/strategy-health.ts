/** Seconds without a post from the box before the strip says "box offline". */
export const BOX_OFFLINE_MS = 180_000;
/** Delay after the close: green up to this, amber up to FEED_LATE_LIMIT_S, red after (or missed). */
export const FEED_OK_S = 10;
export const FEED_LATE_LIMIT_S = 60;
export const CLOCK_LIMIT_S = 2;
export const WATCHER_HB_LIMIT_S = 15;

/** UTC hour h is a close for the strategy when h % mod === off (paper_trend/strat_feed.py STRATS). */
export const FEED_GRID: Record<string, { mod: number; off: number }> = {
  trend: { mod: 4, off: 0 },
  bb_fade: { mod: 4, off: 0 },
  btc_catchup: { mod: 1, off: 0 },
  trend_8h: { mod: 8, off: 0 },
  trend_off1: { mod: 4, off: 1 },
  trend_off2: { mod: 4, off: 2 },
  trend_off3: { mod: 4, off: 3 },
  short_lh: { mod: 4, off: 0 },
  short_fund: { mod: 4, off: 0 },
  // 02/06/10/14/18/22 Sofia (00/04/08/12/16/20 UTC in winter).
  cap_long: { mod: 4, off: 0 },
  // Daily 16:00 UTC, which is 18:00 Sofia.
  tsmom: { mod: 24, off: 16 },
  tsmom_long: { mod: 24, off: 16 },
  // 4h closes 00/04/08/12/16/20 UTC. Live 18:03 Sofia on 8 Dec 2026.
  vwap_rej: { mod: 4, off: 0 },
  // Daily 00:00 UTC (02:00 Sofia). Live 19:07 Sofia on 8 Dec 2026.
  donchian55: { mod: 24, off: 0 },
  // 4h closes, same UTC grid as vwap_rej. Live 20:02 Sofia on 8 Dec 2026.
  cap_bounce: { mod: 4, off: 0 },
  // 4h closes 00/04/08/12/16/20 UTC. Live 02:25 Sofia on 5 Dec 2026.
  adx_brk: { mod: 4, off: 0 },
  // 4h closes. Live 08:29 Sofia on 9 Dec 2026.
  ichi_tk: { mod: 4, off: 0 },
  // 4h closes. Live 08:19 Sofia on 11 Dec 2026.
  div_hbear: { mod: 4, off: 0 },
  // 4h closes. Live 12:32:14 Sofia on 15 Dec 2026.
  ema50_rej: { mod: 4, off: 0 },
  // Daily 00:00 UTC (02:00 Sofia). Live 13:06:31 Sofia on 15 Dec 2026.
  lh_daily: { mod: 24, off: 0 },
  // Hourly. Live 19:06 Sofia on 16 Dec 2026.
  bounce_catch: { mod: 1, off: 0 },
  // Hourly. Live 08:15 Sofia on 17 Dec 2026.
  btc_w2b: { mod: 1, off: 0 },
  bounce_catch_v2: { mod: 1, off: 0 },
  ema20_reclaim: { mod: 1, off: 0 },
  // Hourly. Live 15:50 Sofia on 17 Dec 2026.
  squeeze_g7: { mod: 1, off: 0 },
  squeeze_g4: { mod: 1, off: 0 },
  // Daily 00:00 UTC. Dormant (bull mode only): go-live is in the far future.
  rs_rot_h5: { mod: 24, off: 0 },
};

/** Go-live instants. Grid closes before these are not misses. */
const LIVE_FROM: Record<string, number> = {
  // 18:50 Sofia, 5 Dec 2026.
  tsmom_long: Date.parse("2026-12-05T16:50:00Z"),
  // 18:03 Sofia, 8 Dec 2026.
  vwap_rej: Date.parse("2026-12-08T16:03:00Z"),
  // 19:07 Sofia, 8 Dec 2026.
  donchian55: Date.parse("2026-12-08T17:07:00Z"),
  // 20:02 Sofia, 8 Dec 2026.
  cap_bounce: Date.parse("2026-12-08T18:02:00Z"),
  // 02:25 Sofia, 5 Dec 2026.
  adx_brk: Date.parse("2026-12-05T00:25:00Z"),
  // 08:29 Sofia, 9 Dec 2026.
  ichi_tk: Date.parse("2026-12-09T06:29:00Z"),
  // 08:19 Sofia, 11 Dec 2026.
  div_hbear: Date.parse("2026-12-11T06:19:00Z"),
  // 12:32:14 Sofia, 15 Dec 2026.
  ema50_rej: Date.parse("2026-12-15T10:32:14Z"),
  // 13:06:31 Sofia, 15 Dec 2026.
  lh_daily: Date.parse("2026-12-15T11:06:31Z"),
  // 19:06 Sofia, 16 Dec 2026.
  bounce_catch: Date.parse("2026-12-16T17:06:00Z"),
  // 08:15 Sofia, 17 Dec 2026.
  btc_w2b: Date.parse("2026-12-17T06:15:00Z"),
  bounce_catch_v2: Date.parse("2026-12-17T06:15:00Z"),
  ema20_reclaim: Date.parse("2026-12-17T06:15:00Z"),
  // 15:50 Sofia, 17 Dec 2026.
  squeeze_g7: Date.parse("2026-12-17T13:50:00Z"),
  squeeze_g4: Date.parse("2026-12-17T13:50:00Z"),
  // Dormant until bull mode. A close before 2099 is never a miss.
  rs_rot_h5: Date.parse("2099-01-01T00:00:00Z"),
};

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
const KEYS = new Set<string>(Object.keys(FEED_GRID));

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
  if (watcher.killSwitch) return { tone: "bad", label: "Kill switch on" };
  if (!watcher.alive) return { tone: "bad", label: "Stopped" };
  if (watcher.mode && watcher.mode !== "live") return { tone: "warn", label: watcher.mode };
  return { tone: "ok", label: "Live" };
}

export function heartbeatTone(age: number | null, limit: number): Tone {
  if (age == null) return "idle";
  return age > limit ? "bad" : "ok";
}

/** Clock offset vs Kraken. Under the 2s limit is OK (no warning band). */
export function clockLevel(offsetS: number | null): HealthLevel {
  if (offsetS == null) return { tone: "idle", label: "—" };
  const abs = Math.abs(offsetS);
  const signed = `${offsetS >= 0 ? "+" : "−"}${abs.toFixed(1)}s`;
  if (abs > CLOCK_LIMIT_S) return { tone: "bad", label: `${signed} vs Kraken (over ${CLOCK_LIMIT_S}s)` };
  return { tone: "ok", label: `${signed} vs Kraken (OK <${CLOCK_LIMIT_S}s)` };
}

/** Green ≤10s, amber ≤60s, red over 60s or missed/failed. "none" is not an alarm: the close predates the feed log. */
export function feedLevel(feed: FeedHealth): HealthLevel {
  switch (feed.status) {
    case "missed":
      return { tone: "bad", label: "missed" };
    case "failed":
      return { tone: "bad", label: "failed" };
    case "pending":
      return { tone: "idle", label: "waiting" };
    case "none":
      return { tone: "idle", label: "— not logged yet" };
    default: {
      const late = feed.lateS;
      if (late == null || !Number.isFinite(late)) return { tone: "idle", label: "—" };
      const label = `+${Math.round(late)}s`;
      if (late <= FEED_OK_S) return { tone: "ok", label };
      if (late <= FEED_LATE_LIMIT_S) return { tone: "warn", label };
      return { tone: "bad", label };
    }
  }
}

/**
 * Most recent past close for a strategy. If the box posts a future time (the next close),
 * walk the UTC hour grid backwards so the table never shows a close that has not happened yet.
 */
export function lastPastClose(key: string, now: number, posted: number | null): number | null {
  const from = LIVE_FROM[key];
  if (posted != null && Number.isFinite(posted) && posted <= now && (from == null || posted >= from)) return posted;
  const grid = FEED_GRID[key];
  if (!grid || !Number.isFinite(now)) return null;
  const hour = 3_600_000;
  let t = now - (now % hour);
  const utcHour = (ms: number) => Math.floor(ms / hour) % 24;
  let guard = 0;
  while ((utcHour(t) % grid.mod !== grid.off || t > now) && guard++ < 48) t -= hour;
  if (from != null && t < from) return null;
  return t;
}

/** Header badge: ALL OK unless something is actually wrong. A clock under 2s and a delay ≤60s are not. */
export function overallLevel(health: StrategyHealth | null, receivedAt: number | null, now: number): HealthLevel {
  if (boxOffline(receivedAt, now)) return { tone: "bad", label: "BOX OFFLINE" };
  if (!health) return { tone: "idle", label: "NO DATA" };
  const watcher = health.watcher;
  if (watcher?.killSwitch) return { tone: "bad", label: "KILL SWITCH" };
  if (watcher && watcher.alive === false) return { tone: "bad", label: "WATCHER DOWN" };
  if (watcher && heartbeatTone(watcher.heartbeatAgeS, WATCHER_HB_LIMIT_S) === "bad") return { tone: "bad", label: "WATCHER DOWN" };
  if (watcher && watcher.execAlive === false) return { tone: "bad", label: "JOBS DOWN" };
  if (clockLevel(health.clock?.offsetS ?? null).tone === "bad") return { tone: "bad", label: "CLOCK" };
  const feedTones = health.feeds.map((feed) => feedLevel(feed).tone);
  if (feedTones.includes("bad")) return { tone: "bad", label: "FEED LATE" };
  return { tone: "ok", label: "ALL OK" };
}
