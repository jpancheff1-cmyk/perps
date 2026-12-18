/**
 * Server side of the BTC liquidation clusters (Node runtime only; the pure helpers are in liq-clusters.ts).
 *
 * 18 Dec 2026, "fix it permanently": the snapshot used to live only in memory, so every restart (each deploy)
 * blanked the strip for the ~2.5 min the first rebuild takes, and requests waited on it (HTTP 499s). Now:
 * - every snapshot and the account list are saved under DATA_DIR (the Railway volume /data), so a restart
 *   serves the last snapshot at once;
 * - requests never wait for a rebuild: they get the last snapshot (or null before the very first one);
 * - once started, a loop rebuilds every 5 minutes whether or not anyone is looking;
 * - a failed rebuild keeps the last good snapshot and retries after 2 minutes.
 */
import fs from "fs";
import path from "path";
import { asLiqSummary, btcLiqPositions, clusterLevels, countCoin, num, pickWallets, RANGE_PCT, type LiqPosition, type LiqSummary } from "./liq-clusters";

const HL_INFO = "https://api.hyperliquid.xyz/info";
const HL_LEADERBOARD = "https://stats-data.hyperliquid.xyz/Mainnet/leaderboard";
const WALLETS_TTL = 12 * 3_600_000;
const EVERY_MS = 5 * 60_000;
const RETRY_MS = 2 * 60_000;
const CONCURRENCY = 4;
const PER_WORKER_GAP_MS = 800; // 4 workers -> about 5 requests/s, 600 weight/min, half Hyperliquid's 1200/min per IP

let snapshot: LiqSummary | null | undefined; // undefined = not read from disk yet
let wallets: { list: string[]; at: number } | null | undefined;
let inflight: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function dataDir() {
  return process.env.DATA_DIR || path.join(process.cwd(), "data");
}

function readJson(name: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ path.join(dataDir(), name), "utf8"));
  } catch {
    return null;
  }
}

function writeJson(name: string, value: unknown) {
  try {
    const dir = dataDir();
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, name);
    const temp = `${target}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(value));
    fs.renameSync(temp, target); // atomic: a crash mid-write never leaves half a file
  } catch (error) {
    console.warn("[liq-clusters] could not save", name, error instanceof Error ? error.message : error);
  }
}

function loadSnapshot() {
  if (snapshot === undefined) snapshot = asLiqSummary(readJson("liq-clusters.json"));
  return snapshot;
}

function loadWallets() {
  if (wallets === undefined) {
    const saved = readJson("liq-wallets.json") as { list?: unknown; at?: unknown } | null;
    const list = Array.isArray(saved?.list) ? saved.list.filter((a): a is string => typeof a === "string" && /^0x[0-9a-f]{40}$/.test(a)) : [];
    wallets = list.length && typeof saved?.at === "number" ? { list, at: saved.at } : null;
  }
  return wallets;
}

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

async function walletList() {
  const saved = loadWallets();
  if (saved && Date.now() - saved.at < WALLETS_TTL) return saved.list;
  try {
    const response = await fetch(HL_LEADERBOARD, { cache: "no-store", signal: AbortSignal.timeout(90_000) });
    if (!response.ok) throw new Error(`hyperliquid leaderboard ${response.status}`);
    const list = pickWallets(await response.json());
    if (!list.length) throw new Error("hyperliquid leaderboard: no accounts");
    wallets = { list, at: Date.now() };
    writeJson("liq-wallets.json", wallets);
    return list;
  } catch (error) {
    if (saved?.list.length) {
      console.warn("[liq-clusters] leaderboard refresh failed, using the saved account list:", error instanceof Error ? error.message : error);
      return saved.list; // an old list is far better than none
    }
    throw error;
  }
}

async function build(): Promise<LiqSummary> {
  const started = Date.now();
  const [mids, list] = await Promise.all([info({ type: "allMids" }), walletList()]);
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
        failed = error instanceof Error ? error.message : String(error); // one account failing does not sink the snapshot
      }
      await sleep(PER_WORKER_GAP_MS);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (answered < list.length / 2) throw new Error(`hyperliquid: only ${answered}/${list.length} accounts answered (${failed})`);
  const levels = clusterLevels(positions, mark);
  console.log(
    `[liq-clusters] mark ${mark} accounts ${answered}/${list.length} btc positions ${btcPositions} with liq price ${positions.length} ` +
      `bands in range ${levels.topAbove.length + levels.topBelow.length} above ${levels.totalAbove.toFixed(0)} below ${levels.totalBelow.toFixed(0)} ` +
      `in ${Date.now() - started} ms${failed ? ` last error: ${failed}` : ""}`,
  );
  return { mark, rangePct: RANGE_PCT, positions: positions.length, btcPositions, wallets: answered, updatedAt: new Date().toISOString(), ...levels };
}

function schedule(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void run(), ms);
  timer.unref?.(); // never keeps the process alive on its own
}

function run() {
  if (!inflight) {
    inflight = build()
      .then((value) => {
        snapshot = value;
        writeJson("liq-clusters.json", value);
        schedule(EVERY_MS);
      })
      .catch((error) => {
        console.warn("[liq-clusters] rebuild failed, keeping the last snapshot:", error instanceof Error ? error.message : error);
        schedule(RETRY_MS);
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/**
 * The last snapshot, at once (saved on disk, so it survives restarts), or null before the very first one.
 * The first call starts the 5-minute rebuild loop; if the saved snapshot is already due, it rebuilds now.
 */
export function getLiqClusters(): LiqSummary | null {
  const last = loadSnapshot();
  if (!timer && !inflight) {
    const age = last ? Date.now() - Date.parse(last.updatedAt) : Infinity;
    if (age >= EVERY_MS) void run();
    else schedule(EVERY_MS - age);
  }
  return last;
}
