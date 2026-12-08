import { formatPrice, formatUsd, toneClass } from "@/lib/format";
import type { RecentClose } from "@/lib/recent-closes";
import { todaySummary } from "@/lib/today-summary";
import { formatSofiaStamp } from "@/lib/time";
import type { AccountPayload } from "@/lib/types";

export function DeskPanels({
  closes,
  account,
  entries,
  entriesCap,
  now,
}: {
  closes: RecentClose[];
  account: AccountPayload | null;
  entries: number | null;
  entriesCap: number | null;
  now: number;
}) {
  return (
    <section id="closes" className="g-closes fui-panel flex h-full max-h-[160px] min-h-0 flex-col px-2.5 py-1">
      <Head title="Closed trades" tag={closes.length ? "LIVE KRAKEN" : "NO DATA"} tone={closes.length ? "green" : "yellow"} />
      <p className="flex shrink-0 items-baseline justify-between gap-2 text-[10px] leading-tight uppercase text-[#8fb4c9]">
        <span className="min-w-0 truncate">Coin · side · entry → exit</span>
        <span className="shrink-0">P&L · close</span>
      </p>
      <div className="trade-scroll min-h-0 flex-1 overflow-y-auto">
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
  );
}

export function SinceDec({
  closes,
  account,
  entries,
  entriesCap,
  now,
}: {
  closes: RecentClose[];
  account: AccountPayload | null;
  entries: number | null;
  entriesCap: number | null;
  now: number;
}) {
  const today = todaySummary({ closes, account, entries, entriesCap, now });
  return (
    <section id="pipeline" className="g-pipeline fui-panel flex min-h-0 flex-col px-2.5 py-1">
      <Head title="Since 3 Dec 00:00 Sofia" tag="LIVE KRAKEN" tone="green" />
      <div data-today className="grid min-h-0 flex-1 grid-cols-2 content-center gap-x-3 gap-y-1">
          <Stat label="Net P&L" tone={toneClass(today.net)} big>
            {formatUsd(today.net)}
          </Stat>
          <Stat label="Trades closed">{today.closed ? String(today.closed) : "—"}</Stat>
          <Stat label="Wins / losses">
            {today.wins == null || today.losses == null ? (
              "—"
            ) : (
              <>
                <span className="text-[#3DDC97]">{today.wins}</span>
                <span className="text-[#8fb4c9]"> / </span>
                <span className="text-[#fb7185]">{today.losses}</span>
              </>
            )}
          </Stat>
          <Stat label="Win rate" tone={today.winRate == null ? "" : today.winRate >= 50 ? "text-[#3DDC97]" : "text-[#fb7185]"}>
            {today.winRate == null ? "—" : `${today.winRate.toFixed(1)}%`}
          </Stat>
          <Stat label="Best trade">{extreme(today.best)}</Stat>
          <Stat label="Worst trade">{extreme(today.worst)}</Stat>
          <Stat label="Open positions">
            {today.open == null ? (
              "—"
            ) : (
              <>
                {today.open}
                {today.open > 0 ? <span className={`ml-1 ${toneClass(today.unrealized)}`}>{formatUsd(today.unrealized)}</span> : null}
              </>
            )}
          </Stat>
          <Stat label="Entries today">{today.entries == null ? "—" : `${today.entries} / ${today.entriesCap ?? "—"}`}</Stat>
      </div>
    </section>
  );
}

function extreme(row: { coin: string; pnl: number } | null) {
  if (!row) return "—";
  return (
    <>
      <span className="text-[#e7f6ff]">{row.coin}</span> <span className={toneClass(row.pnl)}>{formatUsd(row.pnl)}</span>
    </>
  );
}

function Stat({ label, tone = "", big = false, children }: { label: string; tone?: string; big?: boolean; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-[9px] leading-tight tracking-[0.1em] text-[#5f7d90] uppercase">{label}</div>
      <div className={`truncate leading-tight font-bold tabular-nums ${big ? "text-[17px]" : "text-[13px]"} ${tone || "text-[#e7f6ff]"}`}>{children}</div>
    </div>
  );
}

function Head({ title, tag, tone = "cyan" }: { title: string; tag: string; tone?: "cyan" | "green" | "yellow" }) {
  const color = tone === "green" ? "text-[#39ff14]" : tone === "yellow" ? "text-[#ffcc00]" : "text-[#00f0ff]";
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="truncate text-[11px] tracking-[0.12em] text-[#FCD535] uppercase">{title}</h2>
      <span className={`shrink-0 text-[10px] uppercase ${color}`}>{tag}</span>
    </div>
  );
}
