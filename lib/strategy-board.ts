import { formatSofiaTime, startOfSofiaDay } from "./time";
import { parseHealth, type StrategyHealth } from "./strategy-health";

/** Live strategies the desk shows. A missing stored field stays null. */
export const STRATEGIES = [
  { id: "trend", name: "trend (4h)" },
  { id: "bb_fade", name: "bb_fade" },
  { id: "btc_catchup", name: "btc_catchup" },
  { id: "trend_8h", name: "trend_8h" },
  { id: "trend_off1", name: "trend_off1" },
  { id: "trend_off2", name: "trend_off2" },
  { id: "trend_off3", name: "trend_off3" },
  { id: "short_lh", name: "short_lh" },
  { id: "short_fund", name: "short_fund" },
  { id: "cap_long", name: "cap_long" },
  { id: "tsmom", name: "TSMOM short" },
  { id: "tsmom_long", name: "TSMOM long" },
  { id: "vwap_rej", name: "VWAP rejection" },
  { id: "donchian55", name: "Donchian 55" },
  { id: "cap_bounce", name: "Cap bounce" },
  { id: "adx_brk", name: "ADX breakout" },
  { id: "ichi_tk", name: "Ichimoku TK" },
  { id: "div_hbear", name: "Div hidden bear" },
  { id: "ema50_rej", name: "EMA50 rejection" },
  { id: "lh_daily", name: "LH daily" },
  // 1h long-only. Live 19:06 Sofia on 16 Dec 2026. Client order tag bc.
  { id: "bounce_catch", name: "Bounce catch" },
  // 1h long-only. Live 08:15 Sofia on 17 Dec 2026. Client order tags w2, b2, er.
  { id: "btc_w2b", name: "BTC w2b" },
  { id: "bounce_catch_v2", name: "Bounce catch v2" },
  { id: "ema20_reclaim", name: "EMA20 reclaim" },
  // 1h squeeze-breakout longs. Live 15:50 Sofia on 17 Dec 2026. Client order tags sq (G7) and s4 (G4).
  { id: "squeeze_g7", name: "Squeeze G7" },
  { id: "squeeze_g4", name: "Squeeze G4" },
  // Built, but only trades in bull mode. Not live yet.
  { id: "rs_rot_h5", name: "RS rotation (dormant)" },
] as const;

export type StrategyStat = {
  id: string;
  name: string;
  open: number | null;
  closedToday: number | null;
  /** Live Kraken closes in the Closed trades window (since 3 Dec 2026 00:00 Sofia). */
  trades: number | null;
  winRate: number | null;
  pnlToday: number | null;
  pnlAll: number | null;
  lastSignal: number | null;
};

export type StoredStrategy = {
  key: string;
  open: number | null;
  closesToday: number | null;
  winRate: number | null;
  pnlToday: number | null;
  pnlAll: number | null;
  lastSignal: number | null;
  lastEval: number | null;
  openList: string[];
};

/** Daily regime from trading/regime/state.json + mode.json on the box. */
export type BoxRegime = { label: string; mode: string | null; overlay: string | null; day: string | null };

const REGIME_LABELS = new Set(["bull", "bear", "chop", "crash", "recovery"]);

export function parseRegime(value: unknown): BoxRegime | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const label = typeof row.label === "string" ? row.label.trim().toLowerCase() : "";
  if (!REGIME_LABELS.has(label)) return null;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().toLowerCase() : null);
  return { label, mode: text(row.mode), overlay: text(row.overlay), day: typeof row.day === "string" ? row.day.slice(0, 10) : null };
}

/** Open-position caps from trading/fast/kx.py on the box (MAX_OPEN_POSITIONS / MAX_OPEN_LONGS / MAX_OPEN_SHORTS). */
export type BoxCaps = { total: number; longs: number | null; shorts: number | null };

/** kx.py values on 18 Dec 2026, used until the box publisher sends `caps` (box deploy package of 18 Dec). */
export const DEFAULT_CAPS: BoxCaps = { total: 100, longs: 50, shorts: 30 };

export function parseCaps(value: unknown): BoxCaps | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
  const total = count(row.total);
  return total == null ? null : { total, longs: count(row.longs), shorts: count(row.shorts) };
}

/** Entries used today, plus the futures equity change since 00:00 Sofia when the box posts it. */
export type StoredStrategyToday = {
  entries: number | null;
  entries_cap: number | null;
  /** Futures equity now minus equity at 00:00 Sofia. The box also sends this as pnl_equity. */
  pnl: number | null;
  equity_now: number | null;
  equity_midnight: number | null;
  baseline_source: string | null;
  /** Sofia calendar day of `pnl`, `YYYY-MM-DD`, when the box sent one. */
  pnl_day: string | null;
};

/** Same today block as the desk serves it, with camelCase names. */
export type StrategyTodayView = {
  entries: number | null;
  entriesCap: number | null;
  pnl: number | null;
  equityNow: number | null;
  equityMidnight: number | null;
  baselineSource: string | null;
  pnlDay: string | null;
};

/** Normalized board. generated_at is the ISO string the box sent, when it parsed. */
export type StoredStrategyBoard = {
  generated_at: string | null;
  day_start: string | null;
  strategies: StoredStrategy[];
  /** Box system-health snapshot. Optional: older posts do not carry it. */
  health?: StrategyHealth | null;
  /** Entries used today (box rule), the daily cap, and today's equity change. Optional. */
  today?: StoredStrategyToday | null;
  /** Open box positions with their time stops. Optional. */
  positions?: BoxPosition[];
  /** Daily regime label and bull-mode switch from trading/regime (18 Dec 2026). Optional: older posts do not carry it. */
  regime?: BoxRegime | null;
  /** Open-position caps read from kx.py (18 Dec 2026). Optional: older posts do not carry them. */
  caps?: BoxCaps | null;
  /** When the desk received this post (ms, desk clock). Drives "box offline". */
  received_at?: number | null;
};

export type StrategyBoardView = {
  generated_at: string | null;
  rows: StrategyStat[];
  health: StrategyHealth | null;
  today: StrategyTodayView | null;
  receivedAt: number | null;
  /** Open box positions. Optional: older posts do not carry them. */
  positions: BoxPosition[];
  /** Regime label and bull mode from the box, when it sends them. */
  regime: BoxRegime | null;
  caps: BoxCaps | null;
};

/** One open position from the box, keyed by its te- cid. timeStop is null when the box omitted it. */
export type BoxPosition = {
  cid: string;
  coin: string | null;
  side: string | null;
  timeStop: number | null;
};

const IDS = new Set(STRATEGIES.map((strategy) => strategy.id));

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function own(row: Record<string, unknown>, names: string[]) {
  for (const name of names) {
    if (Object.hasOwn(row, name)) return { present: true as const, value: row[name] };
  }
  return { present: false as const, value: undefined };
}

function optionalNumber(row: Record<string, unknown>, names: string[]): { ok: true; value: number | null } | { ok: false; error: string } {
  const picked = own(row, names);
  if (!picked.present || picked.value == null) return { ok: true, value: null };
  const number = typeof picked.value === "number" ? picked.value : typeof picked.value === "string" && picked.value.trim() !== "" ? Number(picked.value) : NaN;
  if (!Number.isFinite(number)) return { ok: false, error: `${names[0]} must be a number or null.` };
  return { ok: true, value: number };
}

function optionalTime(row: Record<string, unknown>, names: string[]): { ok: true; value: number | null; text: string | null } | { ok: false; error: string } {
  const picked = own(row, names);
  if (!picked.present || picked.value == null || picked.value === "") return { ok: true, value: null, text: null };
  if (typeof picked.value === "number" && Number.isFinite(picked.value)) {
    const ms = picked.value < 1e12 ? Math.round(picked.value * 1000) : Math.round(picked.value);
    return { ok: true, value: ms, text: new Date(ms).toISOString() };
  }
  if (typeof picked.value === "string") {
    const ms = Date.parse(picked.value);
    if (!Number.isFinite(ms)) return { ok: false, error: `${names[0]} must be an ISO time or null.` };
    return { ok: true, value: ms, text: picked.value };
  }
  return { ok: false, error: `${names[0]} must be an ISO time or null.` };
}

function optionalList(row: Record<string, unknown>): { ok: true; value: string[] } | { ok: false; error: string } {
  const picked = own(row, ["open_list", "openList"]);
  if (!picked.present || picked.value == null) return { ok: true, value: [] };
  if (!Array.isArray(picked.value) || picked.value.some((item) => typeof item !== "string")) {
    return { ok: false, error: "open_list must be a list of strings or null." };
  }
  return { ok: true, value: picked.value };
}

function strategyId(row: Record<string, unknown>) {
  const raw = typeof row.key === "string" ? row.key : typeof row.name === "string" ? row.name : "";
  const text = raw.trim().toLowerCase();
  return STRATEGIES.find((strategy) => strategy.id === text || strategy.name.toLowerCase() === text)?.id ?? null;
}

function finiteNumber(raw: unknown): number | null {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
}

function optionalText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  return text ? text : null;
}

function parseToday(value: unknown): StoredStrategyToday | null {
  const row = asRecord(value);
  if (!row) return null;
  const whole = (raw: unknown) => (typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : null);
  const pnl = finiteNumber(row.pnl);
  return {
    entries: whole(row.entries),
    entries_cap: whole(row.entries_cap ?? row.entriesCap),
    pnl: pnl ?? finiteNumber(row.pnl_equity ?? row.pnlEquity),
    equity_now: finiteNumber(row.equity_now ?? row.equityNow),
    equity_midnight: finiteNumber(row.equity_midnight ?? row.equityMidnight),
    baseline_source: optionalText(row.baseline_source ?? row.baselineSource),
    pnl_day: optionalText(row.pnl_day ?? row.pnlDay),
  };
}

/** Map a stored today block onto the names `/api/state` returns. Missing equity fields stay null. */
export function strategyTodayView(today: StoredStrategyToday | null | undefined): StrategyTodayView | null {
  if (!today) return null;
  return {
    entries: today.entries ?? null,
    entriesCap: today.entries_cap ?? null,
    pnl: finiteNumber(today.pnl),
    equityNow: finiteNumber(today.equity_now),
    equityMidnight: finiteNumber(today.equity_midnight),
    baselineSource: optionalText(today.baseline_source),
    pnlDay: optionalText(today.pnl_day),
  };
}

/** Light check of the box payload. CamelCase and snake_case field names are both accepted. */
export function parseStrategyBoard(body: unknown): { ok: true; board: StoredStrategyBoard } | { ok: false; error: string } {
  const root = asRecord(body);
  if (!root) return { ok: false, error: "Body must be a JSON object." };
  if (!Array.isArray(root.strategies)) return { ok: false, error: "strategies must be a list." };
  const generated = optionalTime(root, ["generated_at", "generatedAt"]);
  if (!generated.ok) return generated;
  const day = optionalTime(root, ["day_start", "dayStart"]);
  if (!day.ok) return day;
  const byKey = new Map<string, StoredStrategy>();
  for (const item of root.strategies) {
    const row = asRecord(item);
    if (!row) return { ok: false, error: "Each strategy must be an object." };
    const key = strategyId(row);
    if (!key || !IDS.has(key as (typeof STRATEGIES)[number]["id"])) continue;
    const open = optionalNumber(row, ["open"]);
    if (!open.ok) return open;
    const closesToday = optionalNumber(row, ["closes_today", "closesToday"]);
    if (!closesToday.ok) return closesToday;
    const winRate = optionalNumber(row, ["win_rate", "winRate"]);
    if (!winRate.ok) return winRate;
    const pnlToday = optionalNumber(row, ["pnl_today", "pnlToday"]);
    if (!pnlToday.ok) return pnlToday;
    const pnlAll = optionalNumber(row, ["pnl_all", "pnlAll"]);
    if (!pnlAll.ok) return pnlAll;
    const lastSignal = optionalTime(row, ["last_signal", "lastSignal"]);
    if (!lastSignal.ok) return lastSignal;
    const lastEval = optionalTime(row, ["last_eval", "lastEval"]);
    if (!lastEval.ok) return lastEval;
    const openList = optionalList(row);
    if (!openList.ok) return openList;
    byKey.set(key, {
      key,
      open: open.value,
      closesToday: closesToday.value,
      winRate: winRate.value,
      pnlToday: pnlToday.value,
      pnlAll: pnlAll.value,
      lastSignal: lastSignal.value,
      lastEval: lastEval.value,
      openList: openList.value,
    });
  }
  return {
    ok: true,
    board: {
      generated_at: generated.text,
      day_start: day.text,
      strategies: [...byKey.values()],
      health: parseHealth(root.health),
      today: parseToday(root.today),
      positions: parsePositions(root.positions ?? root.records),
      regime: parseRegime(root.regime),
      caps: parseCaps(root.caps),
    },
  };
}

function parsePositions(value: unknown): BoxPosition[] {
  if (!Array.isArray(value)) return [];
  const out: BoxPosition[] = [];
  for (const item of value) {
    const row = asRecord(item);
    if (!row) continue;
    const cidRaw = row.cid ?? row.cliOrdId ?? row.cli_ord_id;
    const cid = typeof cidRaw === "string" ? cidRaw.trim() : "";
    if (!cid) continue;
    const time = optionalTime(row, ["time_stop", "timeStop", "expiry"]);
    if (!time.ok) continue;
    const coinRaw = typeof row.coin === "string" ? row.coin.trim().toUpperCase() : "";
    const sideRaw = typeof row.side === "string" ? row.side.trim().toLowerCase() : "";
    const side = sideRaw === "short" || sideRaw === "sell" ? "short" : sideRaw === "long" || sideRaw === "buy" ? "long" : null;
    out.push({ cid, coin: coinRaw || null, side, timeStop: time.value });
  }
  return out;
}

/** Overlay stored numbers on the fixed names. Anything the store does not have stays null. */
export function strategyBoard(stored: StoredStrategyBoard | null | undefined): StrategyStat[] {
  const byKey = new Map((stored?.strategies ?? []).map((row) => [row.key, row]));
  return STRATEGIES.map((strategy) => {
    const row = byKey.get(strategy.id);
    return {
      id: strategy.id,
      name: strategy.name,
      open: row?.open ?? null,
      closedToday: row?.closesToday ?? null,
      trades: null,
      winRate: row?.winRate ?? null,
      pnlToday: row?.pnlToday ?? null,
      pnlAll: row?.pnlAll ?? null,
      lastSignal: row?.lastSignal ?? null,
    };
  });
}

/** Time only when the signal is today in Europe/Sofia, otherwise "1 Dec 18:00". */
export function formatStrategySignal(ms: number | null, now = Date.now()) {
  if (ms == null || !Number.isFinite(ms)) return "—";
  const time = formatSofiaTime(ms).slice(0, 5);
  if (startOfSofiaDay(new Date(ms)) === startOfSofiaDay(new Date(now))) return time;
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Sofia", day: "numeric", month: "short" }).format(new Date(ms));
  return `${day} ${time}`;
}

/** win_rate is a 0–1 fraction. Values above 1 are already a percent. */
export function formatWinRate(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  const pct = Math.abs(value) <= 1 ? value * 100 : value;
  return `${pct.toFixed(0)}%`;
}
