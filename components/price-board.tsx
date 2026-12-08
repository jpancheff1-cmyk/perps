"use client";

import { useEffect, useRef, useState } from "react";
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
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = track.current;
    const limit = node?.parentElement?.clientWidth ?? 0;
    if (!node || limit <= 0) return;
    let used = 0;
    for (const child of node.children) {
      const el = child as HTMLElement;
      el.style.display = "";
      if (el.getAttribute("aria-hidden") === "true") {
        el.style.display = "none";
        continue;
      }
      used += el.offsetWidth;
      if (used > limit) el.style.display = "none";
    }
  }, [cells, reduced]);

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
        className={`mr-4 inline-block rounded-sm px-1 text-[11px] ${cell.open ? "bg-[#1E2329] text-white ring-1 ring-[#F0B90B]" : ""}`}
      >
        <span className={cell.open ? "font-bold text-[#FCD535]" : "text-[#B7BDC6]"}>{cell.coin}</span>{" "}
        <span
          className={`rounded-sm px-0.5 tabular-nums transition-colors duration-500 ${
            flash[cell.coin] === "up" ? "bg-[#0ECB81]/30 text-[#0ECB81]" : flash[cell.coin] === "down" ? "bg-[#F6465D]/45 text-white" : "text-[#EAECEF]"
          }`}
        >
          {formatPrice(cell.price)}
        </span>{" "}
        <span className={`tabular-nums ${cell.change24 == null ? "text-[#848E9C]" : cell.change24 > 0 ? "text-[#0ECB81]" : cell.change24 < 0 ? "text-[#F6465D]" : "text-[#EAECEF]"}`}>{formatPct(cell.change24)}</span>
      </span>
    ));

  return (
    <div className="g-feed flex min-h-11 items-center gap-3 overflow-hidden border border-[#2B3139] bg-[#0B0E11] px-3 text-[#EAECEF]">
      <span className="shrink-0 text-[12px] font-bold text-[#F0B90B]">● Live feed</span>
      <div className="min-w-0 flex-1">
        <div className={`flex min-h-11 items-center text-[15px] font-semibold leading-normal tracking-wide uppercase ${reduced ? "overflow-x-auto" : "overflow-hidden"}`}>
          <div ref={track} className={reduced ? "whitespace-nowrap py-2" : "ticker-track"} style={reduced ? undefined : { animationDuration: `${Math.round(cells.length * SECONDS_PER_COIN)}s` }}>
            {items("a")}
            {!reduced && items("b")}
          </div>
        </div>
      </div>
    </div>
  );
}
