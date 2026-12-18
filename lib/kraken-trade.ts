import { signKrakenRequest } from "./kraken";
import { finite } from "./format";

const ALLOWED = new Set(["/api/v3/cancelallorders", "/api/v3/sendorder", "/api/v3/batchorder", "/api/v3/openpositions"]);

let nonce = 0;

function nextNonce() {
  const now = Date.now();
  nonce = Math.max(now, nonce + 1);
  return String(nonce);
}

export function forceStopArmed() {
  return process.env.FORCE_STOP_ENABLED === "true" && Boolean(process.env.KRAKEN_FUTURES_TRADE_API_KEY && process.env.KRAKEN_FUTURES_TRADE_API_SECRET);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

async function tradeCall(method: "GET" | "POST", path: string, postData = "", keys: "trade" | "read" = "trade") {
  if (!ALLOWED.has(path)) throw new Error("That endpoint is not used by force stop.");
  const key = keys === "trade" ? process.env.KRAKEN_FUTURES_TRADE_API_KEY : process.env.KRAKEN_FUTURES_API_KEY;
  const secret = keys === "trade" ? process.env.KRAKEN_FUTURES_TRADE_API_SECRET : process.env.KRAKEN_FUTURES_API_SECRET;
  if (!key || !secret) throw new Error(`Kraken Futures ${keys} keys are not set`);
  const nonceValue = nextNonce();
  const response = await fetch(`https://futures.kraken.com/derivatives${path}`, {
    method,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      APIKey: key,
      Authent: signKrakenRequest(secret, postData, nonceValue, path),
      Nonce: nonceValue,
    },
    body: method === "POST" ? postData : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!response.ok) throw new Error(`Kraken Futures returned ${response.status}`);
  const record = asRecord(json);
  if (record?.result === "error") throw new Error(String(record.error ?? "Kraken Futures rejected the request"));
  return json;
}

export type ForceStopPosition = {
  symbol: string;
  side: string;
  size: number | null;
  ok: boolean;
  error?: string;
};

export type ForceStopResult = {
  cancel: { ok: boolean; error?: string };
  positions: ForceStopPosition[];
  /** Positions still open after the closing batch (and one retry). Empty when everything closed. */
  remaining: string[];
};

function clean(error: unknown) {
  const message = error instanceof Error ? error.message : "Kraken Futures request failed";
  return message.replace(/APIKey|Authent|secret/gi, "credentials");
}

type OpenRow = { symbol: string; side: string; size: number | null };

function parsePositions(json: unknown): OpenRow[] {
  const list = asRecord(json)?.openPositions;
  if (!Array.isArray(list)) throw new Error("Kraken Futures sent no position list");
  return list.map((row) => {
    const position = asRecord(row) ?? {};
    return { symbol: String(position.symbol ?? ""), side: String(position.side ?? "").toLowerCase(), size: finite(position.size) };
  });
}

/** Open positions: read-only key first (the one the dashboard already uses every few seconds), trade key as fallback. */
async function openPositions(): Promise<OpenRow[]> {
  try {
    return parsePositions(await tradeCall("GET", "/api/v3/openpositions", "", "read"));
  } catch (readError) {
    try {
      return parsePositions(await tradeCall("GET", "/api/v3/openpositions", "", "trade"));
    } catch {
      throw readError;
    }
  }
}

function closingSide(row: OpenRow) {
  return row.side === "long" ? "sell" : row.side === "short" ? "buy" : null;
}

/** The batchorder form body: json=<url-encoded JSON>, signed exactly as sent (Kraken's URL-encoded signing). */
export function closeBatchBody(rows: OpenRow[]) {
  const batchOrder = rows.map((row, index) => ({
    order: "send",
    order_tag: String(index),
    orderType: "mkt",
    symbol: row.symbol,
    side: closingSide(row),
    size: Math.abs(row.size ?? 0),
    reduceOnly: true,
  }));
  return `json=${encodeURIComponent(JSON.stringify({ batchOrder }))}`;
}

/** order_tag -> placement status from a batchorder answer ("placed" when accepted). */
export function batchStatuses(json: unknown) {
  const out = new Map<string, string>();
  const list = asRecord(json)?.batchStatus;
  if (Array.isArray(list)) {
    for (const item of list) {
      const row = asRecord(item);
      if (row) out.set(String(row.order_tag ?? ""), String(row.status ?? "unknown"));
    }
  }
  return out;
}

/** Sends one batch of reduce-only market orders closing `rows`; returns per-position results. */
async function closeBatch(rows: OpenRow[]): Promise<ForceStopPosition[]> {
  try {
    const statuses = batchStatuses(await tradeCall("POST", "/api/v3/batchorder", closeBatchBody(rows)));
    return rows.map((row, index) => {
      const status = statuses.get(String(index)) ?? "no answer";
      return status === "placed" ? { ...row, ok: true } : { ...row, ok: false, error: status };
    });
  } catch (error) {
    return rows.map((row) => ({ ...row, ok: false, error: clean(error) }));
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * FORCE STOP (18 Dec 2026, Johnny: "close all opened trades at once").
 * 1. Lists open positions (read key, trade key as fallback).
 * 2. Closes ALL of them in ONE batchorder request: reduce-only market orders (they can only shrink a position).
 * 3. Checks the positions again; anything still open (a market order is IOC with 1% price protection, so a very
 *    fast market can leave part of a position) gets one more batch.
 * 4. Only then cancels open orders: everything if no position is left, otherwise only on the closed markets, so a
 *    position that could not be closed keeps its stop-loss.
 */
export async function runForceStop(): Promise<ForceStopResult> {
  const rows = await openPositions();
  const closeable = rows.filter((row) => row.symbol && closingSide(row) && row.size != null && row.size !== 0);
  const positions: ForceStopPosition[] = rows
    .filter((row) => !closeable.includes(row))
    .map((row) => ({ ...row, ok: false, error: "This position has no closeable size." }));
  positions.push(...(closeable.length ? await closeBatch(closeable) : []));

  let remaining: OpenRow[] = [];
  if (closeable.length) {
    try {
      await sleep(1_000);
      remaining = (await openPositions()).filter((row) => row.size != null && row.size !== 0 && closingSide(row));
      if (remaining.length) {
        await closeBatch(remaining);
        await sleep(1_000);
        remaining = (await openPositions()).filter((row) => row.size != null && row.size !== 0 && closingSide(row));
      }
    } catch {
      remaining = closeable.filter((row) => !positions.find((p) => p.symbol === row.symbol)?.ok);
    }
  }
  const left = new Set(remaining.map((row) => row.symbol));
  for (const position of positions) {
    if (left.has(position.symbol)) {
      position.ok = false;
      position.error = position.error ?? "still open after the closing orders";
    } else if (closeable.some((row) => row.symbol === position.symbol)) {
      position.ok = true;
      delete position.error;
    }
  }

  let cancel: ForceStopResult["cancel"] = { ok: true };
  try {
    if (!left.size) {
      await tradeCall("POST", "/api/v3/cancelallorders", "");
    } else {
      const closed = positions.filter((position) => position.ok).map((position) => position.symbol);
      await Promise.all(closed.map((symbol) => tradeCall("POST", "/api/v3/cancelallorders", new URLSearchParams({ symbol }).toString())));
    }
  } catch (error) {
    cancel = { ok: false, error: clean(error) };
  }
  return { cancel, positions, remaining: [...left] };
}
