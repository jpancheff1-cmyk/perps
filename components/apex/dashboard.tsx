"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ForceStop } from "@/components/force-stop";
import { PerformancePanel } from "@/components/performance-panel";
import { LABEL } from "@/components/strategy-board";
import { liveClosedTrades, type ApexCloseRow } from "@/lib/apex-closes";
import { PERIODS, closeWindow, countedTrades, equityInPeriod, realizedDays, sofiaDateLabel, sparkPath, strategyPanelRows, walletRows, type BarRange, type Period } from "@/lib/apex-live";
import { volumeInPeriod, type VolumeFill } from "@/lib/apex-volume";
import { formatPct, formatPrice, formatQty, formatUsd } from "@/lib/format";
import { buildOpenFutures, withLivePrices } from "@/lib/futures-book";
import { CLIENT_POLL_MS } from "@/lib/poll";
import { applyLiveCloseStats } from "@/lib/strategy-live-stats";
import { strategyFromCliOrdIds } from "@/lib/strategy-cid";
import { formatStrategySignal, formatWinRate, strategyBoard, type StrategyStat } from "@/lib/strategy-board";
import { coinFromPerp } from "@/lib/universe";
import type { AccountPayload, DeskPayload, EarnPayload, EquityPoint, RecentClose, SpotPayload } from "@/lib/types";

type Section =
  | "dashboard"
  | "markets"
  | "trade"
  | "copy"
  | "wallet"
  | "analytics"
  | "history"
  | "settings"
  | "logout";

const NAV: { id: Section; label: string; icon: IconName; badge?: string; hot?: boolean; ruleBefore?: boolean }[] = [
  { id: "dashboard", label: "Dashboard", icon: "grid" },
  { id: "markets", label: "Markets", icon: "trend" },
  { id: "trade", label: "Trade", icon: "swap", hot: true },
  { id: "copy", label: "Copy Trading", icon: "copy" },
  { id: "wallet", label: "Wallet", icon: "wallet" },
  { id: "analytics", label: "Analytics", icon: "bars", ruleBefore: true },
  { id: "history", label: "History", icon: "clock" },
  { id: "settings", label: "Settings", icon: "crosshair", ruleBefore: true },
  { id: "logout", label: "Logout", icon: "power" },
];

type IconName =
  | "grid"
  | "trend"
  | "swap"
  | "copy"
  | "wallet"
  | "bars"
  | "clock"
  | "crosshair"
  | "power"
  | "search"
  | "bell"
  | "sun"
  | "moon"
  | "dollar"
  | "target"
  | "bolt"
  | "case"
  | "caret"
  | "dots";

export function ApexDashboard({ initialCloses, liveCloses, initialFills }: { initialCloses: ApexCloseRow[]; liveCloses: boolean; initialFills: VolumeFill[] | null }) {
  const router = useRouter();
  const [section, setSection] = useState<Section>("dashboard");
  const [query, setQuery] = useState("");
  const [theme, setTheme] = useState<"sun" | "moon">("sun");
  const [ring, setRing] = useState(false);
  const [bell, setBell] = useState(false);
  const [closes, setCloses] = useState(initialCloses);
  const [live, setLive] = useState(liveCloses);
  const fills = initialFills;
  const [armed, setArmed] = useState(false);
  const [performanceOpen, setPerformanceOpen] = useState(false);
  const [account, setAccount] = useState<AccountPayload | null>(null);
  const [spot, setSpot] = useState<SpotPayload | null>(null);
  const [earn, setEarn] = useState<EarnPayload | null>(null);
  const [equity, setEquity] = useState<EquityPoint[]>([]);
  const [strategyRows, setStrategyRows] = useState<StrategyStat[] | null>(null);
  const [prices, setPrices] = useState<DeskPayload["tickerPrices"]>([]);
  const [serverTime, setServerTime] = useState<number | null>(null);
  const [deskReady, setDeskReady] = useState(false);
  const [pnlPeriod, setPnlPeriod] = useState<Period>("30 days");
  const [winPeriod, setWinPeriod] = useState<Period>("30 days");
  const [volumePeriod, setVolumePeriod] = useState<Period>("30 days");
  const [openPeriod, setOpenPeriod] = useState<Period>("30 days");
  const [chartPeriod, setChartPeriod] = useState<Period>("30 days");
  const [barRange, setBarRange] = useState<BarRange>("This week");
  const bellRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!bell) return;
    const close = (event: MouseEvent) => {
      if (!bellRef.current?.contains(event.target as Node)) setBell(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [bell]);

  useEffect(() => {
    let stop = false;
    async function pull() {
      try {
        const response = await fetch("/api/state", { cache: "no-store" });
        if (stop) return;
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (!response.ok) return;
        const payload = (await response.json()) as DeskPayload;
        setAccount(payload.account);
        setSpot(payload.spot);
        setEarn(payload.earn);
        setEquity(payload.equity ?? []);
        setStrategyRows(payload.strategyBoard?.rows ?? null);
        setPrices(payload.tickerPrices ?? []);
        setServerTime(payload.serverTime);
        setArmed(Boolean(payload.forceStopArmed));
        if (Array.isArray(payload.recentCloses) && payload.recentCloses.length) {
          setCloses(liveClosedTrades(payload.recentCloses));
          setLive(true);
        }
      } catch {
        // Keep the last closed-trade book. Do not fill the cards with sample figures.
      } finally {
        if (!stop) setDeskReady(true);
      }
    }
    void pull();
    const id = window.setInterval(() => void pull(), CLIENT_POLL_MS);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [router]);

  async function lock() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  const now = serverTime ?? Date.now();
  const book = countedTrades(closes);
  const pnl = closeWindow(book, now, pnlPeriod);
  const win = closeWindow(book, now, winPeriod);
  const bars = realizedDays(book, now, barRange);
  const equityLine = equityInPeriod(equity, now, chartPeriod);
  const wallets = walletRows(account, spot, earn);
  const positionBook = account ? withLivePrices(buildOpenFutures(account.positions, account.orders ?? []).rows, prices) : [];
  const positionsKnown = Boolean(account && (account.connected || account.staleAt));
  const openCount = positionsKnown ? positionBook.length : null;
  const longCount = positionBook.filter((row) => row.side === "long").length;
  const shortCount = positionBook.filter((row) => row.side === "short").length;
  const unrealized = positionsKnown && account?.unrealizedPnl != null ? account.unrealizedPnl : null;
  const sourceLabel = live ? "Live Kraken" : book.length ? "Kraken snapshot" : "Unavailable";
  const volume = fills == null ? null : volumeInPeriod(fills, now, volumePeriod);
  const openByStrategy = positionsKnown ? openCounts(positionBook) : null;
  const closeStats = applyLiveCloseStats(strategyRows ?? strategyBoard(null), book.map(asRecentClose));
  const strategies = strategyPanelRows(strategyRows, closeStats, book, now, openByStrategy);

  return (
    <div className="apex" data-desk-ready={deskReady ? "true" : "false"} data-close-source={live ? "live" : "snapshot"}>
      <aside className="sidebar">
        <div className="brand">
          <Logo />
          <span>Mission Control</span>
        </div>
        <nav className="nav" aria-label="Mission Control">
          {NAV.map((item) => (
            <span key={item.id} style={{ display: "contents" }}>
              {item.id === "settings" ? <span className="nav-spacer" /> : null}
              {item.ruleBefore ? <span className="nav-rule" /> : null}
              <button
                type="button"
                className={`nav-btn${section === item.id ? " active" : ""}${item.hot ? " hot" : ""}`}
                aria-current={section === item.id ? "page" : undefined}
                onClick={() => setSection(item.id)}
              >
                <Icon name={item.icon} />
                {item.label}
                {item.id === "trade" && openCount != null ? <span className="badge">{openCount}</span> : null}
                {item.badge ? <span className="badge">{item.badge}</span> : null}
                {item.id === "trade" && section === "dashboard" ? <Hand /> : null}
              </button>
            </span>
          ))}
          <div className="side-tools">
            <button type="button" className="mini-circle" aria-label="Display ring" aria-pressed={ring} onClick={() => setRing((value) => !value)}>
              <span className={ring ? "on" : ""} />
            </button>
            <button
              type="button"
              className="theme-btn"
              aria-label={theme === "sun" ? "Switch appearance icon to moon" : "Switch appearance icon to sun"}
              onClick={() => setTheme((value) => (value === "sun" ? "moon" : "sun"))}
            >
              <Icon name={theme} />
            </button>
          </div>
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="greet">
            <h1>Good morning!</h1>
            <p suppressHydrationWarning>{sofiaDateLabel(now)}</p>
          </div>
          <label className="search">
            <Icon name="search" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search for BTC, ETH, SOL..."
              aria-label="Search for BTC, ETH, SOL..."
            />
          </label>
          <div className="top-actions">
            <div className="desk-tools">
              <button type="button" className="desk-tool performance" onClick={() => setPerformanceOpen(true)}>
                Performance
              </button>
              <button type="button" className="desk-tool lock" onClick={() => void lock()}>
                Lock
              </button>
              <div className="force-slot">
                <ForceStop armed={armed} onDone={() => undefined} />
              </div>
            </div>
            <div className="menu" ref={bellRef}>
              <button type="button" className="icon-btn" aria-label="Notifications" aria-expanded={bell} onClick={() => setBell((open) => !open)}>
                <Icon name="bell" />
              </button>
              {bell ? <div className="menu-pop bell-pop">No new alerts</div> : null}
            </div>
            <span className="live">
              <i />
              Live
            </span>
          </div>
        </header>
        {section === "dashboard" ? (
          <>
            <section className="stats" aria-label="Summary">
              <Stat icon="dollar" label="Total PnL" value={pnl.net == null ? "Unavailable" : formatUsd(pnl.net)} spark={sparkPath(pnl.cumulative)} sparkColor="#1ad6a0" sparkId="pnl" period={pnlPeriod} onPeriod={setPnlPeriod}>
                {pnl.changePct == null ? (
                  <div>vs previous {pnlPeriod}: unavailable</div>
                ) : (
                  <div className={`row ${pnl.changePct >= 0 ? "up" : "down"}`}>
                    <Tri up={pnl.changePct >= 0} /> {formatPct(pnl.changePct, 1)}
                    <span className="muted"> vs previous {pnlPeriod}</span>
                  </div>
                )}
                <div>
                  Today: {pnl.today == null ? "Unavailable" : <span className={pnl.today >= 0 ? "up" : "down"}>{formatUsd(pnl.today)}</span>}
                </div>
                <div>{sourceLabel}</div>
              </Stat>
              <Stat icon="target" label="Win Rate" value={win.winRate == null ? "Unavailable" : `${win.winRate.toFixed(1)}%`} spark={sparkPath(win.winRateSeries)} sparkColor="#ff8a3c" sparkId="win" period={winPeriod} onPeriod={setWinPeriod}>
                {win.winRateDelta == null ? (
                  <div>vs previous {winPeriod}: unavailable</div>
                ) : (
                  <div className={`row ${win.winRateDelta >= 0 ? "up" : "down"}`}>
                    <Tri up={win.winRateDelta >= 0} /> {formatPct(win.winRateDelta, 1)}
                  </div>
                )}
                <div>vs previous {winPeriod}</div>
                <div>
                  {win.wins == null || win.losses == null ? (
                    "Unavailable"
                  ) : (
                    <>
                      <span className="up">{win.wins} Won</span> <span className="muted">/</span> <span className="down">{win.losses} Lost</span>
                    </>
                  )}
                </div>
              </Stat>
              <Stat
                icon="bolt"
                label="Trading Volume"
                value={volume == null ? "Unavailable" : formatUsd(volume.volume).replace(/^\+/, "")}
                spark={volume ? sparkPath(volume.cumulative) : null}
                sparkColor="#3b8cff"
                sparkId="vol"
                period={volumePeriod}
                onPeriod={setVolumePeriod}
              >
                {volume?.changePct == null ? (
                  <div>vs previous {volumePeriod}: unavailable</div>
                ) : (
                  <div className={`row ${volume.changePct >= 0 ? "up" : "down"}`}>
                    <Tri up={volume.changePct >= 0} /> {formatPct(volume.changePct, 1)}
                    <span className="muted"> vs previous {volumePeriod}</span>
                  </div>
                )}
                <div>Fees paid: {volume == null ? "unavailable" : formatUsd(volume.fees).replace(/^\+/, "")}</div>
                <div>{fills == null ? "Kraken fills could not be read" : "Kraken fills"}</div>
              </Stat>
              <Stat icon="case" label="Active Positions" value={openCount == null ? "Unavailable" : String(openCount)} spark={null} sparkColor="#7b86e6" sparkId="active" period={openPeriod} onPeriod={setOpenPeriod}>
                <div className={unrealized == null ? "" : unrealized >= 0 ? "row up" : "row down"}>
                  {unrealized == null ? "Unrealized PnL unavailable" : <>Unrealized {formatUsd(unrealized)}</>}
                </div>
                <div>
                  {openCount == null ? (
                    "Open now"
                  ) : (
                    <>
                      <span className="up">{longCount} Long</span> <span className="muted">/</span> <span className="down">{shortCount} Short</span>
                    </>
                  )}
                </div>
              </Stat>
            </section>
            <Board
              query={query}
              closes={book}
              live={live}
              bars={bars}
              barRange={barRange}
              onBarRange={setBarRange}
              equity={equityLine}
              chartPeriod={chartPeriod}
              onChartPeriod={setChartPeriod}
              positions={positionBook}
              positionsKnown={positionsKnown}
              wallets={wallets}
              strategies={strategies}
              now={now}
            />
          </>
        ) : (
          <section className="soon">
            <h2>{NAV.find((item) => item.id === section)?.label}</h2>
            <p>This preview only includes the dashboard screen. Trading is not connected here.</p>
            <button type="button" onClick={() => setSection("dashboard")}>
              Back to Dashboard
            </button>
          </section>
        )}
      </div>
      {performanceOpen ? <PerformancePanel onClose={() => setPerformanceOpen(false)} /> : null}
    </div>
  );
}

function Board({
  query,
  closes,
  live,
  bars,
  barRange,
  onBarRange,
  equity,
  chartPeriod,
  onChartPeriod,
  positions,
  positionsKnown,
  wallets,
  strategies,
  now,
}: {
  query: string;
  closes: ApexCloseRow[];
  live: boolean;
  bars: { key: string; label: string; title: string; value: number }[];
  barRange: BarRange;
  onBarRange: (value: BarRange) => void;
  equity: EquityPoint[];
  chartPeriod: Period;
  onChartPeriod: (value: Period) => void;
  positions: ReturnType<typeof buildOpenFutures>["rows"];
  positionsKnown: boolean;
  wallets: ReturnType<typeof walletRows>;
  strategies: StrategyStat[];
  now: number;
}) {
  const [sort, setSort] = useState("PnL");
  const q = query.trim().toLowerCase();
  const rows = positions
    .filter((row) => !q || coinFromPerp(row.symbol).toLowerCase().includes(q) || row.side.includes(q))
    .slice()
    .sort((a, b) => {
      if (sort === "Size") return Math.abs(b.size ?? 0) - Math.abs(a.size ?? 0);
      if (sort === "Asset") return coinFromPerp(a.symbol).localeCompare(coinFromPerp(b.symbol));
      return (b.pnlUsd ?? 0) - (a.pnlUsd ?? 0);
    });
  const shownCloses = closes.filter((trade) => !q || trade.coin.toLowerCase().includes(q) || trade.side.includes(q));

  return (
    <div className="board">
      <StrategiesCard rows={strategies} now={now} />

      <article className="card">
        <div className="card-head">
          <h2 className="card-title">Portfolio Performance</h2>
          <Menu label={chartPeriod} options={[...PERIODS]} onChange={(value) => onChartPeriod(value as Period)} />
        </div>
        <div className="perf-legend">
          <span><i className="lg-line" /> Futures equity</span>
        </div>
        <div className="chart-wrap">
          {equity.length < 2 ? <p className="empty">Equity history is unavailable.</p> : <PerformanceChart points={equity} />}
        </div>
      </article>

      <article className="card">
        <div className="card-head">
          <h2 className="card-title">Closed trades</h2>
          <span className="linkish">{live ? "Live Kraken" : shownCloses.length ? "Kraken snapshot" : "Unavailable"}</span>
        </div>
        <div className="closes-scroll">
          {shownCloses.length === 0 ? <p className="empty">No closed bot trades.</p> : null}
          {shownCloses.map((trade, index) => (
            <div className="close-row" key={`${trade.closedLabel}-${trade.coin}-${trade.side}-${trade.entry}-${index}`}>
              <div className="close-main">
                <b>{trade.coin}</b>
                <span className={trade.side === "long" ? "up" : "down"}>{trade.side}</span>
                <span className="muted">
                  {formatPrice(trade.entry)} → {formatPrice(trade.exit)}
                </span>
              </div>
              <div className={`close-pnl ${trade.pnlUsd >= 0 ? "up" : "down"}`}>
                {formatUsd(trade.pnlUsd)}
                {trade.estimate ? " est" : ""}
              </div>
            </div>
          ))}
        </div>
      </article>

      <article className="card">
        <div className="card-head">
          <h2 className="card-title">Realized PnL</h2>
          <Menu label={barRange} options={["This week", "Last week", "This month"]} onChange={(value) => onBarRange(value as BarRange)} />
        </div>
        <RealizedBars bars={bars} />
      </article>

      <article className="card">
        <div className="card-head">
          <h2 className="card-title">Open Positions</h2>
          <Menu label={sort} prefix="Sort by:" options={["PnL", "Size", "Asset"]} onChange={setSort} />
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th className="l">Asset</th>
                <th className="l">Side</th>
                <th>Size</th>
                <th>Entry Price</th>
                <th>Mark Price</th>
                <th>Unrealized PnL</th>
              </tr>
            </thead>
            <tbody>
              {!positionsKnown ? (
                <tr>
                  <td className="l" colSpan={6}>
                    <span className="empty">Open positions are unavailable.</span>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td className="l" colSpan={6}>
                    <span className="empty">{query.trim() ? `No positions match “${query.trim()}”.` : "No open Kraken positions."}</span>
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const symbol = coinFromPerp(row.symbol);
                  const pnl = row.pnlUsd;
                  const pnlText = pnl == null ? "—" : `${formatUsd(pnl)}${row.pnlPct == null ? "" : ` (${formatPct(row.pnlPct)})`}`;
                  return (
                    <tr key={row.id}>
                      <td className="l">
                        <span className="asset">
                          <CoinMark symbol={symbol} />
                          {symbol}/USD
                        </span>
                      </td>
                      <td className="l">
                        <span className={`side ${row.side === "long" ? "long" : "short"}`}>{row.side.toUpperCase()}</span>
                      </td>
                      <td>{formatQty(row.size)}</td>
                      <td>{formatPrice(row.entry)}</td>
                      <td>{formatPrice(row.mark)}</td>
                      <td className={`pnl ${pnl == null ? "" : pnl >= 0 ? "up" : "down"}`}>{pnlText}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </article>

      <article className="card">
        <div className="card-head">
          <h2 className="card-title">Assets by Wallet</h2>
          <span className="linkish">USD</span>
        </div>
        <div className="wallets">
          {wallets.map((wallet) => {
            const known = wallets.map((row) => row.amount).filter((amount): amount is number => amount != null && amount > 0);
            const scale = known.length ? Math.max(...known) : 1;
            return (
              <div key={wallet.name}>
                <div className="wrow-top">
                  <span className="wname">
                    <i style={{ background: wallet.dot }} />
                    {wallet.name}
                  </span>
                  <span className="wamt">{wallet.amount == null ? (wallet.note ?? "Unavailable") : formatUsd(wallet.amount).replace(/^\+/, "")}{wallet.amount != null && wallet.note ? ` ${wallet.note}` : ""}</span>
                </div>
                <div className="wbar">
                  <span style={{ width: wallet.amount != null && wallet.amount > 0 ? `${Math.max(5.5, (wallet.amount / scale) * 92)}%` : "0%", background: wallet.color }} />
                </div>
              </div>
            );
          })}
        </div>
      </article>
    </div>
  );
}

function StrategiesCard({ rows, now }: { rows: StrategyStat[]; now: number }) {
  return (
    <article className="card strategies-card">
      <div className="card-head">
        <h2 className="card-title strategies-title">Strategies</h2>
        <span className="linkish">{rows.length}</span>
      </div>
      <div className="strategies-scroll">
        <table className="strategies">
          <thead>
            <tr>
              <th>Strategy</th>
              <th className="num">Open</th>
              <th className="num">Today</th>
              <th className="num">Trades</th>
              <th className="num">Win</th>
              <th className="num">P&L today</th>
              <th className="num">P&L all</th>
              <th className="num">Last signal</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} data-strategy={row.id}>
                <td className={`name${row.id === "rs_rot_h5" ? " dormant" : strategyOn(row) ? " on" : ""}`} title={row.id === "rs_rot_h5" ? "Dormant — bull mode only, not live yet" : (LABEL[row.id] ?? row.name)}>
                  {LABEL[row.id] ?? row.name}
                </td>
                <td className="num">{countCell(row.open)}</td>
                <td className="num">{countCell(row.closedToday)}</td>
                <td className="num">{countCell(row.trades)}</td>
                <td className="num">{formatWinRate(row.winRate)}</td>
                <td className={`num ${moneyClass(row.pnlToday)}`}>{moneyText(row.pnlToday)}</td>
                <td className={`num ${moneyClass(row.pnlAll)}`}>{moneyText(row.pnlAll)}</td>
                <td className="num muted">{formatStrategySignal(row.lastSignal, now)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}

function asRecentClose(trade: ApexCloseRow): RecentClose {
  return {
    coin: trade.coin,
    side: trade.side,
    entry: trade.entry,
    exit: trade.exit,
    pnlUsd: trade.pnlUsd,
    closedAt: trade.closedAt,
    size: 0,
    openedAt: trade.closedAt,
    estimate: trade.estimate,
    strategy: trade.strategy,
  };
}

function openCounts(rows: ReturnType<typeof buildOpenFutures>["rows"]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.pending || row.size == null || row.size === 0) continue;
    const strategy = strategyFromCliOrdIds(row.cids);
    if (!strategy) continue;
    counts.set(strategy, (counts.get(strategy) ?? 0) + 1);
  }
  return counts;
}

function strategyOn(row: StrategyStat) {
  return (row.open ?? 0) > 0 || (row.closedToday ?? 0) > 0 || (row.trades ?? 0) > 0 || (row.pnlToday ?? 0) !== 0 || (row.pnlAll ?? 0) !== 0 || row.winRate != null || row.lastSignal != null;
}

function countCell(value: number | null) {
  return value == null ? "—" : String(value);
}

function moneyText(value: number | null) {
  return value == null ? "—" : formatUsd(value);
}

function moneyClass(value: number | null) {
  if (value == null || value === 0) return "zero";
  return value > 0 ? "up" : "down";
}

function Stat({
  icon,
  label,
  value,
  spark,
  sparkColor,
  sparkId,
  period,
  onPeriod,
  children,
}: {
  icon: IconName;
  label: string;
  value: string;
  spark: string | null;
  sparkColor: string;
  sparkId: string;
  period: Period;
  onPeriod: (value: Period) => void;
  children: React.ReactNode;
}) {
  const unavailable = value === "Unavailable";
  return (
    <article className="card stat">
      <div className="stat-top">
        <span className="stat-label">
          <Icon name={icon} />
          {label}
        </span>
        <Menu label={period} options={[...PERIODS]} onChange={(next) => onPeriod(next as Period)} />
      </div>
      <div className="stat-main">
        <div>
          <div className={`stat-value${unavailable ? " unavailable" : ""}`}>{value}</div>
          <div className="stat-foot">{children}</div>
        </div>
        {spark ? <Spark d={spark} color={sparkColor} id={sparkId} /> : null}
      </div>
    </article>
  );
}

function Menu({
  label,
  options,
  prefix,
  onChange,
  iconOnly,
}: {
  label: string;
  options: string[];
  prefix?: string;
  onChange?: (value: string) => void;
  iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(label);
  const ref = useRef<HTMLDivElement>(null);
  const shown = onChange ? label : value;

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="menu" ref={ref}>
      <button
        type="button"
        className={iconOnly ? "icon-btn" : "menu-btn"}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={iconOnly ? "Allocation options" : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        {iconOnly ? (
          <Icon name="dots" />
        ) : (
          <>
            {prefix ? <span className="menu-prefix">{prefix}</span> : null}
            <span>{shown}</span>
            <Icon name="caret" />
          </>
        )}
      </button>
      {open ? (
        <ul className="menu-pop" role="listbox">
          {options.map((option) => (
            <li key={option}>
              <button
                type="button"
                role="option"
                aria-selected={option === shown}
                onClick={() => {
                  setValue(option);
                  onChange?.(option);
                  setOpen(false);
                }}
              >
                {option}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Spark({ d, color, id, className = "spark" }: { d: string; color: string; id: string; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 36" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.5" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L 100 36 L 0 36 Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function PerformanceChart({ points }: { points: EquityPoint[] }) {
  const width = 640;
  const height = 280;
  const pad = { l: 64, r: 14, t: 58, b: 26 };
  const values = points.map((point) => point.equity);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || Math.abs(max) * 0.02 || 1;
  const yMax = max + span * 0.08;
  const yMin = min - span * 0.08;
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const coords = points.map((point, index) => {
    const x = pad.l + (points.length === 1 ? innerW / 2 : (index / (points.length - 1)) * innerW);
    const y = pad.t + ((yMax - point.equity) / (yMax - yMin)) * innerH;
    return [x, y] as const;
  });
  const portfolioPath = smooth(coords);
  const bottom = height - pad.b;
  const area = `${portfolioPath} L ${coords[coords.length - 1][0].toFixed(1)} ${bottom} L ${coords[0][0].toFixed(1)} ${bottom} Z`;
  const last = points[points.length - 1];
  const mx = coords[coords.length - 1][0];
  const my = coords[coords.length - 1][1];
  const yTicks = [yMax, (yMax + yMin) / 2, yMin];
  const xTicks = [0, Math.floor((points.length - 1) / 2), points.length - 1]
    .filter((index, place, list) => list.indexOf(index) === place)
    .map((index) => ({
      x: coords[index][0],
      label: new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Sofia", month: "short", day: "numeric" }).format(new Date(points[index].ts)),
    }));
  const tip = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Sofia", month: "short", day: "numeric" }).format(new Date(last.ts));

  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Futures equity. Latest ${formatUsd(last.equity).replace(/^\+/, "")}.`}>
      <defs>
        <linearGradient id="perfFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1ad6a0" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#1ad6a0" stopOpacity="0" />
        </linearGradient>
      </defs>
      {yTicks.map((tick) => {
        const y = pad.t + ((yMax - tick) / (yMax - yMin)) * innerH;
        return (
          <g key={tick}>
            <line x1={pad.l} x2={width - pad.r} y1={y} y2={y} stroke="rgba(255,255,255,0.06)" />
            <text x={pad.l - 8} y={y + 3} textAnchor="end" fill="#8e9098" fontSize="11">
              {formatUsd(tick).replace(/^\+/, "")}
            </text>
          </g>
        );
      })}
      {xTicks.map((tick) => (
        <text key={`${tick.label}-${tick.x}`} x={tick.x} y={height - 6} textAnchor="middle" fill="#8e9098" fontSize="11">
          {tick.label}
        </text>
      ))}
      <path d={area} fill="url(#perfFill)" />
      <path d={portfolioPath} fill="none" stroke="#1ad6a0" strokeWidth="2.2" />
      <line x1={mx} x2={mx} y1={my} y2={bottom} stroke="rgba(255,255,255,0.45)" />
      <circle cx={mx} cy={my} r="4.5" fill="#1ad6a0" />
      <g transform={`translate(${Math.max(pad.l, Math.min(mx - 150, width - 180))}, ${Math.max(4, my - 52)})`}>
        <rect width="168" height="42" rx="8" fill="#2a2b30" stroke="#3e3f45" />
        <text x="10" y="16" fill="#f4f5f6" fontSize="11">
          {tip}
        </text>
        <text x="10" y="32" fill="#1ad6a0" fontSize="11">
          Equity: {formatUsd(last.equity).replace(/^\+/, "")}
        </text>
      </g>
    </svg>
  );
}

function smooth(points: readonly (readonly [number, number])[]) {
  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 8;
    const c1y = p1[1] + (p2[1] - p0[1]) / 8;
    const c2x = p2[0] - (p3[0] - p1[0]) / 8;
    const c2y = p2[1] - (p3[1] - p1[1]) / 8;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

function RealizedBars({ bars }: { bars: { key: string; label: string; title: string; value: number }[] }) {
  const positive = Math.max(...bars.map((bar) => bar.value), 0);
  const negative = Math.max(...bars.map((bar) => Math.abs(Math.min(bar.value, 0))), 0);
  const posScale = positive || 1;
  const negScale = negative || 1;
  const lines = [
    { label: formatUsd(posScale), top: "0%" },
    { label: formatUsd(posScale / 2), top: "30%" },
    { label: "$0", top: "60%" },
    { label: formatUsd(-negScale / 2), top: "80%" },
    { label: formatUsd(-negScale), top: "100%" },
  ];
  const tipIndex = bars.reduce((best, bar, index) => (Math.abs(bar.value) > Math.abs(bars[best].value) ? index : best), 0);
  const tip = bars[tipIndex];
  const columns = `repeat(${Math.max(bars.length, 1)}, minmax(0, 1fr))`;
  return (
    <div className="bars">
      <div className="bars-y">
        {lines.map((line) => (
          <span key={line.top} style={{ top: line.top }}>
            {line.label}
          </span>
        ))}
      </div>
      <div className="bars-cols" style={{ gridTemplateColumns: columns }}>
        {["0%", "30%", "60%", "80%"].map((top) => (
          <i key={top} className="gridline" style={{ top }} />
        ))}
        {bars.map((bar) => (
          <div className="day" key={bar.key}>
            <div className="day-pos">{bar.value > 0 ? <i className="bar up" style={{ height: `${(bar.value / posScale) * 100}%` }} /> : null}</div>
            <div className="day-neg">{bar.value < 0 ? <i className="bar down" style={{ height: `${(Math.abs(bar.value) / negScale) * 100}%` }} /> : null}</div>
          </div>
        ))}
        {tip && tip.value !== 0 ? (
          <div className="bar-tip" style={{ left: `${((tipIndex + 0.5) / bars.length) * 100}%`, transform: "translateX(-50%)" }}>
            <strong>{tip.title}</strong>
            <b className={tip.value >= 0 ? "up" : "down"}>{formatUsd(tip.value)}</b>
            <span className="muted">Daily Profit</span>
          </div>
        ) : null}
      </div>
      <div className="day-labs" style={{ gridTemplateColumns: columns }}>
        {bars.map((bar) => (
          <span key={bar.key}>{bar.label}</span>
        ))}
      </div>
    </div>
  );
}

function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="16" fill="#141a1f" />
      <path d="M16 6.2 23.4 20.2h-3.4L16 12.6 12 20.2H8.6L16 6.2Z" fill="url(#apexMark)" />
      <defs>
        <linearGradient id="apexMark" x1="16" y1="6" x2="16" y2="22" gradientUnits="userSpaceOnUse">
          <stop stopColor="#3ee6b0" />
          <stop offset="1" stopColor="#2f6dff" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function Hand({ className = "cursor-hand" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden>
      <path d="M8 11.2V5.6a1.4 1.4 0 0 1 2.8 0V11M10.8 10.2V4.8a1.4 1.4 0 0 1 2.8 0v6.2M13.6 10.6V6.2a1.4 1.4 0 0 1 2.8 0v7.2c0 3.2-1.6 6.2-5.2 6.2-3.2 0-5.2-2-5.6-4.4L4.2 12a1.3 1.3 0 0 1 2.2-1.2L8 12.2" fill="#fff" stroke="#1a1a1a" strokeWidth="1.1" strokeLinejoin="round" />
    </svg>
  );
}

function Tri({ up }: { up: boolean }) {
  return (
    <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden className={up ? "up" : "down"}>
      {up ? <path d="M4 0.8 7.2 7.2H0.8Z" fill="currentColor" /> : <path d="M0.8 0.8h6.4L4 7.2Z" fill="currentColor" />}
    </svg>
  );
}

function CoinMark({ symbol }: { symbol: string }) {
  if (symbol === "BTC") {
    return (
      <svg className="coin" viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r="9" fill="#f7931a" />
        <path fill="#fff" d="M10.15 8.15c.55-.25.9-.7.8-1.4-.15-.75-.8-1.15-1.7-1.25V4.4h-.85v1.05H7.5v.85h.75V11.7H7.5v.85h.9V13.6h.85v-1.05c.95-.08 1.6-.45 1.75-1.25.1-.6-.15-1.1-.85-1.25.55-.2.85-.6.8-1.15-.05-.4-.3-.7-.8-.75zm-1.75-1.7c.45.05.75.25.8.65.05.4-.2.65-.7.75V6.4h-.1zm.15 2.85c.5.05.9-.05.95-.55.05-.45-.2-.7-.85-.8v1.35z" />
      </svg>
    );
  }
  if (symbol === "ETH") {
    return (
      <svg className="coin" viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r="9" fill="#627eea" />
        <path fill="#fff" fillOpacity="0.85" d="M9 3.1 8.85 3.6v6.55l.15.15 3.15-1.85L9 3.1z" />
        <path fill="#fff" fillOpacity="0.6" d="M9 3.1 5.85 8.45 9 10.3V3.1z" />
        <path fill="#fff" fillOpacity="0.85" d="M9 11.05 8.85 11.2v2.35L9 14.7l3.15-4.45L9 11.05z" />
        <path fill="#fff" fillOpacity="0.6" d="M9 14.7v-3.65L5.85 10.25 9 14.7z" />
      </svg>
    );
  }
  if (symbol === "SOL") {
    return (
      <svg className="coin" viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r="9" fill="#111318" />
        <path fill="#9945ff" d="M4.2 11.55c.12-.12.28-.18.46-.18h8.15c.28 0 .42.34.22.54l-1.15 1.15c-.12.12-.28.18-.46.18H3.27c-.28 0-.42-.34-.22-.54l1.15-1.15z" />
        <path fill="#19fb9b" d="M4.2 4.76c.12-.12.28-.18.46-.18h8.15c.28 0 .42.34.22.54L11.88 6.27c-.12.12-.28.18-.46.18H3.27c-.28 0-.42-.34-.22-.54L4.2 4.76z" />
        <path fill="#fff" d="M11.88 8.05c-.12-.12-.28-.18-.46-.18H3.27c-.28 0-.42.34-.22.54l1.15 1.15c.12.12.28.18.46.18h8.15c.28 0 .42-.34.22-.54L11.88 8.05z" />
      </svg>
    );
  }
  if (symbol === "MATIC") {
    return (
      <svg className="coin" viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r="9" fill="#8247e5" />
        <path fill="#fff" d="M9 4.1 12.7 6.2v4.2L9 12.5 5.3 10.4V6.2L9 4.1zm0 1.35L6.5 6.85v2.8L9 11.05l2.5-1.4v-2.8L9 5.45z" />
      </svg>
    );
  }
  if (symbol === "DOGE") {
    return (
      <svg className="coin" viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r="9" fill="#c2a633" />
        <ellipse cx="9" cy="10" rx="4.2" ry="3.6" fill="#f6e27a" />
        <ellipse cx="6.2" cy="6.4" rx="1.5" ry="2.1" fill="#e6c15a" />
        <ellipse cx="11.8" cy="6.4" rx="1.5" ry="2.1" fill="#e6c15a" />
        <circle cx="7.6" cy="9.6" r="0.55" fill="#3a2a10" />
        <circle cx="10.4" cy="9.6" r="0.55" fill="#3a2a10" />
        <ellipse cx="9" cy="11" rx="0.7" ry="0.45" fill="#3a2a10" />
      </svg>
    );
  }
  if (symbol === "ARB") {
    return (
      <svg className="coin" viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r="9" fill="#1b3f73" />
        <path fill="#12aaff" d="M9 3.4 13.8 13.2h-2.1L9 7.3 6.3 13.2H4.2L9 3.4z" />
        <path fill="#9ad7ff" d="M6.7 13.2h4.6L9 9.4l-2.3 3.8z" />
      </svg>
    );
  }
  return (
    <svg className="coin" viewBox="0 0 18 18" aria-hidden>
      <circle cx="9" cy="9" r="9" fill="#2a2d34" />
      <text x="9" y="12" textAnchor="middle" fill="#f4f5f6" fontSize="8" fontWeight="700">
        {symbol.slice(0, 1)}
      </text>
    </svg>
  );
}

function Icon({ name }: { name: IconName }) {
  const common = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (name) {
    case "grid":
      return (
        <svg {...common} fill="currentColor" stroke="none">
          <rect x="3" y="3" width="7.2" height="7.2" rx="1.6" />
          <rect x="13.8" y="3" width="7.2" height="7.2" rx="1.6" />
          <rect x="3" y="13.8" width="7.2" height="7.2" rx="1.6" />
          <rect x="13.8" y="13.8" width="7.2" height="7.2" rx="1.6" />
        </svg>
      );
    case "trend":
      return (
        <svg {...common}>
          <path d="M3 17 9 11l4 4 8-8" />
          <path d="M15 7h6v6" />
        </svg>
      );
    case "swap":
      return (
        <svg {...common}>
          <path d="M7 7h11l-3-3" />
          <path d="M17 17H6l3 3" />
        </svg>
      );
    case "copy":
      return (
        <svg {...common}>
          <rect x="8" y="8" width="11" height="11" rx="2" />
          <path d="M6 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
      );
    case "wallet":
      return (
        <svg {...common}>
          <rect x="3" y="6" width="18" height="13" rx="2" />
          <path d="M16 12.5h5V16h-5a1.7 1.7 0 0 1 0-3.5Z" />
        </svg>
      );
    case "bars":
      return (
        <svg {...common}>
          <path d="M5 19V10M12 19V5M19 19v-7" />
        </svg>
      );
    case "clock":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 8v5l3 2" />
        </svg>
      );
    case "crosshair":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="7" />
          <circle cx="12" cy="12" r="2.2" />
          <path d="M12 5v2.2M12 16.8V19M5 12h2.2M16.8 12H19" />
        </svg>
      );
    case "power":
      return (
        <svg {...common}>
          <path d="M12 3.5v7" />
          <path d="M7.2 6.2a7 7 0 1 0 9.6 0" />
        </svg>
      );
    case "search":
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4 4" />
        </svg>
      );
    case "bell":
      return (
        <svg {...common}>
          <path d="M6 16h12l-1.2-2.1V10a4.8 4.8 0 0 0-9.6 0v3.9L6 16Z" />
          <path d="M10 16a2 2 0 0 0 4 0" />
        </svg>
      );
    case "sun":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3.2" />
          <path d="M12 3.5v1.8M12 18.7v1.8M3.5 12h1.8M18.7 12h1.8M5.8 5.8l1.3 1.3M16.9 16.9l1.3 1.3M18.2 5.8l-1.3 1.3M7.1 16.9l-1.3 1.3" />
        </svg>
      );
    case "moon":
      return (
        <svg {...common}>
          <path d="M15 4.2A7.2 7.2 0 1 0 19.8 15 5.6 5.6 0 0 1 15 4.2Z" />
        </svg>
      );
    case "dollar":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 7.5v9M9.6 9.2c.5-1 1.4-1.4 2.6-1.4 1.4 0 2.4.7 2.4 1.8s-1 1.6-2.6 1.9-2.8.8-2.8 2 .9 1.9 2.6 1.9 2.2-.5 2.6-1.4" />
        </svg>
      );
    case "target":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="3.2" />
          <path d="M12 2.8V6M12 18v3.2M2.8 12H6M18 12h3.2" />
        </svg>
      );
    case "bolt":
      return (
        <svg {...common} fill="currentColor" stroke="none">
          <path d="M13 2.5 5.5 13.2h5.2L10.2 21.5 18.5 10.2h-5.2L13 2.5Z" />
        </svg>
      );
    case "case":
      return (
        <svg {...common}>
          <rect x="3" y="7" width="18" height="12" rx="2" />
          <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12h18" />
        </svg>
      );
    case "caret":
      return (
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M2 3.5 5 6.8 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case "dots":
      return (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
          <circle cx="3.2" cy="8" r="1.2" fill="currentColor" />
          <circle cx="8" cy="8" r="1.2" fill="currentColor" />
          <circle cx="12.8" cy="8" r="1.2" fill="currentColor" />
        </svg>
      );
    default:
      return null;
  }
}
