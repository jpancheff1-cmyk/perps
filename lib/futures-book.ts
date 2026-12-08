import type { AccountPosition, FuturesOrder } from "./types";

export type OpenFuturesRow = {
  id: string;
  symbol: string;
  side: string;
  size: number | null;
  leverage: number | null;
  entry: number | null;
  mark: number | null;
  pnlUsd: number | null;
  pnlPct: number | null;
  liquidation: number | null;
  margin: number | null;
  openedAt: number | null;
  stop: number | null;
  target: number | null;
  trail: number | null;
  /** Client order ids on the stop, target, and trail, when Kraken sent them. */
  cids: string[];
  pending: boolean;
};

export function futuresPnlPct(side: string, entry: number | null, mark: number | null, leverage: number | null) {
  if (entry == null || mark == null || entry === 0) return null;
  const move = side === "short" ? (entry - mark) / entry : (mark - entry) / entry;
  const lev = leverage != null && leverage > 0 ? leverage : 1;
  return move * lev * 100;
}

/** Linear perp (PF_/FF_) dollar uPnL from the price shown on the row. Inverse contracts keep the exchange figure. */
export function futuresPnlUsd(symbol: string, side: string, entry: number | null, price: number | null, size: number | null) {
  if (symbol.startsWith("PI_") || symbol.startsWith("FI_")) return null;
  if (entry == null || price == null || size == null) return null;
  const abs = Math.abs(size);
  return side === "short" ? (entry - price) * abs : (price - entry) * abs;
}

/** Replace a missing or stale mark with the public ticker and recompute client-side uPnL from that price. */
export function withLivePrices(rows: OpenFuturesRow[], prices: { symbol: string; price: number }[]) {
  const bySymbol = new Map<string, number>();
  for (const quote of prices) {
    const symbol = quote.symbol.toUpperCase();
    if (!symbol || !Number.isFinite(quote.price)) continue;
    bySymbol.set(symbol, quote.price);
  }
  if (bySymbol.size === 0) return rows;
  return rows.map((row) => {
    const live = bySymbol.get(row.symbol.toUpperCase());
    if (live == null) return row;
    if (row.pending) return { ...row, mark: live };
    const pnlUsd = futuresPnlUsd(row.symbol, row.side, row.entry, live, row.size);
    return {
      ...row,
      mark: live,
      pnlPct: futuresPnlPct(row.side, row.entry, live, row.leverage),
      pnlUsd: pnlUsd ?? row.pnlUsd,
    };
  });
}

export function futuresMargin(symbol: string, size: number | null, price: number | null, leverage: number | null) {
  if (size == null || price == null || price === 0 || leverage == null || leverage <= 0) return null;
  const abs = Math.abs(size);
  if (symbol.startsWith("PI_") || symbol.startsWith("FI_")) return abs / leverage;
  return (abs * price) / leverage;
}

/** Kraken positions use long/short. Orders use buy/sell. A negative size is a short even if the side says long. */
export function futuresSide(side: string, size: number | null = null): "long" | "short" {
  const name = side.trim().toLowerCase();
  if (name === "short" || name === "sell") return "short";
  if (size != null && size < 0) return "short";
  return "long";
}

/** Badge next to the symbol. Long is BUY on green. Short is SELL on red. */
export function sideBadge(side: string, size: number | null = null): "BUY" | "SELL" {
  return futuresSide(side, size) === "short" ? "SELL" : "BUY";
}

function closingSide(side: string) {
  if (side === "long") return "sell";
  if (side === "short") return "buy";
  return "";
}

function isStop(order: FuturesOrder) {
  return order.orderType === "stp" || order.orderType === "stop" || order.orderType === "trailing_stop" || order.orderType.includes("stop");
}

/** Kraken names a trigger take-profit `take_profit`. A resting one is a reduce-only limit (`lmt`, `limit`, or post-only `post`). */
function isExplicitTarget(order: FuturesOrder) {
  return !isStop(order) && (order.orderType === "take_profit" || order.orderType.includes("take"));
}

function isRestingLimit(order: FuturesOrder) {
  return order.orderType === "lmt" || order.orderType === "limit" || order.orderType === "post";
}

function isReduceOnlyLimit(order: FuturesOrder) {
  return order.reduceOnly && isRestingLimit(order) && !isStop(order);
}

function isTarget(order: FuturesOrder) {
  return isExplicitTarget(order) || isReduceOnlyLimit(order);
}

function sizeDistance(order: FuturesOrder, size: number | null) {
  if (size == null || order.size == null) return Number.POSITIVE_INFINITY;
  return Math.abs(Math.abs(order.size) - Math.abs(size));
}

/** Prefer an explicit take-profit. Otherwise the reduce-only limit whose size covers this position. */
function pickTarget(orders: FuturesOrder[], size: number | null) {
  const explicit = orders.find(isExplicitTarget);
  if (explicit) return explicit;
  const limits = orders.filter(isReduceOnlyLimit);
  if (limits.length === 0) return undefined;
  return limits.reduce((best, order) => (sizeDistance(order, size) < sizeDistance(best, size) ? order : best));
}

function orderPrice(order: FuturesOrder) {
  if (isStop(order)) return order.stopPrice ?? order.limitPrice;
  if (isTarget(order)) return order.limitPrice ?? order.stopPrice;
  return order.limitPrice ?? order.stopPrice;
}

export function buildOpenFutures(positions: AccountPosition[], orders: FuturesOrder[]) {
  const rows: OpenFuturesRow[] = [];
  for (const position of positions) {
    if (!position.symbol || position.size == null || position.size === 0) continue;
    const side = futuresSide(position.side, position.size);
    const close = closingSide(side);
    const linked = orders.filter((order) => {
      if (order.symbol !== position.symbol) return false;
      const orderSide = order.side.trim().toLowerCase();
      const protects = !close || orderSide === close || orderSide === side;
      return protects && (order.reduceOnly || isStop(order) || isTarget(order));
    });
    const stop = linked.find(isStop);
    const target = pickTarget(linked, position.size);
    const trail = linked.find((order) => order.orderType === "trailing_stop");
    const price = position.markPrice ?? position.entryPrice;
    rows.push({
      id: `${position.symbol}-${side}`,
      symbol: position.symbol,
      side,
      size: position.size,
      leverage: position.leverage,
      entry: position.entryPrice,
      mark: position.markPrice,
      pnlUsd: position.unrealizedPnl,
      pnlPct: futuresPnlPct(side, position.entryPrice, position.markPrice, position.leverage),
      liquidation: position.liquidationPrice,
      margin: futuresMargin(position.symbol, position.size, price, position.leverage),
      openedAt: position.openedAt,
      stop: stop ? orderPrice(stop) : null,
      target: target ? orderPrice(target) : null,
      trail: trail ? orderPrice(trail) : null,
      cids: linked.map((order) => order.cliOrdId?.trim() || "").filter((cid) => cid.length > 0),
      pending: false,
    });
  }
  const open = rows;
  const totalPnl = open.reduce((sum, row) => sum + (row.pnlUsd ?? 0), 0);
  const margins = open.map((row) => row.margin).filter((margin): margin is number => margin != null);
  return {
    rows,
    count: open.length,
    totalPnl: open.some((row) => row.pnlUsd != null) ? totalPnl : null,
    totalMargin: margins.length ? margins.reduce((sum, margin) => sum + margin, 0) : null,
  };
}
