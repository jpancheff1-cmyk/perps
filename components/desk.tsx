"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ActivityStream } from "@/components/activity-stream";
import { DeskPanels } from "@/components/desk-panels";
import { PriceBoard } from "@/components/price-board";
import { SignalClock, SignalWatchPanel } from "@/components/signal-watch";
import { HealthStrip } from "@/components/health-strip";
import { boxOffline } from "@/lib/strategy-health";
import { StrategyRows } from "@/components/strategy-board";
import { ForceStop } from "@/components/force-stop";
import { Digits, ExposureBars, Heatmap, Oscillator } from "@/components/fui/widgets";
import { TradeBeam } from "@/components/trade-beam";
import { OneUp } from "@/components/one-up";
import { PerformancePanel } from "@/components/performance-panel";
import { OpenFuturesTrades } from "@/components/trades-panel";
import { demoDesk } from "@/lib/demo-desk";
import { nextBeams, type BeamTarget } from "@/lib/trade-beam";
import type { PaperSession } from "@/lib/paper";
import { paperView } from "@/lib/paper-view";
import { equityStats } from "@/lib/equity-math";
import { coinFromPerp, perpSymbol, UNIVERSE } from "@/lib/universe";
import { formatCompact, formatPrice, formatQty, formatUsd } from "@/lib/format";
import { buildOpenFutures, withLivePrices } from "@/lib/futures-book";
import { openRisk, openRiskRowItems, openRiskSummaryItems, type RecordedStop } from "@/lib/open-risk";
import { CLIENT_POLL_MS } from "@/lib/poll";
import { formatSofiaTime } from "@/lib/time";
import type { DeskPayload, MarketCandle, PositionChart } from "@/lib/types";

const WireGlobe = dynamic(() => import("@/components/fui/globe").then((mod) => mod.WireGlobe), {
  ssr: false,
  loading: () => null,
});

export function Desk({ allowDemo = false }: { allowDemo?: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<DeskPayload | null>(null);
  const [error, setError] = useState(false);
  const [clock, setClock] = useState("");
  const [performanceOpen, setPerformanceOpen] = useState(false);
  const query = "";
  const [reduced, setReduced] = useState(false);
  const [shell, setShell] = useState(false);
  const [shellReady, setShellReady] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const avatarRef = useRef<HTMLButtonElement>(null);
  const [chatBox, setChatBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [paperOn, setPaperOn] = useState(false);
  const [paper, setPaper] = useState<PaperSession | null>(null);
  const [beams, setBeams] = useState<BeamTarget[]>([]);
  const [spit, setSpit] = useState(0);
  const beamSeen = useRef(new Set<string>());
  const beamPrimed = useRef(false);
  const [demoOn, setDemoOn] = useState(false);

  async function refresh() {
    try {
      const loaded = await loadDesk();
      if (loaded.status === 401) {
        router.replace("/login");
        return;
      }
      if (!loaded.payload) {
        setError(true);
        return;
      }
      setError(false);
      setState(loaded.payload);
    } catch {
      setError(true);
    }
  }

  useEffect(() => {
    setPaperOn(new URLSearchParams(window.location.search).get("paper") === "1");
  }, []);

  useEffect(() => {
    const liveItems = state?.items ?? [];
    const livePositions = state?.account.positions ?? [];
    if (!beamPrimed.current) {
      if (!state) return;
      for (const beam of nextBeams(liveItems, livePositions, new Set())) beamSeen.current.add(beam.id);
      beamPrimed.current = true;
    }
    const paperItems = paperOn ? (paper?.events ?? []) : [];
    const paperPositions = paperOn ? (paper?.positions ?? []).map((position) => ({ symbol: position.symbol, side: position.side, size: position.size })) : [];
    const fresh = [
      ...nextBeams(liveItems, livePositions, beamSeen.current),
      ...nextBeams(paperItems, paperPositions, beamSeen.current),
    ];
    if (!fresh.length) return;
    for (const beam of fresh) beamSeen.current.add(beam.id);
    setBeams((current) => [...current, ...fresh].slice(-8));
    setSpit((value) => value + 1);
  }, [state, paper, paperOn]);

  useEffect(() => {
    if (!paperOn) return;
    let cancelled = false;
    async function pull() {
      try {
        const response = await fetch("/api/paper", { cache: "no-store" });
        if (!cancelled && response.ok) setPaper((await response.json()) as PaperSession);
      } catch {
        if (!cancelled) setPaper(null);
      }
    }
    void pull();
    const id = window.setInterval(() => void pull(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [paperOn]);

  useEffect(() => {
    if (!allowDemo) return;
    const flagged = new URLSearchParams(window.location.search).get("demo") === "1";
    setDemoOn(flagged || process.env.NODE_ENV === "development");
  }, [allowDemo]);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const apply = () => {
      setShell(media.matches);
      setShellReady(true);
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (!chatOpen) return;
    const place = () => {
      const node = avatarRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const viewport = window.visualViewport;
      const viewTop = viewport?.offsetTop ?? 0;
      const viewLeft = viewport?.offsetLeft ?? 0;
      const viewWidth = viewport?.width ?? window.innerWidth;
      const viewHeight = viewport?.height ?? window.innerHeight;
      const gap = 8;
      const margin = 8;
      const width = Math.min(420, Math.max(240, viewWidth - margin * 2));
      let left = rect.left;
      if (left + width > viewLeft + viewWidth - margin) left = viewLeft + viewWidth - width - margin;
      if (left < viewLeft + margin) left = viewLeft + margin;
      const above = rect.top - viewTop - gap - margin;
      const below = viewTop + viewHeight - rect.bottom - gap - margin;
      const openAbove = above >= below;
      let height = Math.min(420, Math.max(160, openAbove ? above : below));
      let top = openAbove ? rect.top - gap - height : rect.bottom + gap;
      const minTop = viewTop + margin;
      const maxBottom = viewTop + viewHeight - margin;
      if (openAbove && top < minTop) {
        top = minTop;
        height = Math.max(120, rect.top - gap - top);
      } else if (!openAbove && top + height > maxBottom) {
        height = Math.max(120, maxBottom - top);
      }
      setChatBox({ left, top, width, height });
    };
    place();
    const frame = window.requestAnimationFrame(place);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setChatOpen(false);
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    window.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
      window.removeEventListener("keydown", onKey);
    };
  }, [chatOpen, shell]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const apply = () => {
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      document.documentElement.style.setProperty("--keyboard-inset", `${Math.round(inset)}px`);
    };
    viewport.addEventListener("resize", apply);
    viewport.addEventListener("scroll", apply);
    apply();
    return () => {
      viewport.removeEventListener("resize", apply);
      viewport.removeEventListener("scroll", apply);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    const tick = () => setClock(formatSofiaTime(Date.now()));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function pull() {
      try {
        const loaded = await loadDesk();
        if (cancelled) return;
        if (loaded.status === 401) {
          router.replace("/login");
          return;
        }
        if (!loaded.payload) {
          setError(true);
          return;
        }
        setError(false);
        setState(loaded.payload);
      } catch {
        if (!cancelled) setError(true);
      }
    }
    void pull();
    const id = window.setInterval(() => void pull(), CLIENT_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [router]);

  async function lock() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  const [fixture] = useState(() => demoDesk());
  const view = paperOn && paper && state ? paperView(state, paper) : demoOn ? fixture : state;
  const futuresBook = view?.account.portfolioValue != null && (view.account.connected || view.account.staleAt) ? view.account.portfolioValue : null;
  const total = view ? connectedTotal(view) : null;
  const charts = view?.charts ?? [];
  const nodes = globeNodes(charts, view);
  const focus = nodes[0]?.symbol ?? null;
  const focusChart = charts.find((chart) => chart.symbol === focus) ?? charts[0];
  const closes = focusChart?.candles.map((candle) => candle.c) ?? [];
  const returns = closes.slice(1).map((close, index) => close - closes[index]);
  const openCount = view?.account.positions.filter((position) => position.size).length ?? 0;
  const heat = fillCells(charts);
  const bars = exposureRows(view);
  const equity = equityStats(view?.equity ?? [], view?.serverTime ?? Date.now());
  const pricedRows = view ? withLivePrices(buildOpenFutures(view.account.positions, view.account.orders).rows, state?.tickerPrices ?? []) : [];
  const risk = openRisk(pricedRows, charts, equity.current, engineStops(view));

  return (
    <div className="fui-grid rt-app relative z-10 pb-[env(safe-area-inset-bottom)]">
      <TradeBeam beams={beams} reduced={reduced} />
      <div className="rt-shell">
        <aside className="rt-sidebar overflow-hidden">
          <div className="flex items-center gap-3 px-8 pt-8">
            <img src="/recehtok/imgLogo.svg" alt="" className="h-5 w-5" />
            <div className="text-[18px] font-bold text-white">Mission <span className="font-normal text-white/45">Control</span></div>
          </div>
          <nav className="mt-10 flex flex-col gap-5 px-8 text-[14px] tracking-[0.5px] text-[#6f6c99]">
            <a href="#top" className="flex items-center gap-3 text-[#53b9ea]"><img src="/recehtok/imgActiveStateMark.svg" alt="" className="h-4 w-4" />Dashboard</a>
            <a href="#equity" className="flex items-center gap-3"><img src="/recehtok/imgWallet.svg" alt="" className="h-4 w-4" />Equity</a>
            <a href="#strategies" className="flex items-center gap-3"><img src="/recehtok/imgGroup5.svg" alt="" className="h-4 w-4" />Strategies</a>
            <a href="#trades" className="flex items-center gap-3"><img src="/recehtok/imgTrade.svg" alt="" className="h-4 w-4" />Trades</a>
            <a href="#health" className="flex items-center gap-3"><img src="/recehtok/imgGroup8.svg" alt="" className="h-4 w-4" />Health</a>
          </nav>
          <section className="g-shell mx-6 mt-8 rounded-[10px] border border-[#312f62] bg-[rgba(41,39,85,0.45)] p-4 text-center">
            <h2 title="Trading.exe" className="text-[12px] text-[#b1afcd]">Trading.exe</h2>
            <button
              ref={shell ? avatarRef : undefined}
              type="button"
              aria-label="Open chat"
              aria-expanded={chatOpen}
              aria-controls="avatar-chat"
              onClick={() => setChatOpen((open) => !open)}
              className="mx-auto mt-2 cursor-pointer"
            >
              {shell ? <WireGlobe reduced={reduced} spit={spit} /> : <img src="/recehtok/imgIconIllustrations.svg" alt="" className="mx-auto h-14" />}
            </button>
          </section>
        </aside>
        <main id="top" className="rt-main min-w-0">
          <header className="g-head mb-6 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-[30px] leading-9 font-bold text-white/90">Mission Control</h1>
              <p className="mt-1 text-[13px] text-[#8584c4]">{clock || "—"} Sofia · {paperOn ? "paper book" : "live Kraken desk"}</p>
              {paperOn && <span className="mt-1 inline-block rounded-full border border-dashed border-[#312f62] px-2 text-[10px] font-bold tracking-[0.6px] text-[#ffb844] uppercase">PAPER</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-[0.6px] uppercase ${paperOn ? "border-dashed border-[#312f62] text-[#6f6c99]" : "border-[#50e3c2]/40 text-[#50e3c2]"}`}>{paperOn ? "Live · not in this view" : "Live · Kraken Futures"}</span>
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-[0.6px] uppercase ${paperOn ? "border-[#ffb844] text-[#ffb844]" : "border-dashed border-[#312f62] text-[#6f6c99]"}`}>{paperOn ? "Paper" : "Paper · not in snapshot"}</span>
              {view && <OneUp items={view.items} trades={view.trades} />}
              <ForceStop
                compact
                armed={state?.forceStopArmed ?? false}
                onDone={() => void refresh()}
                companion={
                  <button type="button" onClick={() => setPerformanceOpen(true)} className="h-8 rounded-[10px] bg-[#343261] px-3 text-[13px] text-[#9796cf]">
                    Performance
                  </button>
                }
              />
              <button type="button" onClick={() => void lock()} className="h-8 rounded-[10px] bg-[#343261] px-3 text-[13px] text-[#9796cf]">Lock</button>
              <button
                type="button"
                onClick={() => {
                  const url = new URL(window.location.href);
                  if (paperOn) url.searchParams.delete("paper");
                  else url.searchParams.set("paper", "1");
                  window.location.assign(url.toString());
                }}
                className="h-8 rounded-[10px] border border-[#ffb844] px-3 text-[13px] font-bold text-[#ffb844]"
              >
                {paperOn ? "Live" : "Paper"}
              </button>
              {paperOn && (
                <button
                  type="button"
                  onClick={() =>
                    void fetch("/api/paper", { method: "POST" }).then(async (response) => {
                      if (response.ok) setPaper((await response.json()) as PaperSession);
                    })
                  }
                  className="h-8 rounded-[10px] bg-[#343261] px-3 text-[13px] text-[#9796cf]"
                >
                  Reset
                </button>
              )}
            </div>
          </header>
          <PriceBoard
            prices={state?.tickerPrices ?? []}
            quotes={state?.quotes ?? []}
            open={new Set((view?.account.positions ?? []).filter((position) => position.size).map((position) => coinFromPerp(position.symbol)))}
            reduced={reduced}
          />
          <section id="equity" className="g-wallet mt-6">
            <h2 className="text-[12px] font-medium tracking-[0.24px] text-[#b1afcd] uppercase">Equity</h2>
            <div className="rt-cards mt-4 grid grid-cols-2 gap-4 min-[900px]:grid-cols-4">
              <button type="button" className="rt-card-sel relative h-[86px] rounded-[10px] text-left">
                <span className="absolute top-3 left-4 text-[11px] text-white/70 uppercase">Equity</span>
                <span className="absolute top-8 right-4 text-[21px] font-medium text-white">{total == null ? "—" : formatUsd(total)}</span>
              </button>
              <div className="relative h-[86px] rounded-[10px] border border-[#312f62] px-4 py-3">
                <BalanceLine label="Futures" value={futuresBook == null ? "—" : formatUsd(futuresBook)} note={view?.account.staleAt ? `stale ${formatSofiaTime(view.account.staleAt).slice(0, 5)}` : undefined} />
              </div>
              <div className="relative h-[86px] rounded-[10px] border border-[#312f62] px-4 py-3">
                <BalanceLine label="Spot" value={view?.spot.connected ? formatUsd(view.spot.totalUsd) : "—"} />
              </div>
              <div className="relative h-[86px] rounded-[10px] border border-[#312f62] px-4 py-3">
                <BalanceLine label="Kraken Earn" value={view?.earn.connected ? formatUsd(view.earn.totalUsd) : earnTile(view?.earn)} />
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-[12px] min-[900px]:grid-cols-4">
              <Fact label="Unrealized" value={view?.account.connected ? formatUsd(view.account.unrealizedPnl) : "—"} tone={toneOf(view?.account.unrealizedPnl)} />
              <Fact label="Available" value={view?.account.connected ? formatUsd(view.account.availableMargin) : "—"} />
              <Fact label="Open" value={view ? String(openCount) : "—"} />
              <TotalProfit profit={view?.futuresProfit} />
            </dl>
            {!paperOn && view?.account.message ? <p className="mt-2 text-[12px] text-[#ffb844]">{view.account.message}</p> : null}
          </section>
          <DeskPanels
            closes={state?.recentCloses ?? []}
            account={view?.account ?? null}
            entries={state && !boxOffline(state.strategyBoard?.receivedAt ?? null, state.serverTime) ? (state.strategyBoard?.today?.entries ?? null) : null}
            entriesCap={state && !boxOffline(state.strategyBoard?.receivedAt ?? null, state.serverTime) ? (state.strategyBoard?.today?.entriesCap ?? null) : null}
            now={state?.serverTime ?? Date.now()}
          />
          <div className="rt-split mt-8 grid items-start gap-6 min-[1180px]:grid-cols-[minmax(0,1.6fr)_minmax(280px,0.9fr)]">
            <section className="g-osc min-h-[280px]">
              <h2 className="text-[12px] font-medium tracking-[0.24px] text-[#b1afcd] uppercase">Equity</h2>
              <EquityGlow points={equity.points} />
              <div className="mt-3 grid gap-3 min-[900px]:grid-cols-2">
                <div>
                  <PanelHead title="Model-book edge oscillator" tag={focus ? coinName(focus) : "—"} />
                  <div className="min-h-16"><Oscillator values={returns} /></div>
                </div>
                <div className="g-heat">
                  <PanelHead title="Fill arrival" />
                  <Heatmap cells={heat} />
                  <ul className="mt-2 space-y-0.5 text-[11px] text-[#b1afcd]">
                    {charts.slice(0, 5).map((chart) => {
                      const first = chart.candles[0]?.c;
                      const change = first && chart.last ? ((chart.last - first) / first) * 100 : null;
                      return (
                        <li key={chart.symbol} className="flex justify-between gap-2">
                          <span>{coinName(chart.symbol)}</span>
                          <span className={change == null ? "" : change >= 0 ? "text-[#50e3c2]" : "text-[#e3507a]"}>{change == null ? "—" : `${change.toFixed(2)}%`}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </section>
            <section id="health" className="rounded-[10px] bg-[rgba(38,35,83,0.7)] p-4 shadow-[0_48px_69px_rgba(23,18,43,0.55)]">
              {state ? <HealthStrip health={state.strategyBoard?.health ?? null} receivedAt={state.strategyBoard?.receivedAt ?? null} now={state.serverTime} /> : <Loading label="Loading health…" />}
            </section>
          </div>
          <section id="strategies" className="g-trace mt-8">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-[12px] font-medium tracking-[0.24px] text-[#b1afcd] uppercase">Strategies & Signal watch</h2>
              <SignalClock watch={view?.signals ?? null} now={view?.serverTime ?? Date.now()} />
            </div>
            <StrategyRows rows={state?.strategyBoard?.rows} closes={state?.recentCloses} now={state?.serverTime} />
            <div className="mt-4">
              <h3 className="mb-2 text-[12px] text-[#b1afcd] uppercase">Signal watch</h3>
              <SignalWatchPanel watch={view?.signals ?? null} now={view?.serverTime ?? Date.now()} paper={paperOn} />
            </div>
          </section>
          <section id="trades" className="g-trades mt-8 h-auto min-h-0 overflow-hidden">
            {view ? <OpenFuturesTrades account={view.account} prices={state?.tickerPrices ?? []} query={query} paper={paperOn} /> : <Loading label="Loading trades…" />}
          </section>
          <section id="balances" className="g-phase mt-8 rounded-[10px] border border-[#312f62] p-4">
            <PanelHead title="Open risk" tag={paperOn ? "PAPER" : `${risk.slots}/${risk.maxSlots}`} tone="yellow" />
            <RiskStatLine className="text-[12px] text-[#b1afcd]" items={openRiskSummaryItems(risk, plainUsd, formatCompact).map((text) => ({ text }))} />
            <div className="trade-scroll mt-3 min-h-0 max-h-64 flex-1 space-y-2 overflow-y-auto text-[12px]">
              {risk.rows.map((row) => (
                <div key={row.id}>
                  <div className="flex justify-between">
                    <span className={`whitespace-nowrap ${row.side === "short" ? "text-[#e3507a]" : "text-[#50e3c2]"}`}>{paperOn ? "PAPER " : ""}{row.coin} {row.side === "short" ? "S" : "L"}</span>
                    <span className={`shrink-0 whitespace-nowrap ${row.pnlUsd != null && row.pnlUsd < 0 ? "text-[#e3507a]" : "text-[#50e3c2]"}`}>{formatUsd(row.pnlUsd)}</span>
                  </div>
                  <RiskStatLine className="text-[#b1afcd]" items={openRiskRowItems(row, { qty: formatQty, price: formatPrice, usd: plainUsd })} />
                  <span className="mt-1 block h-1 rounded bg-[#312f62]"><span className="block h-1 rounded bg-[#53b9ea]" style={{ width: `${Math.max(0, Math.min(100, row.sharePct))}%` }} /></span>
                </div>
              ))}
            </div>
          </section>
          <section className="g-quant mt-8">
            <PanelHead title="Quant metrics" />
            <CandleStrip candles={focusChart?.candles.slice(-28) ?? []} />
            <ExposureBars rows={bars} />
          </section>
          <section id="chat" className="g-chat" hidden />
        </main>
      </div>
      {shellReady && !shell ? (
        <button
          ref={avatarRef}
          type="button"
          aria-label="Open chat"
          aria-expanded={chatOpen}
          aria-controls="avatar-chat"
          onClick={() => setChatOpen((open) => !open)}
          className="fixed right-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom)+var(--keyboard-inset,0px))] z-40 cursor-pointer"
        >
          <WireGlobe reduced={reduced} spit={spit} />
        </button>
      ) : null}
      {performanceOpen ? <PerformancePanel onClose={() => setPerformanceOpen(false)} /> : null}
      {chatOpen && chatBox
        ? createPortal(
            <div id="avatar-chat" role="dialog" aria-label="Chat" className="fixed z-50 flex flex-col rounded-[10px] border border-[#312f62] bg-[#1b1942] px-2 py-1" style={{ left: chatBox.left, top: chatBox.top, width: chatBox.width, height: chatBox.height }}>
              <div className="flex items-center justify-between gap-2">
                <PanelHead title="Chat" />
                <button type="button" aria-label="Close chat" onClick={() => setChatOpen(false)} className="min-h-11 min-w-11 cursor-pointer text-[18px] text-[#53b9ea]">×</button>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                {view ? <ActivityStream items={view.items} chatRelay={view.chatRelay} onRefresh={() => void refresh()} query={query} dock /> : <Loading label="Loading chat…" />}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function EquityGlow({ points }: { points: { ts: number; equity: number }[] }) {
  if (points.length < 2) return <p className="mt-3 text-[12px] text-[#59588d]">No equity history yet</p>;
  const width = 640;
  const height = 280;
  const values = points.map((point) => point.equity);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = (width - 16) / (points.length - 1);
  const d = points.map((point, index) => `${index === 0 ? "M" : "L"}${8 + index * step} ${height - 12 - ((point.equity - min) / span) * (height - 28)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 h-[280px] w-full" role="img" aria-label="Equity">
      <path d={d} fill="none" stroke="#ff4dca" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function RiskStatLine({ items, className }: { items: { text: string; warn?: boolean }[]; className: string }) {
  return (
    <p className={`flex flex-wrap gap-x-1 ${className}`}>
      {items.map((item, index) => (
        <span key={index} className={`whitespace-nowrap${item.warn ? " text-[#ffcc00]" : ""}`}>
          {item.text}
          {index < items.length - 1 ? " ·" : ""}
        </span>
      ))}
    </p>
  );
}

function PanelHead({ title, tag, tone = "cyan", literal = false }: { title: string; tag?: string; tone?: "cyan" | "green" | "yellow" | "red"; literal?: boolean }) {
  const color = tone === "green" ? "text-[#39ff14]" : tone === "yellow" ? "text-[#ffcc00]" : tone === "red" ? "text-[#ff2a6a]" : "text-[#00f0ff]";
  return (
    <div className="mb-1 flex items-center justify-between gap-2">
      <h2 className={`panel-literal truncate text-[11px] tracking-[0.12em] text-[#9fd8ff] ${literal ? "" : "uppercase"}`} style={literal ? { textTransform: "none" } : undefined}>{title}</h2>
      {tag ? <span className={`shrink-0 text-[10px] uppercase ${color}`}>{tag}</span> : null}
    </div>
  );
}

function TypedLine({ text, reduced }: { text: string; reduced: boolean }) {
  const [count, setCount] = useState(text.length);
  useEffect(() => {
    if (reduced) {
      setCount(text.length);
      return;
    }
    setCount(0);
    const id = window.setInterval(() => {
      setCount((current) => (current >= text.length ? text.length : current + 1));
    }, 18);
    return () => window.clearInterval(id);
  }, [reduced, text]);
  return <p className="mt-2 min-h-10 text-sm text-[#b7fff8]">{text.slice(0, count)}</p>;
}

function plainUsd(value: number) {
  return `$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function engineStops(view: DeskPayload | null): RecordedStop[] {
  if (!view) return [];
  const stops: RecordedStop[] = [];
  for (const trade of view.trades) {
    if (trade.status !== "open" || trade.stop == null) continue;
    stops.push({ coin: trade.coin, side: trade.side, stop: trade.stop, ts: trade.updatedAt });
  }
  for (const item of view.items) {
    const trade = item.trade;
    if (!trade || trade.status !== "open" || trade.stop == null) continue;
    stops.push({ coin: trade.coin, side: trade.side, stop: trade.stop, ts: item.ts });
  }
  return stops;
}

function coinName(symbol: string) {
  let name = symbol.toUpperCase().replace(/^(PF_|PI_|FI_|FF_)/, "");
  name = name.replace(/(USDT|USDC|USD)$/, "");
  if (name === "XBT") return "BTC";
  return name || symbol.toUpperCase();
}

function globeNodes(charts: PositionChart[], state: DeskPayload | null) {
  const names = new Set<string>();
  for (const chart of charts) if (chart.symbol) names.add(chart.symbol);
  for (const position of state?.account.positions ?? []) if (position.symbol) names.add(position.symbol);
  for (const asset of state?.spot.assets ?? []) if (asset.asset) names.add(asset.asset);
  const symbols = [...names].slice(0, 32);
  const nodes = (symbols.length > 0 ? symbols : UNIVERSE.map((coin) => perpSymbol(coin))).map((symbol) => ({ symbol }));
  return nodes;
}

function fillCells(charts: PositionChart[]) {
  const cells: { symbol: string; change: number | null }[] = [];
  for (const chart of charts) {
    const candles = chart.candles.slice(-12);
    for (let index = 1; index < candles.length; index += 1) {
      const previous = candles[index - 1]?.c;
      const close = candles[index]?.c;
      const change = previous && close ? ((close - previous) / previous) * 100 : null;
      cells.push({ symbol: `${coinName(chart.symbol)}-${index}`, change });
    }
  }
  return cells;
}

function exposureRows(state: DeskPayload | null) {
  if (!state) return [];
  const rows = new Map<string, { symbol: string; long: number; short: number }>();
  for (const position of state.account.positions) {
    if (!position.symbol || position.size == null || position.markPrice == null) continue;
    const notion = Math.abs(position.size * position.markPrice);
    const row = rows.get(position.symbol) ?? { symbol: coinName(position.symbol), long: 0, short: 0 };
    if (position.side === "short") row.short += notion;
    else row.long += notion;
    rows.set(position.symbol, row);
  }
  return [...rows.values()];
}

function exposureRatio(state: DeskPayload | null) {
  if (!state?.account.connected || state.account.portfolioValue == null || state.account.portfolioValue <= 0) return null;
  const notion = exposureRows(state).reduce((sum, row) => sum + row.long + row.short, 0);
  if (notion <= 0) return null;
  return Math.min(1, notion / state.account.portfolioValue);
}

function TotalProfit({ profit }: { profit: DeskPayload["futuresProfit"] | undefined }) {
  const value = profit?.profit ?? null;
  const tone = value == null || value === 0 ? "text-[#f4fbff]" : value > 0 ? "text-[#39ff14]" : "text-[#ff5a7a]";
  return (
    <div className="relative min-w-0 self-start">
      <div className="absolute top-0 right-0 flex w-max min-w-full items-baseline justify-between gap-1 whitespace-nowrap rounded border-2 border-solid border-[#39ff14] bg-[#39ff14]/15 px-1 py-px text-[11px] leading-none">
        <span className="shrink-0 font-medium text-[#d8fff0]">Total profit</span>
        <span className={`shrink-0 font-semibold tabular-nums ${tone}`}>{value == null ? (profit?.error ?? "—") : formatUsd(value)}</span>
      </div>
    </div>
  );
}

function Fact({ label, value, tone, plain = false, note }: { label: string; value: string; tone?: "up" | "down"; plain?: boolean; note?: string }) {
  const color = tone === "up" ? "text-[#39ff14]" : tone === "down" ? "text-[#ff5a7a]" : "text-[#f4fbff]";
  return (
    <div className="min-w-0">
      <dt className="text-[11px] leading-tight text-[#9fd8ff]">{label}</dt>
      <dd className={`break-words text-[14px] font-semibold leading-tight tabular-nums ${plain ? "normal-case" : ""} ${color}`}>{value}</dd>
      {note ? <p className="text-[10px] leading-tight normal-case text-[#ffcc00]">{note}</p> : null}
    </div>
  );
}

function earnTile(earn: DeskPayload["earn"] | undefined) {
  if (!earn || earn.reason === "not_configured") return "key needed";
  if (earn.connected) return earn.totalUsd == null ? "—" : formatUsd(earn.totalUsd).replace(/^\+/, "");
  if (/permission|earn query/i.test(earn.message ?? "")) return "need earn read";
  return "key needed";
}

function toneOf(value: number | null | undefined): "up" | "down" | undefined {
  if (value == null || value === 0) return undefined;
  return value > 0 ? "up" : "down";
}

function CandleStrip({ candles }: { candles: MarketCandle[] }) {
  if (candles.length < 2) return null;
  const min = Math.min(...candles.map((candle) => candle.l));
  const max = Math.max(...candles.map((candle) => candle.h));
  const span = max - min || 1;
  const width = 160;
  const height = 70;
  const slot = width / candles.length;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full" role="img" aria-label="Recent candles">
      {candles.map((candle, index) => {
        const up = candle.c >= candle.o;
        const y = (price: number) => height - ((price - min) / span) * (height - 4);
        return (
          <g key={candle.t}>
            <line x1={index * slot + slot / 2} x2={index * slot + slot / 2} y1={y(candle.h)} y2={y(candle.l)} stroke={up ? "#39ff14" : "#ff2a6a"} strokeWidth="1" />
            <rect x={index * slot + 1} y={y(Math.max(candle.o, candle.c))} width={Math.max(1, slot - 2)} height={Math.max(1, Math.abs(y(candle.o) - y(candle.c)))} fill={up ? "#39ff14" : "#ff2a6a"} />
          </g>
        );
      })}
    </svg>
  );
}

function BalanceLine({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-[11px] uppercase text-[#9fd8ff]">{label}</span>
      <span className="text-right text-[14px] font-semibold tabular-nums text-[#f4fbff]">
        {value}
        {note ? <span className="ml-1 text-[10px] font-normal normal-case text-[#ffcc00]">{note}</span> : null}
      </span>
    </div>
  );
}

/** Kraken futures portfolio, plus every spot balance valued in USD, plus Earn allocations. */
function connectedTotal(state: DeskPayload) {
  const futures = state.account.portfolioValue != null && (state.account.connected || state.account.staleAt) ? state.account.portfolioValue : null;
  const parts = [futures, state.spot.connected ? state.spot.totalUsd : null, state.earn.connected ? state.earn.totalUsd : null];
  const known = parts.filter((value): value is number => value != null && Number.isFinite(value));
  if (known.length === 0) return null;
  return known.reduce((sum, value) => sum + value, 0);
}

async function loadDesk(): Promise<{ status: number; payload: DeskPayload | null }> {
  const response = await fetch("/api/state", { cache: "no-store" });
  if (!response.ok) return { status: response.status, payload: null };
  return { status: response.status, payload: (await response.json()) as DeskPayload };
}

function Loading({ label }: { label: string }) {
  return <span className="sr-only">{label}</span>;
}
