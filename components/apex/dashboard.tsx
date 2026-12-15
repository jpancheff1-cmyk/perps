"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Static figures from the Apex Behance cover (gallery 257397773).
 * They are the visual reference, not a live account.
 */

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
  { id: "trade", label: "Trade", icon: "swap", badge: "2", hot: true },
  { id: "copy", label: "Copy Trading", icon: "copy" },
  { id: "wallet", label: "Wallet", icon: "wallet", badge: "34" },
  { id: "analytics", label: "Analytics", icon: "bars", ruleBefore: true },
  { id: "history", label: "History", icon: "clock" },
  { id: "settings", label: "Settings", icon: "gear", ruleBefore: true },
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
  | "gear"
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

const POSITIONS = [
  { asset: "BTC/USDT", side: "LONG" as const, size: "0.50", sizeNum: 0.5, entry: "$62,631.00", mark: "$64,231.00", pnl: "+$800.00 (+2.55%)", pnlNum: 800 },
  { asset: "ETH/USDT", side: "LONG" as const, size: "3.00", sizeNum: 3, entry: "$3,478.00", mark: "$3,578.00", pnl: "+$300.00 (+2.88%)", pnlNum: 300 },
  { asset: "SOL/USDT", side: "SHORT" as const, size: "50.00", sizeNum: 50, entry: "$152.00", mark: "$149.00", pnl: "+$150.00 (+1.97%)", pnlNum: 150.2 },
  { asset: "MATIC/USDT", side: "LONG" as const, size: "5,000", sizeNum: 5000, entry: "$0.69", mark: "$0.72", pnl: "+$150.00 (+4.35%)", pnlNum: 150.1 },
  { asset: "DOGE/USDT", side: "SHORT" as const, size: "25,000", sizeNum: 25000, entry: "$0.158", mark: "$0.154", pnl: "+$100.00 (+2.53%)", pnlNum: 100 },
  { asset: "ARB/USDT", side: "LONG" as const, size: "2,500", sizeNum: 2500, entry: "$1.17", mark: "$1.15", pnl: "-$50.00 (-1.71%)", pnlNum: -50 },
  { asset: "BNB/USDT", side: "SHORT" as const, size: "10.00", sizeNum: 10, entry: "$590.00", mark: "$610.00", pnl: "-$200.00 (-3.39%)", pnlNum: -200 },
];

const COIN: Record<string, { bg: string; fg: string; text: string }> = {
  BTC: { bg: "#f7931a", fg: "#fff", text: "₿" },
  ETH: { bg: "#627eea", fg: "#fff", text: "Ξ" },
  SOL: { bg: "#14151a", fg: "#c4b5fd", text: "S" },
  MATIC: { bg: "#8247e5", fg: "#fff", text: "M" },
  DOGE: { bg: "#c2a633", fg: "#1a1a1a", text: "Ð" },
  ARB: { bg: "#12315e", fg: "#9bdcff", text: "A" },
  BNB: { bg: "#f3ba2f", fg: "#1a1a1a", text: "B" },
};

const MOVERS = [
  { id: "pepe", pair: "PEPE/USDT", name: "Pepe", price: "$0.00000841", change: "+24.51%", up: true, d: "M0 24 C10 22 16 26 26 22 S44 20 54 14 S74 8 100 6" },
  { id: "wif", pair: "WIF/USDT", name: "dogwifhat", price: "$2.64", change: "+18.24%", up: true, d: "M0 22 C8 20 12 10 24 12 S40 26 52 8 S70 6 100 4" },
  { id: "tia", pair: "TIA/USDT", name: "Celestia", price: "$12.40", change: "-2.15%", up: false, d: "M0 20 C8 8 16 6 28 14 S44 28 58 18 S78 10 100 22" },
  { id: "avax", pair: "AVAX/USDT", name: "Avalanche", price: "$34.10", change: "-8.45%", up: false, d: "M0 12 C10 6 18 8 30 18 S48 12 62 20 S80 28 100 24" },
];

const WALLETS = [
  { name: "Derivatives (Futures)", amount: 98240, color: "linear-gradient(90deg,#6d78ee,#8d7cf6)", dot: "#7b86ee" },
  { name: "Spot Wallet", amount: 35100, color: "#2eb6ff", dot: "#2eb6ff" },
  { name: "Earn (Staking)", amount: 15500, color: "#2ee0a2", dot: "#2ee0a2" },
  { name: "Margin Wallet", amount: 7200, color: "#ff8a3c", dot: "#ff8a3c" },
  { name: "Funding", amount: 2500, color: "#c8c9ce", dot: "#c8c9ce" },
];

const PERIODS = ["24 hours", "7 days", "30 days", "90 days"];

export function ApexDashboard() {
  const [section, setSection] = useState<Section>("dashboard");
  const [query, setQuery] = useState("");
  const [theme, setTheme] = useState<"sun" | "moon">("sun");
  const [bell, setBell] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!bell) return;
    const close = (event: MouseEvent) => {
      if (!bellRef.current?.contains(event.target as Node)) setBell(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [bell]);

  return (
    <div className="apex">
      <aside className="sidebar">
        <div className="brand">
          <Logo />
          Apex
        </div>
        <div className="profile">
          <img src="/apex-martin.png" alt="" width={40} height={40} />
          <strong>Martin Mole</strong>
        </div>
        <nav className="nav" aria-label="Apex">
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
                {item.badge ? <span className="badge">{item.badge}</span> : null}
                {item.id === "trade" && section === "dashboard" ? <Hand /> : null}
              </button>
            </span>
          ))}
          <button
            type="button"
            className="theme-btn"
            aria-label={theme === "sun" ? "Switch appearance icon to moon" : "Switch appearance icon to sun"}
            onClick={() => setTheme((value) => (value === "sun" ? "moon" : "sun"))}
          >
            <Icon name={theme} />
          </button>
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="greet">
            <h1>Good morning, Martin!</h1>
            <p>Friday, May 1</p>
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
              <Stat
                icon="dollar"
                label="Total PnL"
                value="+$4,340"
                spark="M0 22 C8 20 14 28 24 24 S40 8 50 14 S66 24 76 16 S90 8 100 11"
                sparkColor="#1ad6a0"
                sparkId="pnl"
              >
                <div className="row up">
                  <Tri up /> +18.4%
                </div>
                <div>vs previous 30 days</div>
                <div>
                  Today: <span className="up">+$589</span>
                </div>
              </Stat>
              <Stat
                icon="target"
                label="Win Rate"
                value="68.4%"
                spark="M0 26 C12 24 18 28 30 18 S48 16 62 12 S80 8 100 5"
                sparkColor="#ff8a3c"
                sparkId="win"
              >
                <div className="row up">
                  <Tri up /> +3.3%
                </div>
                <div>vs previous 30 days</div>
                <div>
                  <span className="up">142 Won</span> <span className="muted">/</span> <span className="down">66 Lost</span>
                </div>
              </Stat>
              <Stat
                icon="bolt"
                label="Trading Volume"
                value="$3.41M"
                spark="M0 18 C10 12 18 16 28 14 S42 26 54 24 S70 8 84 10 S94 8 100 7"
                sparkColor="#3b8cff"
                sparkId="vol"
              >
                <div className="row down">
                  <Tri up={false} /> -5.2%
                </div>
                <div>vs previous 30 days</div>
                <div>Fees paid: $420</div>
              </Stat>
              <Stat
                icon="case"
                label="Active Positions"
                value="7"
                spark="M0 28 C8 26 12 18 22 18 S34 22 44 12 S58 14 70 8 S84 12 100 11"
                sparkColor="#7b86e6"
                sparkId="active"
              >
                <div className="row up">
                  <Tri up /> +$1,250
                </div>
                <div>Unrealized PnL</div>
                <div>
                  <span className="up">4 Long</span> <span className="muted">/</span> <span className="down">3 Short</span>
                </div>
              </Stat>
            </section>
            <Board query={query} />
          </>
        ) : (
          <section className="soon">
            <h2>{NAV.find((item) => item.id === section)?.label}</h2>
            <p>This preview replicates the Dashboard screen from the Apex reference. Trading is not connected here.</p>
            <button type="button" onClick={() => setSection("dashboard")}>
              Back to Dashboard
            </button>
          </section>
        )}
      </div>
    </div>
  );
}

function Board({ query }: { query: string }) {
  const [sort, setSort] = useState("PnL");
  const [viewAll, setViewAll] = useState(false);
  const q = query.trim().toLowerCase();
  const rows = POSITIONS.filter((row) => !q || row.asset.toLowerCase().includes(q) || row.side.toLowerCase().includes(q)).sort((a, b) => {
    if (sort === "Size") return b.sizeNum - a.sizeNum;
    if (sort === "Asset") return a.asset.localeCompare(b.asset);
    return b.pnlNum - a.pnlNum;
  });
  const movers = MOVERS.filter((row) => !q || row.pair.toLowerCase().includes(q) || row.name.toLowerCase().includes(q));

  return (
    <div className="board">
      <article className="card">
        <div className="card-head">
          <h2 className="card-title">Assets Allocation</h2>
          <Menu label="More" options={["Refresh", "Hide legend"]} iconOnly />
        </div>
        <div className="donut-wrap">
          <div className="donut" role="img" aria-label="Allocation: BTC 42 percent, ETH 28 percent, SOL 18 percent, Others 12 percent" />
          <div className="donut-label">
            <span>Total</span>
            <strong>$158,540</strong>
          </div>
        </div>
        <div className="legend">
          <span><i className="swatch" style={{ background: "#ff7a32" }} /> BTC (42%)</span>
          <span><i className="swatch" style={{ background: "#2eb7ff" }} /> SOL (18%)</span>
          <span><i className="swatch" style={{ background: "#6c75d8" }} /> ETH (28%)</span>
          <span><i className="swatch" style={{ background: "#d5d6dc" }} /> Others (12%)</span>
        </div>
      </article>

      <article className="card">
        <div className="card-head">
          <h2 className="card-title">Portfolio Performance</h2>
          <Menu label="30 days" options={PERIODS} />
        </div>
        <div className="perf-legend">
          <span><i className="lg-line" /> My portfolio</span>
          <span><i className="lg-dash" /> BTC Baseline</span>
        </div>
        <div className="chart-wrap">
          <PerformanceChart />
        </div>
      </article>

      <article className="card">
        <div className="card-head">
          <h2 className="card-title">Top Movers</h2>
          <div className="menu">
            <button type="button" className="linkish" aria-expanded={viewAll} onClick={() => setViewAll((open) => !open)}>
              View all
            </button>
            {viewAll ? <div className="menu-pop bell-pop">Showing the 4 movers from the reference screen.</div> : null}
          </div>
        </div>
        {movers.length === 0 ? <p className="empty">No movers match “{query.trim()}”.</p> : null}
        {movers.map((mover) => (
          <div className="mover" key={mover.id}>
            <MoverIcon id={mover.id} />
            <div>
              <div className="mover-name">{mover.pair}</div>
              <div className="mover-sub">{mover.name}</div>
            </div>
            <Spark d={mover.d} color={mover.up ? "#1ad6a0" : "#ff5c6c"} id={`mv-${mover.id}`} className="mover-spark" />
            <div className="mover-px">
              <b>{mover.price}</b>
              <span className={`chg ${mover.up ? "up" : "down"}`}>{mover.change}</span>
            </div>
          </div>
        ))}
      </article>

      <article className="card">
        <div className="card-head">
          <h2 className="card-title">Realized PnL</h2>
          <Menu label="This week" options={["This week", "Last week", "This month"]} />
        </div>
        <RealizedBars />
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
              {rows.length === 0 ? (
                <tr>
                  <td className="l" colSpan={6}>
                    <span className="empty">No positions match “{query.trim()}”.</span>
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const symbol = row.asset.split("/")[0];
                  const coin = COIN[symbol];
                  return (
                    <tr key={row.asset}>
                      <td className="l">
                        <span className="asset">
                          <span className="coin" style={{ background: coin.bg, color: coin.fg }}>
                            {coin.text}
                          </span>
                          {row.asset}
                        </span>
                      </td>
                      <td className="l">
                        <span className={`side ${row.side === "LONG" ? "long" : "short"}`}>{row.side}</span>
                      </td>
                      <td>{row.size}</td>
                      <td>{row.entry}</td>
                      <td>{row.mark}</td>
                      <td className={`pnl ${row.pnlNum >= 0 ? "up" : "down"}`}>{row.pnl}</td>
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
          <Menu label="USD" options={["USD", "USDC", "BTC"]} />
        </div>
        <div className="wallets">
          {WALLETS.map((wallet) => (
            <div key={wallet.name}>
              <div className="wrow-top">
                <span className="wname">
                  <i style={{ background: wallet.dot }} />
                  {wallet.name}
                </span>
                <span className="wamt">${wallet.amount.toLocaleString("en-US")}</span>
              </div>
              <div className="wbar">
                <span style={{ width: `${10 + (wallet.amount / 98240) * 82}%`, background: wallet.color }} />
              </div>
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}

function Stat({
  icon,
  label,
  value,
  spark,
  sparkColor,
  sparkId,
  children,
}: {
  icon: IconName;
  label: string;
  value: string;
  spark: string;
  sparkColor: string;
  sparkId: string;
  children: React.ReactNode;
}) {
  return (
    <article className="card stat">
      <div className="stat-top">
        <span className="stat-label">
          <Icon name={icon} />
          {label}
        </span>
        <Menu label="30 days" options={PERIODS} />
      </div>
      <div className="stat-main">
        <div>
          <div className="stat-value">{value}</div>
          <div className="stat-foot">{children}</div>
        </div>
        <Spark d={spark} color={sparkColor} id={sparkId} />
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

const PORTFOLIO = [
  128.0, 129.2, 132.4, 136.8, 138.6, 136.2, 133.8, 134.6, 137.4, 140.6, 142.2, 140.4, 141.8, 144.2, 143.0, 145.4, 148.2, 149.6, 147.4,
  146.2, 149.0, 152.4, 154.2, 151.6, 148.4, 150.8, 153.6, 156.2, 157.0, 155.2, 156.8, 158.54, 159.6,
];
const BASELINE = [
  127.4, 128.2, 130.6, 133.8, 135.2, 133.4, 131.6, 132.2, 134.4, 136.8, 138.0, 136.6, 137.6, 139.4, 138.4, 140.2, 142.2, 143.4, 141.6,
  140.6, 142.8, 145.6, 147.0, 144.8, 142.2, 144.0, 146.4, 148.6, 149.2, 148.0, 151.4, 157.84, 158.7,
];
const MARKER = 31;

function PerformanceChart() {
  const width = 640;
  const height = 280;
  const pad = { l: 48, r: 14, t: 58, b: 26 };
  const yMax = 160;
  const yMin = 120;
  const toPoints = (values: number[]) => {
    const innerW = width - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    return values.map((value, index) => {
      const x = pad.l + (index / (values.length - 1)) * innerW;
      const y = pad.t + ((yMax - value) / (yMax - yMin)) * innerH;
      return [x, y] as const;
    });
  };
  const portfolio = toPoints(PORTFOLIO);
  const baseline = toPoints(BASELINE);
  const portfolioPath = smooth(portfolio);
  const baselinePath = smooth(baseline);
  const bottom = height - pad.b;
  const area = `${portfolioPath} L ${portfolio[portfolio.length - 1][0].toFixed(1)} ${bottom} L ${portfolio[0][0].toFixed(1)} ${bottom} Z`;
  const mx = portfolio[MARKER][0];
  const my = portfolio[MARKER][1];
  const by = baseline[MARKER][1];
  const yTicks = [160, 150, 140, 130, 120];
  const xTicks = [
    { i: 0, label: "Apr 1" },
    { i: 6, label: "Apr 7" },
    { i: 13, label: "Apr 14" },
    { i: 20, label: "Apr 21" },
    { i: MARKER, label: "May 1" },
  ];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Portfolio versus BTC baseline from April 1 to May 1. Portfolio ends at $158,540.">
      <defs>
        <linearGradient id="perfFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1ad6a0" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#1ad6a0" stopOpacity="0" />
        </linearGradient>
      </defs>
      {yTicks.map((tick) => {
        const y = pad.t + ((yMax - tick) / (yMax - yMin)) * (height - pad.t - pad.b);
        return (
          <g key={tick}>
            <line x1={pad.l} x2={width - pad.r} y1={y} y2={y} stroke="rgba(255,255,255,0.06)" />
            <text x={pad.l - 8} y={y + 3} textAnchor="end" fill="#8e9098" fontSize="11">
              ${tick}k
            </text>
          </g>
        );
      })}
      {xTicks.map((tick) => (
        <text key={tick.label} x={portfolio[tick.i][0]} y={height - 6} textAnchor="middle" fill="#8e9098" fontSize="11">
          {tick.label}
        </text>
      ))}
      <path d={area} fill="url(#perfFill)" />
      <path d={baselinePath} fill="none" stroke="#ff8a3c" strokeWidth="2" strokeDasharray="4 4" />
      <path d={portfolioPath} fill="none" stroke="#1ad6a0" strokeWidth="2.2" />
      <line x1={mx} x2={mx} y1={my} y2={bottom} stroke="rgba(255,255,255,0.45)" />
      <circle cx={mx} cy={my} r="4.5" fill="#1ad6a0" />
      <circle cx={mx} cy={by} r="4" fill="#ff8a3c" />
      <g transform={`translate(${Math.max(8, mx - 186)}, ${Math.max(4, my - 66)})`}>
        <rect width="176" height="58" rx="8" fill="#2a2b30" stroke="#3e3f45" />
        <text x="10" y="16" fill="#f4f5f6" fontSize="11">
          May 1
        </text>
        <text x="10" y="33" fill="#1ad6a0" fontSize="11">
          Portfolio: $158,540
        </text>
        <text x="10" y="48" fill="#ff8a3c" fontSize="11">
          BTC Baseline: $157,842
        </text>
      </g>
      <path d={`M${mx + 10} ${by + 2} l10 6 -7 1 3 8 -3 1 -3 -7 -4 4 z`} fill="#fff" stroke="#111" strokeWidth="0.6" />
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
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

const BARS = [
  { day: "Mon", value: 86 },
  { day: "Tue", value: -102 },
  { day: "Wed", value: 293 },
  { day: "Thu", value: 214 },
  { day: "Fri", value: -116 },
  { day: "Sat", value: 284 },
  { day: "Sun", value: 68 },
];

function RealizedBars() {
  const lines = [
    { label: "+$300", top: "0%" },
    { label: "+$200", top: "20%" },
    { label: "+$100", top: "40%" },
    { label: "-$100", top: "80%" },
    { label: "-$200", top: "100%" },
  ];
  return (
    <div className="bars">
      <div className="bars-y">
        {lines.map((line) => (
          <span key={line.label} style={{ top: line.top }}>
            {line.label}
          </span>
        ))}
      </div>
      <div className="bars-cols">
        {["0%", "20%", "40%", "60%", "80%"].map((top) => (
          <i key={top} className="gridline" style={{ top }} />
        ))}
        {BARS.map((bar) => (
          <div className="day" key={bar.day}>
            <div className="day-pos">{bar.value > 0 ? <i className="bar up" style={{ height: `${(bar.value / 300) * 100}%` }} /> : null}</div>
            <div className="day-neg">{bar.value < 0 ? <i className="bar down" style={{ height: `${(Math.abs(bar.value) / 200) * 100}%` }} /> : null}</div>
          </div>
        ))}
        <div className="bar-tip">
          <strong>Wed, Apr 29</strong>
          <b className="up">+$293</b>
          <span className="muted">Daily Profit</span>
          <Hand className="tip-cursor" />
        </div>
      </div>
      <div className="day-labs">
        {BARS.map((bar) => (
          <span key={bar.day}>{bar.day}</span>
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

function MoverIcon({ id }: { id: string }) {
  if (id === "pepe") {
    return (
      <svg className="mover-ico" viewBox="0 0 36 36" aria-hidden>
        <circle cx="18" cy="18" r="18" fill="#3dbe4a" />
        <ellipse cx="12.5" cy="16" rx="4.2" ry="5" fill="#163018" />
        <ellipse cx="23.5" cy="16" rx="4.2" ry="5" fill="#163018" />
        <circle cx="13" cy="16" r="1.3" fill="#fff" />
        <circle cx="24" cy="16" r="1.3" fill="#fff" />
        <path d="M12 24.5c2.2 2 9.8 2 12 0" stroke="#163018" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === "wif") {
    return (
      <svg className="mover-ico" viewBox="0 0 36 36" aria-hidden>
        <circle cx="18" cy="18" r="18" fill="#c9864a" />
        <ellipse cx="10" cy="12" rx="5" ry="7" fill="#8a5a30" />
        <ellipse cx="26" cy="12" rx="5" ry="7" fill="#8a5a30" />
        <circle cx="18" cy="20" r="9" fill="#f0c08a" />
        <ellipse cx="14.5" cy="19" rx="1.3" ry="1.6" fill="#2a1a10" />
        <ellipse cx="21.5" cy="19" rx="1.3" ry="1.6" fill="#2a1a10" />
        <ellipse cx="18" cy="22.5" rx="1.8" ry="1.2" fill="#2a1a10" />
      </svg>
    );
  }
  if (id === "tia") {
    return (
      <svg className="mover-ico" viewBox="0 0 36 36" aria-hidden>
        <circle cx="18" cy="18" r="18" fill="#6d4dff" />
        <circle cx="18" cy="18" r="7" fill="none" stroke="#fff" strokeWidth="1.6" />
        <path d="M18 8.5v19M8.5 18h19" stroke="#fff" strokeWidth="1.4" />
        <circle cx="18" cy="18" r="2.2" fill="#fff" />
      </svg>
    );
  }
  return (
    <svg className="mover-ico" viewBox="0 0 36 36" aria-hidden>
      <circle cx="18" cy="18" r="18" fill="#e84142" />
      <path d="M18 8.5 28 26.5H8L18 8.5Z" fill="#fff" />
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
    case "gear":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 3.5v2.2M12 18.3v2.2M4.8 6.4l1.6 1.6M17.6 16l1.6 1.6M3.5 12h2.2M18.3 12h2.2M4.8 17.6 6.4 16M17.6 8l1.6-1.6" />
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
