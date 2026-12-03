"use client";

import { useEffect, useState } from "react";
import { formatSofiaTime } from "@/lib/time";
import type { FadeRow, SignalRow, SignalWatch } from "@/lib/types";

const TONE: Record<SignalRow["status"], string> = {
  ready: "text-[#39ff14]",
  near: "text-[#ffcc00]",
  no: "text-[#8fb4c9]",
  in: "text-[#00f0ff]",
};

export function SignalClock({ watch, now }: { watch: SignalWatch | null; now: number }) {
  const [tick, setTick] = useState(now);
  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const updated = watch?.updatedAt != null ? formatSofiaTime(watch.updatedAt).slice(0, 5) : "—";
  return (
    <div className="flex shrink-0 items-baseline gap-2">
      <span className="text-[12px] font-bold leading-none text-[#ffcc00] tabular-nums">{clock(watch?.nextClose ?? now, tick)}</span>
      <span className="text-[10px] text-[#9fd8ff]">Updated {updated} Sofia</span>
    </div>
  );
}

export function SignalWatchPanel({ watch, now, paper = false }: { watch: SignalWatch | null; now: number; paper?: boolean }) {
  return (
    <div className="signal-watch mt-0.5 flex min-h-[148px] flex-1 flex-col border-t border-[#1c3b55] pt-0.5">
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-x-3 min-[1180px]:grid-cols-2">
        <TrendTable rows={watch?.rows ?? []} paper={paper} />
        <FadeTable rows={watch?.fades ?? []} paper={paper} />
      </div>
    </div>
  );
}

function TrendTable({ rows, paper }: { rows: SignalRow[]; paper: boolean }) {
  const [sort, setSort] = useState<"score" | "coin" | "adx">("score");
  const ordered = rows.slice().sort((a, b) => {
    if (sort === "coin") return a.coin.localeCompare(b.coin);
    if (sort === "adx") return (b.adx ?? -1) - (a.adx ?? -1) || a.coin.localeCompare(b.coin);
    return (b.score ?? -1) - (a.score ?? -1) || a.coin.localeCompare(b.coin);
  });
  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <div className="text-[10px] tracking-[0.14em] text-[#00f0ff] uppercase">Trend</div>
      <div className="signal-sort mb-1 flex gap-1 min-[1180px]:hidden">
        <button type="button" onClick={() => setSort("score")} className="px-2 text-[11px] uppercase text-[#9fd8ff]">Score</button>
        <button type="button" onClick={() => setSort("coin")} className="px-2 text-[11px] uppercase text-[#9fd8ff]">Coin</button>
        <button type="button" onClick={() => setSort("adx")} className="px-2 text-[11px] uppercase text-[#9fd8ff]">Adx</button>
      </div>
      <div className="signal-head grid grid-cols-[52px_36px_28px_52px_36px_1fr] gap-1 text-[10px] uppercase text-[#5f7d90]">
        <button type="button" onClick={() => setSort("coin")} className="text-left">Coin</button>
        <span>4h</span>
        <span>D50</span>
        <button type="button" onClick={() => setSort("adx")} className="text-left">Adx</button>
        <button type="button" onClick={() => setSort("score")} className="text-left">Score</button>
        <span />
      </div>
      <div className="signal-list trade-scroll min-h-0 flex-1 overflow-y-auto">
        {ordered.map((row) => (
          <div key={row.coin} className="signal-row grid grid-cols-[52px_36px_28px_52px_36px_1fr] gap-1 py-0.5 text-[11px] uppercase">
            <span className="text-[#e7f6ff]">{row.coin}</span>
            <span className={row.trend === "up" ? "text-[#39ff14]" : row.trend === "down" ? "text-[#ff2a6a]" : "text-[#8fb4c9]"}>{row.trend === "up" ? "Up" : row.trend === "down" ? "Down" : "—"}</span>
            <span className={row.dailySide ? "text-[#39ff14]" : "text-[#8fb4c9]"}>{row.dailySide == null ? "—" : row.dailySide ? "Yes" : "No"}</span>
            <span className={row.adx != null && row.adx > 30 ? "text-[#ffcc00]" : "text-[#d7f6ff]"}>{row.adx == null ? "—" : formatAdx(row.adx)}</span>
            <span className="text-[#e7f6ff] tabular-nums">{row.score == null ? "—" : row.score}</span>
            <span className={`${row.preview ? TONE.ready : TONE[row.status]} normal-case`}>{statusLabel(row, paper)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function FadeTable({ rows, paper }: { rows: FadeRow[]; paper: boolean }) {
  const [sort, setSort] = useState<"score" | "coin" | "adx">("score");
  const ordered = rows.slice().sort((a, b) => {
    if (sort === "coin") return a.coin.localeCompare(b.coin);
    if (sort === "adx") return (b.adx ?? -1) - (a.adx ?? -1) || a.coin.localeCompare(b.coin);
    return (b.score ?? -1) - (a.score ?? -1) || a.coin.localeCompare(b.coin);
  });
  return (
    <div className="flex min-h-0 min-w-0 flex-col min-[1180px]:border-l min-[1180px]:border-[#1c3b55] min-[1180px]:pl-2">
      <div className="text-[10px] tracking-[0.14em] text-[#00f0ff] uppercase">Fade</div>
      <div className="signal-sort mb-1 flex gap-1 min-[1180px]:hidden">
        <button type="button" onClick={() => setSort("score")} className="px-2 text-[11px] uppercase text-[#9fd8ff]">Score</button>
        <button type="button" onClick={() => setSort("coin")} className="px-2 text-[11px] uppercase text-[#9fd8ff]">Coin</button>
        <button type="button" onClick={() => setSort("adx")} className="px-2 text-[11px] uppercase text-[#9fd8ff]">Adx</button>
      </div>
      <div className="fade-head grid grid-cols-[46px_42px_40px_46px_32px_minmax(0,1fr)] gap-1 text-[10px] uppercase text-[#5f7d90]">
        <button type="button" onClick={() => setSort("coin")} className="text-left">Coin</button>
        <span title="Bollinger side">BB</span>
        <span title="Prior 4h RSI(14)">RSI</span>
        <button type="button" onClick={() => setSort("adx")} className="text-left" title="ADX(14), fade wants it under 20">Adx</button>
        <button type="button" onClick={() => setSort("score")} className="text-left">Score</button>
        <span />
      </div>
      <div className="signal-list trade-scroll min-h-0 flex-1 overflow-y-auto">
        {ordered.map((row) => (
          <div key={row.coin} className="fade-row grid grid-cols-[46px_42px_40px_46px_32px_minmax(0,1fr)] gap-1 py-0.5 text-[11px] uppercase">
            <span className="text-[#e7f6ff]">{row.coin}</span>
            <span className={row.side === "long" ? "text-[#39ff14]" : row.side === "short" ? "text-[#ff2a6a]" : "text-[#8fb4c9]"}>{row.side === "long" ? "Long" : row.side === "short" ? "Short" : "—"}</span>
            <span className={rsiHot(row) ? "text-[#ffcc00]" : "text-[#d7f6ff]"}>{row.rsi == null ? "—" : formatLine(row.rsi, row.side === "short" ? 70 : 30)}</span>
            <span className={row.adx != null && row.adx < 20 ? "text-[#ffcc00]" : "text-[#d7f6ff]"}>{row.adx == null ? "—" : formatLine(row.adx, 20)}</span>
            <span className="text-[#e7f6ff] tabular-nums">{row.score == null ? "—" : row.score}</span>
            <span className={`${row.preview ? TONE.ready : TONE[row.status]} min-w-0 normal-case`}>{fadeStatusLabel(row, paper)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const MISS = { cross: "cross", adx: "ADX", daily: "daily", history: "history", btc: "BTC trend" } as const;
const FADE_MISS = { band: "band", reclaim: "reclaim", rsi: "RSI", adx: "ADX", history: "history" } as const;

function formatAdx(value: number) {
  const rounded = value.toFixed(1);
  if (value <= 30 && Number(rounded) >= 30) return value.toFixed(2);
  return rounded;
}

/** Keep a tenth from rounding across the pass line and looking like the other side. */
function formatLine(value: number, line: number) {
  const rounded = value.toFixed(1);
  const shown = Number(rounded);
  if ((value < line && shown >= line) || (value > line && shown <= line)) return value.toFixed(2);
  return rounded;
}

function rsiHot(row: FadeRow) {
  if (row.rsi == null || row.side == null) return false;
  return row.side === "long" ? row.rsi < 30 : row.rsi > 70;
}

function statusLabel(row: SignalRow, paper: boolean) {
  if (row.status === "in") return paper ? "In position · PAPER" : "In position";
  if (row.preview) return "Ready (if it holds at close)";
  if (row.missing.includes("btc")) return "Blocked · BTC trend";
  if (row.missing.includes("history")) return "No · history";
  const miss = row.missing.map((item) => MISS[item]).join(", ");
  if (row.status === "ready") return "Ready";
  if (row.status === "near") return miss ? `Near · ${miss}` : "Near";
  return miss ? `No · ${miss}` : "No";
}

function fadeStatusLabel(row: FadeRow, paper: boolean) {
  if (row.status === "in") return paper ? "In position · PAPER" : "In position";
  if (row.preview) return "Ready (if it holds at close)";
  if (row.missing.includes("history")) return "No · history";
  const miss = row.missing.map((item) => FADE_MISS[item]).join(", ");
  if (row.status === "ready") return "Ready";
  if (row.status === "near") return miss ? `Near · ${miss}` : "Near";
  return miss ? `No · ${miss}` : "No";
}

function clock(at: number, now: number) {
  const left = Math.max(0, at - now);
  const hours = Math.floor(left / 3_600_000);
  const minutes = Math.floor((left % 3_600_000) / 60_000);
  const seconds = Math.floor((left % 60_000) / 1000);
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
