"use client";

import { formatUsd, toneClass } from "@/lib/format";
import { formatStrategySignal, formatWinRate, strategyBoard, type StrategyStat } from "@/lib/strategy-board";
import { applyLiveCloseStats } from "@/lib/strategy-live-stats";
import type { RecentClose } from "@/lib/types";

export const LABEL: Record<string, string> = {
  trend: "Trend 4h",
  bb_fade: "BB fade",
  btc_catchup: "BTC catch-up",
  trend_8h: "Trend 8h",
  trend_off1: "Trend off1",
  trend_off2: "Trend off2",
  trend_off3: "Trend off3",
  short_lh: "Short LH",
  short_fund: "Short fund",
  cap_long: "cap_long",
};

function count(value: number | null) {
  return value == null ? "—" : String(value);
}

function active(row: StrategyStat) {
  return (row.open != null && row.open > 0) || (row.closedToday != null && row.closedToday > 0) || (row.trades != null && row.trades > 0) || (row.pnlToday != null && row.pnlToday !== 0) || (row.pnlAll != null && row.pnlAll !== 0) || row.winRate != null || row.lastSignal != null;
}

export function StrategyRows({ rows, closes, now = Date.now() }: { rows?: StrategyStat[] | null; closes?: RecentClose[] | null; now?: number }) {
  const base = rows ?? strategyBoard(null);
  const list = closes != null ? applyLiveCloseStats(base, closes) : base;
  return (
    <div className="rt-tiles grid grid-cols-2 gap-3 min-[900px]:grid-cols-5">
      <h3 className="sr-only">Strategy</h3>
      {list.map((row) => {
        const on = active(row);
        return (
          <article key={row.id} data-strategy={row.id} className={`relative min-h-[168px] overflow-hidden rounded-[10px] border border-[#312f62] bg-[rgba(18,16,48,0.45)] p-3 ${on ? "" : "opacity-70"}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-[#b1afcd]">{LABEL[row.id] ?? row.name}</span>
              <span className={`text-[9px] font-bold tracking-[0.5px] uppercase ${on ? "text-[#50e3c2]" : "text-[#59588d]"}`}>{on ? "Live" : "Live · idle"}</span>
            </div>
            <p className="mt-3 text-[10px] tracking-[0.4px] text-[#59588d] uppercase">P&L today</p>
            <p className={`text-[21px] tabular-nums ${toneClass(row.pnlToday)}`}>{row.pnlToday == null ? "—" : formatUsd(row.pnlToday)}</p>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
              <div><dt className="text-[9px] tracking-[0.4px] text-[#59588d] uppercase">Open</dt><dd className="text-[#7877b1]">{count(row.open)}</dd></div>
              <div><dt className="text-[9px] tracking-[0.4px] text-[#59588d] uppercase">Today</dt><dd className="text-[#7877b1]">{count(row.closedToday)}</dd></div>
              <div><dt className="text-[9px] tracking-[0.4px] text-[#59588d] uppercase">Trades</dt><dd className="text-[#7877b1]">{count(row.trades)}</dd></div>
              <div><dt className="text-[9px] tracking-[0.4px] text-[#59588d] uppercase">Win</dt><dd className="text-[#7877b1]">{formatWinRate(row.winRate)}</dd></div>
              <div className="col-span-2"><dt className="text-[9px] tracking-[0.4px] text-[#59588d] uppercase">P&L all</dt><dd className={`tabular-nums ${toneClass(row.pnlAll)}`}>{row.pnlAll == null ? "—" : formatUsd(row.pnlAll)}</dd></div>
              <div className="col-span-3"><dt className="text-[9px] tracking-[0.4px] text-[#59588d] uppercase">Last signal</dt><dd className="text-[#b1afcd]">{formatStrategySignal(row.lastSignal, now)}</dd></div>
            </dl>
          </article>
        );
      })}
    </div>
  );
}
