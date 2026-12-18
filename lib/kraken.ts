import crypto from "crypto";
import type { AccountPayload, AccountPosition, FuturesOrder } from "./types";
import { finite } from "./format";

const ALLOWED_PATHS = new Set(["/api/v3/accounts", "/api/v3/openpositions", "/api/v3/openorders"]);

let lastNonce = BigInt(0);

/**
 * Nanosecond nonce for the history API, which accepts one.
 * Derivatives account reads do not send a nonce: Kraken Futures marks it optional,
 * and another client on this key already holds a larger nonce (TOO_SMALL).
 */
export function nextKrakenNonce(now = Date.now()) {
  const tick = BigInt(now) * BigInt(1_000_000);
  lastNonce = tick > lastNonce ? tick : lastNonce + BigInt(1);
  return lastNonce.toString();
}

export function krakenConfigured() {
  return Boolean(process.env.KRAKEN_FUTURES_API_KEY && process.env.KRAKEN_FUTURES_API_SECRET);
}

export function signKrakenRequest(secret: string, postData: string, nonce: string, path: string) {
  const hash = crypto.createHash("sha256").update(postData + nonce + path).digest();
  return crypto.createHmac("sha512", Buffer.from(secret, "base64")).update(hash).digest("base64");
}

function emptyAccount(partial: Partial<AccountPayload>): AccountPayload {
  return {
    connected: false,
    portfolioValue: null,
    usdcWallet: null,
    usdcSource: null,
    availableMargin: null,
    initialMargin: null,
    unrealizedPnl: null,
    positions: [],
    orders: [],
    updatedAt: null,
    ...partial,
  };
}

export function notConnectedAccount(): AccountPayload {
  return emptyAccount({
    reason: "not_configured",
    message: "Kraken Futures keys are not set on the server.",
  });
}

async function krakenGet(path: string) {
  if (!ALLOWED_PATHS.has(path)) {
    throw new Error("That Kraken Futures endpoint is not used by this desk.");
  }
  const key = process.env.KRAKEN_FUTURES_API_KEY;
  const secret = process.env.KRAKEN_FUTURES_API_SECRET;
  if (!key || !secret) throw new Error("Kraken Futures keys are not set");
  const authent = signKrakenRequest(secret, "", "", path);
  const response = await fetch(`https://futures.kraken.com/derivatives${path}`, {
    headers: {
      Accept: "application/json",
      APIKey: key,
      Authent: authent,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  const failed = !response.ok || rootError(json);
  if (failed) throw new Error(futuresErrorText(response.status, json));
  return json;
}

function rootError(json: unknown) {
  const root = asRecord(json);
  if (!root) return false;
  if (root.result === "error") return true;
  if (typeof root.error === "string" && root.error.trim()) return true;
  return Array.isArray(root.errors) && root.errors.length > 0;
}

function futuresErrorText(status: number, json: unknown) {
  const root = asRecord(json);
  const bits: string[] = [];
  if (typeof root?.error === "string" && root.error.trim()) bits.push(root.error.trim());
  if (Array.isArray(root?.errors)) {
    for (const item of root.errors) {
      if (typeof item === "string" && item.trim()) bits.push(item.trim());
      const record = asRecord(item);
      const code = typeof record?.code === "string" ? record.code.trim() : "";
      const message = typeof record?.message === "string" ? record.message.trim() : "";
      const text = [code, message].filter(Boolean).join(": ");
      if (text) bits.push(text);
    }
  }
  const detail = bits.join("; ").replace(/[A-Za-z0-9+/=]{24,}/g, "").replace(/APIKey|Authent|Nonce|secret/gi, "credentials").replace(/\s+/g, " ").trim().slice(0, 160);
  return detail ? `Kraken Futures ${detail} (HTTP ${status})` : `Kraken Futures returned ${status}`;
}

function readPosition(position: Record<string, unknown>): AccountPosition {
  return {
    symbol: String(position.symbol ?? position.instrument ?? ""),
    side: String(position.side ?? "").toLowerCase(),
    size: finite(position.size) ?? finite(position.balance),
    entryPrice: finite(position.price) ?? finite(position.entryPrice) ?? finite(position.entry_price),
    unrealizedPnl: finite(position.unrealizedPnl) ?? finite(position.pnl),
    leverage: finite(position.maxFixedLeverage) ?? finite(position.leverage) ?? finite(position.effectiveLeverage),
    liquidationPrice:
      finite(position.liquidationThreshold) ??
      finite(position.liquidation_threshold) ??
      finite(position.liquidationPrice) ??
      finite(position.liquidation_price),
    markPrice: finite(position.markPrice) ?? finite(position.mark_price),
    openedAt: eventMillis(position.fillTime ?? position.receivedTime ?? position.openTime),
  };
}

function textId(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function eventMillis(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function readOrder(row: Record<string, unknown>): FuturesOrder {
  return {
    id: String(row.order_id ?? row.orderId ?? row.id ?? ""),
    symbol: String(row.symbol ?? ""),
    side: String(row.side ?? "").toLowerCase(),
    orderType: String(row.orderType ?? row.order_type ?? "").toLowerCase(),
    limitPrice: finite(row.limitPrice) ?? finite(row.limit_price),
    stopPrice: finite(row.stopPrice) ?? finite(row.stop_price),
    size: finite(row.unfilledSize) ?? finite(row.size) ?? finite(row.quantity),
    reduceOnly: row.reduceOnly === true || row.reduce_only === true,
    receivedTime: eventMillis(row.receivedTime ?? row.lastUpdateTime),
    cliOrdId: textId(row.cliOrdId ?? row.cli_ord_id),
  };
}

function readInitialMargin(account: Record<string, unknown>) {
  const withOrders = finite(account.initialMarginWithOrders) ?? finite(account.initial_margin_with_orders);
  if (withOrders != null) return withOrders;
  const plain = finite(account.initialMargin) ?? finite(account.initial_margin);
  if (plain != null) return plain;
  const requirements = asRecord(account.marginRequirements);
  return finite(requirements?.im) ?? finite(requirements?.initialMargin);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function parseKrakenAccount(accountsJson: unknown, positionsJson: unknown, now = Date.now(), ordersJson?: unknown): AccountPayload {
  const root = asRecord(accountsJson);
  const accounts = asRecord(root?.accounts) ?? {};
  let portfolioValue: number | null = null;
  let availableMargin: number | null = null;
  let initialMargin: number | null = null;
  let maintenanceMargin: number | null = null;
  let unrealizedPnl: number | null = null;
  let cashUsdc: number | null = null;
  let flexUsdc: number | null = null;

  for (const [name, value] of Object.entries(accounts)) {
    const account = asRecord(value);
    if (!account) continue;
    const direct = finite(account.portfolioValue);
    const fallback = finite(account.marginEquity) ?? finite(account.balanceValue);
    if (direct != null) portfolioValue = direct;
    else if (fallback != null && (portfolioValue == null || name.toLowerCase() === "flex")) portfolioValue = fallback;
    const margin = finite(account.availableMargin);
    if (margin != null) availableMargin = margin;
    const reserved = readInitialMargin(account);
    if (reserved != null && (name.toLowerCase() === "flex" || initialMargin == null)) initialMargin = reserved;
    const maintenance = finite(account.maintenanceMargin);
    if (maintenance != null && (name.toLowerCase() === "flex" || maintenanceMargin == null)) maintenanceMargin = maintenance;
    const unrealized = finite(account.totalUnrealized) ?? finite(account.pnl);
    if (unrealized != null) unrealizedPnl = unrealized;

    const currencies = asRecord(account.currencies) ?? {};
    for (const [code, raw] of Object.entries(currencies)) {
      if (code.toUpperCase() !== "USDC") continue;
      const currency = asRecord(raw);
      const quantity = finite(currency?.quantity) ?? finite(raw);
      if (quantity == null) continue;
      flexUsdc = (flexUsdc ?? 0) + quantity;
    }

    const balances = asRecord(account.balances) ?? {};
    for (const [code, raw] of Object.entries(balances)) {
      if (code.toUpperCase() !== "USDC") continue;
      const quantity = finite(raw);
      if (quantity == null) continue;
      if (name.toLowerCase() === "cash" || asRecord(account)?.type === "cashAccount") {
        cashUsdc = (cashUsdc ?? 0) + quantity;
      } else if (cashUsdc == null) {
        cashUsdc = (cashUsdc ?? 0) + quantity;
      }
    }
  }

  const positionsRoot = asRecord(positionsJson);
  const list = Array.isArray(positionsRoot?.openPositions)
    ? positionsRoot.openPositions
    : Array.isArray(positionsJson)
      ? positionsJson
      : [];
  const positions: AccountPosition[] = list.map((row) => readPosition(asRecord(row) ?? {}));
  for (const value of Object.values(accounts)) {
    const account = asRecord(value);
    const nested = account?.positions;
    const rows = Array.isArray(nested) ? nested : nested && typeof nested === "object" ? Object.values(nested) : [];
    for (const row of rows) {
      const extra = readPosition(asRecord(row) ?? {});
      const current = positions.find((position) => position.symbol === extra.symbol && position.side === extra.side);
      if (!current) continue;
      if (current.liquidationPrice == null) current.liquidationPrice = extra.liquidationPrice;
      if (current.markPrice == null) current.markPrice = extra.markPrice;
      if (current.leverage == null) current.leverage = extra.leverage;
      if (current.unrealizedPnl == null) current.unrealizedPnl = extra.unrealizedPnl;
      if (current.openedAt == null) current.openedAt = extra.openedAt;
    }
  }

  const ordersRoot = asRecord(ordersJson);
  const orderList = Array.isArray(ordersRoot?.openOrders) ? ordersRoot.openOrders : Array.isArray(ordersJson) ? ordersJson : [];
  const orders = orderList.map((row) => readOrder(asRecord(row) ?? {})).filter((order) => order.symbol);
  if (initialMargin == null) {
    const fromPositions = list.reduce((sum: number, row) => {
      const record = asRecord(row) ?? {};
      const reserved = finite(record.initialMargin) ?? finite(record.initial_margin);
      return reserved == null ? sum : sum + reserved;
    }, 0);
    if (fromPositions > 0) initialMargin = fromPositions;
  }

  const usdcSource = cashUsdc != null ? "cash" : flexUsdc != null ? "flex" : null;
  if (portfolioValue == null) {
    return emptyAccount({
      reason: "error",
      message: "Kraken Futures returned no portfolio value.",
      usdcWallet: cashUsdc ?? flexUsdc,
      usdcSource,
      availableMargin,
      initialMargin,
      maintenanceMargin,
      unrealizedPnl,
      positions,
      orders,
      updatedAt: now,
    });
  }
  return {
    connected: true,
    portfolioValue,
    usdcWallet: cashUsdc ?? flexUsdc,
    usdcSource,
    availableMargin,
    initialMargin,
    maintenanceMargin,
    unrealizedPnl,
    positions,
    orders,
    updatedAt: now,
  };
}

let accountInflight: Promise<AccountPayload> | null = null;

/** One account read at a time. A second caller waits for the read already in flight. */
export function fetchKrakenAccount(): Promise<AccountPayload> {
  if (!krakenConfigured()) return Promise.resolve(notConnectedAccount());
  if (accountInflight) return accountInflight;
  accountInflight = readKrakenAccount().finally(() => {
    accountInflight = null;
  });
  return accountInflight;
}

async function readKrakenAccount(): Promise<AccountPayload> {
  try {
    const accounts = await krakenGet("/api/v3/accounts");
    const positions = await krakenGet("/api/v3/openpositions");
    const orders = await krakenGet("/api/v3/openorders").catch(() => null);
    const parsed = parseKrakenAccount(accounts, positions, Date.now(), orders);
    if (!parsed.connected && parsed.reason !== "not_configured") logAccountFailure(parsed.reason ?? "error", parsed.message);
    return parsed;
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    const message = publicFuturesMessage(timedOut ? "Kraken Futures did not answer in time." : error instanceof Error ? error.message : "Kraken Futures request failed");
    logAccountFailure("error", message);
    return emptyAccount({
      reason: "error",
      message,
      updatedAt: Date.now(),
    });
  }
}

function publicFuturesMessage(message: string) {
  return message.replace(/[A-Za-z0-9+/=]{24,}/g, "").replace(/APIKey|Authent|Nonce|secret/gi, "credentials").replace(/\s+/g, " ").trim().slice(0, 200);
}

function logAccountFailure(reason: string, message: string | undefined) {
  console.error(`[kraken-account] ${reason}: ${publicFuturesMessage(message || "Kraken Futures account read failed.")}`);
}
