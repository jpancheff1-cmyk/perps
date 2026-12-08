"use client";

import { useEffect, useState } from "react";
import { formatPrice } from "@/lib/format";
import type { StrategyChart } from "@/lib/strategy-chart";
import { UNIVERSE } from "@/lib/universe";

type Book = StrategyChart & { daily?: StrategyChart };

export function MarketChart({
  coin,
  onCoin,
  price,
  change24,
  onDay,
}: {
  coin: string;
  onCoin: (coin: string) => void;
  price: number | null;
  change24: number | null;
  onDay?: (stats: { high: number | null; low: number | null; volume: number }) => void;
}) {
  const [interval, setInterval] = useState<"4h" | "1d">("4h");
  const [chart, setChart] = useState<Book | null>(null);
  useEffect(() => {
    let cancel = false;
    setChart(null);
    void fetch(`/api/strategy?coin=${encodeURIComponent(coin)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: Book | null) => {
        if (!cancel) setChart(body);
      })
      .catch(() => {
        if (!cancel) setChart(null);
      });
    return () => {
      cancel = true;
    };
  }, [coin]);

  const shown = interval === "1d" && chart?.daily ? chart.daily : chart;
  const bars = chart?.candles.slice(-6) ?? [];
  const high = bars.length ? Math.max(...bars.map((bar) => bar.h)) : null;
  const low = bars.length ? Math.min(...bars.map((bar) => bar.l)) : null;
  const volume = bars.reduce((sum, bar) => sum + (bar.v ?? 0) * bar.c, 0);
  const last = price ?? shown?.candles.at(-1)?.c ?? null;
  useEffect(() => {
    onDay?.({ high, low, volume });
  }, [high, low, volume, onDay]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#181A20] text-[#EAECEF]">
      <div className="flex h-[30px] shrink-0 items-center gap-3 border-b border-[#232830] px-2 text-[11px] text-[#848E9C]">
        <label className="flex items-center gap-2">
          <span className="sr-only">Pair</span>
          <select aria-label="Pair" value={coin} onChange={(event) => onCoin(event.target.value)} className="h-6 bg-transparent text-[13px] font-semibold text-[#EAECEF]">
            {UNIVERSE.map((item) => (
              <option key={item} value={item} style={{ color: "#000", backgroundColor: "#fff", colorScheme: "light" }}>{item}/USD</option>
            ))}
          </select>
        </label>
        <span className={`text-[13px] font-semibold tabular-nums ${change24 == null ? "text-[#EAECEF]" : change24 >= 0 ? "text-[#0ECB81]" : "text-[#F6465D]"}`}>{last == null ? "—" : formatPrice(last)}</span>
        <span>Time</span>
        <button type="button" className={`rounded-sm px-1.5 ${interval === "4h" ? "bg-[#1E2329] text-[#FCD535]" : "hover:text-[#EAECEF]"}`} onClick={() => setInterval("4h")}>4H</button>
        <button type="button" className={`rounded-sm px-1.5 ${interval === "1d" ? "bg-[#1E2329] text-[#FCD535]" : "hover:text-[#EAECEF]"}`} onClick={() => setInterval("1d")}>1D</button>
        <span className="ml-1">MA(20) <b className="text-[#F0B90B]">{shown?.ema20.at(-1) == null ? "—" : formatPrice(shown.ema20.at(-1) as number)}</b></span>
        <span>MA(50) <b className="text-[#E377E6]">{shown?.ema50.at(-1) == null ? "—" : formatPrice(shown.ema50.at(-1) as number)}</b></span>
      </div>
      <div className="min-h-0 flex-1">{shown && shown.candles.length > 2 ? <CandlePane chart={shown} /> : <div className="grid h-full place-items-center text-[12px] text-[#848E9C]">Loading {coin}</div>}</div>
    </div>
  );
}

function CandlePane({ chart }: { chart: StrategyChart }) {
  const width = 1000;
  const priceH = 400;
  const candles = chart.candles.slice(-120);
  const ema20 = chart.ema20.slice(-candles.length);
  const ema50 = chart.ema50.slice(-candles.length);
  const gap = 16;
  const slots = candles.length + gap;
  const slot = width / slots;
  const x = (index: number) => index * slot + slot / 2;
  const highs = candles.map((candle) => candle.h);
  const lows = candles.map((candle) => candle.l);
  const hi = Math.max(...highs);
  const lo = Math.min(...lows);
  const pad = (hi - lo) * 0.08 || 1;
  const top = hi + pad;
  const bottom = lo - pad;
  const span = top - bottom;
  const yPrice = (price: number) => ((top - price) / span) * priceH;
  const volumes = candles.map((candle) => candle.v ?? 0);
  const maxVol = Math.max(...volumes, 1);
  const rsi = rsiSeries(candles.map((candle) => candle.c));
  const last = candles.at(-1);
  const lastUp = last != null && last.c >= (last.o ?? last.c);
  const path = (series: (number | null)[], mapY: (value: number) => number) => {
    let drawing = "";
    series.forEach((value, index) => {
      if (value == null) return;
      drawing += `${drawing ? "L" : "M"}${x(index).toFixed(1)} ${mapY(value).toFixed(1)} `;
    });
    return drawing;
  };
  const tagTop = last == null ? 0 : Math.min(priceH - 16, Math.max(0, yPrice(last.c) - 8));
  return (
    <div className="grid h-full min-h-0 grid-rows-[minmax(0,1fr)_14px_40px_14px_52px]" role="img" aria-label={`${chart.trend} 4h candles`}>
      <div className="relative min-h-0">
        <svg viewBox={`0 0 ${width} ${priceH}`} preserveAspectRatio="none" className="h-full w-full">
          {candles.map((candle, index) => {
            const open = candle.o ?? candles[index - 1]?.c ?? candle.c;
            const up = candle.c >= open;
            const color = up ? "#0ECB81" : "#F6465D";
            const bodyTop = yPrice(Math.max(open, candle.c));
            const bodyH = Math.max(1.2, Math.abs(yPrice(open) - yPrice(candle.c)));
            const bodyW = Math.max(1.4, slot * 0.62);
            return (
              <g key={candle.t}>
                <line x1={x(index)} x2={x(index)} y1={yPrice(candle.h)} y2={yPrice(candle.l)} stroke={color} strokeWidth="1" />
                <rect x={x(index) - bodyW / 2} y={bodyTop} width={bodyW} height={bodyH} fill={color} />
              </g>
            );
          })}
          <path d={path(ema20, yPrice)} fill="none" stroke="#F0B90B" strokeWidth="1.4" />
          <path d={path(ema50, yPrice)} fill="none" stroke="#E377E6" strokeWidth="1.4" />
          {last ? <line x1="0" x2={width} y1={yPrice(last.c)} y2={yPrice(last.c)} stroke={lastUp ? "#0ECB81" : "#F6465D"} strokeDasharray="4 3" strokeWidth="1" /> : null}
        </svg>
        <div className="pointer-events-none absolute inset-y-0 right-1 flex w-[64px] flex-col justify-between py-1 text-right text-[11px] leading-none text-[#B7BDC6]">
          <span>{formatPrice(hi)}</span>
          <span>{formatPrice((hi + lo) / 2)}</span>
          <span>{formatPrice(lo)}</span>
        </div>
        {last ? (
          <div className="pointer-events-none absolute right-1 rounded-sm px-1 text-[11px] font-semibold leading-4 text-white" style={{ top: `${(tagTop / priceH) * 100}%`, background: lastUp ? "#0ECB81" : "#F6465D" }}>
            {formatPrice(last.c)}
          </div>
        ) : null}
      </div>
      <div className="px-1 text-[10px] leading-[14px] text-[#848E9C]">Vol</div>
      <svg viewBox={`0 0 ${width} 40`} preserveAspectRatio="none" className="h-full w-full">
        {candles.map((candle, index) => {
          const open = candle.o ?? candles[index - 1]?.c ?? candle.c;
          const color = candle.c >= open ? "#0ECB81" : "#F6465D";
          const bodyW = Math.max(1.4, slot * 0.62);
          const barH = Math.max(1, (volumes[index] / maxVol) * 38);
          return <rect key={candle.t} x={x(index) - bodyW / 2} y={40 - barH} width={bodyW} height={barH} fill={color} opacity="0.85" />;
        })}
      </svg>
      <div className="px-1 text-[10px] leading-[14px] text-[#848E9C]">RSI</div>
      <div className="relative min-h-0">
        <svg viewBox={`0 0 ${width} 52`} preserveAspectRatio="none" className="h-full w-full">
          <line x1="0" x2={width} y1={52 * 0.3} y2={52 * 0.3} stroke="#2B3139" />
          <line x1="0" x2={width} y1={52 * 0.7} y2={52 * 0.7} stroke="#2B3139" />
          <path d={path(rsi, (value) => ((100 - value) / 100) * 52)} fill="none" stroke="#F0B90B" strokeWidth="1.3" />
        </svg>
        <div className="pointer-events-none absolute inset-y-0 right-1 flex w-[64px] flex-col justify-between py-0.5 text-right text-[11px] leading-none text-[#B7BDC6]">
          <span>70</span>
          <span>30</span>
        </div>
      </div>
    </div>
  );
}

function rsiSeries(closes: number[]): (number | null)[] {
  const out: (number | null)[] = Array.from({ length: closes.length }, () => null);
  if (closes.length < 15) return out;
  let gain = 0;
  let loss = 0;
  for (let index = 1; index <= 14; index += 1) {
    const delta = closes[index] - closes[index - 1];
    if (delta >= 0) gain += delta;
    else loss -= delta;
  }
  let avgGain = gain / 14;
  let avgLoss = loss / 14;
  const value = () => (avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss));
  out[14] = value();
  for (let index = 15; index < closes.length; index += 1) {
    const delta = closes[index] - closes[index - 1];
    avgGain = (avgGain * 13 + Math.max(delta, 0)) / 14;
    avgLoss = (avgLoss * 13 + Math.max(-delta, 0)) / 14;
    out[index] = value();
  }
  return out;
}
