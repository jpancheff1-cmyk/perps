"use client";

import { useEffect, useState } from "react";
import { formatPct, formatPrice } from "@/lib/format";
import { priceBoard } from "@/lib/price-board";
import type { FuturesQuote, TickerPrice } from "@/lib/types";

const FLASH_MS = 1_400;
/** Seconds of scroll per coin. 46 coins take about 140s for one pass, slow enough to read. */
const SECONDS_PER_COIN = 3;

type Tick = "up" | "down";

/**
 * The red live feed, now moving prices for the whole universe: the same red strip, label and
 * marquee as the old liquidation feed. A price that just changed flashes green (up) or red (down).
 * Hover pauses the scroll (the .g-feed rule in globals.css). With reduced motion it is a static row you can scroll.
 */
export function PriceBoard({ prices, quotes, open, reduced = false }: { prices: TickerPrice[]; quotes: FuturesQuote[]; open: ReadonlySet<string>; reduced?: boolean }) {
  const cells = priceBoard(prices, quotes, open);
  const [seen, setSeen] = useState<{ source: TickerPrice[]; marks: Map<string, number>; ticks: Record<string, Tick> }>({ source: prices, marks: new Map(), ticks: {} });
  if (seen.source !== prices) {
    // Compare against the previous poll while rendering, so a new price shows its tick in the same frame.
    const marks = new Map<string, number>();
    const ticks: Record<string, Tick> = {};
    for (const cell of cells) {
      if (cell.price == null) continue;
      const before = seen.marks.get(cell.coin);
      if (before != null && before !== cell.price) ticks[cell.coin] = cell.price > before ? "up" : "down";
      marks.set(cell.coin, cell.price);
    }
    setSeen({ source: prices, marks, ticks });
  }
  const flash = seen.ticks;

  useEffect(() => {
    if (Object.keys(seen.ticks).length === 0) return;
    const id = window.setTimeout(() => setSeen((current) => ({ ...current, ticks: {} })), FLASH_MS);
    return () => window.clearTimeout(id);
  }, [seen]);

  const items = (copy: "a" | "b") =>
    cells.map((cell) => (
      <span
        key={`${copy}-${cell.coin}`}
        {...(copy === "a" ? { "data-price-coin": cell.coin } : { "aria-hidden": true })}
        className={`mr-6 inline-block rounded-sm px-1 ${cell.open ? "bg-[#6b1a2c] text-white ring-1 ring-[#ff8aa0]" : ""}`}
      >
        <span className={cell.open ? "font-bold text-white" : "text-[#ffc2cf]"}>{cell.coin}</span>{" "}
        <span
          className={`rounded-sm px-0.5 tabular-nums transition-colors duration-500 ${
            flash[cell.coin] === "up" ? "bg-[#39ff14]/30 text-[#b6ffa6]" : flash[cell.coin] === "down" ? "bg-[#ff2a6a]/45 text-white" : "text-[#ffe8ee]"
          }`}
        >
          {formatPrice(cell.price)}
        </span>{" "}
        <span className={`tabular-nums ${cell.change24 == null ? "text-[#ffc2cf]" : cell.change24 > 0 ? "text-[#39ff14]" : cell.change24 < 0 ? "text-[#ff8aa0]" : "text-[#ffe8ee]"}`}>{formatPct(cell.change24)}</span>
      </span>
    ));

  return (
    <div className="g-feed mt-4 flex min-h-11 items-center gap-3 overflow-hidden border border-[#312f62] bg-transparent px-3 text-[#b1afcd]">
      <span className="shrink-0 text-[12px] font-bold tracking-[0.4px] text-[#6f6c99] uppercase">Live feed</span>
      <div className="min-w-0 flex-1">
        <div className={`flex min-h-11 items-center text-[15px] font-semibold leading-normal tracking-wide uppercase ${reduced ? "overflow-x-auto" : "overflow-hidden"}`}>
          <div className={reduced ? "whitespace-nowrap py-2" : "ticker-track"} style={reduced ? undefined : { animationDuration: `${Math.round(cells.length * SECONDS_PER_COIN)}s` }}>
            {items("a")}
            {!reduced && items("b")}
          </div>
        </div>
      </div>
    </div>
  );
}
