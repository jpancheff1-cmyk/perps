"use client";

import { formatPct, formatPrice } from "@/lib/format";
import { priceBoard } from "@/lib/price-board";
import type { FuturesQuote, TickerPrice } from "@/lib/types";

export function PriceBoard({ prices, quotes, open }: { prices: TickerPrice[]; quotes: FuturesQuote[]; open: ReadonlySet<string> }) {
  const cells = priceBoard(prices, quotes, open);
  return (
    <div className="trade-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(7.4rem,1fr))] gap-x-2 gap-y-px">
        {cells.map((cell) => (
          <div key={cell.coin} data-price-coin={cell.coin} className={`flex items-baseline justify-between gap-1 px-1 text-[11px] leading-tight tabular-nums ${cell.open ? "bg-[#10283a] text-[#f4fbff]" : "text-[#8fb4c9]"}`}>
            <span className={cell.open ? "text-[#9fd8ff]" : "text-[#d7eef8]"}>{cell.coin}</span>
            <span className="text-[#e7f6ff]">{formatPrice(cell.price)}</span>
            <span className={cell.change24 == null ? "" : cell.change24 > 0 ? "text-[#39ff14]" : cell.change24 < 0 ? "text-[#ff5a7a]" : "text-[#d7eef8]"}>{formatPct(cell.change24)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
