/**
 * BTC dominance for the top strip (18 Dec 2026). Same data and same rules as the box routine
 * /workspace/trading/regime/btcd_trigger.py, so the dot here matches the BTC.D WATCH / GO / LATE lines:
 *   WATCH: BTC.D >= 5.0 points below its 60-day high AND total market cap above its 20-day average
 *   GO   : BTC.D below its prior 30-day low AND -2.0 points or more over 14 days AND total market cap up over 14 days
 *          AND WATCH on at least one of the last 10 days
 *   LATE : BTC.D < 45% AND -3.0 points or more over 7 days
 * Data: CoinMarketCap global metrics, daily (closed UTC days only). Server only for the fetch; the rules are pure.
 */
export type BtcdDay = { day: string; btcD: number; total: number };
export type BtcdStage = "WATCH" | "GO" | "LATE";
export type BtcdSummary = {
  day: string;
  btcD: number;
  change7d: number | null;
  stage: BtcdStage | null;
  stageSince: string | null;
};

const CMC_URL = "https://api.coinmarketcap.com/data-api/v3/global-metrics/quotes/historical?format=chart&interval=1d";
const COOLDOWN_DAYS = 30;

function finite(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** CoinMarketCap historical global-metrics JSON -> one row per UTC day, oldest first. */
export function parseCmcGlobal(json: unknown): BtcdDay[] {
  const quotes = (json as { data?: { quotes?: unknown } } | null)?.data?.quotes;
  if (!Array.isArray(quotes)) return [];
  const byDay = new Map<string, BtcdDay>();
  for (const q of quotes) {
    if (!q || typeof q !== "object") continue;
    const row = q as Record<string, unknown>;
    const ts = typeof row.timestamp === "string" ? Date.parse(row.timestamp) : NaN;
    const btcD = finite(row.btcDominance);
    const quote = Array.isArray(row.quote) ? row.quote[0] : row.quote;
    const total = finite((quote as Record<string, unknown> | undefined)?.totalMarketCap);
    if (!Number.isFinite(ts) || btcD == null || total == null || btcD <= 10 || btcD >= 95) continue;
    const day = new Date(ts).toISOString().slice(0, 10);
    byDay.set(day, { day, btcD, total: total / 1e9 });
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** Drop today's (still moving) UTC day. */
export function closedDays(days: BtcdDay[], now: number): BtcdDay[] {
  const today = new Date(now).toISOString().slice(0, 10);
  return days.filter((row) => row.day < today);
}

function windowMax(values: number[], i: number, n: number, minPeriods: number) {
  const start = Math.max(0, i - n + 1);
  if (i - start + 1 < minPeriods) return null;
  return Math.max(...values.slice(start, i + 1));
}

/** Per-day WATCH / GO / LATE flags, exactly as btcd_trigger.py computes them with pandas. */
export function stageFlags(days: BtcdDay[]) {
  const d = days.map((row) => row.btcD);
  const t = days.map((row) => row.total);
  const watch: boolean[] = [];
  const go: boolean[] = [];
  const late: boolean[] = [];
  for (let i = 0; i < days.length; i++) {
    const hi60 = windowMax(d, i, 60, 45);
    const prior = d.slice(Math.max(0, i - 30), i);
    const lo30prev = prior.length >= 25 ? Math.min(...prior) : null;
    const sma20 = i >= 19 ? t.slice(i - 19, i + 1).reduce((s, v) => s + v, 0) / 20 : null;
    const dd7 = i >= 7 ? d[i] - d[i - 7] : null;
    const dd14 = i >= 14 ? d[i] - d[i - 14] : null;
    const tot14 = i >= 14 ? t[i] / t[i - 14] - 1 : null;
    watch.push(hi60 != null && sma20 != null && d[i] <= hi60 - 5.0 && t[i] > sma20);
    const recent = watch.slice(Math.max(0, i - 9), i + 1).some(Boolean);
    go.push(lo30prev != null && dd14 != null && tot14 != null && d[i] < lo30prev && dd14 <= -2.0 && tot14 >= 0 && recent);
    late.push(dd7 != null && d[i] < 45.0 && dd7 <= -3.0);
  }
  return { watch, go, late };
}

/** First day of each fire, then quiet for 30 days (the routine's cooldown). */
export function firstFires(flags: boolean[], days: BtcdDay[], cooldown = COOLDOWN_DAYS): string[] {
  const out: string[] = [];
  let last: number | null = null;
  flags.forEach((on, i) => {
    if (!on) return;
    const t = Date.parse(`${days[i].day}T00:00:00Z`);
    if (last == null || (t - last) / 86_400_000 > cooldown) {
      out.push(days[i].day);
      last = t;
    }
  });
  return out;
}

/** Latest closed day, its 7-day change, and the most severe stage that fired in the last 30 days (LATE > GO > WATCH). */
export function btcdSummary(days: BtcdDay[]): BtcdSummary | null {
  if (!days.length) return null;
  const last = days[days.length - 1];
  const lastT = Date.parse(`${last.day}T00:00:00Z`);
  const flags = stageFlags(days);
  let stage: BtcdStage | null = null;
  let stageSince: string | null = null;
  for (const [name, list] of [["LATE", flags.late], ["GO", flags.go], ["WATCH", flags.watch]] as const) {
    const fires = firstFires(list, days);
    const latest = fires[fires.length - 1];
    if (latest && (lastT - Date.parse(`${latest}T00:00:00Z`)) / 86_400_000 <= COOLDOWN_DAYS) {
      stage = name;
      stageSince = latest;
      break;
    }
  }
  const weekAgo = days.length > 7 ? days[days.length - 8].btcD : null;
  return { day: last.day, btcD: last.btcD, change7d: weekAgo == null ? null : last.btcD - weekAgo, stage, stageSince };
}

let cache: { at: number; ok: boolean; value: BtcdSummary | null } | null = null;
let inflight: Promise<BtcdSummary | null> | null = null;

/** Server only. Cached 30 minutes on success, retried after 5 on failure. Never throws. */
export async function getBtcd(now = Date.now()): Promise<BtcdSummary | null> {
  if (cache && now - cache.at < (cache.ok ? 30 : 5) * 60_000) return cache.value;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const end = Math.floor(now / 1000);
      const start = end - 135 * 86_400;
      const response = await fetch(`${CMC_URL}&timeStart=${start}&timeEnd=${end}`, {
        headers: { accept: "application/json", "user-agent": "crypto-matrix-desk/1.0" },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`CoinMarketCap ${response.status}`);
      const value = btcdSummary(closedDays(parseCmcGlobal(await response.json()), now));
      cache = { at: Date.now(), ok: value != null, value: value ?? cache?.value ?? null };
    } catch {
      cache = { at: Date.now(), ok: false, value: cache?.value ?? null };
    } finally {
      inflight = null;
    }
    return cache!.value;
  })();
  return inflight;
}
