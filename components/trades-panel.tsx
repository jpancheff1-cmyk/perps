"use client";

import { formatLeverage, formatPct, formatPrice, formatQty, formatUsd, toneClass } from "@/lib/format";
import { buildOpenFutures, sideBadge, withLivePrices } from "@/lib/futures-book";
import type { AccountPayload, TickerPrice } from "@/lib/types";

/**
 * Open positions use the pre-table Fact grid (e0ddd02 / 1d5efb8): each stat is its own cell.
 * The 9 Dec sweep keeps side, size, entry, mark, and PnL %. The leverage pill stays beside the pair.
 */
export function OpenFuturesTrades({ account, query = "", paper = false, prices = [] }: { account: AccountPayload; query?: string; paper?: boolean; prices?: TickerPrice[] }) {
  const book = buildOpenFutures(account.positions, account.orders ?? []);
  const needle = query.trim().toLowerCase();
  const rows = withLivePrices(book.rows, prices).filter((row) => !row.pending && (!needle || `${row.symbol} ${row.side}`.toLowerCase().includes(needle)));
  return (
    <section className="fui-panel flex h-full min-h-0 flex-col text-[11px] text-[#EAECEF]">
      <div className="bn-trade-title mb-2 flex shrink-0 items-center justify-between gap-2">
        <h2 className="text-[15px] tracking-[0.14em] text-[#9fd8ff] uppercase">Live trades</h2>
        <span className={`text-[10px] font-bold uppercase ${paper ? "text-[#ffcc00]" : account.connected ? "text-[#39ff14]" : "text-[#ff5a7a]"}`}>{paper ? "PAPER" : account.connected ? "LIVE" : "OFF"}</span>
      </div>
      {account.connected && rows.length > 0 && (
        <div className="trade-scroll min-h-0 flex-1 space-y-1 overflow-y-auto">
          {rows.map((row) => {
            const sell = sideBadge(row.side, row.size) === "SELL";
            const pnlTone = row.pnlPct == null || row.pnlPct === 0 ? undefined : row.pnlPct > 0 ? "up" : "down";
            return (
              <article key={`${row.id}-${row.size}`} data-trade-row={row.symbol} className="trade-row tape-in bn-pos">
                <div className="bn-pos-id">
                  <h3 className="font-semibold leading-none whitespace-nowrap">{pairLabel(row.symbol)}</h3>
                  {!paper && row.leverage != null && Number.isFinite(row.leverage) && row.leverage > 0 && (
                    <span data-trade-leverage={row.symbol} className="shrink-0 font-bold tabular-nums leading-none text-[#F0B90B]">
                      {formatLeverage(row.leverage)}
                    </span>
                  )}
                  {paper && <span className="text-[10px] font-bold text-[#ffcc00]">PAPER</span>}
                </div>
                <dl className="bn-pos-stats">
                  <PosStat k="Side" v={sell ? "Short" : "Long"} tone={sell ? "down" : "up"} />
                  <PosStat k="Size" v={formatQty(row.size)} />
                  <PosStat k="Entry" v={formatPrice(row.entry)} />
                  <PosStat k="Mark" v={formatPrice(row.mark)} />
                  <PosStat k="PnL %" v={formatPct(row.pnlPct)} tone={pnlTone} extra={toneClass(row.pnlPct)} />
                </dl>
                <p className="sr-only">
                  price {formatPrice(row.mark)} upnl {formatUsd(row.pnlUsd)} stop {formatPrice(row.stop)} tp {formatPrice(row.target)} trail {formatPrice(row.trail)}
                </p>
              </article>
            );
          })}
        </div>
      )}
      {account.connected && rows.length === 0 ? <p className="px-2 py-3 text-[12px] text-[#848E9C]">No open positions</p> : null}
    </section>
  );
}

function PosStat({ k, v, tone, extra }: { k: string; v: string; tone?: "up" | "down"; extra?: string }) {
  return (
    <div className={`bn-cell bn-pos-cell ${tone ?? "neutral"}`}>
      <dt className="k">{k}</dt>
      <dd className={`v ${extra ?? ""}`}>{v}</dd>
    </div>
  );
}

function pairLabel(symbol: string) {
  const coin = symbol.toUpperCase().replace(/^(PF_|PI_|FI_|FF_)/, "").replace(/(USDT|USDC|USD)$/, "");
  return coin === "XBT" ? "BTC" : coin;
}
