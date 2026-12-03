"use client";

import { LABEL } from "@/components/strategy-board";
import {
  boxOffline,
  clockLevel,
  feedLevel,
  lastPastClose,
  overallLevel,
  watcherLevel,
  type FeedHealth,
  type StrategyHealth,
  type Tone,
} from "@/lib/strategy-health";
import { STRATEGIES } from "@/lib/strategy-board";
import { formatSofiaTime } from "@/lib/time";

const TONE: Record<Tone, string> = {
  ok: "text-[#39ff14]",
  warn: "text-[#ffcc00]",
  bad: "text-[#ff2a6a]",
  idle: "text-[#5f7d90]",
};

const BADGE: Record<Tone, string> = {
  ok: "border-[#39ff14] bg-[#39ff14]/10 text-[#39ff14]",
  warn: "border-[#ffcc00] bg-[#ffcc00]/10 text-[#ffcc00]",
  bad: "border-[#ff2a6a] bg-[#ff2a6a]/15 text-[#ff2a6a]",
  idle: "border-[#1c3b55] text-[#5f7d90]",
};

function hhmm(ms: number | null) {
  return ms == null ? "—" : formatSofiaTime(ms).slice(0, 5);
}

function hhmmss(ms: number | null) {
  return ms == null ? "—" : formatSofiaTime(ms);
}

function ago(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 1) return "just now";
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

/**
 * System health, in the empty top-right of the Strategies & Signal watch panel.
 * Rows line up with the strategy table on the left (same 14px row height and header).
 * Data is the box snapshot from /api/strategy-board. No post for 3 minutes shows a red BOX OFFLINE.
 */
export function HealthStrip({ health, receivedAt, now }: { health: StrategyHealth | null; receivedAt: number | null; now: number }) {
  const offline = boxOffline(receivedAt, now);
  const overall = overallLevel(health, receivedAt, now);
  const watcher = health?.watcher ?? null;
  const w = watcherLevel(watcher);
  const clock = clockLevel(health?.clock?.offsetS ?? null);
  const feeds = new Map((health?.feeds ?? []).map((feed) => [feed.key, feed]));
  const dim = offline ? "opacity-40" : "";

  let watcherValue = w.label;
  if (watcher?.alive && !watcher.killSwitch && watcher.heartbeatAgeS != null) {
    watcherValue = `${w.label} · last check ${ago(watcher.heartbeatAgeS)}`;
  }

  const lastClose =
    watcher?.lastTick != null ? (
      <>
        {hhmm(watcher.lastTick)}
        {watcher.lastTickLateS != null ? ` · +${watcher.lastTickLateS.toFixed(1)}s` : ""}
      </>
    ) : (
      "—"
    );

  const jobsTone: Tone = watcher?.execAlive == null ? "idle" : watcher.execAlive ? "ok" : "bad";
  const jobsLabel = watcher?.execAlive == null ? "—" : watcher.execAlive ? "OK" : "Down";

  const dash =
    receivedAt == null ? "never" : offline ? `stale · ${ago((now - receivedAt) / 1000)}` : `updated ${ago((now - receivedAt) / 1000)}`;

  return (
    <div
      data-health-strip
      data-health-state={offline ? "offline" : overall.tone}
      className="mt-0 mb-2 flex min-w-0 flex-1 flex-col gap-x-3 overflow-visible border-b border-solid border-[#1c3b55] pb-2 text-[10px] leading-none min-[1180px]:ml-3 min-[1180px]:flex-row min-[1180px]:border-l min-[1180px]:pl-3"
    >
      <div className="flex min-w-0 shrink-0 flex-col min-[1180px]:w-[300px]">
        <div className="mb-1 flex min-h-[18px] items-center justify-between gap-2 uppercase tracking-[0.06em]">
          <span className="text-[#5f7d90]">System health</span>
          <span data-health-badge className={`inline-flex items-center rounded-[2px] border px-1.5 py-0.5 text-[9px] leading-[12px] font-bold tracking-[0.06em] ${BADGE[overall.tone]}`}>
            {overall.label}
          </span>
        </div>
        <Row label="Order watcher" dim={dim} tone={w.tone}>
          {watcherValue}
        </Row>
        <Row label="Last close processed" dim={dim} tone="idle" valueClass="text-[#e7f6ff]">
          {lastClose}
        </Row>
        <Row label="Background jobs" dim={dim} tone={jobsTone}>
          {jobsLabel}
        </Row>
        <Row label="Clock" dim={dim} tone={clock.tone}>
          {clock.label}
        </Row>
        <Row label="Dashboard data" dim="" tone={offline || receivedAt == null ? "bad" : "idle"} valueClass={offline ? "" : "text-[#9fd8ff]"}>
          {dash}
        </Row>
      </div>
      <table className={`w-max max-w-full shrink-0 border-collapse self-start ${dim}`}>
        <thead>
          <tr className="text-left text-[10px] uppercase tracking-[0.06em] text-[#5f7d90]">
            <th className="pr-2 pb-px font-medium">Strategy</th>
            <th className="px-1.5 pb-px text-right font-medium">Last close</th>
            <th className="px-1.5 pb-px text-right font-medium">Line sent</th>
            <th className="pb-px pl-1.5 text-right font-medium" title="Green ≤10s · amber ≤60s · red over 60s or missed">
              Delay
            </th>
          </tr>
        </thead>
        <tbody>
          {STRATEGIES.map((strategy) => {
            const feed = feeds.get(strategy.id);
            const close = lastPastClose(strategy.id, now, feed?.close ?? null);
            const cells = feedCells(feed);
            return (
              <tr key={strategy.id} data-feed={strategy.id} data-feed-status={feed?.status ?? "none"} className="whitespace-nowrap">
                <td className={`h-[14px] pr-2 ${cells.idle ? "text-[#5f7d90]" : "text-[#9fd8ff]"}`}>{LABEL[strategy.id] ?? strategy.name}</td>
                <td className={`h-[14px] px-1.5 text-right tabular-nums ${cells.idle ? "text-[#5f7d90]" : "text-[#e7f6ff]"}`}>{hhmm(close)}</td>
                <td className={`h-[14px] px-1.5 text-right tabular-nums ${cells.idle ? "text-[#5f7d90]" : "text-[#e7f6ff]"}`}>{cells.sent}</td>
                <td className={`h-[14px] pl-1.5 text-right font-bold tabular-nums ${TONE[cells.tone]}`}>{cells.delay}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function feedCells(feed: FeedHealth | undefined): { sent: string; delay: string; tone: Tone; idle: boolean } {
  const level = feed ? feedLevel(feed) : { tone: "idle" as Tone, label: "— not logged yet" };
  if (!feed || feed.status === "none") return { sent: "— not logged yet", delay: "—", tone: "idle", idle: true };
  if (feed.status === "pending") return { sent: "—", delay: "waiting", tone: "idle", idle: true };
  if (feed.status === "missed" || feed.status === "failed") return { sent: "—", delay: level.label, tone: "bad", idle: false };
  return { sent: hhmmss(feed.printed), delay: level.label, tone: level.tone, idle: false };
}

function Row({
  label,
  dim,
  tone,
  valueClass = "",
  children,
}: {
  label: string;
  dim: string;
  tone: Tone;
  valueClass?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid h-[14px] grid-cols-[126px_minmax(0,1fr)] items-center gap-2 whitespace-nowrap">
      <span className="truncate text-[#5f7d90]">{label}</span>
      <span className={`min-w-0 truncate text-right tabular-nums ${dim} ${valueClass || TONE[tone]}`}>{children}</span>
    </div>
  );
}
