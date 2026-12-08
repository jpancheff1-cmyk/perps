"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ActivityStream } from "@/components/activity-stream";
import { DeskPanels, SinceDec } from "@/components/desk-panels";
import { PriceBoard } from "@/components/price-board";
import { SignalClock, SignalWatchPanel } from "@/components/signal-watch";
import { HealthStrip } from "@/components/health-strip";
import { boxOffline, type StrategyHealth } from "@/lib/strategy-health";
import { LABEL, StrategyRows } from "@/components/strategy-board";
import { ForceStop } from "@/components/force-stop";
import { TradeBeam } from "@/components/trade-beam";
import { OneUp } from "@/components/one-up";
import { PerformancePanel } from "@/components/performance-panel";
import { MarketChart } from "@/components/market-chart";
import { OpenFuturesTrades } from "@/components/trades-panel";
import { demoDesk } from "@/lib/demo-desk";
import { nextBeams, type BeamTarget } from "@/lib/trade-beam";
import type { PaperSession } from "@/lib/paper";
import { paperView } from "@/lib/paper-view";
import { equityStats } from "@/lib/equity-math";
import { priceBoard } from "@/lib/price-board";
import { coinFromPerp, perpSymbol, UNIVERSE } from "@/lib/universe";
import { formatCompact, formatPrice, formatQty, formatUsd } from "@/lib/format";
import { buildOpenFutures, withLivePrices } from "@/lib/futures-book";
import { openRisk, openRiskRowItems, openRiskSummaryItems, type RecordedStop } from "@/lib/open-risk";
import { CLIENT_POLL_MS } from "@/lib/poll";
import { formatSofiaTime, startOfSofiaDay } from "@/lib/time";
import { formatTimeStop, timeStopForPosition } from "@/lib/time-stop";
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
  const [chartCoin, setChartCoin] = useState("BTC");
  const [day, setDay] = useState<{ high: number | null; low: number | null; volume: number } | null>(null);
  const [chatDraft, setChatDraft] = useState("");
  const [chatSending, setChatSending] = useState(false);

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
  }, []);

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

  async function sendChat(event: FormEvent) {
    event.preventDefault();
    const message = chatDraft.trim();
    if (!message || chatSending) return;
    setChatSending(true);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (response.ok) {
        setChatDraft("");
        void refresh();
      }
    } finally {
      setChatSending(false);
    }
  }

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
  const openCount = view?.account.positions.filter((position) => position.size).length ?? 0;
  const equity = equityStats(view?.equity ?? [], view?.serverTime ?? Date.now());
  const pricedRows = view ? withLivePrices(buildOpenFutures(view.account.positions, view.account.orders).rows, state?.tickerPrices ?? []) : [];
  const risk = openRisk(pricedRows, charts, equity.current, engineStops(view));
  const livePrices = demoOn ? (view?.tickerPrices ?? []) : (state?.tickerPrices ?? []);
  const liveQuotes = demoOn ? (view?.quotes ?? []) : (state?.quotes ?? []);
  const bookCloses = demoOn ? (view?.recentCloses ?? []) : (state?.recentCloses ?? []);
  const boardRows = demoOn ? view?.strategyBoard?.rows : state?.strategyBoard?.rows;
  const cells = priceBoard(
    livePrices,
    liveQuotes,
    new Set((view?.account.positions ?? []).filter((position) => position.size).map((position) => coinFromPerp(position.symbol))),
  );
  const selected = cells.find((cell) => cell.coin === chartCoin) ?? null;
  const selectedTicker = livePrices.find((row) => coinFromPerp(row.symbol) === chartCoin) ?? null;
  const btcCell = cells.find((cell) => cell.coin === "BTC") ?? null;
  const sofiaMidnight = view ? startOfSofiaDay(new Date(view.serverTime)) : null;
  const todayPnl = sofiaMidnight == null ? null : bookCloses.filter((trade) => trade.closedAt >= sofiaMidnight).reduce((sum, trade) => sum + trade.pnlUsd, 0);
  return (
    <div className="fui-grid fui-screen bn relative z-10 pb-[env(safe-area-inset-bottom)]">
      <TradeBeam beams={beams} reduced={reduced} />
      <div className="bn-top">
      <header className="g-head bn-nav">
        <div className="bn-id">
        <h1 className="bn-logo">Mission Control</h1>
        <span className="bn-chip live">{paperOn ? "PAPER" : "LIVE · Kraken Futures"}</span>
        <span className="bn-kv">Watcher <b>{view?.strategyBoard?.health?.watcher?.alive ? "OK" : "—"}</b></span>
        </div>
        <div className="bn-tools">
        <span className="bn-kv">{clock || "—"} Sofia</span>
        <span className="bn-chip mark">Updated {clock ? clock.slice(0, 5) : "—"}</span>
        <div className="flex items-center gap-1">
          {view && <OneUp items={view.items} trades={view.trades} />}
          <button type="button" onClick={() => setPerformanceOpen(true)} className="h-6 rounded-sm bg-[#FCD535] px-2 text-[11px] font-semibold text-[#181A20]">Performance</button>
          <button type="button" onClick={() => void lock()} className="h-6 px-2 text-[11px] text-[#EAECEF]">Lock</button>
          <button type="button" onClick={() => { const url = new URL(window.location.href); if (paperOn) url.searchParams.delete("paper"); else url.searchParams.set("paper", "1"); window.location.assign(url.toString()); }} className="h-6 px-2 text-[11px] font-semibold text-[#FCD535]">{paperOn ? "Live" : "Paper"}</button>
          {paperOn && <button type="button" onClick={() => void fetch("/api/paper", { method: "POST" }).then(async (response) => { if (response.ok) setPaper((await response.json()) as PaperSession); })} className="h-6 px-2 text-[11px]">Reset</button>}
        </div>
        </div>
      </header>
      <PriceBoard prices={livePrices} quotes={liveQuotes} open={new Set((view?.account.positions ?? []).filter((position) => position.size).map((position) => coinFromPerp(position.symbol)))} reduced={reduced} />
      <section className="g-wallet bn-wallet">
        <LiveStat k={`${chartCoin}/USD`} value={selected?.price ?? null} text={selected?.price == null ? "—" : formatPrice(selected.price)} tone={selected?.change24 == null ? undefined : selected.change24 < 0 ? "down" : selected.change24 > 0 ? "up" : undefined} />
        {selected?.change24 != null ? <ChangePill value={selected.change24} /> : null}
        <LiveStat k="24h high" value={selectedTicker?.high24 ?? day?.high ?? null} text={selectedTicker?.high24 != null ? formatPrice(selectedTicker.high24) : day?.high == null ? "—" : formatPrice(day.high)} />
        <LiveStat k="24h low" value={selectedTicker?.low24 ?? day?.low ?? null} text={selectedTicker?.low24 != null ? formatPrice(selectedTicker.low24) : day?.low == null ? "—" : formatPrice(day.low)} />
        {btcCell?.price != null ? <LiveStat k="BTC" value={btcCell.change24 ?? btcCell.price} text={formatPrice(btcCell.price)} tone={btcCell.change24 == null ? undefined : btcCell.change24 < 0 ? "down" : "up"} /> : null}
        {selectedTicker?.fundingRate != null ? <LiveStat k="Funding" value={selectedTicker.fundingRate} text={`${(selectedTicker.fundingRate * 100).toFixed(4)}%`} tone={selectedTicker.fundingRate < 0 ? "down" : "up"} /> : null}
        <div className="bn-cell cyan"><span className="k">Next hour</span><span className="v">{nextHourLeft()}</span></div>
        <LiveStat k="Portfolio" value={total} text={total == null ? "—" : formatUsd(total).replace(/^\+/, "")} accent="gold" />
        {todayPnl != null ? <LiveStat k="Today P&L" value={todayPnl} text={formatUsd(todayPnl)} tone={todayPnl < 0 ? "down" : todayPnl > 0 ? "up" : undefined} /> : null}
        {risk.totalUsd != null ? <LiveStat k="Open risk" value={risk.totalUsd} text={formatUsd(risk.totalUsd).replace(/^\+/, "")} accent="orange" /> : null}
        <BalanceLine label="Futures" value={futuresBook == null ? "—" : formatUsd(futuresBook).replace(/^\+/, "")} note={view?.account.staleAt ? `stale ${formatSofiaTime(view.account.staleAt).slice(0, 5)}` : undefined} accent="gold" />
        <BalanceLine label="Kraken Earn" value={view?.earn.connected ? formatUsd(view.earn.totalUsd).replace(/^\+/, "") : earnTile(view?.earn)} accent="gold" />
        <LiveStat k="Unrealized" value={view?.account.connected ? view.account.unrealizedPnl : null} text={view?.account.connected ? formatUsd(view.account.unrealizedPnl) : "—"} tone={view?.account.unrealizedPnl == null ? undefined : view.account.unrealizedPnl < 0 ? "down" : "up"} />
        <LiveStat k="Available" value={view?.account.connected ? view.account.availableMargin : null} text={view?.account.connected ? formatUsd(view.account.availableMargin).replace(/^\+/, "") : "—"} accent="gold" />
        <LiveStat k="Open" value={view ? openCount : null} text={view ? String(openCount) : "—"} accent="gold" />
        <TotalProfit profit={view?.futuresProfit} />
        {!paperOn && view?.account.message ? <span className="sr-only">{view.account.message}</span> : null}
      </section>
      </div>
      <div className="bn-body">
        <div className="bn-col">
          <section className="bn-panel bn-signal min-h-0 flex-1">
            <div className="bn-signal-main">
            <div className="bn-ph"><span><u>Signal watch</u></span><SignalClock watch={view?.signals ?? null} now={view?.serverTime ?? Date.now()} /></div>
            <div className="bn-book min-h-0 overflow-auto">
              <SignalBook watch={view?.signals ?? null} />
              <div hidden><SignalWatchPanel watch={view?.signals ?? null} now={view?.serverTime ?? Date.now()} paper={paperOn} /></div>
            </div>
            </div>
            <SinceDec
              closes={bookCloses}
              account={view?.account ?? null}
              entries={state && !boxOffline(state.strategyBoard?.receivedAt ?? null, state.serverTime) ? (state.strategyBoard?.today?.entries ?? null) : null}
              entriesCap={state && !boxOffline(state.strategyBoard?.receivedAt ?? null, state.serverTime) ? (state.strategyBoard?.today?.entriesCap ?? null) : null}
              now={state?.serverTime ?? view?.serverTime ?? Date.now()}
            />
          </section>
          <section className="bn-panel bn-chat" style={{ height: 244, flex: "none" }}>
            <div className="bn-ph">
              <span className="flex items-center gap-2">
                <section className="g-shell relative h-[22px] w-[22px] shrink-0">
                  <h2 title="Trading.exe" className="sr-only">Trading.exe</h2>
                  <button ref={shell ? avatarRef : undefined} type="button" aria-label="Open chat" aria-expanded={chatOpen} aria-controls="avatar-chat" onClick={() => setChatOpen((open) => !open)} className="h-[22px] w-[22px] cursor-pointer overflow-hidden rounded-full">
                    {shell && <WireGlobe reduced={reduced} spit={spit} compact />}
                  </button>
                </section>
                <u>Trading.exe</u>
              </span>
              <span className="text-[10.5px] font-normal text-[#848E9C]">notes and fills</span>
            </div>
            <div className="bn-log">
              {[...(view?.items ?? [])].sort((a, b) => a.ts - b.ts).map((item) => (
                <p key={item.id}><span className="tm">{formatSofiaTime(item.ts).slice(0, 5)}</span><b>{item.source === "you" ? "You" : item.source === "paperboy" ? "Paperboy" : "Trading.exe"}</b> {item.body || item.title}</p>
              ))}
            </div>
            <form className="bn-inp" onSubmit={(event) => void sendChat(event)}>
              <input value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} maxLength={2000} placeholder="Message Trading.exe" aria-label="Message Trading.exe" />
              <button type="submit" disabled={chatSending || !chatDraft.trim()}>Send</button>
            </form>
            <div className="bn-stop">
              <ForceStop armed={state?.forceStopArmed ?? false} onDone={() => void refresh()} />
            </div>
          </section>
        </div>
        <div className="bn-col">
          <section className="g-osc bn-panel min-h-0 overflow-hidden" style={{ flex: "1 1 0" }}>
            <MarketChart coin={chartCoin} onCoin={setChartCoin} price={selected?.price ?? null} change24={selected?.change24 ?? null} onDay={setDay} />
          </section>
          <section className="g-trades h-full min-h-0 overflow-hidden" style={{ height: 168, flex: "none" }}>
            <div className="bn-ph"><span><u>Open positions</u></span><span className="bn-chip live">{paperOn ? "PAPER" : `${risk.slots}/${risk.maxSlots}`}</span></div>
            {view ? <OpenFuturesTrades account={view.account} prices={livePrices} query={query} paper={paperOn} /> : <Loading label="Loading trades…" />}
          </section>
          <div className="bn-split flex min-h-0 flex-1 gap-1">
            <section className="bn-panel bn-closes-wrap min-h-0 flex-1 overflow-hidden">
              <DeskPanels
                closes={bookCloses}
                account={view?.account ?? null}
                entries={state && !boxOffline(state.strategyBoard?.receivedAt ?? null, state.serverTime) ? (state.strategyBoard?.today?.entries ?? null) : null}
                entriesCap={state && !boxOffline(state.strategyBoard?.receivedAt ?? null, state.serverTime) ? (state.strategyBoard?.today?.entriesCap ?? null) : null}
                now={state?.serverTime ?? Date.now()}
              />
            </section>
            <section className="bn-panel bn-arrival min-h-0 overflow-hidden" style={{ width: 238, flex: "none" }}>
              <div className="bn-ph"><span><u>P/L arrival</u></span><span className="text-[11px] font-normal text-[#848E9C]">after close</span></div>
              <Arrival health={demoOn ? (view?.strategyBoard?.health ?? null) : (state?.strategyBoard?.health ?? null)} />
              <div hidden>{state ? <HealthStrip health={state.strategyBoard?.health ?? null} receivedAt={state.strategyBoard?.receivedAt ?? null} now={state.serverTime} /> : null}</div>
            </section>
          </div>
        </div>
        <div className="bn-col">
          <section className="g-trace bn-panel min-h-0 overflow-hidden" style={{ flex: "1.15 1 0" }}>
            <div className="bn-ph"><span><u>Strategies</u></span><span className="sr-only">Strategies & Signal watch</span></div>
            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-0.5 min-[1180px]:pb-0">
              <div className="grid min-h-0 flex-1 grid-cols-1 min-[1180px]:grid-cols-[minmax(0,1fr)_320px] min-[1180px]:grid-rows-[auto_minmax(0,1fr)]">
                <StrategyRows rows={boardRows} closes={bookCloses} now={state?.serverTime ?? view?.serverTime} />
              </div>
            </div>
          </section>
          <section className="bn-panel bn-equity" style={{ height: 150, flex: "none" }}>
            <div className="bn-ph"><span><u>Equity & P/L</u></span><span className="text-[11px] font-normal text-[#848E9C]">Kraken Futures</span></div>
            <div className="flex min-h-0 flex-1 flex-col px-2 py-1">
              <div className="flex items-end justify-between">
                <div>
                  <div className="text-[10px] text-[#848E9C]">Portfolio value</div>
                  <div className="text-[20px] font-semibold leading-5 text-[#EAECEF]">{total == null ? "—" : formatUsd(total)}</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-[#848E9C]">Unrealized</div>
                  <div className={`text-[16px] font-semibold leading-5 ${view?.account.unrealizedPnl != null && view.account.unrealizedPnl < 0 ? "text-[#F6465D]" : "text-[#0ECB81]"}`}>{view?.account.connected ? formatUsd(view.account.unrealizedPnl) : "—"}</div>
                </div>
              </div>
              <div className="mt-1 grid grid-cols-4 gap-x-2">
                <Mini k="Margin" v={view?.account.connected && view.account.initialMargin != null ? formatUsd(view.account.initialMargin) : "—"} />
                <Mini k="Available" v={view?.account.connected ? formatUsd(view.account.availableMargin) : "—"} />
                <Mini k="Today" v={equity.todayPnl == null ? "—" : formatUsd(equity.todayPnl)} tone={equity.todayPnl} />
                <Mini k="Open" v={String(openCount)} />
              </div>
              <EquitySpark points={equity.points} />
            </div>
          </section>
          <section className="bn-panel bn-open-risk min-h-0 flex-1 overflow-hidden">
            <div className="bn-ph"><span><u>Open risk</u></span><span className="text-[10.5px] font-normal text-[#848E9C]">{risk.slots}/{risk.maxSlots} slots</span></div>
            <OpenRiskBoard rows={pricedRows} risk={risk} equity={futuresBook ?? total} margin={view?.account.initialMargin ?? null} stops={view?.strategyBoard?.positions ?? []} />
          </section>
        </div>
      </div>
      <section id="balances" className="g-phase sr-only">
        <div className="shrink-0">
          <PanelHead title="Open risk" tag={paperOn ? "PAPER" : `${risk.slots}/${risk.maxSlots}`} tone="yellow" />
          <RiskStatLine className="text-[10px] leading-[1.2] uppercase text-[#9fd8ff]" items={openRiskSummaryItems(risk, plainUsd, formatCompact).map((text) => ({ text }))} />
        </div>
        <div className="trade-scroll min-h-0 flex-1 space-y-1 overflow-y-auto text-[10px] uppercase">
          {risk.rows.map((row) => (
            <div key={row.id}>
              <span className={`whitespace-nowrap ${row.side === "short" ? "text-[#F6465D]" : "text-[#0ECB81]"}`}>{row.coin}</span>
              <span className="shrink-0">{formatUsd(row.pnlUsd)}</span>
              <RiskStatLine className="leading-[1.15]" items={openRiskRowItems(row, { qty: formatQty, price: formatPrice, usd: plainUsd })} />
            </div>
          ))}
        </div>
      </section>
      <section id="chat" className="g-chat" hidden />
      {performanceOpen ? <PerformancePanel onClose={() => setPerformanceOpen(false)} /> : null}
      {chatOpen && chatBox
        ? createPortal(
            <div
              id="avatar-chat"
              role="dialog"
              aria-label="Chat"
              className="fui-panel fixed z-50 flex flex-col px-2 py-1"
              style={{ left: chatBox.left, top: chatBox.top, width: chatBox.width, height: chatBox.height }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <PanelHead title="Chat" />
                </div>
                <button type="button" aria-label="Close chat" onClick={() => setChatOpen(false)} className="mb-1 min-h-11 min-w-11 shrink-0 cursor-pointer text-[18px] leading-none text-[#00f0ff]">
                  ×
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                <div className="h-full">
                  {view ? <ActivityStream items={view.items} chatRelay={view.chatRelay} onRefresh={() => void refresh()} query={query} dock /> : <Loading label="Loading chat…" />}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

/** Kraken Futures base taker rate. Added to the stop loss as the fee to close. */
const EXIT_FEE = 0.0005;

function OpenRiskBoard({
  rows,
  risk,
  equity,
  margin,
  stops,
}: {
  rows: ReturnType<typeof withLivePrices>;
  risk: ReturnType<typeof openRisk>;
  equity: number | null;
  margin: number | null;
  stops: DeskPayload["strategyBoard"]["positions"];
}) {
  const lines = risk.rows.map((row) => {
    const live = rows.find((item) => coinName(item.symbol) === row.coin && item.side.toLowerCase() === row.side.toLowerCase());
    const price = row.price;
    const target = live?.target ?? null;
    const tp = price != null && price !== 0 && target != null ? ((row.side === "short" ? price - target : target - price) / price) * 100 : null;
    const symbol = live?.symbol ?? "";
    const inverse = symbol.startsWith("PI_") || symbol.startsWith("FI_");
    const notion = row.size != null && price != null ? (inverse ? Math.abs(row.size) : Math.abs(row.size) * price) : null;
    const atRisk = row.riskUsd == null ? null : row.riskUsd + (notion ?? 0) * EXIT_FEE;
    const timeStop = timeStopForPosition({ coin: row.coin, side: row.side, cids: live?.cids ?? [] }, stops);
    return { ...row, tp, atRisk, timeStop };
  });
  const known = lines.filter((row) => row.atRisk != null);
  const totalRisk = known.reduce((sum, row) => sum + (row.atRisk ?? 0), 0);
  const marginPct = margin != null && equity != null && equity > 0 ? (margin / equity) * 100 : null;
  return (
    <div className="bn-risk">
      <div className="head">
        <span>Pair</span><span>Side</span><span>Stop</span><span>TP</span><span>$ at risk</span><span>Time stop (Sofia)</span>
      </div>
      <div className="rows">
        {lines.length === 0 ? <div className="row"><span className="mut">No open positions</span></div> : lines.map((row) => (
          <div key={row.id} className="row">
            <span>{row.coin}</span>
            <span className={row.side === "short" ? "neg" : "pos"}>{row.side === "short" ? "Short" : "Long"}</span>
            <span className="neg">{row.stopPct == null ? "—" : `${row.stopPct.toFixed(1)}%`}</span>
            <span className="pos">{row.tp == null ? "—" : `${row.tp.toFixed(1)}%`}</span>
            <span>{row.atRisk == null ? "—" : formatUsd(row.atRisk)}</span>
            <span className="mut">{formatTimeStop(row.timeStop)}</span>
          </div>
        ))}
      </div>
      <div className="foot">
        <span>{known.length ? formatUsd(totalRisk) : "—"} at risk</span>
        <span>{risk.notional == null ? "—" : formatCompact(risk.notional)} notional</span>
        <span>{marginPct == null ? "—" : `${marginPct.toFixed(1)}%`} margin</span>
        <span>{risk.slots}/{risk.maxSlots}</span>
      </div>
    </div>
  );
}

function nextHourLeft(now = Date.now()) {
  const start = startOfSofiaDay(new Date(now));
  const next = start + (Math.floor((now - start) / 3_600_000) + 1) * 3_600_000;
  const left = Math.max(0, next - now);
  const minutes = Math.floor(left / 60_000);
  const seconds = Math.floor((left % 60_000) / 1000);
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function usePulse(name: string, value: number | null) {
  const prev = useRef<{ name: string; value: number | null }>({ name, value });
  const [dir, setDir] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = { name, value };
    if (before.name !== name || before.value == null || value == null || before.value === value) return;
    setDir(value > before.value ? "up" : "down");
    const id = window.setTimeout(() => setDir(null), 1400);
    return () => window.clearTimeout(id);
  }, [name, value]);
  return dir;
}

function LiveStat({ k, value, text, tone, accent }: { k: string; value: number | null; text: string; tone?: "up" | "down"; accent?: "gold" | "orange" | "cyan" }) {
  const flash = usePulse(k, value);
  const paint = tone ?? accent ?? "neutral";
  const arrow = tone === "up" ? "▲ " : tone === "down" ? "▼ " : "";
  const shown = tone ? text.replace(/^[+-]/, "") : text;
  return (
    <div className={`bn-cell ${paint}${flash ? " bn-flash" : ""}`}>
      <span className="k">{k}</span>
      <span className="v">{arrow}{shown}</span>
    </div>
  );
}

function ChangePill({ value }: { value: number }) {
  const flash = usePulse("24h", value);
  const tone = value < 0 ? "down" : "up";
  return (
    <div className={`bn-cell ${tone}${flash ? " bn-flash" : ""}`}>
      <span className="k">24h</span>
      <span className="v">{tone === "up" ? "▲" : "▼"} {Math.abs(value).toFixed(2)}%</span>
    </div>
  );
}

function Mini({ k, v, tone }: { k: string; v: string; tone?: number | null }) {
  const color = tone == null ? "text-[#EAECEF]" : tone < 0 ? "text-[#F6465D]" : "text-[#0ECB81]";
  return (
    <div className="min-w-0">
      <div className="truncate text-[10px] text-[#848E9C]">{k}</div>
      <div className={`truncate text-[12px] font-medium tabular-nums ${color}`}>{v}</div>
    </div>
  );
}

function EquitySpark({ points }: { points: { ts: number; equity: number }[] }) {
  if (points.length < 2) return null;
  const values = points.map((point) => point.equity);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const w = 380;
  const h = 36;
  const d = values.map((value, index) => `${index === 0 ? "M" : "L"}${((index / (values.length - 1)) * w).toFixed(1)},${(h - ((value - min) / span) * (h - 2) - 1).toFixed(1)}`).join(" ");
  const up = values[values.length - 1] >= values[0];
  return <svg viewBox={`0 0 ${w} ${h}`} className="mt-1 min-h-0 w-full flex-1" preserveAspectRatio="none" aria-hidden><path d={d} fill="none" stroke={up ? "#0ECB81" : "#F6465D"} strokeWidth="1.5" /></svg>;
}

function Arrival({ health }: { health: StrategyHealth | null }) {
  const feeds = health?.feeds ?? [];
  return (
    <div className="min-h-0 flex-1 overflow-auto px-2 py-1 text-[11px]">
      <div className="mb-1 text-[10px] text-[#848E9C]">Feed line after close</div>
      {feeds.map((feed) => {
        const late = feed.lateS ?? 0;
        const ok = feed.status === "ok" && late <= 10;
        return (
          <div key={feed.key} className="flex h-[16px] items-center gap-1">
            <span className="w-[78px] shrink-0 truncate text-[#B7BDC6]">{LABEL[feed.key] ?? feed.key}</span>
            <span className="relative h-[6px] min-w-0 flex-1 bg-[#2B3139]">
              <i className="absolute inset-y-0 left-0" style={{ width: `${Math.min(100, (late / 12) * 100)}%`, background: ok ? "#0ECB81" : "#F0B90B" }} />
            </span>
            <span className={`w-10 shrink-0 text-right ${ok ? "text-[#0ECB81]" : "text-[#F0B90B]"}`}>{feed.status === "ok" && feed.lateS != null ? `+${feed.lateS.toFixed(1)}s` : "—"}</span>
          </div>
        );
      })}
    </div>
  );
}

function SignalBook({ watch }: { watch: DeskPayload["signals"] | null }) {
  const rows = (watch?.rows ?? []).slice().sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).slice(0, 8);
  const fades = (watch?.fades ?? []).slice().sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).slice(0, 6);
  const btc = watch?.rows.find((row) => row.coin === "BTC");
  const down = btc?.trend === "down";
  const up = btc?.trend === "up";
  return (
    <div className="h-full overflow-hidden text-[11.5px]">
      <div className="flex h-5 items-center justify-between px-2 text-[10.5px] text-[#B7BDC6]"><span>TREND · EMA20/50 cross + ADX &gt; 30</span></div>
      {rows.map((row) => (
        <div key={row.coin} className="grid h-[18px] grid-cols-[52px_64px_36px_minmax(0,1fr)_28px] items-center px-2">
          <span>{row.coin}</span>
          <span className={row.trend === "down" ? "text-[#F6465D]" : "text-[#0ECB81]"}>{row.trend === "down" ? "short" : row.trend === "up" ? "long" : "—"}</span>
          <span className="text-right">{row.adx == null ? "—" : row.adx.toFixed(0)}</span>
          <span className="truncate pl-2 text-[#848E9C]">{row.status === "in" ? "in position" : row.status === "ready" ? "READY" : row.missing.join(", ") || "—"}</span>
          <span className="text-right">{row.score ?? "—"}</span>
        </div>
      ))}
      <div className={`flex h-8 items-center gap-2 border-y border-[#2B3139] px-2 ${down ? "text-[#F6465D]" : up ? "text-[#0ECB81]" : "text-[#848E9C]"}`}>
        <b>{down ? "BTC DOWN" : up ? "BTC UP" : "BTC —"}</b>
        <span className="text-[10.5px] text-[#848E9C]">{down || up ? `4h EMA20 ${down ? "below" : "above"} EMA50` : "regime from the BTC row"}</span>
      </div>
      <div className="flex h-5 items-center px-2 text-[10.5px] text-[#B7BDC6]">FADE · BB reclaim + RSI + ADX &lt; 20</div>
      {fades.map((row) => (
        <div key={`fade-${row.coin}`} className="grid h-[18px] grid-cols-[52px_64px_36px_minmax(0,1fr)_28px] items-center px-2">
          <span>{row.coin}</span>
          <span className={row.side === "short" ? "text-[#F6465D]" : "text-[#0ECB81]"}>{row.side ?? "—"}</span>
          <span className="text-right">{row.rsi == null ? "—" : row.rsi.toFixed(0)}</span>
          <span className="truncate pl-2 text-[#848E9C]">{row.status === "in" ? "in position" : row.missing.join(", ") || "—"}</span>
          <span className="text-right">{row.score ?? "—"}</span>
        </div>
      ))}
    </div>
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
  const flash = usePulse("total-profit", value);
  const tone = value == null || value === 0 ? "" : value > 0 ? "up" : "down";
  const arrow = tone === "up" ? "▲ " : tone === "down" ? "▼ " : "";
  return (
    <div className={`bn-cell${tone ? ` ${tone}` : " neutral"}${flash ? " bn-flash" : ""}`}>
      <span className="k">Total profit</span>
      <span className="v">{value == null ? (profit?.error ?? "—") : `${arrow}${formatUsd(value).replace(/^[+-]/, "")}`}</span>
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

function BalanceLine({ label, value, note, accent }: { label: string; value: string; note?: string; accent?: "gold" }) {
  return (
    <div className={`bn-cell${accent ? ` ${accent}` : " neutral"}`}>
      <span className="k">{label}</span>
      <span className="v">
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
