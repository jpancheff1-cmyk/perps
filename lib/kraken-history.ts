import { nextKrakenNonce, signKrakenRequest } from "./kraken";
import { finite } from "./format";
import { isLinearSymbol, isUsdAsset, LIVE_HISTORY_FROM_MS, type FillInput, type LedgerInput, type LedgerKind } from "./performance";

const ALLOWED_PATHS = new Set(["/api/v3/fills", "/api/history/v3/account-log"]);
const PAGE_CAP = 10;

const TRADE_INFO = new Set([
  "futures trade",
  "futures liquidation",
  "futures partial liquidation",
  "futures assignment",
  "futures assignor",
  "futures assignee",
  "futures unwind bankrupt",
  "futures unwind counterparty",
  "futures_unwind",
]);

export type ParsedFill = FillInput & { rawTime: string };

export type HistoryFetch = {
  ok: true;
  fills: FillInput[];
  ledger: LedgerInput[];
  /** Raw account-log rows returned by Kraken, before the P&L filter. */
  logFetched: number;
  truncated: boolean;
  warning: string | null;
};

function krakenConfigured() {
  return Boolean(process.env.KRAKEN_FUTURES_API_KEY && process.env.KRAKEN_FUTURES_API_SECRET);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function eventMillis(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === "string" && value.trim()) {
    if (/^\d+$/.test(value.trim())) {
      const parsed = Number(value.trim());
      return parsed < 1e12 ? parsed * 1000 : parsed;
    }
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function publicError(error: unknown) {
  const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
  const raw = timedOut ? "Kraken Futures did not answer in time." : error instanceof Error ? error.message : "Kraken Futures history request failed";
  return raw.replace(/[A-Za-z0-9+/=]{24,}/g, "credentials").replace(/APIKey|Authent|secret/gi, "credentials").slice(0, 200);
}

function urlFor(pathAndQuery: string) {
  const path = pathAndQuery.split("?")[0];
  if (!ALLOWED_PATHS.has(path)) throw new Error("That Kraken Futures endpoint is not used by this desk.");
  if (path.startsWith("/api/history/")) return `https://futures.kraken.com${pathAndQuery}`;
  return `https://futures.kraken.com/derivatives${pathAndQuery}`;
}

async function krakenGet(pathAndQuery: string, postData: string, nonce: string | null): Promise<unknown> {
  const path = pathAndQuery.split("?")[0];
  const key = process.env.KRAKEN_FUTURES_API_KEY;
  const secret = process.env.KRAKEN_FUTURES_API_SECRET;
  if (!key || !secret) throw new Error("Kraken Futures keys are not set");
  const authent = signKrakenRequest(secret, postData, nonce ?? "", path);
  const headers: Record<string, string> = { Accept: "application/json", APIKey: key, Authent: authent };
  if (nonce != null) headers.Nonce = nonce;
  const response = await fetch(urlFor(pathAndQuery), {
    method: "GET",
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  const text = await response.text();
  if (response.status === 429) throw new Error("Kraken Futures history was rate limited.");
  if (!response.ok) throw new Error(`Kraken Futures returned ${response.status}`);
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    throw new Error("Kraken Futures history was not JSON.");
  }
  const root = asRecord(json);
  if (root?.result === "error" || typeof root?.error === "string" || Array.isArray(root?.errors)) {
    const code = typeof root?.error === "string" ? root.error : Array.isArray(root?.errors) ? root.errors.map(String).join(" ") : "error";
    throw new Error(`Kraken Futures history ${code}`);
  }
  return json;
}

function isFundingInfo(info: string) {
  return info === "funding rate change" || info.startsWith("funding rate payment");
}

function hasCash(fee: number | null, realized: number | null, funding: number | null, liquidation: number | null) {
  return [fee, realized, funding, liquidation].some((value) => value != null && value !== 0);
}

/** Missing asset is treated as USD, matching the profit total. Inverse non-USD rows are left out. */
function keepAsset(row: Record<string, unknown>) {
  const asset = typeof row.asset === "string" ? row.asset : "";
  if (!asset.trim() || isUsdAsset(asset)) return true;
  const contract = typeof row.contract === "string" ? row.contract : "";
  return isLinearSymbol(contract);
}

export function parseFills(json: unknown): ParsedFill[] {
  const root = asRecord(json);
  const rows = Array.isArray(root?.fills) ? root.fills : Array.isArray(json) ? json : [];
  const fills: ParsedFill[] = [];
  for (const value of rows) {
    const row = asRecord(value);
    if (!row) continue;
    const id = typeof row.fill_id === "string" ? row.fill_id : typeof row.fillId === "string" ? row.fillId : "";
    const symbol = typeof row.symbol === "string" ? row.symbol.trim() : "";
    const side = typeof row.side === "string" ? row.side.toLowerCase() : "";
    const size = finite(row.size);
    const price = finite(row.price);
    const rawTime = typeof row.fillTime === "string" ? row.fillTime : typeof row.fill_time === "string" ? row.fill_time : "";
    const time = eventMillis(rawTime);
    if (!id || !symbol || (side !== "buy" && side !== "sell") || size == null || price == null || time == null || !rawTime) continue;
    const realized = finite(row.realized_pnl ?? row.realizedPnl);
    const rawFillType = typeof row.fillType === "string" ? row.fillType : typeof row.fill_type === "string" ? row.fill_type : "";
    const fillType = liquidity(rawFillType);
    const cliOrdId =
      typeof row.cliOrdId === "string" && row.cliOrdId.trim()
        ? row.cliOrdId.trim()
        : typeof row.cli_ord_id === "string" && row.cli_ord_id.trim()
          ? row.cli_ord_id.trim()
          : null;
    const orderId =
      typeof row.order_id === "string" && row.order_id.trim()
        ? row.order_id.trim()
        : typeof row.orderId === "string" && row.orderId.trim()
          ? row.orderId.trim()
          : null;
    fills.push({
      id,
      symbol,
      side,
      size,
      price,
      time,
      realizedPnl: realized,
      cliOrdId,
      orderId,
      fillType,
      rawTime,
    });
  }
  return fills;
}

export function parseAccountLog(json: unknown): LedgerInput[] {
  const root = asRecord(json);
  const nested = asRecord(root?.account);
  const rows = Array.isArray(root?.logs) ? root.logs : Array.isArray(nested?.logs) ? nested.logs : [];
  const entries: LedgerInput[] = [];
  for (const value of rows) {
    const row = asRecord(value);
    if (!row || typeof row.info !== "string") continue;
    const info = row.info.trim().toLowerCase();
    const fee = finite(row.fee);
    const realizedPnl = finite(row.realized_pnl ?? row.realizedPnl);
    const realizedFunding = finite(row.realized_funding ?? row.realizedFunding);
    const liquidationFee = finite(row.liquidation_fee ?? row.liquidationFee);
    const tradeLike = TRADE_INFO.has(info);
    const fundingLike = isFundingInfo(info);
    if (!tradeLike && !fundingLike && !hasCash(fee, realizedPnl, realizedFunding, liquidationFee)) continue;
    if (!keepAsset(row)) continue;
    const time = eventMillis(row.date ?? row.time);
    if (time == null) continue;
    const kind: LedgerKind = fundingLike && !tradeLike ? "funding" : "trade";
    const id = String(row.booking_uid ?? row.id ?? `${kind}-${time}-${entries.length}`);
    const execution = typeof row.execution === "string" && row.execution.trim() ? row.execution.trim() : null;
    entries.push({
      id,
      kind,
      execution,
      contract: typeof row.contract === "string" && row.contract.trim() ? row.contract.trim() : null,
      asset: typeof row.asset === "string" && row.asset.trim() ? row.asset.trim() : null,
      time,
      fee,
      realizedPnl,
      realizedFunding,
      liquidationFee,
      tradePrice: finite(row.trade_price ?? row.tradePrice),
    });
  }
  return entries;
}

/** Kraken sends maker, taker, and takerAfterEdit. An edited taker fill pays the taker rate. */
function liquidity(raw: string): "maker" | "taker" | null {
  const value = raw.trim().toLowerCase();
  if (value === "maker") return "maker";
  if (value === "taker" || value === "takerafteredit") return "taker";
  return null;
}

function pause(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Next `lastFillTime` for /api/v3/fills.
 * The endpoint returns fills strictly before `lastFillTime` minus 1ms, so passing the
 * oldest fill's own timestamp drops the fill one millisecond earlier (NEAR 16 Nov
 * 11:50:00.504, and the HYPE fills on 14 Nov and 29 Nov). One millisecond later
 * includes that fill. The boundary fill itself is a duplicate and is ignored by id.
 */
export function nextFillPageCursor(oldestMs: number): string {
  return new Date(oldestMs + 1).toISOString();
}

async function readJson(pathAndQuery: string, postData: string, nonce: string | null, retryLimit: boolean) {
  try {
    return await krakenGet(pathAndQuery, postData, nonce);
  } catch (error) {
    if (!retryLimit || !(error instanceof Error) || !/rate limited/i.test(error.message)) throw error;
    await pause(1_000);
    return await krakenGet(pathAndQuery, postData, nonce);
  }
}

function listRows(json: unknown, key: "fills" | "logs") {
  const root = asRecord(json);
  if (key === "fills") return Array.isArray(root?.fills) ? root.fills : [];
  const nested = asRecord(root?.account);
  if (Array.isArray(root?.logs)) return root.logs;
  if (Array.isArray(nested?.logs)) return nested.logs;
  return [];
}

async function fetchFills(since: number, pageCap: number, paceMs: number, raw?: unknown[]) {
  const fills: ParsedFill[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  let cursorMs: number | null = null;
  let truncated = false;
  for (let page = 0; page < pageCap; page += 1) {
    if (page > 0 && paceMs > 0) await pause(paceMs);
    const query = cursor ? `lastFillTime=${encodeURIComponent(cursor)}` : "";
    const path = query ? `/api/v3/fills?${query}` : "/api/v3/fills";
    const json = await readJson(path, query, null, paceMs > 0);
    if (raw) raw.push(...listRows(json, "fills"));
    const batch = parseFills(json);
    if (batch.length === 0) break;
    let added = 0;
    for (const fill of batch) {
      if (seen.has(fill.id)) continue;
      seen.add(fill.id);
      fills.push(fill);
      added += 1;
    }
    const oldest = batch[batch.length - 1];
    // /api/v3/fills treats lastFillTime as exclusive and then steps back another millisecond,
    // so the fill stamped 1ms before this page's oldest row never comes back.
    // Ask for 1ms later. The boundary row is returned again and dropped by fill id.
    const nextCursor = nextFillPageCursor(oldest.time);
    const more = batch.length >= 100 && oldest.time >= since && added > 0 && nextCursor !== cursor && oldest.time < (cursorMs ?? Number.POSITIVE_INFINITY);
    if (!more) break;
    cursor = nextCursor;
    cursorMs = oldest.time;
    if (page === pageCap - 1) truncated = true;
  }
  return {
    fills: fills.map((fill) => ({
      id: fill.id,
      symbol: fill.symbol,
      side: fill.side,
      size: fill.size,
      price: fill.price,
      time: fill.time,
      realizedPnl: fill.realizedPnl,
      cliOrdId: fill.cliOrdId,
      orderId: fill.orderId,
      fillType: fill.fillType,
    })),
    truncated,
  };
}

/** Same page size as the profit reader. Continuation uses the raw log id, not the filtered row count. */
const LOG_COUNT = 1000;

async function fetchLog(since: number, pageCap: number, paceMs: number, raw?: unknown[]) {
  const entries: LedgerInput[] = [];
  const seen = new Set<string>();
  let from = 1;
  let truncated = false;
  let fetched = 0;
  for (let page = 0; page < pageCap; page += 1) {
    if (page > 0 && paceMs > 0) await pause(paceMs);
    const query = `count=${LOG_COUNT}&from=${from}&sort=asc`;
    const json = await readJson(`/api/history/v3/account-log?${query}`, query, nextKrakenNonce(), paceMs > 0);
    const rawRows = listRows(json, "logs");
    if (raw) raw.push(...rawRows);
    fetched += rawRows.length;
    if (rawRows.length === 0) break;
    for (const entry of parseAccountLog(json)) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      if (entry.time >= since) entries.push(entry);
    }
    if (rawRows.length < LOG_COUNT) break;
    const last = asRecord(rawRows[rawRows.length - 1]);
    const lastId = finite(last?.id);
    if (lastId == null || lastId + 1 <= from) {
      truncated = true;
      break;
    }
    from = lastId + 1;
    if (page === pageCap - 1) truncated = true;
  }
  return { entries, truncated, fetched };
}

export type HistoryWindow = { since?: number; pageCap?: number; paceMs?: number; accountLog?: boolean };

/** Read-only fills and account log. No order, cancel, or transfer endpoints. Pass accountLog false to reuse a ledger the caller already has. */
export async function fetchKrakenHistory(window?: HistoryWindow): Promise<HistoryFetch | { ok: false; message: string }> {
  if (!krakenConfigured()) return { ok: false, message: "Kraken Futures keys are not set on the server." };
  const since = window?.since ?? LIVE_HISTORY_FROM_MS;
  const pageCap = window?.pageCap ?? PAGE_CAP;
  const paceMs = window?.paceMs ?? 0;
  try {
    const fills = await fetchFills(since, pageCap, paceMs);
    const kept = window ? fills.fills : fills.fills.filter((fill) => fill.time >= since);
    if (window?.accountLog === false) {
      return { ok: true, fills: kept, ledger: [], logFetched: 0, truncated: fills.truncated, warning: null };
    }
    let ledger: LedgerInput[] = [];
    let warning: string | null = null;
    let logTruncated = false;
    let logFetched = 0;
    try {
      const log = await fetchLog(since, pageCap, paceMs);
      ledger = log.entries;
      logTruncated = log.truncated;
      logFetched = log.fetched;
    } catch {
      warning = "Fees and funding were not available from the account log.";
    }
    return { ok: true, fills: kept, ledger, logFetched, truncated: fills.truncated || logTruncated, warning };
  } catch (error) {
    return { ok: false, message: publicError(error) };
  }
}

export type ClosedTradeSource = {
  ok: true;
  fills: FillInput[];
  ledger: LedgerInput[];
  rawFills: unknown[];
  rawLogs: unknown[];
  logFetched: number;
  truncated: boolean;
  warning: string | null;
};

/** Same read-only pages as closed trades, plus the JSON rows Kraken returned. */
export async function fetchClosedTradeSource(since: number, pageCap = 80, paceMs = 200): Promise<ClosedTradeSource | { ok: false; message: string }> {
  if (!krakenConfigured()) return { ok: false, message: "Kraken Futures keys are not set on the server." };
  const rawFills: unknown[] = [];
  const rawLogs: unknown[] = [];
  try {
    const fills = await fetchFills(since, pageCap, paceMs, rawFills);
    let ledger: LedgerInput[] = [];
    let warning: string | null = null;
    let logTruncated = false;
    let logFetched = 0;
    try {
      const log = await fetchLog(since, pageCap, paceMs, rawLogs);
      ledger = log.entries;
      logTruncated = log.truncated;
      logFetched = log.fetched;
    } catch (error) {
      warning = publicError(error);
    }
    return { ok: true, fills: fills.fills, ledger, rawFills, rawLogs, logFetched, truncated: fills.truncated || logTruncated, warning };
  } catch (error) {
    return { ok: false, message: publicError(error) };
  }
}
