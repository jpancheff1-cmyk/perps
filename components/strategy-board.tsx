"use client";

import { formatUsd, toneClass } from "@/lib/format";
import { formatStrategySignal, formatWinRate, strategyBoard, type StrategyStat } from "@/lib/strategy-board";

function count(value: number | null) {
  return value == null ? "—" : String(value);
}

export function StrategyRows({ rows, now = Date.now() }: { rows?: StrategyStat[] | null; now?: number }) {
  const list = rows ?? strategyBoard(null);
  return (
    <ul className="mb-1 space-y-0.5 text-[10px] uppercase">
      {list.map((row) => (
        <li key={row.id} data-strategy={row.id} className="flex flex-wrap gap-x-2 leading-tight text-[#d7eef8]">
          <span className="text-[#9fd8ff]">{row.name}</span>
          <span>open {count(row.open)}</span>
          <span>today {count(row.closedToday)}</span>
          <span>win {formatWinRate(row.winRate)}</span>
          <span className={toneClass(row.pnlToday)}>pnl {row.pnlToday == null ? "—" : formatUsd(row.pnlToday)}</span>
          <span className={toneClass(row.pnlAll)}>all {row.pnlAll == null ? "—" : formatUsd(row.pnlAll)}</span>
          <span>signal {formatStrategySignal(row.lastSignal, now)}</span>
        </li>
      ))}
    </ul>
  );
}
