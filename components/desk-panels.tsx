import { formatPrice, formatUsd, toneClass } from "@/lib/format";
import { pipelineHealth, type PipelineHealth } from "@/lib/pipeline";
import type { RecentClose } from "@/lib/recent-closes";
import { formatSofiaStamp } from "@/lib/time";
import type { ActivityItem } from "@/lib/types";

export function DeskPanels({ closes, items }: { closes: RecentClose[]; items: ActivityItem[] }) {
  const pipeline = pipelineHealth(items);
  return (
    <>
      <section id="closes" className="g-closes fui-panel flex flex-col gap-0.5 overflow-auto px-2.5 py-1">
        <Head title="Closed trades" tag={closes.length ? "KRAKEN" : "NO DATA"} tone={closes.length ? "green" : "yellow"} />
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
                  {formatUsd(trade.pnlUsd)} · {formatSofiaStamp(trade.closedAt)}
                </span>
              </p>
            ))}
          </div>
        )}
      </section>
      <section id="pipeline" className="g-pipeline fui-panel flex flex-col gap-0.5 overflow-auto px-2.5 py-1">
        <Head title="Pipeline" tag={pipeline.feedRun == null ? "NO DATA" : "FEED"} tone={pipeline.feedRun == null ? "yellow" : "cyan"} />
        <div className="grid gap-0.5">
          <Line label="4h feed" value={pipeline.feedRun == null ? "no data" : formatSofiaStamp(pipeline.feedRun)} />
          <Line label="Last signal" value={signalLabel(pipeline)} />
          {pipeline.stages.map((stage) => (
            <Line key={stage.name} label={stage.name} value={stage.status} />
          ))}
        </div>
      </section>
    </>
  );
}

function signalLabel(pipeline: PipelineHealth) {
  return pipeline.lastSignal == null ? "no data" : pipeline.lastSignal;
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

function Line({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex items-baseline justify-between gap-3 text-[14px] leading-tight uppercase">
      <span className="text-[#8fb4c9]">{label}</span>
      <span className="truncate text-[#e7f6ff]">{value}</span>
    </p>
  );
}
