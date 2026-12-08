"use client";

import { useEffect, useState } from "react";
import { formatPrice } from "@/lib/format";
import type { StrategyChart } from "@/lib/strategy-chart";
import { UNIVERSE } from "@/lib/universe";

export function MarketChart({ coin, onCoin }: { coin: string; onCoin: (coin: string) => void }) {
  const [chart, setChart] = useState<StrategyChart | null>(null);
  useEffect(() => {
    let cancel = false;
    setChart(null);
    void fetch(`/api/strategy?coin=${encodeURIComponent(coin)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: StrategyChart | null) => {
        if (!cancel) setChart(body);
      })
      .catch(() => {
        if (!cancel) setChart(null);
      });
    return () => {
      cancel = true;
    };
  }, [coin]);

  const last = chart?.candles.at(-1);
  const prev = chart?.candles.at(-2);
  const change = last && prev && prev.c ? ((last.c - prev.c) / prev.c) * 100 : null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#0B0E11] text-[#EAECEF]">
      <div className="flex shrink-0 items-center gap-3 border-b border-[#2B3139] px-2 py-1">
        <label className="flex items-center gap-1 text-[13px] font-semibold">
          <span className="sr-only">Pair</span>
          <select
            aria-label="Pair"
            value={coin}
            onChange={(event) => onCoin(event.target.value)}
            className="h-7 rounded-sm border border-[#2B3139] bg-[#1E2329] px-2 text-[14px] font-bold text-[#F0B90B]"
          >
            {UNIVERSE.map((item) => (
              <option key={item} value={item}>
                {item}/USD
              </option>
            ))}
          </select>
        </label>
        <span className="text-[18px] font-semibold tabular-nums">{last ? formatPrice(last.c) : "—"}</span>
        <span className={`text-[12px] tabular-nums ${change == null ? "text-[#848E9C]" : change >= 0 ? "text-[#0ECB81]" : "text-[#F6465D]"}`}>
          {change == null ? "—" : `${change >= 0 ? "+" : ""}${change.toFixed(2)}%`}
        </span>
        <span className="ml-auto text-[11px] text-[#848E9C]">4h · EMA 20 / 50 · Vol · RSI 14</span>
      </div>
      <div className="min-h-0 flex-1">{chart && chart.candles.length > 2 ? <CandlePane chart={chart} /> : <div className="grid h-full place-items-center text-[12px] text-[#848E9C]">Loading {coin}</div>}</div>
    </div>
  );
}

function CandlePane({ chart }: { chart: StrategyChart }) {
  const width = 720;
  const height = 420;
  const priceH = 250;
  const volTop = 262;
  const volH = 52;
  const rsiTop = 328;
  const rsiH = 78;
  const padL = 8;
  const padR = 54;
  const candles = chart.candles;
  const highs = candles.map((candle) => candle.h);
  const lows = candles.map((candle) => candle.l);
  const min = Math.min(...lows);
  const max = Math.max(...highs);
  const span = max - min || 1;
  const plotW = width - padL - padR;
  const slot = plotW / candles.length;
  const x = (index: number) => padL + index * slot + slot / 2;
  const yPrice = (price: number) => 8 + ((max - price) / span) * (priceH - 16);
  const volumes = candles.map((candle) => candle.v ?? 0);
  const maxVol = Math.max(...volumes, 1);
  const rsi = rsiSeries(candles.map((candle) => candle.c));
  const path = (series: (number | null)[]) => {
    let drawing = "";
    series.forEach((value, index) => {
      if (value == null) return;
      drawing += `${drawing ? "L" : "M"}${x(index).toFixed(1)} ${yPrice(value).toFixed(1)} `;
    });
    return drawing;
  };
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full" role="img" aria-label={`${chart.trend} 4h candles`}>
      {candles.map((candle, index) => {
        const open = candle.o ?? candles[index - 1]?.c ?? candle.c;
        const up = candle.c >= open;
        const color = up ? "#0ECB81" : "#F6465D";
        const bodyTop = yPrice(Math.max(open, candle.c));
        const bodyH = Math.max(1, Math.abs(yPrice(open) - yPrice(candle.c)));
        return (
          <g key={candle.t}>
            <line x1={x(index)} x2={x(index)} y1={yPrice(candle.h)} y2={yPrice(candle.l)} stroke={color} strokeWidth="1" />
            <rect x={x(index) - Math.max(1, slot * 0.32)} y={bodyTop} width={Math.max(1.5, slot * 0.64)} height={bodyH} fill={color} />
            <rect x={x(index) - Math.max(1, slot * 0.32)} y={volTop + volH - (volumes[index] / maxVol) * (volH - 4)} width={Math.max(1.5, slot * 0.64)} height={Math.max(1, (volumes[index] / maxVol) * (volH - 4))} fill={color} opacity="0.85" />
          </g>
        );
      })}
      <path d={path(chart.ema20)} fill="none" stroke="#F0B90B" strokeWidth="1.4" />
      <path d={path(chart.ema50)} fill="none" stroke="#7B61FF" strokeWidth="1.4" />
      <text x={padL} y={volTop - 2} fill="#848E9C" fontSize="10">Vol</text>
      <text x={padL} y={rsiTop - 2} fill="#848E9C" fontSize="10">RSI</text>
      <line x1={padL} x2={width - padR} y1={rsiTop + rsiH * 0.3} y2={rsiTop + rsiH * 0.3} stroke="#2B3139" />
      <line x1={padL} x2={width - padR} y1={rsiTop + rsiH * 0.7} y2={rsiTop + rsiH * 0.7} stroke="#2B3139" />
      <path
        d={rsi.map((value, index) => (value == null ? "" : `${index === rsi.findIndex((item) => item != null) ? "M" : "L"}${x(index).toFixed(1)} ${(rsiTop + ((100 - value) / 100) * rsiH).toFixed(1)} `)).join("")}
        fill="none"
        stroke="#F0B90B"
        strokeWidth="1.3"
      />
      <text x={width - padR + 4} y={16} fill="#848E9C" fontSize="10">{formatPrice(max)}</text>
      <text x={width - padR + 4} y={priceH - 4} fill="#848E9C" fontSize="10">{formatPrice(min)}</text>
    </svg>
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
