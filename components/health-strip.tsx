"use client";

import { LABEL } from "@/components/strategy-board";
import {
  boxOffline,
  clockLevel,
  feedLevel,
  heartbeatTone,
  overallLevel,
  watcherLevel,
  WATCHER_HB_LIMIT_S,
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

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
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
  return (
    <div data-health-strip data-health-state={offline ? "offline" : overall.tone} className="mt-0 flex min-w-0 flex-1 flex-col gap-x-4 overflow-hidden border-[#1c3b55] text-[10px] leading-none min-[1180px]:ml-3 min-[1180px]:flex-row min-[1180px]:border-l min-[1180px]:pl-3">
      <div className="flex min-w-0 shrink-0 flex-col min-[1180px]:w-[236px]">
        <div className="flex h-[11px] items-center justify-between gap-2 pb-px uppercase tracking-[0.06em]">
          <span className="text-[#5f7d90]">System health</span>
          <span data-health-badge className={`rounded-[2px] border px-1 py-px text-[9px] leading-none font-bold tracking-[0.06em] ${BADGE[overall.tone]}`}>
            {overall.label}
          </span>
        </div>
        <Line label="Instant watcher" dim={dim}>
          <span className={`font-bold ${TONE[w.tone]}`}>● {w.label}</span>
          {watcher?.heartbeatAgeS != null ? <span className={`ml-1 tabular-nums ${TONE[heartbeatTone(watcher.heartbeatAgeS, WATCHER_HB_LIMIT_S)]}`}>hb {Math.round(watcher.heartbeatAgeS)}s</span> : null}
        </Line>
        <Line label="Last tick" dim={dim}>
          <span className="text-[#e7f6ff] tabular-nums">{hhmmss(watcher?.lastTick ?? null)}</span>
          {watcher?.lastTickLateS != null ? <span className={`ml-1 tabular-nums ${watcher.lastTickLateS > 20 ? TONE.bad : TONE.ok}`}>+{watcher.lastTickLateS.toFixed(1)}s</span> : null}
        </Line>
        <Line label="Exec loop" dim={dim}>
          {watcher?.execAlive == null ? (
            <span className={TONE.idle}>—</span>
          ) : (
            <>
              <span className={`font-bold ${watcher.execAlive ? TONE.ok : TONE.bad}`}>● {watcher.execAlive ? "OK" : "DOWN"}</span>
              {watcher.execHeartbeatAgeS != null ? <span className="ml-1 text-[#9fd8ff] tabular-nums">hb {Math.round(watcher.execHeartbeatAgeS)}s</span> : null}
            </>
          )}
        </Line>
        <Line label="Clock vs Kraken" dim={dim}>
          <span className={`tabular-nums ${TONE[clock.tone]}`}>{clock.label}</span>
          <span className="ml-1 text-[#5f7d90]">limit ±2s</span>
        </Line>
        <Line label="Box post" dim="">
          <span className={offline ? `font-bold ${TONE.bad}` : "text-[#9fd8ff] tabular-nums"}>
            {receivedAt == null ? "never" : `${hhmmss(receivedAt)} · ${ago(now - receivedAt)}`}
          </span>
        </Line>
        <div className="h-[14px] leading-[14px] text-[#5f7d90]">
          <span className={TONE.ok}>green</span> ≤60s after close · <span className={TONE.bad}>red</span> late or missed
        </div>
      </div>
      <table className={`w-max max-w-full shrink-0 border-collapse self-start ${dim}`}>
        <thead>
          <tr className="text-left text-[10px] uppercase tracking-[0.06em] text-[#5f7d90]">
            <th className="pr-2 pb-px font-medium">Feed</th>
            <th className="px-1 pb-px text-right font-medium">Close</th>
            <th className="px-1 pb-px text-right font-medium">Printed</th>
            <th className="pb-px pl-1 text-right font-medium">Late</th>
          </tr>
        </thead>
        <tbody>
          {STRATEGIES.map((strategy) => {
            const feed = feeds.get(strategy.id);
            const level = feed ? feedLevel(feed) : { tone: "idle" as Tone, label: "—" };
            return (
              <tr key={strategy.id} data-feed={strategy.id} data-feed-status={feed?.status ?? "none"} className={level.tone === "idle" ? "text-[#5f7d90]" : "text-[#e7f6ff]"}>
                <td className={`h-[14px] pr-2 normal-case ${level.tone === "idle" ? "" : "text-[#9fd8ff]"}`}>{LABEL[strategy.id] ?? strategy.name}</td>
                <td className="h-[14px] px-1 text-right tabular-nums">{hhmm(feed?.close ?? null)}</td>
                <td className="h-[14px] px-1 text-right tabular-nums">{hhmmss(feed?.printed ?? null)}</td>
                <td className={`h-[14px] pl-1 text-right font-bold tabular-nums ${TONE[level.tone]}`}>{level.label}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Line({ label, dim, children }: { label: string; dim: string; children: React.ReactNode }) {
  return (
    <div className="flex h-[14px] items-center gap-2 whitespace-nowrap">
      <span className="w-[86px] shrink-0 text-[#5f7d90]">{label}</span>
      <span className={`min-w-0 truncate ${dim}`}>{children}</span>
    </div>
  );
}
