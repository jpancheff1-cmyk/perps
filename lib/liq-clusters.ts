/**
 * BTC liquidation clusters for the top strip (18 Dec 2026).
 *
 * Source: Hyperliquid, where every position and its liquidation price is public on-chain, so the levels are
 * the exchange's own liquidation prices, not a leverage model. Coverage is a sample of accounts from the public
 * leaderboard: the largest by account value plus the most active by weekly volume (the big accounts alone mostly
 * run low leverage, so their liquidation prices sit far from the price). The $ amounts are a lower bound for
 * Hyperliquid and exclude other exchanges.
 *
 * Shorts are liquidated above the price (forced buys), longs below it (forced sells). Positions are grouped into
 * price bands about 0.5% wide; the strip shows the biggest band on each side within +-RANGE_PCT of the mark.
 */

export type LiqPosition = { side: "long" | "short"; px: number; usd: number };
export type LiqCluster = { price: number; low: number; high: number; usd: number; distPct: number; positions: number };
export type LiqSummary = {
  mark: number;
  step: number;
  rangePct: number;
  above: LiqCluster | null;
  below: LiqCluster | null;
  topAbove: LiqCluster[];
  topBelow: LiqCluster[];
  totalAbove: number;
  totalBelow: number;
  positions: number;
  btcPositions: number;
  wallets: number;
  updatedAt: string;
};

export const RANGE_PCT = 10;
export const BY_VALUE = 200;
export const BY_VOLUME = 400;
const MIN_ACCOUNT_USD = 10_000;

const num = (value: unknown) => {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};

function weekVolume(row: unknown) {
  const windows = (row as { windowPerformances?: unknown })?.windowPerformances;
  if (!Array.isArray(windows)) return 0;
  for (const entry of windows) {
    if (Array.isArray(entry) && entry[0] === "week") return num((entry[1] as { vlm?: unknown })?.vlm) ?? 0;
  }
  return 0;
}

/**
 * Accounts to read from stats-data.hyperliquid.xyz/Mainnet/leaderboard: the largest byValue by account value plus
 * the most active byVolume by weekly volume (accounts of at least minUsd), unique, valid addresses only.
 */
export function pickWallets(leaderboard: unknown, byValue = BY_VALUE, byVolume = BY_VOLUME, minUsd = MIN_ACCOUNT_USD): string[] {
  const rows = (leaderboard as { leaderboardRows?: unknown })?.leaderboardRows;
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const all: { address: string; value: number; volume: number }[] = [];
  for (const row of rows) {
    const address = String((row as { ethAddress?: unknown })?.ethAddress ?? "").toLowerCase();
    const value = num((row as { accountValue?: unknown })?.accountValue);
    if (!/^0x[0-9a-f]{40}$/.test(address) || value == null || value < minUsd || seen.has(address)) continue;
    seen.add(address);
    all.push({ address, value, volume: weekVolume(row) });
  }
  const picked = new Set(all.sort((a, b) => b.value - a.value).slice(0, byValue).map((row) => row.address));
  const active = all.filter((row) => row.volume > 0 && !picked.has(row.address)).sort((a, b) => b.volume - a.volume);
  for (const row of active.slice(0, byVolume)) picked.add(row.address);
  return [...picked];
}

/** Open BTC positions in one clearinghouseState response, with or without a liquidation price. */
export function countCoin(state: unknown, coin = "BTC") {
  const list = (state as { assetPositions?: unknown })?.assetPositions;
  if (!Array.isArray(list)) return 0;
  return list.filter((item) => {
    const p = (item as { position?: Record<string, unknown> })?.position;
    return p?.coin === coin && (num(p.szi) ?? 0) !== 0;
  }).length;
}

/** BTC positions with a liquidation price from one clearinghouseState response. */
export function btcLiqPositions(state: unknown, coin = "BTC"): LiqPosition[] {
  const list = (state as { assetPositions?: unknown })?.assetPositions;
  if (!Array.isArray(list)) return [];
  const out: LiqPosition[] = [];
  for (const item of list) {
    const p = (item as { position?: Record<string, unknown> })?.position;
    if (!p || p.coin !== coin) continue;
    const size = num(p.szi);
    const px = num(p.liquidationPx);
    const usd = num(p.positionValue);
    if (size == null || size === 0 || px == null || px <= 0 || usd == null || usd <= 0) continue;
    out.push({ side: size > 0 ? "long" : "short", px, usd });
  }
  return out;
}

/** A round band width near 0.5% of the price (BTC at 89k -> $500). */
export function bandStep(mark: number) {
  const target = mark * 0.005;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  for (const k of [1, 2.5, 5, 10]) if (magnitude * k >= target) return magnitude * k;
  return magnitude * 10;
}

/** Group positions into bands and pick the biggest short band above and long band below the mark. */
export function clusterLevels(positions: LiqPosition[], mark: number, rangePct = RANGE_PCT, top = 3) {
  const step = bandStep(mark);
  const upper = mark * (1 + rangePct / 100);
  const lower = mark * (1 - rangePct / 100);
  const bands = new Map<string, { side: "above" | "below"; low: number; usd: number; positions: number }>();
  for (const position of positions) {
    const isAbove = position.side === "short" && position.px > mark && position.px <= upper;
    const isBelow = position.side === "long" && position.px < mark && position.px >= lower;
    if (!isAbove && !isBelow) continue;
    const low = Math.floor(position.px / step) * step;
    const key = `${isAbove ? "a" : "b"}:${low}`;
    const band = bands.get(key) ?? { side: isAbove ? "above" : "below", low, usd: 0, positions: 0 };
    band.usd += position.usd;
    band.positions += 1;
    bands.set(key, band);
  }
  const toCluster = (band: { low: number; usd: number; positions: number }): LiqCluster => {
    const price = band.low + step / 2;
    return { price, low: band.low, high: band.low + step, usd: band.usd, distPct: ((price - mark) / mark) * 100, positions: band.positions };
  };
  const sides = { above: [] as LiqCluster[], below: [] as LiqCluster[] };
  for (const band of bands.values()) sides[band.side].push(toCluster(band));
  sides.above.sort((a, b) => b.usd - a.usd);
  sides.below.sort((a, b) => b.usd - a.usd);
  const sum = (list: LiqCluster[]) => list.reduce((total, c) => total + c.usd, 0);
  return {
    step,
    above: sides.above[0] ?? null,
    below: sides.below[0] ?? null,
    topAbove: sides.above.slice(0, top),
    topBelow: sides.below.slice(0, top),
    totalAbove: sum(sides.above),
    totalBelow: sum(sides.below),
  };
}

/** 89,500 -> "89.5k". */
export function kPrice(price: number) {
  return price >= 1000 ? `${(price / 1000).toFixed(1)}k` : price.toFixed(0);
}

/** 182_400_000 -> "$182M", 4_250_000 -> "$4.3M", 850_000 -> "$850K". */
export function compactUsd(usd: number) {
  const abs = Math.abs(usd);
  if (abs >= 1e9) return `$${(usd / 1e9).toFixed(abs >= 1e10 ? 0 : 1)}B`;
  if (abs >= 1e6) return `$${(usd / 1e6).toFixed(abs >= 1e8 ? 0 : 1)}M`;
  if (abs >= 1e3) return `$${(usd / 1e3).toFixed(0)}K`;
  return `$${usd.toFixed(0)}`;
}

// ---- server side: fetch + cache (Node runtime only) ----

const HL_INFO = "https://api.hyperliquid.xyz/info";
const HL_LEADERBOARD = "https://stats-data.hyperliquid.xyz/Mainnet/leaderboard";
const WALLETS_TTL = 12 * 3_600_000;
const LEVELS_TTL = 5 * 60_000;
const FAIL_TTL = 2 * 60_000;
const CONCURRENCY = 4;
const PER_WORKER_GAP_MS = 800; // 4 workers -> about 5 requests/s, 600 weight/min, half Hyperliquid's 1200/min per IP

let wallets: { list: string[]; at: number } | null = null;
let cache: { value: LiqSummary | null; at: number; ok: boolean } | null = null;
let inflight: Promise<LiqSummary | null> | null = null;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function info(body: unknown, retry = true): Promise<unknown> {
  const response = await fetch(HL_INFO, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 429 && retry) {
    await sleep(3_000);
    return info(body, false);
  }
  if (!response.ok) throw new Error(`hyperliquid info ${response.status}`);
  return response.json();
}

async function loadWallets() {
  if (wallets && Date.now() - wallets.at < WALLETS_TTL && wallets.list.length) return wallets.list;
  const response = await fetch(HL_LEADERBOARD, { cache: "no-store", signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw new Error(`hyperliquid leaderboard ${response.status}`);
  const list = pickWallets(await response.json());
  if (!list.length) throw new Error("hyperliquid leaderboard: no accounts");
  wallets = { list, at: Date.now() };
  return list;
}

async function build(): Promise<LiqSummary | null> {
  const started = Date.now();
  const [mids, list] = await Promise.all([info({ type: "allMids" }), loadWallets()]);
  const mark = num((mids as Record<string, unknown>)?.BTC);
  if (mark == null || mark <= 0) throw new Error("hyperliquid allMids: no BTC");
  const positions: LiqPosition[] = [];
  let btcPositions = 0;
  let answered = 0;
  let failed = "";
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const user = list[next++];
      try {
        const state = await info({ type: "clearinghouseState", user });
        positions.push(...btcLiqPositions(state));
        btcPositions += countCoin(state);
        answered += 1;
      } catch (error) {
        // one account failing does not sink the snapshot
        failed = error instanceof Error ? error.message : String(error);
      }
      await sleep(PER_WORKER_GAP_MS);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (answered < list.length / 2) throw new Error(`hyperliquid: only ${answered}/${list.length} accounts answered (${failed})`);
  const levels = clusterLevels(positions, mark);
  const inRange = levels.topAbove.length + levels.topBelow.length;
  console.log(
    `[liq-clusters] mark ${mark} accounts ${answered}/${list.length} btc positions ${btcPositions} with liq price ${positions.length} ` +
      `bands in range ${inRange} above ${levels.totalAbove.toFixed(0)} below ${levels.totalBelow.toFixed(0)} in ${Date.now() - started} ms${failed ? ` last error: ${failed}` : ""}`,
  );
  return { mark, rangePct: RANGE_PCT, positions: positions.length, btcPositions, wallets: answered, updatedAt: new Date().toISOString(), ...levels };
}

function refresh() {
  if (!inflight) {
    inflight = build()
      .then((value) => {
        cache = { value, at: Date.now(), ok: true };
        return value;
      })
      .catch((error) => {
        console.warn("[liq-clusters]", error instanceof Error ? error.message : error);
        // keep the last good snapshot on screen; retry sooner
        cache = { value: cache?.value ?? null, at: Date.now(), ok: false };
        return cache.value;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** Last snapshot at once if there is one (refreshing in the background when stale), else waits for the first. */
export async function getLiqClusters(): Promise<LiqSummary | null> {
  if (!cache) return refresh();
  const ttl = cache.ok ? LEVELS_TTL : FAIL_TTL;
  if (Date.now() - cache.at >= ttl) void refresh();
  return cache.value;
}
