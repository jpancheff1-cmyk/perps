/**
 * Coin logos for the dashboard (18 Dec 2026: "put the logos of the coins instead of their first letter, same as on Kraken").
 * 1. A real logo already in public/coins (LOCAL_LOGOS) is used as is.
 * 2. Otherwise the logo comes from CoinGecko's public /coins/markets API, fetched by the server at most once a day
 *    and cached in memory (COINGECKO_IDS maps the bot's tickers to CoinGecko ids).
 * 3. If neither is available the coin keeps its letter mark, so nothing breaks when CoinGecko is unreachable.
 */

/** public/coins files that are real logos (the other files there are text placeholders). */
export const LOCAL_LOGOS = new Set([
  "AAVE", "ADA", "ATOM", "AVAX", "BCH", "BNB", "BTC", "CRV", "DOGE", "DOT",
  "ETH", "FIL", "LINK", "LTC", "SOL", "STX", "UNI", "XLM", "XRP", "ZEC",
]);

/** Bot coins (kx.COINS) without a real local logo -> CoinGecko coin id. */
export const COINGECKO_IDS: Record<string, string> = {
  HYPE: "hyperliquid",
  NEAR: "near",
  SUI: "sui",
  HBAR: "hedera-hashgraph",
  TAO: "bittensor",
  PEPE: "pepe",
  ENA: "ethena",
  FET: "fetch-ai",
  SEI: "sei-network",
  INJ: "injective-protocol",
  ARB: "arbitrum",
  POL: "polygon-ecosystem-token",
  STRK: "starknet",
  TIA: "celestia",
  PUMP: "pump-fun",
  DASH: "dash",
  ONDO: "ondo-finance",
  RUNE: "thorchain",
  TRUMP: "official-trump",
  PORTAL: "portal-2",
  ICP: "internet-computer",
  ALGO: "algorand",
  MON: "monad",
  LDO: "lido-dao",
  APT: "aptos",
  RENDER: "render-token",
  ASTER: "aster-2",
  MOVR: "moonriver",
  ETC: "ethereum-classic",
  VIRTUAL: "virtual-protocol",
  OP: "optimism",
};

export function normalizeCoin(symbol: string): string {
  const coin = symbol.trim().toUpperCase();
  return coin === "XBT" ? "BTC" : coin;
}

export function localLogo(symbol: string): string | null {
  const coin = normalizeCoin(symbol);
  return LOCAL_LOGOS.has(coin) ? `/coins/${coin.toLowerCase()}.svg` : null;
}

const ALLOWED_HOSTS = new Set(["coin-images.coingecko.com", "assets.coingecko.com"]);

/** Keep only https image URLs on CoinGecko's own image hosts. */
export function safeLogoUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ALLOWED_HOSTS.has(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}

/** CoinGecko /coins/markets rows -> { TICKER: logo url } for the ids we asked for. */
export function logosFromMarkets(rows: unknown, ids: Record<string, string> = COINGECKO_IDS): Record<string, string> {
  if (!Array.isArray(rows)) return {};
  const tickerById = new Map(Object.entries(ids).map(([ticker, id]) => [id, ticker]));
  const out: Record<string, string> = {};
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const id = (row as { id?: unknown }).id;
    const ticker = typeof id === "string" ? tickerById.get(id) : undefined;
    const url = safeLogoUrl((row as { image?: unknown }).image);
    if (ticker && url) out[ticker] = url;
  }
  return out;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;
let cache: { at: number; logos: Record<string, string>; ok: boolean } | null = null;
let inflight: Promise<Record<string, string>> | null = null;

/** Server only. Cached a day on success, retried after 10 minutes on failure. Never throws. */
export async function getCoinLogos(now = Date.now()): Promise<Record<string, string>> {
  if (cache && now - cache.at < (cache.ok ? DAY_MS : RETRY_MS)) return cache.logos;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const ids = Object.values(COINGECKO_IDS).join(",");
      const url = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${encodeURIComponent(ids)}&per_page=100&page=1&sparkline=false`;
      const response = await fetch(url, { headers: { accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error(`CoinGecko ${response.status}`);
      const logos = logosFromMarkets(await response.json());
      const ok = Object.keys(logos).length > 0;
      cache = { at: Date.now(), logos: ok ? logos : cache?.logos ?? {}, ok };
    } catch {
      cache = { at: Date.now(), logos: cache?.logos ?? {}, ok: false };
    } finally {
      inflight = null;
    }
    return cache!.logos;
  })();
  return inflight;
}
