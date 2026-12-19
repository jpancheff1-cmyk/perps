"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ForceStop } from "@/components/force-stop";
import { LABEL } from "@/components/strategy-board";
import { liveClosedTrades, type ApexCloseRow } from "@/lib/apex-closes";
import { PERIODS, closeWindow, countedTrades, equityTodayPnl, openCountSeries, pnlCompareText, sofiaDateLabel, sparkPath, strategyPanelRows, walletRows, winTradeTotalText, type CloseWindow, type Period } from "@/lib/apex-live";
import { PANEL_CLOSES_SINCE_MS } from "@/lib/closed-window";
import { volumeInPeriod, volumeToday, type VolumeFill } from "@/lib/apex-volume";
import { formatLeverage, formatPct, formatPrice, formatQty, formatUsd } from "@/lib/format";
import { buildOpenFutures, withLivePrices } from "@/lib/futures-book";
import { CLIENT_POLL_MS } from "@/lib/poll";
import { applyLiveCloseStats } from "@/lib/strategy-live-stats";
import { logoSources, normalizeCoin } from "@/lib/coin-logos";
import { positionStrategy } from "@/lib/position-strategy";
import { formatUsdAmount, positionValue, signedSize, tpSlParts } from "@/lib/position-view";
import type { BtcdSummary } from "@/lib/btcd";
import { riskAtStop } from "@/lib/top-strip";
import { compactUsd, kPrice, snapshotAgeMin, STALE_MIN, type LiqSummary } from "@/lib/liq-clusters";
import { strategyFromCliOrdIds } from "@/lib/strategy-cid";
import { DEFAULT_CAPS, STRATEGIES, formatStrategySignal, formatWinRate, strategyBoard, type StrategyBoardView, type StrategyStat } from "@/lib/strategy-board";
import { coinFromPerp } from "@/lib/universe";
import { formatSofiaStamp } from "@/lib/time";
import type { AccountPayload, DeskPayload, EarnPayload, RecentClose, SpotPayload } from "@/lib/types";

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

/** Phone portrait, plus a short landscape viewport such as 915x412. Desktop widths stay on the Apex grid. */
const PHONE_LAYOUT = "(max-width: 767px), (max-width: 1279px) and (max-height: 560px)";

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
  const [navOpen, setNavOpen] = useState(false);
  const [closes, setCloses] = useState(initialCloses);
  const [live, setLive] = useState(liveCloses);
  const [fills, setFills] = useState<VolumeFill[] | null>(initialFills);
  const [armed, setArmed] = useState(false);
  const [account, setAccount] = useState<AccountPayload | null>(null);
  const [spot, setSpot] = useState<SpotPayload | null>(null);
  const [earn, setEarn] = useState<EarnPayload | null>(null);
  const [strategyRows, setStrategyRows] = useState<StrategyStat[] | null>(null);
  const [strategyToday, setStrategyToday] = useState<StrategyBoardView["today"]>(null);
  const [regime, setRegime] = useState<StrategyBoardView["regime"]>(null);
  const [caps, setCaps] = useState<StrategyBoardView["caps"]>(null);
  const [prices, setPrices] = useState<DeskPayload["tickerPrices"]>([]);
  const [serverTime, setServerTime] = useState<number | null>(null);
  const [deskReady, setDeskReady] = useState(false);
  const [pnlPeriod, setPnlPeriod] = useState<Period>("30 days");
  const [winPeriod, setWinPeriod] = useState<Period>("30 days");
  const [volumePeriod, setVolumePeriod] = useState<Period>("30 days");
  const [openPeriod, setOpenPeriod] = useState<Period>("30 days");
  const bellRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const media = window.matchMedia(PHONE_LAYOUT);
    const apply = () => {
      setNavOpen(false);
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (!navOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNavOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [navOpen]);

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
        setStrategyRows(payload.strategyBoard?.rows ?? null);
        setStrategyToday(payload.strategyBoard?.today ?? null);
        setRegime(payload.strategyBoard?.regime ?? null);
        setCaps(payload.strategyBoard?.caps ?? null);
        setPrices(payload.tickerPrices ?? []);
        setServerTime(payload.serverTime);
        setArmed(Boolean(payload.forceStopArmed));
        if (Array.isArray(payload.recentCloses) && payload.recentCloses.length) {
          setCloses(liveClosedTrades(payload.recentCloses));
          setLive(true);
        }
        if (Array.isArray(payload.volumeFills)) setFills(payload.volumeFills);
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

  const now = serverTime ?? Date.now();
  const book = countedTrades(closes);
  const pnl = closeWindow(book, now, pnlPeriod, PANEL_CLOSES_SINCE_MS);
  const todayFigure = equityTodayPnl(strategyToday, now) ?? pnl.today;
  const win = closeWindow(book, now, winPeriod, PANEL_CLOSES_SINCE_MS);
  const wallets = walletRows(account, spot, earn);
  const positionBook = account ? withLivePrices(buildOpenFutures(account.positions, account.orders ?? []).rows, prices) : [];
  const positionsKnown = Boolean(account && (account.connected || account.staleAt));
  const openCount = positionsKnown ? positionBook.length : null;
  const openSeries = positionsKnown && live ? openCountSeries(closes, positionBook, now, openPeriod, PANEL_CLOSES_SINCE_MS) : [];
  const longCount = positionBook.filter((row) => row.side === "long").length;
  const shortCount = positionBook.filter((row) => row.side === "short").length;
  const unrealized = positionsKnown && account?.unrealizedPnl != null ? account.unrealizedPnl : null;
  const sourceLabel = live ? "Live Kraken" : book.length ? "Kraken snapshot" : "Unavailable";
  const volume = fills == null ? null : volumeInPeriod(fills, now, volumePeriod);
  const volumeTodayUsd = fills == null ? null : volumeToday(fills, now);
  const openByStrategy = positionsKnown ? openCounts(positionBook) : null;
  const closeStats = applyLiveCloseStats(strategyRows ?? strategyBoard(null), book.map(asRecentClose));
  const strategies = strategyPanelRows(strategyRows, closeStats, book, now, openByStrategy);

  return (
    <div className={navOpen ? "apex nav-open" : "apex"} data-desk-ready={deskReady ? "true" : "false"} data-close-source={live ? "live" : "snapshot"}>
      <aside className="sidebar" id="mission-nav" inert={!navOpen ? true : undefined} aria-hidden={!navOpen ? true : undefined}>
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
                onClick={() => {
                  setSection(item.id);
                  setNavOpen(false);
                }}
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
      {navOpen ? (
        <button type="button" className="nav-backdrop" aria-label="Close menu" onClick={() => setNavOpen(false)} />
      ) : null}
      <div className="main">
        <header className="topbar">
          <button
            type="button"
            className="nav-toggle"
            aria-label={navOpen ? "Close menu" : "Open menu"}
            aria-expanded={navOpen}
            aria-controls="mission-nav"
            onClick={() => setNavOpen((open) => !open)}
          >
            {/* 18 Dec 2026: the bot logo (white, black eyes) replaces the 3 lines. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="nav-logo" src="/paperboy-white.png" alt="" width={48} height={48} draggable={false} />
          </button>
          <div className="greet">
            <h1>Crypto Matrix</h1>
            <p suppressHydrationWarning>{sofiaDateLabel(now)}</p>
          </div>
          <label className="search">
            <Icon name="search" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search for an open position"
              aria-label="Search for an open position"
            />
          </label>
          <TopStrip prices={prices} regime={regime} caps={caps} positions={positionBook} positionsKnown={positionsKnown} />
          <div className="top-actions">
            <div className="force-slot">
              <ForceStop armed={armed} onDone={() => undefined} />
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
                <PnlCompare period={pnlPeriod} stats={pnl} />
                {pnl.windowLabel ? <div className="muted">{pnl.windowLabel}</div> : null}
                <div>
                  Today: {todayFigure == null ? "Unavailable" : <span className={todayFigure >= 0 ? "up" : "down"}>{formatUsd(todayFigure)}</span>}
                </div>
                <div>{sourceLabel}</div>
              </Stat>
              <Stat icon="target" label="Win Rate" value={win.winRate == null ? "Unavailable" : `${win.winRate.toFixed(1)}%`} spark={sparkPath(win.winRateSeries)} sparkColor="#ff8a3c" sparkId="win" period={winPeriod} onPeriod={setWinPeriod}>
                {win.compare.kind === "before-book" ? (
                  <div>{winTradeTotalText(win)}</div>
                ) : win.winRateDelta == null ? (
                  <div>vs previous {winPeriod}: unavailable</div>
                ) : (
                  <div className={`row ${win.winRateDelta >= 0 ? "up" : "down"}`}>
                    <Tri up={win.winRateDelta >= 0} /> {formatPct(win.winRateDelta, 1)}
                  </div>
                )}
                {win.windowLabel ? <div className="muted">{win.windowLabel}</div> : null}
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
                  <div>
                    Today: {volumeTodayUsd == null ? "Unavailable" : <span className={volumeTodayUsd >= 0 ? "up" : "down"}>{formatUsd(volumeTodayUsd)}</span>}
                  </div>
                ) : (
                  <div className={`row ${volume.changePct >= 0 ? "up" : "down"}`}>
                    <Tri up={volume.changePct >= 0} /> {formatPct(volume.changePct, 1)}
                    <span className="muted"> vs previous {volumePeriod}</span>
                  </div>
                )}
                <div>Fees paid: {volume == null ? "unavailable" : formatUsd(volume.fees).replace(/^\+/, "")}</div>
                <div>{fills == null ? "Kraken fills could not be read" : "Kraken fills"}</div>
              </Stat>
              <Stat icon="case" label="Active Positions" value={openCount == null ? "Unavailable" : String(openCount)} spark={sparkPath(openSeries)} sparkColor="#7b86e6" sparkId="active" period={openPeriod} onPeriod={setOpenPeriod}>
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
              closes={closes}
              live={live}
              positions={positionBook}
              positionsKnown={positionsKnown}
              wallets={wallets}
              strategies={strategies}
              now={now}
            />
          </>
        ) : section === "history" ? (
          <HistoryScreen closes={closes} live={live} onBack={() => setSection("dashboard")} />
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
    </div>
  );
}

function Board({
  query,
  closes,
  live,
  positions,
  positionsKnown,
  wallets,
  strategies,
  now,
}: {
  query: string;
  closes: ApexCloseRow[];
  live: boolean;
  positions: ReturnType<typeof buildOpenFutures>["rows"];
  positionsKnown: boolean;
  wallets: ReturnType<typeof walletRows>;
  strategies: StrategyStat[];
  now: number;
}) {
  const [sort, setSort] = useState("PnL");
  const q = query.trim().toLowerCase();
  const rows = positions
    .filter((row) => !q || coinFromPerp(row.symbol).toLowerCase().includes(q) || row.side.includes(q) || positionStrategyLabel(row.cids).toLowerCase().includes(q))
    .slice()
    .sort((a, b) => {
      if (sort === "Value") return (positionValue(b.size, b.mark) ?? 0) - (positionValue(a.size, a.mark) ?? 0);
      if (sort === "Size") return Math.abs(b.size ?? 0) - Math.abs(a.size ?? 0);
      if (sort === "Asset") return coinFromPerp(a.symbol).localeCompare(coinFromPerp(b.symbol));
      return (b.pnlUsd ?? 0) - (a.pnlUsd ?? 0);
    });
  const shownCloses = closes.filter((trade) => !q || trade.coin.toLowerCase().includes(q) || trade.side.includes(q));

  return (
    <div className="board">
      <article className="card open-positions">
        <div className="card-head">
          <h2 className="card-title">Open Positions</h2>
          <Menu label={sort} prefix="Sort by:" options={["PnL", "Value", "Size", "Asset"]} onChange={setSort} />
        </div>
        <div className="table-wrap">
          {/* 18 Dec 2026: laid out like Kraken Pro's futures positions table. */}
          <table className="table positions-table">
            <thead>
              <tr>
                <th className="l">Market</th>
                <th className="l">Strategy</th>
                <th>Size</th>
                <th>Value</th>
                <th>Entry price</th>
                <th>Mark price</th>
                <th>Margin</th>
                <th>Unrealized P&amp;L</th>
                <th>TP / SL</th>
              </tr>
            </thead>
            <tbody>
              {!positionsKnown ? (
                <tr>
                  <td className="l" colSpan={9}>
                    <span className="empty">Open positions are unavailable.</span>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td className="l" colSpan={9}>
                    <span className="empty">{query.trim() ? `No positions match “${query.trim()}”.` : "No open Kraken positions."}</span>
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const symbol = coinFromPerp(row.symbol);
                  const pnl = row.pnlUsd;
                  const tone = pnl == null ? "" : pnl >= 0 ? "up" : "down";
                  const strategyLabel = positionStrategyLabel(row.cids);
                  const isLong = row.side === "long";
                  const size = signedSize(row.side, row.size);
                  const tpSl = tpSlParts(row.target, row.stop, row.trail);
                  return (
                    <tr key={row.id} className={isLong ? "pos-long" : "pos-short"}>
                      <td className="l">
                        <span className="pos-market">
                          <CoinMark symbol={symbol} />
                          <span className="pos-market-text">
                            <span className="pos-pair">{symbol}/USD Perp</span>
                            <span className={`pos-sub ${isLong ? "up" : "down"}`}>
                              {isLong ? "Long" : "Short"}
                              {row.leverage != null ? <span className="pos-lev">{formatLeverage(row.leverage)}</span> : null}
                            </span>
                          </span>
                        </span>
                      </td>
                      <td className="l">
                        <span className={`pos-strategy${strategyLabel === "—" ? " unknown" : ""}`} title={strategyLabel === "—" ? "No strategy tag on this position's orders" : strategyLabel}>
                          {strategyLabel}
                        </span>
                      </td>
                      <td className={isLong ? "up" : "down"}>{size == null ? "—" : `${size > 0 ? "+" : ""}${formatQty(size)}`}</td>
                      <td>{formatUsdAmount(positionValue(row.size, row.mark))}</td>
                      <td>{formatPrice(row.entry)}</td>
                      <td>{formatPrice(row.mark)}</td>
                      <td>{formatUsdAmount(row.margin)}</td>
                      <td className={`pnl ${tone}`}>
                        <span className="pos-two">
                          <span>{formatUsd(pnl)}</span>
                          <span className="pos-pct">{formatPct(row.pnlPct)}</span>
                        </span>
                      </td>
                      <td>
                        <span className="pos-two pos-tpsl">
                          <span className={tpSl.tp === "—" ? "muted" : "up"}>{tpSl.tp}</span>
                          <span className={tpSl.sl === "—" ? "muted" : "down"} title={tpSl.trailing ? "Trailing stop" : undefined}>
                            {tpSl.sl}
                            {tpSl.trailing ? " ↻" : ""}
                          </span>
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </article>

      <article className="card wallets-card">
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

      <StrategiesCard rows={strategies} now={now} />

      <article className="card closed-card">
        <div className="card-head">
          <h2 className="card-title">Closed trades</h2>
          <span className="linkish">{live ? "Live Kraken" : shownCloses.length ? "Kraken snapshot" : "Unavailable"} · since 3 Dec 00:00 Sofia</span>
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
              <div className="close-meta">
                <div className={`close-pnl ${trade.pnlUsd >= 0 ? "up" : "down"}`}>
                  {formatUsd(trade.pnlUsd)}
                  {trade.estimate ? " est" : ""}
                </div>
                <time className="close-when" dateTime={new Date(trade.closedAt).toISOString()}>
                  {formatSofiaStamp(trade.closedAt)}
                </time>
              </div>
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}

function HistoryScreen({ closes, live, onBack }: { closes: ApexCloseRow[]; live: boolean; onBack: () => void }) {
  return (
    <section className="history-screen card">
      <div className="card-head">
        <h2 className="card-title">History</h2>
        <span className="linkish">{live ? "Live Kraken" : "Kraken snapshot"} · since 3 Dec 2026 00:00 Sofia · {closes.length}</span>
      </div>
      <div className="history-scroll">
        {closes.length === 0 ? <p className="empty">No closed bot trades since 3 Dec 2026 00:00 Sofia.</p> : null}
        <table className="history-table">
          <thead>
            <tr>
              <th>Coin</th>
              <th>Side</th>
              <th>Entry</th>
              <th>Exit</th>
              <th>P&L</th>
              <th>Close</th>
            </tr>
          </thead>
          <tbody>
            {closes.map((trade, index) => (
              <tr key={`${trade.closedAt}-${trade.coin}-${trade.side}-${index}`}>
                <td>{trade.coin}</td>
                <td className={trade.side === "long" ? "up" : "down"}>{trade.side}</td>
                <td>{formatPrice(trade.entry)}</td>
                <td>{formatPrice(trade.exit)}</td>
                <td className={trade.pnlUsd >= 0 ? "up" : "down"}>
                  {formatUsd(trade.pnlUsd)}
                  {trade.estimate ? " est" : ""}
                </td>
                <td>{formatSofiaStamp(trade.closedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="history-back" onClick={onBack}>
        Back to Dashboard
      </button>
    </section>
  );
}

function StrategiesCard({ rows, now }: { rows: StrategyStat[]; now: number }) {
  return (
    <article className="card strategies-card">
      <div className="card-head">
        <h2 className="card-title">Strategies</h2>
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

/** Strategy column on Open Positions: same names as the Strategies card. */
function positionStrategyLabel(cids: readonly string[]) {
  const id = positionStrategy(cids);
  if (id === "manual") return "Manual";
  if (!id) return "—";
  return LABEL[id] ?? STRATEGIES.find((row) => row.id === id)?.name ?? id;
}

const STAGE_TEXT: Record<string, string> = {
  WATCH: "BTC.D WATCH: dominance rolling over (alt rotation forming)",
  GO: "BTC.D GO: dominance breakdown (altseason signal)",
  LATE: "BTC.D LATE: late, euphoric stage of an alt run",
};

/** Whole dollars from 1,000 up (BTC 89,420), the normal price format below that. */
function stripPrice(price: number) {
  return Math.abs(price) >= 1000 ? price.toLocaleString("en-US", { maximumFractionDigits: 0 }) : formatPrice(price);
}

/** Top strip (18 Dec 2026): BTC, BTC.D, BTC liquidation clusters, regime, open positions vs cap and $ at risk, in one pill shaped like the search bar. */
function TopStrip({
  prices,
  regime,
  caps,
  positions,
  positionsKnown,
}: {
  prices: DeskPayload["tickerPrices"];
  regime: StrategyBoardView["regime"];
  caps: StrategyBoardView["caps"];
  positions: ReturnType<typeof buildOpenFutures>["rows"];
  positionsKnown: boolean;
}) {
  const [btcd, setBtcd] = useState<BtcdSummary | null>(null);
  const [liq, setLiq] = useState<LiqSummary | null>(null);
  useEffect(() => {
    let live = true;
    const poll = <T,>(url: string, key: string, set: (value: T | null) => void, everyMs: number) => {
      const load = () =>
        fetch(url, { cache: "no-store" })
          .then((response) => (response.ok ? response.json() : null))
          .then((data) => {
            // keep the last good value: a failed or empty answer never blanks the strip
            if (live && data && data[key] != null) set(data[key] as T);
          })
          .catch(() => undefined);
      void load();
      return window.setInterval(load, everyMs);
    };
    const ids = [poll<BtcdSummary>("/api/btcd", "btcd", setBtcd, 10 * 60_000), poll<LiqSummary>("/api/liq", "liq", setLiq, 2 * 60_000)];
    return () => {
      live = false;
      ids.forEach((id) => window.clearInterval(id));
    };
  }, []);
  const btc = (prices ?? []).find((row) => row.symbol === "PF_XBTUSD");
  const risk = riskAtStop(positions, null);
  const atRisk = risk.longUsd + risk.shortUsd;
  const regimeText = regime ? `${regime.label[0].toUpperCase()}${regime.label.slice(1)}` : "—";
  const bullMode = regime?.mode === "bull";
  const cap = caps ?? DEFAULT_CAPS;
  const open = positions.filter((row) => row.size != null && row.size !== 0);
  const openShorts = open.filter((row) => row.side === "short").length;
  const openLongs = open.length - openShorts;
  const nearCap = open.length >= cap.total * 0.9 || (cap.longs != null && openLongs >= cap.longs) || (cap.shorts != null && openShorts >= cap.shorts);
  const capsTitle = [
    `Open positions now vs the most the bot may hold at once: ${open.length}/${cap.total} in total, longs ${openLongs}/${cap.longs ?? "—"}, shorts ${openShorts}/${cap.shorts ?? "—"}.`,
    "The bot's caps also count pending entry orders, so it can stop opening a little before these numbers meet.",
    caps ? "Caps read from the box (kx.py)." : "Caps are kx.py's values of 18 Dec 2026 until the box sends its own.",
  ].join("\n");
  const liqLine = (c: LiqSummary["above"]) => (c ? `${kPrice(c.low)}–${kPrice(c.high)} ${compactUsd(c.usd)} (${c.distPct >= 0 ? "+" : ""}${c.distPct.toFixed(1)}%)` : "none");
  const liqAge = liq ? snapshotAgeMin(liq, Date.now()) : null;
  const liqStale = liqAge != null && liqAge > STALE_MIN;
  const liqTitle = liq
    ? [
        ...(liqStale ? [`Last updated ${liqAge} min ago: Hyperliquid has not answered since, showing the last snapshot.`] : []),
        `BTC liquidation clusters from Hyperliquid's on-chain liquidation prices: ${liq.wallets} accounts (the largest plus the most active), ${liq.btcPositions} open BTC positions, ${liq.positions} with a liquidation price; bands within ±${liq.rangePct}% of ${stripPrice(liq.mark)}.`,
        `Shorts liquidated above: ${compactUsd(liq.totalAbove)} in total; biggest bands ${liq.topAbove.map(liqLine).join(", ") || "none"}.`,
        `Longs liquidated below: ${compactUsd(liq.totalBelow)} in total; biggest bands ${liq.topBelow.map(liqLine).join(", ") || "none"}.`,
        `Updated ${liq.updatedAt.slice(11, 16)} UTC. Other exchanges are not included.`,
      ].join("\n")
    : "Building the first BTC liquidation snapshot (about 3 minutes)";
  return (
    <div className="top-strip" aria-label="BTC, dominance, liquidation clusters, regime, open positions and risk">
      <span className="ts-item">
        <span className="ts-label">BTC</span>
        <span className="ts-value">{btc ? stripPrice(btc.price) : "—"}</span>
        {btc?.change24 != null ? <span className={`ts-chg ${btc.change24 >= 0 ? "up" : "down"}`}>{formatPct(btc.change24, 1)}</span> : null}
      </span>
      <span className="ts-item ts-btcd" title={btcd ? `CoinMarketCap BTC dominance, close ${btcd.day}${btcd.stage ? ` · ${STAGE_TEXT[btcd.stage]} since ${btcd.stageSince}` : ""}` : "BTC dominance unavailable"}>
        {btcd?.stage ? <i className={`ts-dot ts-${btcd.stage.toLowerCase()}`} /> : null}
        <span className="ts-label">BTC.D</span>
        <span className="ts-value">{btcd ? `${btcd.btcD.toFixed(1)}%` : "—"}</span>
        {btcd?.change7d != null ? (
          <span className={`ts-chg ${btcd.change7d <= 0 ? "down" : "up"}`}>
            {btcd.change7d <= 0 ? "▼" : "▲"}
            {Math.abs(btcd.change7d).toFixed(1)}
          </span>
        ) : null}
      </span>
      <i className="ts-sep" />
      <span className={`ts-item ts-liq${liqStale ? " ts-stale" : ""}`} title={liqTitle}>
        <span className="ts-label">Liq</span>
        {liq ? (
          <>
            <span className="up" aria-label="Biggest short liquidation cluster above the price">
              ▲ <span className="ts-value">{liq.above ? kPrice(liq.above.price) : "—"}</span> {liq.above ? <span className="ts-amt">{compactUsd(liq.above.usd)}</span> : null}
            </span>
            <span className="down" aria-label="Biggest long liquidation cluster below the price">
              ▼ <span className="ts-value">{liq.below ? kPrice(liq.below.price) : "—"}</span> {liq.below ? <span className="ts-amt">{compactUsd(liq.below.usd)}</span> : null}
            </span>
          </>
        ) : (
          <span className="ts-value">—</span>
        )}
      </span>
      <i className="ts-sep" />
      <span className="ts-item ts-regime" title={regime ? `Daily regime label${regime.day ? ` for ${regime.day}` : ""}; bull mode ${bullMode ? "on" : "off"}` : "The box does not send its regime label yet"}>
        <span className="ts-label">Regime</span>
        <span className="ts-value">{regimeText}</span>
        {bullMode ? <span className="ts-tag">bull mode</span> : null}
      </span>
      <i className="ts-sep" />
      <span className="ts-item ts-open" title={positionsKnown ? capsTitle : "Positions unavailable"}>
        <span className="ts-label">Positions</span>
        <span className={`ts-value${positionsKnown && nearCap ? " ts-warn" : ""}`}>{positionsKnown ? `${open.length}/${cap.total}` : "—"}</span>
      </span>
      <i className="ts-sep" />
      <span
        className="ts-item"
        title={
          positionsKnown
            ? `Lost if every open position hit its stop (or trailing stop) from the mark: longs $${risk.longUsd.toFixed(2)}, shorts $${risk.shortUsd.toFixed(2)}.${risk.noStop ? ` ${risk.noStop} position${risk.noStop === 1 ? " has" : "s have"} no stop and ${risk.noStop === 1 ? "is" : "are"} not in this total.` : ""}`
            : "Positions unavailable"
        }
      >
        <span className="ts-label">At risk</span>
        <span className="ts-value">{positionsKnown ? formatUsdAmount(atRisk) : "—"}</span>
        {positionsKnown && risk.noStop > 0 ? <span className="down">+{risk.noStop} no stop</span> : null}
      </span>
    </div>
  );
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

function PnlCompare({ period, stats }: { period: Period; stats: CloseWindow }) {
  if (stats.compare.kind === "dollars") {
    const up = stats.compare.deltaUsd >= 0;
    return (
      <div className={`row ${up ? "up" : "down"}`}>
        {formatUsd(stats.compare.deltaUsd)}
        <span className="muted"> vs previous {period}</span>
      </div>
    );
  }
  if (stats.compare.kind === "percent") {
    const up = stats.compare.changePct >= 0;
    return (
      <div className={`row ${up ? "up" : "down"}`}>
        <Tri up={up} /> {formatPct(stats.compare.changePct, 1)}
        <span className="muted"> vs previous {period}</span>
      </div>
    );
  }
  return <div>{pnlCompareText(period, stats)}</div>;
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
    <article className="card stat" data-stat={sparkId}>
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

/** Coin logo like on Kraken: CoinMarketCap's logo, else a real logo in public/coins, else the letter mark. */
function CoinMark({ symbol }: { symbol: string }) {
  const coin = normalizeCoin(symbol);
  const sources = logoSources(coin);
  const [attempt, setAttempt] = useState(0);
  const src = sources[attempt];
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img key={src} className="coin coin-img" src={src} alt="" width={18} height={18} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setAttempt((n) => n + 1)} />;
  }
  return <CoinLetter symbol={coin} />;
}

function CoinLetter({ symbol }: { symbol: string }) {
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
