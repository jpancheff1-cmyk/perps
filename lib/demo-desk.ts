import { alignToBtc, fadeFromCandles, nextSofia4h, rankFades, rankSignals, signalFromCandles, type Ohlc } from "./signals";
import type { AccountPosition, BotsView, DeskPayload, MarketCandle, PositionChart, Trade } from "./types";
import { strategyBoard } from "./strategy-board";
import { perpSymbol, UNIVERSE } from "./universe";

const COINS = [
  ["PF_XBTUSD", "BTC", 64250],
  ["PF_ETHUSD", "ETH", 3180],
  ["PF_SOLUSD", "SOL", 148],
  ["PF_XRPUSD", "XRP", 0.62],
  ["PF_LTCUSD", "LTC", 84],
  ["PF_DOGEUSD", "DOGE", 0.16],
  ["PF_AVAXUSD", "AVAX", 36],
  ["PF_LINKUSD", "LINK", 14.2],
] as const;

function series(seed: number, start: number, count: number, step: number): MarketCandle[] {
  let value = start;
  let cursor = seed;
  const now = Date.now() - count * 300_000;
  const candles: MarketCandle[] = [];
  for (let index = 0; index < count; index += 1) {
    cursor = (cursor * 16807 + 1) % 2147483647;
    const drift = (cursor / 2147483647 - 0.48) * step;
    const open = value;
    value = Math.max(step / 10, value + drift);
    candles.push({ t: now + index * 300_000, o: open, h: Math.max(open, value) * 1.002, l: Math.min(open, value) * 0.998, c: value });
  }
  return candles;
}

/** Fixture for local previews only. Not used when the desk is served on Railway. */
const DEMO_TICKS: [string, number, number][] = [
  ["BTC", 42910.266, -15.84],
  ["ETH", 1366.203, -12.66],
  ["BNB", 429.3756, -13.88],
  ["XRP", 0.72958824, -10.45],
  ["SOL", 55.944341, -16.04],
  ["HYPE", 57.161551, -9.08],
  ["ZEC", 798.76316, -13.01],
  ["DOGE", 0.044366031, -19.5],
  ["LINK", 7.3313099, -13.25],
  ["ADA", 0.11902897, -13.73],
  ["XLM", 0.10593788, -5.88],
  ["NEAR", 2.6964037, -17.33],
  ["BCH", 160.15122, 0],
  ["LTC", 33.144476, -15.21],
  ["AVAX", 5.3230219, -12.06],
  ["UNI", 3.7388589, -11.92],
  ["SUI", 0.54872701, -13.04],
  ["HBAR", 0.043802057, 0],
  ["TAO", 143.14103, -14.84],
  ["AAVE", 75.685899, -14.44],
  ["PEPE", 2.7791e-06, 0],
  ["CRV", 0.12816971, 0],
  ["INJ", 4.7570865, 0],
  ["ENA", 0.085479586, 0],
  ["FET", 0.093401128, 0],
  ["SEI", 0.028363652, 0],
  ["DOT", 0.49287071, 0],
  ["ARB", 0.097515877, 0],
  ["POL", 0.058474131, 0],
  ["STRK", 0.039764206, 0],
  ["FIL", 0.3939061, 0],
  ["TIA", 0.22982582, 0],
  ["PUMP", 0.0021978754, 0],
  ["DASH", 27.285613, 0],
  ["ONDO", 0.21707551, -15.2],
  ["RUNE", 0.40152198, 0],
  ["TRUMP", 0.72268618, 0],
  ["PORTAL", 0.0091090357, 0],
  ["ICP", 1.4549702, 0],
  ["ATOM", 0.95854366, 0],
  ["ALGO", 0.10263482, -0.64],
  ["MON", 0.0077086386, 0],
  ["LDO", 0.18114566, 0],
  ["APT", 0.30966032, 0],
  ["RENDER", 1.0122417, 0],
  ["ASTER", 0.36790276, -8.04]
];

export function demoDesk(now = Date.now()): DeskPayload {
  const positions: AccountPosition[] = COINS.slice(0, 6).map(([symbol, , price], index) => {
    const side = index % 3 === 0 ? "short" : "long";
    return {
      symbol,
      side,
      size: 0.1 + index * 0.05,
      entryPrice: price * 0.98,
      unrealizedPnl: (index % 2 === 0 ? 1 : -1) * (40 + index * 18),
      leverage: 3 + (index % 4),
      liquidationPrice: price * (side === "short" ? 1.2 : 0.8),
      markPrice: price,
      openedAt: now - (index + 1) * 3_600_000,
    };
  });
  const charts: PositionChart[] = COINS.map(([symbol, , price], index) => {
    const candles = series(index + 3, price, 72, price * 0.01);
    const last = candles[candles.length - 1]?.c ?? price;
    return { symbol, candles, rsi: 42 + index * 4, support: last * 0.97, resistance: last * 1.03, liqClusters: [], last };
  });
  const trades: Trade[] = Array.from({ length: 18 }, (_, index) => {
    const closedAt = now - (18 - index) * 3_600_000;
    const pnl = (index % 3 === 0 ? -1 : 1) * (25 + (index % 5) * 12);
    return {
      id: `demo-${index}`,
      coin: COINS[index % COINS.length][1],
      side: index % 2 ? "short" : "long",
      leverage: 3,
      size: 0.2,
      entry: 100,
      exit: 101,
      stop: 90,
      target: 110,
      pnlUsd: pnl,
      pnlPct: pnl / 20,
      status: "closed",
      openedAt: closedAt - 600_000,
      closedAt,
      updatedAt: closedAt,
    };
  });
  return {
    account: {
      connected: true,
      portfolioValue: 284506.79,
      usdcWallet: 48210,
      usdcSource: "cash",
      availableMargin: 120400,
      initialMargin: positions.reduce((sum, position) => {
        const price = position.markPrice ?? position.entryPrice ?? 0;
        const leverage = position.leverage && position.leverage > 0 ? position.leverage : 1;
        return sum + (Math.abs(position.size ?? 0) * price) / leverage;
      }, 0),
      unrealizedPnl: positions.reduce((sum, position) => sum + (position.unrealizedPnl ?? 0), 0),
      positions,
      orders: positions.flatMap((position) => {
        const mark = position.markPrice;
        const short = position.side === "short";
        const close = short ? "buy" : "sell";
        return [
          {
            id: `stop-${position.symbol}`,
            symbol: position.symbol,
            side: close,
            orderType: "stop",
            limitPrice: null,
            stopPrice: mark == null ? null : short ? mark * 1.04 : mark * 0.96,
            size: position.size,
            reduceOnly: true,
            receivedTime: now,
          },
          {
            id: `tp-${position.symbol}`,
            symbol: position.symbol,
            side: close,
            orderType: "take_profit",
            limitPrice: mark == null ? null : short ? mark * 0.94 : mark * 1.06,
            stopPrice: null,
            size: position.size,
            reduceOnly: true,
            receivedTime: now,
          },
        ];
      }),
      updatedAt: now,
    },
    spot: {
      connected: true,
      assets: [
        { asset: "USDC", balance: 12000, usd: 12000 },
        { asset: "BTC", balance: 0.42, usd: 26985 },
        { asset: "ETH", balance: 3.1, usd: 9858 },
      ],
      totalUsd: 48843,
      updatedAt: now,
    },
    earn: { connected: true, totalUsd: 6400, rewardedUsd: 86.2, updatedAt: now },
    spotOrders: { connected: true, orders: [], updatedAt: now },
    charts,
    items: [
      {
        id: "d1",
        source: "trading.exe",
        type: "fill",
        title: "BTC long filled",
        body: null,
        tradeId: "demo-1",
        trade: { coin: "BTC", side: "long", leverage: 3, size: 0.2, entry: 64250, exit: null, stop: 62800, target: 67000, pnlUsd: null, pnlPct: null, status: "open" },
        ts: now - 40_000,
      },
      {
        id: "d2",
        source: "paperboy",
        type: "brief",
        title: "4h close",
        body: "0 signals",
        tradeId: null,
        trade: null,
        ts: now - 90_000,
      },
      {
        id: "d3",
        source: "trading.exe",
        type: "close",
        title: "ETH short settled",
        body: null,
        tradeId: "demo-2",
        trade: { coin: "ETH", side: "short", leverage: 4, size: 1.5, entry: 3114, exit: 3180, stop: 3300, target: 3180, pnlUsd: -58, pnlPct: -0.16, status: "closed" },
        ts: now - 140_000,
      },
      {
        id: "d4",
        source: "you",
        type: "chat",
        title: "You",
        body: "status?",
        tradeId: null,
        trade: null,
        ts: now - 200_000,
      },
      {
        id: "d5",
        source: "paperboy",
        type: "reply",
        title: "Paperboy",
        body: "book is quiet.",
        tradeId: null,
        trade: null,
        ts: now - 180_000,
      },
      {
        id: "d6",
        source: "paperboy",
        type: "status",
        title: "scan",
        body: "feed down",
        tradeId: null,
        trade: null,
        ts: now - 220_000,
      },
      { id: "d7", source: "trading.exe", type: "fill", title: "SOL short filled", body: "size 16.4 at 55.94", tradeId: null, trade: null, ts: now - 260_000 },
      { id: "d8", source: "paperboy", type: "brief", title: "4h scan", body: "BTC still down", tradeId: null, trade: null, ts: now - 300_000 },
      { id: "d9", source: "you", type: "chat", title: "You", body: "keep the stops", tradeId: null, trade: null, ts: now - 340_000 },
      { id: "d10", source: "trading.exe", type: "status", title: "stops live", body: "2 open, both armed", tradeId: null, trade: null, ts: now - 380_000 },
      { id: "d11", source: "paperboy", type: "reply", title: "Paperboy", body: "next close 16:00 Sofia", tradeId: null, trade: null, ts: now - 420_000 },
      { id: "d12", source: "trading.exe", type: "close", title: "XRP short settled", body: "+18.99", tradeId: null, trade: null, ts: now - 460_000 },
    ],
    trades,
    bots: demoBots(now),
    recentCloses: [
      { coin: "FET", side: "short", entry: 0.09386, exit: 0.0912, pnlUsd: 2.89, closedAt: now - 3_600_000, size: 1086, openedAt: now - 86_400_000, estimate: false, strategy: "tsmom" },
      { coin: "APT", side: "short", entry: 0.3146, exit: 0.3052, pnlUsd: 5.13, closedAt: now - 7_200_000, size: 545, openedAt: now - 90_000_000, estimate: false, strategy: "short_lh" },
      { coin: "XRP", side: "short", entry: 0.7254, exit: 0.673, pnlUsd: 18.99, closedAt: now - 14_000_000, size: 363, openedAt: now - 100_000_000, estimate: false, strategy: "trend_off3" },
    ],
    lastFillAt: null,
    volumeFills: null,
    marketLiqs: [
      { symbol: "PF_XBTUSD", side: "sell", size: 0.42, price: 61240, time: now - 75_000 },
    ],
    quotes: DEMO_TICKS.map(([coin, price, change24]) => ({ coin, price, change24 })),
    quotesAt: now,
    tickerPrices: DEMO_TICKS.map(([coin, price, change24]) => ({ symbol: perpSymbol(coin), price, change24 })),
    equity: Array.from({ length: 36 }, (_, index) => {
      const dip = index > 20 && index < 28 ? (index - 20) * 800 : 0;
      return { ts: now - (36 - index) * 3_600_000, equity: 270000 + index * 420 - dip };
    }),
    serverTime: now,
    chatRelay: false,
    forceStopArmed: false,
    futuresProfit: { profit: 61.68, method: "realized", depositPct: null, updatedAt: now },
    strategyBoard: {
      generated_at: new Date(now).toISOString(),
      rows: strategyBoard(null).map((row) => {
        if (row.id === "tsmom") return { ...row, open: 6, closedToday: 1, trades: 1, winRate: 1, pnlToday: 2.89, pnlAll: 2.89 };
        if (row.id === "short_lh") return { ...row, open: 0, closedToday: 5, trades: 5, winRate: 1, pnlToday: 25.64, pnlAll: 25.64 };
        if (row.id === "trend_off3") return { ...row, open: 0, closedToday: 2, trades: 2, winRate: 1, pnlToday: 55.94, pnlAll: 55.94 };
        if (row.id === "bb_fade") return { ...row, open: 0, closedToday: 0, trades: 5, winRate: 0.2, pnlToday: 0, pnlAll: -28.56 };
        if (row.id === "adx_brk") return { ...row, open: 1, closedToday: 0, trades: 0, pnlToday: 0, pnlAll: 0, lastSignal: now - 90 * 60_000 };
        if (row.id === "ichi_tk") return { ...row, open: 0, closedToday: 1, trades: 0, pnlToday: 3.4, pnlAll: 0, lastSignal: now - 5 * 3_600_000 };
        if (row.id === "div_hbear") return { ...row, open: 1, closedToday: 0, trades: 0, pnlToday: 0, pnlAll: 0, lastSignal: now - 2 * 3_600_000 };
        if (row.id === "ema50_rej") return { ...row, open: 0, closedToday: 0, trades: 0, pnlToday: 0, pnlAll: 0, lastSignal: now - 40 * 60_000 };
        if (row.id === "lh_daily") return { ...row, open: 0, closedToday: 0, trades: 0, pnlToday: 0, pnlAll: 0 };
        return { ...row, open: 0, closedToday: 0, trades: 0, pnlToday: 0, pnlAll: 0 };
      }),
      health: {
        generatedAt: now,
        watcher: { alive: true, mode: "live", killSwitch: false, heartbeatAgeS: 4, lastTick: now - 4_000, lastTickLateS: 1.2, fastTickOff: false, execAlive: true, execHeartbeatAgeS: 3 },
        clock: { offsetS: 0.04, checkedAt: now },
        feeds: strategyBoard(null).flatMap((row, index) => {
          if (row.id === "rs_rot_h5") return [];
          return [{
            key: row.id,
            close: now - 3_600_000,
            printed: now - 3_600_000 + (index + 2) * 1_000,
            lateS: Number((1.4 + index * 0.35).toFixed(1)),
            outcome: "ok",
            status: "ok" as const,
          }];
        }),
      },
      today: null,
      positions: [],
      regime: { label: "bull", mode: "normal", overlay: "neutral", day: null },
      caps: { total: 100, longs: 50, shorts: 30 },
      receivedAt: now,
    },
    signals: demoSignals(now),
  };
}

function ramp(count: number, start: number, drift: number, span: number, now: number): Ohlc[] {
  const candles: Ohlc[] = [];
  let price = start;
  for (let index = 0; index < count; index += 1) {
    price += drift;
    candles.push({ t: now - (count - index) * span, h: price + Math.abs(drift) + 0.4, l: price - 0.2, c: price });
  }
  return candles;
}

function demoSignals(now: number) {
  const built = UNIVERSE.map((coin, index) => {
    const drift = index % 4 === 0 ? -0.35 : 0.55;
    const fourHour = ramp(90, 20 + index, drift, 4 * 3_600_000, now);
    return {
      row: signalFromCandles(coin, fourHour, ramp(70, 15 + index, drift * 3, 86_400_000, now), index === 2),
      fade: fadeFromCandles(coin, fourHour, index === 2, now),
    };
  });
  const rows = built.map((item) => item.row);
  const bias = rows.find((row) => row.coin === "BTC")?.trend ?? null;
  return {
    nextClose: nextSofia4h(now),
    updatedAt: now,
    rows: rankSignals(rows.map((row) => alignToBtc(row, bias))),
    fades: rankFades(built.map((item) => item.fade)),
  };
}

function demoBots(now: number): BotsView {
  return {
    xstocks: {
      scannedAt: now - 90_000,
      signalsToday: 4,
      signalsWeek: 11,
      positions: [
        { ticker: "NVDA", side: "long", entry: 142.2, leverage: 10, notional: 2100, upnl: 86.4 },
        { ticker: "AAPL", side: "short", entry: 228.1, leverage: 5, notional: 900, upnl: -12.5 },
      ],
      winRate: 67,
      realizedPnl: 640.2,
      tradesAt10x: 6,
    },
    dca: {
      status: "running",
      nextRun: now + 3_600_000,
      totalInvestedUsd: 400,
      valueUsd: 428.5,
      upnl: 28.5,
      buys: 16,
      lastBuy: now - 86_400_000,
      recent: [
        { ts: now - 86_400_000, coin: "PEAQ", usdSpent: 25, qty: 550 },
        { ts: now - 2 * 86_400_000, coin: "ZBCN", usdSpent: 25, qty: 3000 },
      ],
      note: null,
      coins: [
        { coin: "ZBCN", qty: 12000, investedUsd: 100, avgCost: 0.00833, price: 0.0091, valueUsd: 109.2, upnl: 9.2 },
        { coin: "PLUME", qty: 800, investedUsd: 100, avgCost: 0.125, price: 0.131, valueUsd: 104.8, upnl: 4.8 },
        { coin: "VELO", qty: 14000, investedUsd: 100, avgCost: 0.00714, price: 0.0074, valueUsd: 103.6, upnl: 3.6 },
        { coin: "PEAQ", qty: 2200, investedUsd: 100, avgCost: 0.0455, price: 0.0504, valueUsd: 110.9, upnl: 10.9 },
      ],
    },
  };
}
