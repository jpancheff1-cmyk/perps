import type { FuturesQuote, TickerPrice } from "./types";
import { perpSymbol, UNIVERSE } from "./universe";

export type PriceCell = {
  coin: string;
  symbol: string;
  price: number | null;
  change24: number | null;
  open: boolean;
};

/** Universe coins, A to Z. Last price prefers the live ticker; 24h change comes from the same ticker row, then the slower quote cache. */
export function priceBoard(prices: readonly TickerPrice[], quotes: readonly FuturesQuote[], open: ReadonlySet<string>): PriceCell[] {
  const marks = new Map(prices.map((row) => [row.symbol.toUpperCase(), row]));
  const changes = new Map(quotes.map((row) => [row.coin, row]));
  return [...UNIVERSE]
    .sort((a, b) => a.localeCompare(b))
    .map((coin) => {
      const symbol = perpSymbol(coin);
      const quote = changes.get(coin);
      const mark = marks.get(symbol);
      return {
        coin,
        symbol,
        price: mark?.price ?? quote?.price ?? null,
        change24: mark?.change24 ?? quote?.change24 ?? null,
        open: open.has(coin),
      };
    });
}
