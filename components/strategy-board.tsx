"use client";

import { formatUsd } from "@/lib/format";
import { strategyBoard } from "@/lib/strategy-board";
import { formatSofiaTime } from "@/lib/time";

function count(value: number | null) {
  return value == null ? "—" : String(value);
}

function money(value: number | null) {
  return value == null ? "—" : formatUsd(value);
}

function when(value: number | null) {
  return value == null ? "—" : formatSofiaTime(value).slice(0, 5);
}

export function StrategyRows() {
  const rows = strategyBoard();
  return (
    <ul className="mb-1 space-y-0.5 text-[10px] uppercase">
      {rows.map((row) => (
        <li key={row.id} data-strategy={row.id} className="flex flex-wrap gap-x-2 leading-tight text-[#d7eef8]">
          <span className="text-[#9fd8ff]">{row.name}</span>
          <span>open {count(row.open)}</span>
          <span>today {count(row.closedToday)}</span>
          <span>win {row.winRate == null ? "—" : `${row.winRate.toFixed(0)}%`}</span>
          <span>pnl {money(row.pnlToday)}</span>
          <span>all {money(row.pnlAll)}</span>
          <span>signal {when(row.lastSignal)}</span>
        </li>
      ))}
    </ul>
  );
}
