import { formatPrice, formatUsd, toneClass } from "@/lib/format";
import { lastPaperboyScan } from "@/lib/pipeline";
import type { RecentClose } from "@/lib/recent-closes";
import { formatSofiaStamp } from "@/lib/time";
import type { ActivityItem } from "@/lib/types";

export function DeskPanels({ closes, items, lastFillAt }: { closes: RecentClose[]; items: ActivityItem[]; lastFillAt: number | null }) {
  const scan = lastPaperboyScan(items);
  return (
    <>
      <section id="closes" className="g-closes fui-panel flex h-full max-h-[160px] min-h-0 flex-col px-2.5 py-1">
        <Head title="Closed trades" tag={closes.length ? "KRAKEN" : "NO DATA"} tone={closes.length ? "green" : "yellow"} />
        <p className="flex shrink-0 items-baseline justify-between gap-2 text-[10px] leading-tight uppercase text-[#8fb4c9]">
          <span className="min-w-0 truncate">Coin · side · entry → exit</span>
          <span className="shrink-0">P&L · close</span>
        </p>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {closes.length === 0 ? (
            <p className="text-[13px] leading-tight text-[#d7eef8]">no data</p>
          ) : (
            <div className="grid gap-0.5">
              {closes.map((trade) => (
                <p key={`${trade.closedAt}-${trade.coin}-${trade.side}`} className="flex items-baseline justify-between gap-2 text-[12px] leading-tight uppercase">
                  <span className="min-w-0 truncate text-[#e7f6ff]">
                    {trade.coin} {trade.side} {formatPrice(trade.entry)} → {formatPrice(trade.exit)}
                  </span>
                  <span className={`shrink-0 tabular-nums ${toneClass(trade.pnlUsd)}`}>
                    {formatUsd(trade.pnlUsd)}{trade.estimate ? " est" : ""} · {formatSofiaStamp(trade.closedAt)}
                  </span>
                </p>
              ))}
            </div>
          )}
        </div>
      </section>
      <section id="pipeline" className="g-pipeline fui-panel flex items-center px-2.5 py-1">
        <p className="min-w-0 truncate text-[13px] leading-tight text-[#d7eef8]">
          Last scan: {when(scan)} · Last trade: {when(lastFillAt)}
        </p>
      </section>
    </>
  );
}

function when(ms: number | null) {
  return ms == null ? "—" : formatSofiaStamp(ms).replace(",", "");
}

function Head({ title, tag, tone = "cyan" }: { title: string; tag: string; tone?: "cyan" | "green" | "yellow" }) {
  const color = tone === "green" ? "text-[#39ff14]" : tone === "yellow" ? "text-[#ffcc00]" : "text-[#00f0ff]";
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="truncate text-[11px] tracking-[0.12em] text-[#9fd8ff] uppercase">{title}</h2>
      <span className={`shrink-0 text-[10px] uppercase ${color}`}>{tag}</span>
    </div>
  );
}
