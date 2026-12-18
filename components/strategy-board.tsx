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
  tsmom: "TSMOM short",
  tsmom_long: "TSMOM long",
  vwap_rej: "VWAP rejection",
  donchian55: "Donchian 55",
  cap_bounce: "Cap bounce",
  adx_brk: "ADX breakout",
  ichi_tk: "Ichimoku TK",
  div_hbear: "Div hidden bear",
  ema50_rej: "EMA50 rejection",
  lh_daily: "LH daily",
  bounce_catch: "Bounce catch",
  btc_w2b: "BTC w2b",
  bounce_catch_v2: "Bounce catch v2",
  ema20_reclaim: "EMA20 reclaim",
  squeeze_g7: "Squeeze G7",
  squeeze_g4: "Squeeze G4",
  rs_rot_h5: "RS rotation (dormant)",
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
    <table className="w-full table-fixed border-collapse text-[11px] leading-none">
      <colgroup>
        <col style={{ width: "98px" }} />
        <col style={{ width: "24px" }} />
        <col style={{ width: "30px" }} />
        <col style={{ width: "36px" }} />
        <col style={{ width: "30px" }} />
        <col style={{ width: "54px" }} />
        <col style={{ width: "54px" }} />
        <col style={{ width: "68px" }} />
      </colgroup>
      <thead>
        <tr className="text-left text-[9px] uppercase tracking-normal text-[#848E9C]">
          <th className="pr-2 pb-px font-medium">Strategy</th>
          <th className="px-0 pb-px text-right font-medium">Open</th>
          <th className="px-0 pb-px text-right font-medium">Today</th>
          <th className="px-0 pb-px text-right font-medium">Trades</th>
          <th className="px-1 pb-px text-right font-medium">Win</th>
          <th className="px-0.5 pb-px text-right font-medium">P&L today</th>
          <th className="px-0.5 pb-px text-right font-medium">P&L all</th>
          <th className="pb-px pl-1 text-right font-medium">Last signal</th>
        </tr>
      </thead>
      <tbody>
        {list.map((row) => {
          const on = active(row);
          return (
            <tr key={row.id} data-strategy={row.id} className={on ? "text-[#e7f6ff]" : "text-[#5f7d90]"}>
              <td title={row.id === "rs_rot_h5" ? "Dormant — bull mode only, not live yet" : (LABEL[row.id] ?? row.name)} className={`h-[14px] whitespace-nowrap normal-case ${row.id === "rs_rot_h5" ? "pr-0.5 text-[10px] tracking-tight" : "pr-2"} ${on ? "text-[#9fd8ff]" : ""}`}>{LABEL[row.id] ?? row.name}</td>
              <td className="h-[14px] px-0 text-right tabular-nums">{count(row.open)}</td>
              <td className="h-[14px] px-0 text-right tabular-nums">{count(row.closedToday)}</td>
              <td className="h-[14px] px-0 text-right tabular-nums">{count(row.trades)}</td>
              <td className="h-[14px] px-1 text-right tabular-nums">{formatWinRate(row.winRate)}</td>
              <td className={`h-[14px] px-0.5 text-right tabular-nums ${toneClass(row.pnlToday)}`}>{row.pnlToday == null ? "—" : formatUsd(row.pnlToday)}</td>
              <td className={`h-[14px] px-0.5 text-right tabular-nums ${toneClass(row.pnlAll)}`}>{row.pnlAll == null ? "—" : formatUsd(row.pnlAll)}</td>
              <td className="h-[14px] pl-1 text-right tabular-nums">{formatStrategySignal(row.lastSignal, now)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
