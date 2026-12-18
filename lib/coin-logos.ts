/**
 * Coin logos for the dashboard (18 Dec 2026: "put the logos of the coins instead of their first letter, same as on
 * Kraken ... take them from coinmarketcap"). Every bot coin (kx.COINS) maps to its CoinMarketCap id; the logo is
 * CoinMarketCap's static image for that id. If it fails to load, a real logo in public/coins is used, then the letter.
 * Ids checked against CoinMarketCap's listing on 18 Dec 2026 (PORTAL and MOVR from their coin pages).
 */
export const CMC_IDS: Record<string, number> = {
  BTC: 1, ETH: 1027, BNB: 1839, XRP: 52, SOL: 5426, HYPE: 32196, ZEC: 1437, DOGE: 74, LINK: 1975, ADA: 2010,
  XLM: 512, NEAR: 6535, BCH: 1831, LTC: 2, AVAX: 5805, UNI: 7083, SUI: 20947, HBAR: 4642, TAO: 22974, AAVE: 7278,
  PEPE: 24478, CRV: 6538, INJ: 7226, ENA: 30171, FET: 3773, SEI: 23149, DOT: 6636, ARB: 11841, POL: 28321, STRK: 22691,
  FIL: 2280, TIA: 22861, PUMP: 36507, DASH: 131, ONDO: 21159, RUNE: 4157, TRUMP: 35336, PORTAL: 29555, ICP: 8916,
  ATOM: 3794, ALGO: 4030, MON: 30495, LDO: 8000, APT: 21794, RENDER: 5690, ASTER: 36341, MOVR: 9285, ETC: 1321,
  VIRTUAL: 29420, OP: 11840,
};

/** public/coins files that are real logos (the other files there are text placeholders). Used only as a fallback. */
export const LOCAL_LOGOS = new Set([
  "AAVE", "ADA", "ATOM", "AVAX", "BCH", "BNB", "BTC", "CRV", "DOGE", "DOT",
  "ETH", "FIL", "LINK", "LTC", "SOL", "STX", "UNI", "XLM", "XRP", "ZEC",
]);

export function normalizeCoin(symbol: string): string {
  const coin = symbol.trim().toUpperCase();
  return coin === "XBT" ? "BTC" : coin === "MATIC" ? "POL" : coin;
}

export function cmcLogo(symbol: string): string | null {
  const id = CMC_IDS[normalizeCoin(symbol)];
  return id ? `https://s2.coinmarketcap.com/static/img/coins/64x64/${id}.png` : null;
}

export function localLogo(symbol: string): string | null {
  const coin = normalizeCoin(symbol);
  return LOCAL_LOGOS.has(coin) ? `/coins/${coin.toLowerCase()}.svg` : null;
}

/** Logo sources to try in order; empty means show the letter mark. */
export function logoSources(symbol: string): string[] {
  return [cmcLogo(symbol), localLogo(symbol)].filter((src): src is string => Boolean(src));
}
