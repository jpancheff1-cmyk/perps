"use client";

import { formatLeverage, formatPct, formatPrice, formatQty, formatUsd, toneClass } from "@/lib/format";
import { buildOpenFutures, sideBadge, withLivePrices } from "@/lib/futures-book";
import type { AccountPayload, TickerPrice } from "@/lib/types";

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
          <div className="grid h-4 shrink-0 grid-cols-[64px_52px_36px_minmax(48px,0.7fr)_minmax(64px,1fr)_minmax(64px,1fr)_minmax(72px,1fr)_52px] items-center px-2 text-[10px] text-[#848E9C]">
            <span>Pair</span><span>Side</span><span>Lev</span><span className="text-right">Size</span><span className="text-right">Entry</span><span className="text-right">Mark</span><span className="text-right">uPnL</span><span className="text-right">%</span>
          </div>
          {rows.map((row) => (
            <article key={`${row.id}-${row.size}`} data-trade-row={row.symbol} className="trade-row tape-in grid h-[18px] shrink-0 grid-cols-[64px_52px_36px_minmax(48px,0.7fr)_minmax(64px,1fr)_minmax(64px,1fr)_minmax(72px,1fr)_52px] items-center overflow-hidden whitespace-nowrap px-2 text-[11px] leading-none">
              <h3 className="font-semibold leading-none whitespace-nowrap">{pairLabel(row.symbol)}</h3>
              <span className={`font-semibold ${sideBadge(row.side, row.size) === "SELL" ? "text-[#F6465D]" : "text-[#0ECB81]"}`}>{sideBadge(row.side, row.size) === "SELL" ? "Short" : "Long"}</span>
              {!paper && row.leverage != null && Number.isFinite(row.leverage) && row.leverage > 0 && (
                <span data-trade-leverage={row.symbol} className="shrink-0 font-bold tabular-nums leading-none text-[#F0B90B]">
                  {formatLeverage(row.leverage)}
                </span>
              )}
              {paper && <span className="text-[10px] font-bold text-[#ffcc00]">PAPER</span>}
              {(paper || row.leverage == null || !Number.isFinite(row.leverage) || row.leverage <= 0) && !paper ? <span /> : null}
              <span className="overflow-hidden text-right text-ellipsis tabular-nums">{formatQty(row.size)}</span>
              <span className="text-right tabular-nums">{formatPrice(row.entry)}</span>
              <span className="text-right tabular-nums">{formatPrice(row.mark)}</span>
              <span className={`text-right tabular-nums ${toneClass(row.pnlUsd)}`}>{formatUsd(row.pnlUsd)}</span>
              <span className={`text-right tabular-nums ${toneClass(row.pnlPct)}`}>{formatPct(row.pnlPct)}</span>
              <p className="sr-only">price {formatPrice(row.mark)} stop {formatPrice(row.stop)} tp {formatPrice(row.target)} trail {formatPrice(row.trail)}</p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function pairLabel(symbol: string) {
  const coin = symbol.toUpperCase().replace(/^(PF_|PI_|FI_|FF_)/, "").replace(/(USDT|USDC|USD)$/, "");
  return coin === "XBT" ? "BTC" : coin;
}
